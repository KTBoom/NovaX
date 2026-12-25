const assert = require('assert');
const path = require('path');

const {
  detectLocalShells,
  buildLocalShellLaunch,
  resolveDefaultLocalShell
} = require('../src/main/local-shells');

let passed = 0;
let failed = 0;

function runTest(name, fn) {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  FAIL: ${name}\n    ${err.stack || err.message}`);
    failed += 1;
  }
}

console.log('Running NovaX Local Shells tests...');

runTest('detectLocalShells detects all 5 shells when installed in standard Windows paths', () => {
  const existing = new Set([
    'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
    'C:\\Windows\\System32\\cmd.exe',
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Windows\\System32\\wsl.exe'
  ].map((p) => p.toLowerCase()));

  const shells = detectLocalShells({
    env: {
      SystemRoot: 'C:\\Windows',
      ProgramFiles: 'C:\\Program Files',
      'ProgramFiles(x86)': 'C:\\Program Files (x86)',
      LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local',
      PATH: ''
    },
    existsSync: (p) => existing.has(String(p || '').toLowerCase())
  });

  assert.deepStrictEqual(
    shells.map((s) => s.id),
    ['powershell', 'pwsh', 'cmd', 'git-bash', 'wsl']
  );
  assert.strictEqual(shells.find((s) => s.id === 'pwsh').shell, 'C:\\Program Files\\PowerShell\\7\\pwsh.exe');
  assert.strictEqual(shells.find((s) => s.id === 'git-bash').shell, 'C:\\Program Files\\Git\\bin\\bash.exe');
  assert.strictEqual(shells.find((s) => s.id === 'wsl').shell, 'wsl.exe');
});

runTest('detectLocalShells omits optional shells (pwsh, git-bash, wsl) when not installed', () => {
  const existing = new Set([
    'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    'C:\\Windows\\System32\\cmd.exe'
  ].map((p) => p.toLowerCase()));

  const shells = detectLocalShells({
    env: { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files', PATH: '' },
    existsSync: (p) => existing.has(String(p || '').toLowerCase())
  });

  assert.deepStrictEqual(shells.map((s) => s.id), ['powershell', 'cmd']);
});

runTest('detectLocalShells resolves pwsh.exe from custom PATH directory', () => {
  const customPwsh = path.join('D:\\Tools\\pwsh', 'pwsh.exe');
  const existing = new Set([
    'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    'C:\\Windows\\System32\\cmd.exe',
    customPwsh
  ].map((p) => p.toLowerCase()));

  const shells = detectLocalShells({
    env: { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files', PATH: 'D:\\Tools\\pwsh' },
    existsSync: (p) => existing.has(String(p || '').toLowerCase())
  });

  const pwsh = shells.find((s) => s.id === 'pwsh');
  assert.ok(pwsh, 'Expected pwsh to be detected from PATH');
  assert.strictEqual(pwsh.shell.toLowerCase(), customPwsh.toLowerCase());
});

runTest('buildLocalShellLaunch configures PowerShell, pwsh, CMD, Git Bash, and WSL correctly', () => {
  const ps = buildLocalShellLaunch('powershell.exe', { promptType: 'standard' }, { PATH: 'C:\\bin' });
  assert.strictEqual(ps.shellArgs[0], '-NoLogo');
  assert.strictEqual(ps.shellArgs[1], '-NoExit');
  assert.strictEqual(ps.shellArgs[2], '-Command');

  const pwsh = buildLocalShellLaunch('C:\\Program Files\\PowerShell\\7\\pwsh.exe', { promptType: 'nosep' }, { PATH: 'C:\\bin' });
  assert.strictEqual(pwsh.shellArgs[0], '-NoLogo');
  assert.ok(pwsh.shellArgs[3].includes('function prompt'));

  const cmd = buildLocalShellLaunch('cmd.exe', { promptType: 'standard' }, { PATH: 'C:\\bin' });
  assert.deepStrictEqual(cmd.shellArgs, []);
  assert.strictEqual(cmd.termEnv.PROMPT, '$_$P$G ');

  const bash = buildLocalShellLaunch('C:\\Program Files\\Git\\bin\\bash.exe', {}, { PATH: 'C:\\bin' });
  assert.deepStrictEqual(bash.shellArgs, ['--login', '-i']);

  const wsl = buildLocalShellLaunch('wsl.exe', {}, { PATH: 'C:\\bin' });
  assert.deepStrictEqual(wsl.shellArgs, []);

  const restricted = buildLocalShellLaunch('cmd.exe', { useWindowsPath: false }, { PATH: 'C:\\custom' });
  assert.ok(restricted.termEnv.PATH.includes('System32'));
  assert.strictEqual(restricted.termEnv.PATH.includes('C:\\custom'), false);
});

runTest('resolveDefaultLocalShell matches configured shell or falls back safely', () => {
  const detected = [
    { id: 'powershell', name: 'Windows PowerShell', shortName: 'PowerShell', shell: 'powershell.exe', icon: 'powershell' },
    { id: 'git-bash', name: 'Git Bash', shortName: 'Git Bash', shell: 'C:\\Program Files\\Git\\bin\\bash.exe', icon: 'git' }
  ];

  assert.strictEqual(resolveDefaultLocalShell('C:\\Program Files\\Git\\bin\\bash.exe', detected).id, 'git-bash');
  assert.strictEqual(resolveDefaultLocalShell('git-bash', detected).id, 'git-bash');
  assert.strictEqual(resolveDefaultLocalShell('missing.exe', detected).id, 'powershell');
  assert.strictEqual(resolveDefaultLocalShell('powershell.exe', []).shell, 'powershell.exe');
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
