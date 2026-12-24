const crypto = require('crypto');

let portableVaultKeyCache = null;

const STRONG_MASTER_KDF = Object.freeze({
  alg: 'scrypt',
  N: 131072,
  r: 8,
  p: 1
});

function deriveMasterKey(password, saltHex, kdf = null) {
  const saltBuf = Buffer.from(saltHex, 'hex');
  if (kdf && kdf.alg === 'scrypt' && Number(kdf.N) > 0) {
    const N = Number(kdf.N);
    const r = Number(kdf.r) || 8;
    const p = Number(kdf.p) || 1;
    const maxmem = Math.max(64 * 1024 * 1024, 256 * N * r);
    return crypto.scryptSync(String(password), saltBuf, 32, { N, r, p, maxmem });
  }
  return crypto.scryptSync(String(password), saltBuf, 32);
}

function computeVerifierHash(keyBuf) {
  return crypto.createHmac('sha256', keyBuf).update('novax-master-verify').digest('hex');
}

function verifyMasterPassword(password, meta) {
  if (!meta?.enabled || !meta.salt || !meta.verifierHash) return null;
  const candidate = deriveMasterKey(password, meta.salt, meta.kdf || null);
  const candidateHash = computeVerifierHash(candidate);
  const a = Buffer.from(candidateHash, 'hex');
  const b = Buffer.from(meta.verifierHash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return candidate;
}

function verifyMasterPasswordThrottled(password, meta, throttler) {
  if (throttler) {
    const gate = throttler.check();
    if (!gate.allowed) {
      return {
        ok: false,
        throttled: true,
        retryAfterSec: gate.retryAfterSec,
        error: `Too many failed attempts. Please wait ${gate.retryAfterSec}s before trying again.`
      };
    }
  }
  const key = verifyMasterPassword(password, meta);
  if (!key) {
    const failInfo = throttler ? throttler.recordFailure() : { retryAfterSec: 0 };
    const extra = failInfo.retryAfterSec > 0 ? ` Try again in ${failInfo.retryAfterSec}s.` : '';
    return {
      ok: false,
      throttled: false,
      retryAfterSec: failInfo.retryAfterSec,
      error: `Incorrect Master Password.${extra}`
    };
  }
  if (throttler) throttler.reset();
  return { ok: true, key };
}

function createUnlockThrottler({ freeAttempts = 2, baseDelayMs = 2000, maxDelayMs = 30000, nowFn = () => Date.now() } = {}) {
  let failedCount = 0;
  let blockedUntil = 0;

  return {
    check() {
      const now = nowFn();
      if (blockedUntil > now) {
        const retryAfterMs = blockedUntil - now;
        return {
          allowed: false,
          retryAfterMs,
          retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)),
          failedCount
        };
      }
      return { allowed: true, retryAfterMs: 0, retryAfterSec: 0, failedCount };
    },
    recordFailure() {
      failedCount += 1;
      if (failedCount > freeAttempts) {
        const exp = failedCount - freeAttempts - 1;
        const delayMs = Math.min(maxDelayMs, baseDelayMs * (2 ** exp));
        blockedUntil = nowFn() + delayMs;
        return { failedCount, delayMs, retryAfterSec: Math.max(1, Math.ceil(delayMs / 1000)) };
      }
      return { failedCount, delayMs: 0, retryAfterSec: 0 };
    },
    reset() {
      failedCount = 0;
      blockedUntil = 0;
    },
    getState() {
      return { failedCount, blockedUntil };
    }
  };
}

function getPortableVaultKey() {
  if (!portableVaultKeyCache) {
    // Portable cross-machine AES-256 key so secrets are never stored in plaintext in NovaX.ini
    portableVaultKeyCache = crypto.scryptSync(
      'NovaX::PortableVault::v1::8f3c91a4e72b50d6',
      'novax-ini-secret-salt-2026',
      32
    );
  }
  return portableVaultKeyCache;
}

function encryptJson(obj, keyBuf) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    encrypted: true,
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    data: enc.toString('hex')
  };
}

function encryptJsonWithMode(obj, keyBuf, mode, extraMeta = null) {
  const base = { ...encryptJson(obj, keyBuf), mode };
  if (extraMeta && typeof extraMeta === 'object') {
    Object.assign(base, extraMeta);
  }
  return base;
}

