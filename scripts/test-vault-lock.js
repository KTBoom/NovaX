const assert = require('assert');
const crypto = require('crypto');

const Vault = require('../src/vault-utils');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error('   ', err && err.stack ? err.stack : err);
    failed++;
  }
}

console.log('Running NovaX Vault & Lock tests...');

const saltHex = crypto.randomBytes(16).toString('hex');
const masterKey = Vault.deriveMasterKey('StrongMaster#2026', saltHex);
const unlockedCtx = { masterEnabled: true, masterKeyBuffer: masterKey, saltHex };

test('ENC2 encrypt/decrypt round-trip with Master Password', () => {
  const token = Vault.encryptSecretString('RouterSecret!99', '', unlockedCtx);
  assert.ok(token.startsWith('ENC2:'), 'Expected ENC2 prefix');
  assert.strictEqual(Vault.decryptSecretString(token, unlockedCtx), 'RouterSecret!99');
  assert.strictEqual(Vault.decryptSecretString(token, { masterEnabled: true, masterKeyBuffer: null }), '');
});

test('Fail-closed: encrypting new plaintext secret while Master Password is locked throws instead of downgrading to ENC1', () => {
  const lockedCtx = { masterEnabled: true, masterKeyBuffer: null, saltHex };
  assert.throws(
    () => Vault.encryptSecretString('NewPlainSecret', '', lockedCtx),
    /locked/i
  );
});

test('Non-secret edit on locked session preserves existing ENC2 token on disk', () => {
  const lockedCtx = { masterEnabled: true, masterKeyBuffer: null, saltHex };
  const encSession = Vault.protectSessionSecrets(
    { id: 's1', name: 'Core01', folder: 'Old', password: 'TopSecretPassword', proxy: { password: 'ProxyPass' }, jumpHosts: [{ host: 'jump1', password: 'JumpPass' }] },
    null,
    unlockedCtx
  );
  assert.ok(encSession.password.startsWith('ENC2:'));

  // Simulate loadSessions() while locked
  const loadedLocked = Vault.unprotectSessionSecrets(encSession, lockedCtx);
  assert.strictEqual(loadedLocked.password, '');
  assert.strictEqual(loadedLocked.hasLockedSecret, true);

  // Move folder while locked (non-secret edit)
  const moved = { ...loadedLocked, folder: 'Prod' };
  const savedAgain = Vault.protectSessionSecrets(moved, encSession, lockedCtx);

  assert.strictEqual(savedAgain.folder, 'Prod');
  assert.strictEqual(savedAgain.password, encSession.password, 'Existing ENC2 password must be preserved');
  assert.strictEqual(savedAgain.proxy.password, encSession.proxy.password, 'Existing ENC2 proxy password must be preserved');
  assert.strictEqual(savedAgain.jumpHosts[0].password, encSession.jumpHosts[0].password, 'Existing ENC2 jumpHost password must be preserved');
  assert.strictEqual('hasLockedSecret' in savedAgain, false, 'Runtime flag must not persist to disk');
});

test('lockTags accurately detect credentialId and post-login kind:"password" entries without flagging key-only sessions', () => {
  const creds = [
    { id: 'cred-1', kind: 'credential', name: 'Admin', username: 'admin', password: 'VaultPassword1' },
    { id: 'pw-1', kind: 'password', protocol: 'ssh', username: 'netops', servername: '10.10.0.5', password: 'PostLoginPass' }
  ];
  const lockTags = Vault.computeCredentialLockTags(creds, saltHex);
  assert.strictEqual(lockTags.length, 2);

  const lockedCtx = {
    masterEnabled: true,
    masterKeyBuffer: null,
    saltHex,
    credLockTags: lockTags,
    credEnvelopeIsMaster: true
  };

  const sessWithCred = Vault.unprotectSessionSecrets({ id: 's-cred', type: 'ssh', host: '10.10.0.1', credentialId: 'cred-1' }, lockedCtx);
  assert.strictEqual(sessWithCred.hasLockedSecret, true);

  const sessWithPostLoginPw = Vault.unprotectSessionSecrets({ id: 's-pw', type: 'ssh', host: '10.10.0.5', username: 'netops' }, lockedCtx);
  assert.strictEqual(sessWithPostLoginPw.hasLockedSecret, true);

  const sessKeyOnly = Vault.unprotectSessionSecrets({ id: 's-key', type: 'ssh', host: '10.10.0.99', username: 'ubuntu', privateKeyPath: 'id_ed25519' }, lockedCtx);
  assert.strictEqual(sessKeyOnly.hasLockedSecret, undefined);
});

