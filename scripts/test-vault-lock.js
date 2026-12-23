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

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