function decryptJson(payload, keyBuf) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, Buffer.from(payload.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(payload.tag, 'hex'));
  const dec = Buffer.concat([decipher.update(Buffer.from(payload.data, 'hex')), decipher.final()]);
  return JSON.parse(dec.toString('utf8'));
}

function isEncryptedToken(val) {
  return typeof val === 'string' && (val.startsWith('ENC1:') || val.startsWith('ENC2:'));
}

function hmacTag(saltHex, input) {
  return crypto.createHmac('sha256', String(saltHex || '')).update(String(input || '')).digest('hex').slice(0, 20);
}

function computeCredentialLockTags(credentialsList, saltHex) {
  if (!saltHex || !Array.isArray(credentialsList)) return [];
  const tags = new Set();
  for (const item of credentialsList) {
    if (!item || typeof item !== 'object' || !item.password) continue;
    const kind = item.kind || 'credential';
    if (kind === 'credential' && item.id) {
      tags.add(hmacTag(saltHex, `cred:${item.id}`));
    } else if (kind === 'password' && item.servername) {
      const proto = item.protocol || 'ssh';
      const user = item.username || 'root';
      tags.add(hmacTag(saltHex, `pw:${proto}|${user}|${item.servername}`));
    }
  }
  return [...tags];
}

function sessionMatchesLockTags(session, lockTags, saltHex, defaultLogin = '') {
  if (!session || typeof session !== 'object' || !saltHex || !Array.isArray(lockTags) || lockTags.length === 0) {
    return false;
  }
  const tagSet = new Set(lockTags);
  if (session.credentialId) {
    if (tagSet.has(hmacTag(saltHex, `cred:${session.credentialId}`))) return true;
  }
  if (session.host) {
    const proto = session.type || 'ssh';
    const candidates = new Set();
    if (session.username) candidates.add(session.username);
    else {
      if (defaultLogin) candidates.add(defaultLogin);
      candidates.add('root');
    }
    for (const user of candidates) {
      if (tagSet.has(hmacTag(saltHex, `pw:${proto}|${user}|${session.host}`))) return true;
    }
  }
  return false;
}

function decryptSecretString(val, ctx = {}) {
  if (typeof val !== 'string' || !val) return '';
  if (!val.startsWith('ENC1:') && !val.startsWith('ENC2:')) {
    return val;
  }
  const parts = val.split(':');
  if (parts.length !== 4) return '';
  const [prefix, ivB64, tagB64, dataB64] = parts;
  let keyBuf = null;
  if (prefix === 'ENC1') {
    keyBuf = getPortableVaultKey();
  } else if (prefix === 'ENC2') {
    if (!ctx.masterKeyBuffer) return '';
    keyBuf = ctx.masterKeyBuffer;
  } else {
    return '';
  }
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const dec = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    return '';
  }
}