test('stripSessionSecrets scrubs nested proxy, jumpHosts, and runtime flags', () => {
  const dirty = {
    id: 's1',
    host: '10.0.0.1',
    password: 'p1',
    passphrase: 'p2',
    hasLockedSecret: true,
    needsUnlockForReconnect: true,
    proxy: { host: '10.0.0.2', password: 'p3' },
    jumpHosts: [{ host: '10.0.0.3', password: 'p4', passphrase: 'p5' }]
  };
  const clean = Vault.stripSessionSecrets(dirty);
  assert.strictEqual('password' in clean, false);
  assert.strictEqual('passphrase' in clean, false);
  assert.strictEqual('hasLockedSecret' in clean, false);
  assert.strictEqual('needsUnlockForReconnect' in clean, false);
  assert.strictEqual('password' in clean.proxy, false);
  assert.strictEqual('password' in clean.jumpHosts[0], false);
  assert.strictEqual('passphrase' in clean.jumpHosts[0], false);
});

test('STRONG_MASTER_KDF (N=131072) derives/verifies cleanly while remaining backward-compatible with legacy meta', () => {
  const strongKey = Vault.deriveMasterKey('MyStrongPass#2026', saltHex, Vault.STRONG_MASTER_KDF);
  const strongMeta = {
    enabled: true,
    salt: saltHex,
    kdf: Vault.STRONG_MASTER_KDF,
    verifierHash: Vault.computeVerifierHash(strongKey)
  };
  assert.ok(Vault.verifyMasterPassword('MyStrongPass#2026', strongMeta), 'Strong KDF should verify');
  assert.strictEqual(Vault.verifyMasterPassword('WrongPass', strongMeta), null);

  // Legacy meta without kdf field still verifies using default N=16384
  const legacyKey = Vault.deriveMasterKey('LegacyPass!1', saltHex);
  const legacyMeta = { enabled: true, salt: saltHex, verifierHash: Vault.computeVerifierHash(legacyKey) };
  assert.ok(Vault.verifyMasterPassword('LegacyPass!1', legacyMeta), 'Legacy KDF should still verify');
  assert.notStrictEqual(strongKey.toString('hex'), Vault.deriveMasterKey('MyStrongPass#2026', saltHex).toString('hex'));
});

test('createUnlockThrottler allows first 2 failures then enforces exponential cooldown and resets on success', () => {
  let fakeNow = 10000;
  const throttler = Vault.createUnlockThrottler({ freeAttempts: 2, baseDelayMs: 2000, maxDelayMs: 30000, nowFn: () => fakeNow });

  assert.strictEqual(throttler.check().allowed, true);
  assert.strictEqual(throttler.recordFailure().delayMs, 0); // 1st failure
  assert.strictEqual(throttler.recordFailure().delayMs, 0); // 2nd failure
  assert.strictEqual(throttler.check().allowed, true);

  const third = throttler.recordFailure(); // 3rd failure -> 2s cooldown
  assert.strictEqual(third.delayMs, 2000);
  assert.strictEqual(throttler.check().allowed, false);
  assert.strictEqual(throttler.check().retryAfterSec, 2);

  fakeNow += 2000;
  assert.strictEqual(throttler.check().allowed, true);
  assert.strictEqual(throttler.recordFailure().delayMs, 4000); // 4th failure -> 4s cooldown

  throttler.reset();
  assert.strictEqual(throttler.check().allowed, true);
  assert.strictEqual(throttler.getState().failedCount, 0);
});

test('migrateSessionPasswordsToVault strips password from credentialId sessions and moves inline passwords to Vault', () => {
  const sessions = [
    { id: 's1', type: 'ssh', host: '10.0.0.1', username: 'root', credentialId: 'cred-zabbix', password: 'DuplicateVaultPassword' },
    { id: 's2', type: 'ssh', host: '10.0.0.2', username: 'admin', password: 'InlineOnlyPassword' },
    { id: 's3', type: 'ssh', host: '10.0.0.3', username: 'ubuntu', password: '' }
  ];
  const creds = [
    { id: 'cred-zabbix', kind: 'credential', name: 'Zabbix', username: 'root', password: 'DuplicateVaultPassword' }
  ];

  const res = Vault.migrateSessionPasswordsToVault(sessions, creds);
  assert.strictEqual(res.changed, true);
  assert.strictEqual(res.credsChanged, true);

  assert.strictEqual('password' in res.sessions[0], false, 'Session with credentialId must not keep password');
  assert.strictEqual(res.sessions[0].credentialId, 'cred-zabbix');
  assert.strictEqual('password' in res.sessions[1], false, 'Inline password must be stripped from session');
  assert.strictEqual('password' in res.sessions[2], false, 'Empty password property must be stripped');

  assert.strictEqual(res.credentials.length, 2);
  const migratedPw = res.credentials.find((c) => c.kind === 'password' && c.servername === '10.0.0.2');
  assert.ok(migratedPw, 'Inline password should be moved to Credentials Vault');
  assert.strictEqual(migratedPw.username, 'admin');
  assert.strictEqual(migratedPw.password, 'InlineOnlyPassword');
});

