const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const targetExe = process.env.SMOKE_EXE ? path.resolve(process.env.SMOKE_EXE) : null;
const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novax-portable-test-'));
const smokeJson = path.join(testDir, '_smoke_report.json');

try {
  // Seed a legacy plaintext NovaX.ini to verify auto-encryption on first run
  const secretPass = 'MySuperSecretPass_2026!';
  const secretCredPass = 'CredVaultSecret_999!';
  const seededIni = [
    '[NovaX]',
    'version=1',
    '',
    '[Sessions]',
    'count=1',
    `item_0=${JSON.stringify({ id: 's-test-1', type: 'ssh', name: 'TestSrv', folder: 'Prod', host: '10.0.0.1', port: 22, username: 'root', password: secretPass, passphrase: 'KeyPassPhrase_888!' })}`,
    '',
    '[Credentials]',
    `data=${JSON.stringify([{ id: 'c-1', kind: 'credential', name: 'Root', username: 'root', password: secretCredPass }])}`,
    ''
  ].join('\r\n');
  fs.writeFileSync(path.join(testDir, 'NovaX.ini'), seededIni, 'utf8');

  let cmd;
  let args;
  const env = {
    ...process.env,
    SMOKE_JSON: smokeJson,
    NOVAX_NO_LEGACY_MIGRATE: '1'
  };

  if (targetExe) {
    const copiedExe = path.join(testDir, path.basename(targetExe));
    fs.copyFileSync(targetExe, copiedExe);
    cmd = copiedExe;
    args = ['--smoke-test'];
  } else {
    cmd = require('electron');
    args = ['.', '--smoke-test'];
    env.NOVAX_PORTABLE_DIR = testDir;
  }

  const res = spawnSync(cmd, args, {
    cwd: targetExe ? testDir : path.join(__dirname, '..'),
    env,
    shell: false,
    timeout: 60000
  });

  if (!fs.existsSync(smokeJson)) {
    console.error('Smoke report was not generated. Exit:', res.status, res.stderr?.toString());
    process.exit(1);
  }

  const report = JSON.parse(fs.readFileSync(smokeJson, 'utf8'));
  fs.unlinkSync(smokeJson);

  const dirEntries = fs.readdirSync(testDir);
  const iniPath = path.join(testDir, 'NovaX.ini');
  const iniExists = fs.existsSync(iniPath);
  const iniContent = iniExists ? fs.readFileSync(iniPath, 'utf8') : '';
  const hasDataFolder = fs.existsSync(path.join(testDir, 'data'));

  const leakedPlaintext = iniContent.includes(secretPass)
    || iniContent.includes(secretCredPass)
    || iniContent.includes('KeyPassPhrase_888!');
  const hasEnc1Tokens = iniContent.includes('ENC1:');
  const hasEncryptedCreds = iniContent.includes('"encrypted":true');

  console.log('Smoke Report:', JSON.stringify({
    ...report,
    dirEntries,
    iniExists,
    hasDataFolder,
    leakedPlaintext,
    hasEnc1Tokens,
    hasEncryptedCreds
  }, null, 2));

  const interactiveOk = Boolean(report.interactive?.ok);
  const noConsoleErrors = Array.isArray(report.errors) && report.errors.length === 0;

  if (Array.isArray(report.interactive?.failures) && report.interactive.failures.length > 0) {
    console.error('Interactive Smoke Failures:', report.interactive.failures);
  }

  if (
    res.status !== 0
    || !noConsoleErrors
    || !interactiveOk
    || !report.hasTerminal
    || !report.hasTunnelsModal
    || !report.hasNetToolsModal
    || !report.hasVaultModal
    || !report.hasHighlightModal
    || !report.hasConfirmModal
    || !report.hasToastContainer
    || !iniExists
    || hasDataFolder
    || leakedPlaintext
    || !hasEnc1Tokens
    || !hasEncryptedCreds
  ) {
    process.exit(1);
  }
} finally {
  try {
    fs.rmSync(testDir, { recursive: true, force: true });
  } catch {}
}
