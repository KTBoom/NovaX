const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Client: SshClient, utils: sshUtils } = require('ssh2');
const { resolveSshTransport, closeTransport } = require('../ssh-transport');

function registerSshKeysHandlers(ipcMain, {
  loadSessions,
  saveSessions,
  loadCredentials,
  isVaultLocked,
  buildSshConnectOpts
}) {
  const getSshKeysDir = () => path.join(os.homedir(), '.ssh');

  const computeSshPubFingerprint = (pubLine) => {
    try {
      const parts = String(pubLine || '').trim().split(/\s+/);
      if (parts.length < 2) return '';
      const raw = Buffer.from(parts[1], 'base64');
      if (!raw.length) return '';
      const digest = crypto.createHash('sha256').update(raw).digest('base64').replace(/=+$/, '');
      return `SHA256:${digest}`;
    } catch {
      return '';
    }
  };

  const parseSshPubEntry = (sshDir, pubFileName) => {
    const pubPath = path.join(sshDir, pubFileName);
    const privName = pubFileName.replace(/\.pub$/i, '');
    const privPath = path.join(sshDir, privName);
    const hasPrivate = fs.existsSync(privPath);
    const rawPub = fs.readFileSync(pubPath, 'utf8').trim();
    const firstLine = rawPub.split(/\r?\n/).find((l) => l.trim()) || '';
    const parts = firstLine.trim().split(/\s+/);
    const keyTypeRaw = parts[0] || '';
    let keyType = 'KEY';
    if (keyTypeRaw.includes('ed25519')) keyType = 'ED25519';
    else if (keyTypeRaw.includes('rsa')) keyType = 'RSA';
    else if (keyTypeRaw.includes('ecdsa')) keyType = 'ECDSA';
    const comment = parts.slice(2).join(' ');
    return {
      name: privName,
      pubFileName,
      pubPath,
      privatePath: hasPrivate ? privPath : '',
      hasPrivate,
      keyType,
      keyTypeRaw,
      comment,
      fingerprint: computeSshPubFingerprint(firstLine),
      publicKey: firstLine
    };
  };

  const listSshKeysInDir = () => {
    const sshDir = getSshKeysDir();
    if (!fs.existsSync(sshDir)) return { sshDir, keys: [] };
    const entries = fs.readdirSync(sshDir, { withFileTypes: true });
    const pubFiles = entries
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.pub'))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b));
    const keys = pubFiles.map((fn) => parseSshPubEntry(sshDir, fn));
    return { sshDir, keys };
  };

  ipcMain.handle('sshKeys:list', () => listSshKeysInDir());

  ipcMain.handle('sshKeys:generate', (_event, opts = {}) => {
    try {
      const sshDir = getSshKeysDir();
      const rawName = path.basename(String(opts.name || '').trim() || 'id_ed25519').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
      const safeName = rawName.replace(/\.pub$/i, '') || 'id_ed25519';
      const privPath = path.join(sshDir, safeName);
      const pubPath = path.join(sshDir, `${safeName}.pub`);

      if ((fs.existsSync(privPath) || fs.existsSync(pubPath)) && !opts.overwrite) {
        return { ok: false, exists: true, error: `Key "${safeName}" already exists in ${sshDir}` };
      }

      const algo = String(opts.algorithm || 'ed25519').toLowerCase();
      const defaultComment = `${os.userInfo().username || 'user'}@NovaX`;
      const comment = String(opts.comment ?? defaultComment).trim();
      const passphrase = String(opts.passphrase || '');

      const genOpts = { comment };
      if (passphrase) {
        genOpts.passphrase = passphrase;
        genOpts.cipher = 'aes256-cbc';
      }

      let pair;
      if (algo === 'rsa-4096') {
        pair = sshUtils.generateKeyPairSync('rsa', { ...genOpts, bits: 4096 });
      } else if (algo === 'rsa-2048') {
        pair = sshUtils.generateKeyPairSync('rsa', { ...genOpts, bits: 2048 });
      } else if (algo === 'ecdsa-256') {
        pair = sshUtils.generateKeyPairSync('ecdsa', { ...genOpts, bits: 256 });
      } else {
        pair = sshUtils.generateKeyPairSync('ed25519', genOpts);
      }

      fs.mkdirSync(sshDir, { recursive: true });
      fs.writeFileSync(privPath, pair.private, { encoding: 'utf8', mode: 0o600 });
      fs.writeFileSync(pubPath, `${String(pair.public).trim()}\n`, { encoding: 'utf8', mode: 0o644 });

      return {
        ok: true,
        key: parseSshPubEntry(sshDir, `${safeName}.pub`),
        ...listSshKeysInDir()
      };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('sshKeys:delete', (_event, name) => {
    try {
      const sshDir = getSshKeysDir();
      const safeName = path.basename(String(name || '').trim()).replace(/\.pub$/i, '');
      if (!safeName) return { ok: false, error: 'Invalid key name' };
      const privPath = path.join(sshDir, safeName);
      const pubPath = path.join(sshDir, `${safeName}.pub`);
      if (fs.existsSync(privPath)) fs.unlinkSync(privPath);
      if (fs.existsSync(pubPath)) fs.unlinkSync(pubPath);
      return { ok: true, ...listSshKeysInDir() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('sshKeys:deploy', async (_event, payload = {}) => {
    const publicKey = String(payload.publicKey || '').trim().split(/\r?\n/)[0]?.trim();
    if (!publicKey || !/^(ssh-|ecdsa-)/.test(publicKey)) {
      return { ok: false, error: 'Please select or paste a valid OpenSSH public key.' };
    }

    const sessions = loadSessions();
    const baseSession = payload.sessionId ? sessions.find((s) => s.id === payload.sessionId) : null;
    if (isVaultLocked() && baseSession?.hasLockedSecret && !payload.password && !payload.passphrase) {
      return { ok: false, error: 'Master Password vault is locked. Please unlock first.' };
    }
    const node = {
      ...(baseSession || {}),
      host: String(payload.host || baseSession?.host || '').trim(),
      port: Number(payload.port || baseSession?.port) || 22,
      username: String(payload.username || baseSession?.username || 'root').trim() || 'root',
      password: payload.password !== undefined && payload.password !== '' ? String(payload.password) : (baseSession?.password || ''),
      privateKeyPath: payload.privateKeyPath !== undefined ? String(payload.privateKeyPath) : (baseSession?.privateKeyPath || ''),
      passphrase: payload.passphrase !== undefined && payload.passphrase !== '' ? String(payload.passphrase) : (baseSession?.passphrase || '')
    };

    if (!node.host) {
      return { ok: false, error: 'Target host is required.' };
    }

    let resolvedUsername = node.username;
    let resolvedPassword = node.password;
    if (baseSession?.credentialId && !payload.password) {
      const cred = loadCredentials().find((c) => c.id === baseSession.credentialId);
      if (cred) {
        if (!resolvedUsername) resolvedUsername = cred.username;
        if (!resolvedPassword) resolvedPassword = cred.password;
      }
    }

    const client = new SshClient();
    const jumpClients = [];
    let proxySocket = null;
    const cleanupTransport = () => {
      try { client.end(); } catch {}
      closeTransport({ jumpClients, proxySocket });
      proxySocket = null;
    };

    return new Promise((resolve) => {
      let settled = false;
      const done = (res) => {
        if (!settled) {
          settled = true;
          cleanupTransport();
          resolve(res);
        }
      };

      client.on('keyboard-interactive', (_name, _inst, _lang, prompts, finishPrompts) => {
        if (Array.isArray(prompts) && prompts.length === 1 && resolvedPassword) {
          finishPrompts([resolvedPassword]);
        } else {
          finishPrompts([]);
        }
      });

      client.on('error', (err) => {
        done({ ok: false, error: err.message });
      });

      client.on('ready', () => {
        const remoteCmd = [
          'umask 077',
          'mkdir -p ~/.ssh',
          'chmod 700 ~/.ssh',
          'touch ~/.ssh/authorized_keys',
          'chmod 600 ~/.ssh/authorized_keys',
          'KEY=$(cat)',
          'if grep -qxF "$KEY" ~/.ssh/authorized_keys; then echo "__NOVAX_KEY_EXISTS__"; else printf "%s\\n" "$KEY" >> ~/.ssh/authorized_keys && echo "__NOVAX_KEY_ADDED__"; fi'
        ].join(' && ');

        client.exec(remoteCmd, (err, stream) => {
          if (err) return done({ ok: false, error: err.message });
          let stdout = '';
          let stderr = '';
          stream.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
          stream.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
          stream.on('close', (code) => {
            if (code !== 0 && !stdout.includes('__NOVAX_KEY_')) {
              return done({ ok: false, error: stderr.trim() || `Remote command exited with code ${code}` });
            }
            const status = stdout.includes('__NOVAX_KEY_EXISTS__') ? 'exists' : 'added';
            let updatedSessions = null;
            if (payload.bindToSession && baseSession && payload.privateKeyToBind) {
              const nextSessions = sessions.map((s) => (
                s.id === baseSession.id
                  ? { ...s, privateKeyPath: String(payload.privateKeyToBind) }
                  : s
              ));
              saveSessions(nextSessions);
              updatedSessions = nextSessions;
            }
            done({
              ok: true,
              status,
              target: `${resolvedUsername}@${node.host}:${node.port}`,
              updatedSessions
            });
          });
          stream.end(`${publicKey}\n`);
        });
      });

      (async () => {
        try {
          const connectOpts = buildSshConnectOpts(node, resolvedUsername, resolvedPassword);
          const transport = await resolveSshTransport({
            target: { host: node.host, port: node.port || 22 },
            proxy: node.proxy,
            jumpHosts: node.jumpHosts,
            createSshClient: () => new SshClient(),
            buildSshConnectOpts
          });
          if (settled) {
            closeTransport(transport);
            return;
          }
          jumpClients.push(...transport.jumpClients);
          proxySocket = transport.proxySocket;
          if (transport.sock) connectOpts.sock = transport.sock;
          client.connect(connectOpts);
        } catch (err) {
          done({ ok: false, error: err.message });
        }
      })();
    });
  });
}

module.exports = {
  registerSshKeysHandlers
};