test('verifyMasterPasswordThrottled enforces cooldown across repeated wrong attempts and resets on valid unlock', () => {
  let fakeNow = 50000;
  const throttler = Vault.createUnlockThrottler({ freeAttempts: 2, baseDelayMs: 2000, maxDelayMs: 30000, nowFn: () => fakeNow });
  const strongKey = Vault.deriveMasterKey('CorrectMaster!42', saltHex, Vault.STRONG_MASTER_KDF);
  const strongMeta = {
    enabled: true,
    salt: saltHex,
    kdf: Vault.STRONG_MASTER_KDF,
    verifierHash: Vault.computeVerifierHash(strongKey)
  };

  const r1 = Vault.verifyMasterPasswordThrottled('wrong1', strongMeta, throttler);
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.retryAfterSec, 0);

  const r2 = Vault.verifyMasterPasswordThrottled('wrong2', strongMeta, throttler);
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.retryAfterSec, 0);

  const r3 = Vault.verifyMasterPasswordThrottled('wrong3', strongMeta, throttler);
  assert.strictEqual(r3.ok, false);
  assert.strictEqual(r3.retryAfterSec, 2);

  // Even the correct password must be blocked while cooldown is active
  const blocked = Vault.verifyMasterPasswordThrottled('CorrectMaster!42', strongMeta, throttler);
  assert.strictEqual(blocked.ok, false);
  assert.strictEqual(blocked.throttled, true);
  assert.strictEqual(blocked.retryAfterSec, 2);
  assert.strictEqual(blocked.key, undefined);

  // After cooldown expires, correct password succeeds and resets failedCount
  fakeNow += 2000;
  const okRes = Vault.verifyMasterPasswordThrottled('CorrectMaster!42', strongMeta, throttler);
  assert.strictEqual(okRes.ok, true);
  assert.ok(Buffer.isBuffer(okRes.key) && okRes.key.length === 32);
  assert.strictEqual(throttler.getState().failedCount, 0);
});

test('sanitizeSessionsForExport strips passphrase, proxy password, jumpHost secrets, and runtime flags while keeping session metadata', () => {
  const input = [
    {
      id: 's-exp-1',
      name: 'EdgeRouter',
      host: '10.1.2.3',
      port: 22,
      username: 'netops',
      folder: 'Prod/Core',
      credentialId: 'cred-42',
      privateKeyPath: 'C:\\keys\\id_ed25519',
      password: 'PlainPassword!',
      passphrase: 'KeyPassphrase!',
      hasLockedSecret: true,
      proxy: { type: 'http', host: 'p.corp', port: 8080, login: 'u', password: 'px' },
      jumpHosts: [{ host: 'j1', port: 22, username: 'ops', password: 'jp', passphrase: 'jpp' }]
    }
  ];

  const out = Vault.sanitizeSessionsForExport(input);
  assert.strictEqual(out.length, 1);
  const s = out[0];
  assert.strictEqual('password' in s, false);
  assert.strictEqual('passphrase' in s, false);
  assert.strictEqual('hasLockedSecret' in s, false);
  assert.strictEqual('password' in s.proxy, false);
  assert.strictEqual('password' in s.jumpHosts[0], false);
  assert.strictEqual('passphrase' in s.jumpHosts[0], false);

  assert.strictEqual(s.id, 's-exp-1');
  assert.strictEqual(s.host, '10.1.2.3');
  assert.strictEqual(s.credentialId, 'cred-42');
  assert.strictEqual(s.privateKeyPath, 'C:\\keys\\id_ed25519');
  assert.strictEqual(s.proxy.host, 'p.corp');
  assert.strictEqual(s.proxy.login, 'u');
  assert.strictEqual(s.jumpHosts[0].host, 'j1');
  assert.strictEqual(s.jumpHosts[0].username, 'ops');
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