function encryptSecretString(rawVal, existingRawVal = '', ctx = {}) {
  if (rawVal === null || rawVal === undefined) return '';
  const str = String(rawVal);
  const masterEnabled = Boolean(ctx.masterEnabled);
  const masterKeyBuffer = ctx.masterKeyBuffer || null;

  // If Master Password is locked and incoming field is empty while disk holds an ENC2 token, preserve it.
  if (!str) {
    if (masterEnabled && !masterKeyBuffer && typeof existingRawVal === 'string' && existingRawVal.startsWith('ENC2:')) {
      return existingRawVal;
    }
    return '';
  }

  // Never double-encrypt a locked ENC2 token
  if (str.startsWith('ENC2:') && !masterKeyBuffer) {
    return str;
  }

  // Fail closed: never silently downgrade a new plaintext secret to ENC1 when Master Password is enabled & locked
  if (masterEnabled && !masterKeyBuffer && !isEncryptedToken(str)) {
    throw new Error('Master Password vault is locked. Please unlock first.');
  }

  const plain = isEncryptedToken(str) ? decryptSecretString(str, ctx) : str;
  if (!plain) return '';

  const useMaster = masterEnabled && Boolean(masterKeyBuffer);
  const keyBuf = useMaster ? masterKeyBuffer : getPortableVaultKey();
  const prefix = useMaster ? 'ENC2' : 'ENC1';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${prefix}:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

function stripSessionSecrets(session) {
  if (!session || typeof session !== 'object') return session;
  const copy = { ...session };
  delete copy.password;
  delete copy.passphrase;
  delete copy.hasLockedSecret;
  delete copy.needsUnlockForReconnect;
  if (copy.proxy && typeof copy.proxy === 'object') {
    copy.proxy = { ...copy.proxy };
    delete copy.proxy.password;
  }
  if (Array.isArray(copy.jumpHosts)) {
    copy.jumpHosts = copy.jumpHosts.map((jh) => {
      if (!jh || typeof jh !== 'object') return jh;
      const jc = { ...jh };
      delete jc.password;
      delete jc.passphrase;
      return jc;
    });
  }
  return copy;
}

function hasSessionSecrets(session) {
  if (!session || typeof session !== 'object') return false;
  if (session.password || session.passphrase) return true;
  if (session.proxy && session.proxy.password) return true;
  if (Array.isArray(session.jumpHosts) && session.jumpHosts.some((jh) => jh && (jh.password || jh.passphrase))) {
    return true;
  }
  return false;
}

function hasEnc2TokenInSession(session) {
  if (!session || typeof session !== 'object') return false;
  const isEnc2 = (v) => typeof v === 'string' && v.startsWith('ENC2:');
  if (isEnc2(session.password) || isEnc2(session.passphrase)) return true;
  if (session.proxy && isEnc2(session.proxy.password)) return true;
  if (Array.isArray(session.jumpHosts)) {
    for (const jh of session.jumpHosts) {
      if (jh && (isEnc2(jh.password) || isEnc2(jh.passphrase))) return true;
    }
  }
  return false;
}

function protectSessionSecrets(session, existingRaw = null, ctx = {}) {
  if (!session || typeof session !== 'object') return session;
  const copy = { ...session };
  delete copy.hasLockedSecret;
  delete copy.needsUnlockForReconnect;
  if ('password' in copy || existingRaw?.password) {
    copy.password = encryptSecretString(copy.password || '', existingRaw?.password || '', ctx);
  }
  if ('passphrase' in copy || existingRaw?.passphrase) {
    copy.passphrase = encryptSecretString(copy.passphrase || '', existingRaw?.passphrase || '', ctx);
  }
  if (copy.proxy && typeof copy.proxy === 'object') {
    copy.proxy = { ...copy.proxy };
    if ('password' in copy.proxy || existingRaw?.proxy?.password) {
      copy.proxy.password = encryptSecretString(copy.proxy.password || '', existingRaw?.proxy?.password || '', ctx);
    }
  }
  if (Array.isArray(copy.jumpHosts)) {
    const rawJumps = Array.isArray(existingRaw?.jumpHosts) ? existingRaw.jumpHosts : [];
    copy.jumpHosts = copy.jumpHosts.map((jh, idx) => {
      if (!jh || typeof jh !== 'object') return jh;
      const jc = { ...jh };
      const rj = rawJumps[idx] || {};
      if ('password' in jc || rj.password) {
        jc.password = encryptSecretString(jc.password || '', rj.password || '', ctx);
      }
      if ('passphrase' in jc || rj.passphrase) {
        jc.passphrase = encryptSecretString(jc.passphrase || '', rj.passphrase || '', ctx);
      }
      return jc;
    });
  }
  return copy;
}

function unprotectSessionSecrets(session, ctx = {}) {
  if (!session || typeof session !== 'object') return session;
  const copy = { ...session };
  delete copy.hasLockedSecret;

  const isLocked = Boolean(ctx.masterEnabled) && !ctx.masterKeyBuffer;
  let lockedSecretFound = false;
  if (isLocked) {
    if (hasEnc2TokenInSession(session)) {
      lockedSecretFound = true;
    } else if (session.credentialId && ctx.credEnvelopeIsMaster && !Array.isArray(ctx.credLockTags)) {
      lockedSecretFound = true;
    } else if (sessionMatchesLockTags(session, ctx.credLockTags, ctx.saltHex, ctx.defaultLogin)) {
      lockedSecretFound = true;
    }
  }

  if (typeof copy.password === 'string' && copy.password) {
    copy.password = decryptSecretString(copy.password, ctx);
  }
  if (typeof copy.passphrase === 'string' && copy.passphrase) {
    copy.passphrase = decryptSecretString(copy.passphrase, ctx);
  }
  if (copy.proxy && typeof copy.proxy === 'object') {
    copy.proxy = { ...copy.proxy };
    if (typeof copy.proxy.password === 'string' && copy.proxy.password) {
      copy.proxy.password = decryptSecretString(copy.proxy.password, ctx);
    }
  }
  if (Array.isArray(copy.jumpHosts)) {
    copy.jumpHosts = copy.jumpHosts.map((jh) => {
      if (!jh || typeof jh !== 'object') return jh;
      const jc = { ...jh };
      if (typeof jc.password === 'string' && jc.password) {
        jc.password = decryptSecretString(jc.password, ctx);
      }
      if (typeof jc.passphrase === 'string' && jc.passphrase) {
        jc.passphrase = decryptSecretString(jc.passphrase, ctx);
      }
      return jc;
    });
  }

  if (lockedSecretFound) {
    copy.hasLockedSecret = true;
  }
  return copy;
}

function hasPlaintextSessionSecret(obj) {
  if (!obj || typeof obj !== 'object') return false;
  const isPlain = (v) => typeof v === 'string' && v.length > 0 && !isEncryptedToken(v);
  if (isPlain(obj.password) || isPlain(obj.passphrase)) return true;
  if (obj.proxy && isPlain(obj.proxy.password)) return true;
  if (Array.isArray(obj.jumpHosts)) {
    for (const jh of obj.jumpHosts) {
      if (jh && (isPlain(jh.password) || isPlain(jh.passphrase))) return true;
    }
  }
  return false;
}

function migrateSessionPasswordsToVault(sessions, credentials) {
  const nextCreds = Array.isArray(credentials) ? credentials.map((c) => ({ ...c })) : [];
  let changed = false;
  let credsChanged = false;

  const nextSessions = (Array.isArray(sessions) ? sessions : []).map((s) => {
    if (!s || typeof s !== 'object') return s;
    const hasPwProp = Object.prototype.hasOwnProperty.call(s, 'password');
    const pw = typeof s.password === 'string' ? s.password : '';
    if (!hasPwProp) return s;

    const copy = { ...s };
    delete copy.password;
    changed = true;

    if (pw && !isEncryptedToken(pw) && !copy.credentialId && copy.host) {
      const proto = String(copy.type || 'ssh').trim().toLowerCase() || 'ssh';
      const user = String(copy.username || 'root').trim() || 'root';
      const host = String(copy.host).trim();
      const existingIdx = nextCreds.findIndex((c) =>
        c && c.kind === 'password'
        && (c.protocol || 'ssh') === proto
        && (c.username || 'root') === user
        && c.servername === host
      );
      if (existingIdx >= 0) {
        if (nextCreds[existingIdx].password !== pw) {
          nextCreds[existingIdx] = { ...nextCreds[existingIdx], password: pw, updatedAt: Date.now() };
          credsChanged = true;
        }
      } else {
        nextCreds.push({
          id: `pw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'password',
          protocol: proto,
          name: `${user}@${host}`,
          username: user,
          servername: host,
          password: pw,
          updatedAt: Date.now()
        });
        credsChanged = true;
      }
    }
    return copy;
  });

  return { sessions: nextSessions, credentials: nextCreds, changed, credsChanged };
}

function sanitizeSessionsForExport(sessions) {
  return (Array.isArray(sessions) ? sessions : []).map((s) => stripSessionSecrets(s));
}

module.exports = {
  STRONG_MASTER_KDF,
  deriveMasterKey,
  computeVerifierHash,
  verifyMasterPassword,
  verifyMasterPasswordThrottled,
  createUnlockThrottler,
  getPortableVaultKey,
  encryptJson,
  encryptJsonWithMode,
  decryptJson,
  isEncryptedToken,
  computeCredentialLockTags,
  sessionMatchesLockTags,
  encryptSecretString,
  decryptSecretString,
  stripSessionSecrets,
  sanitizeSessionsForExport,
  hasSessionSecrets,
  protectSessionSecrets,
  unprotectSessionSecrets,
  hasPlaintextSessionSecret,
  migrateSessionPasswordsToVault
};
