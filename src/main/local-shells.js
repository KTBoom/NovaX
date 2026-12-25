const fs = require('fs');
const path = require('path');

function findInPath(exeName, env, existsSync) {
  const pathVal = env?.PATH || env?.Path || '';
  if (!pathVal) return null;
  const dirs = String(pathVal).split(';').map((d) => d.trim().replace(/^"+|"+$/g, '')).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, exeName);
    try {
      if (existsSync(candidate)) return candidate;
    } catch {}
  }
  return null;
}

function firstExisting(candidates, existsSync) {
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      if (existsSync(candidate)) return candidate;
    } catch {}
  }
  return null;
}

function detectLocalShells({ env = process.env, existsSync = fs.existsSync } = {}) {
  const safeEnv = env || {};
  const sysRoot = safeEnv.SystemRoot || safeEnv.WINDIR || 'C:\\Windows';
  const progFiles = safeEnv.ProgramFiles || 'C:\\Program Files';
  const progFilesX86 = safeEnv['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const localAppData = safeEnv.LOCALAPPDATA || '';

  const detected = [];
  const seenIds = new Set();
  const add = (entry) => {
    if (!entry || seenIds.has(entry.id)) return;
    seenIds.add(entry.id);
    detected.push(entry);
  };

  // 1. Windows PowerShell
  const psPath = firstExisting([
    path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    findInPath('powershell.exe', safeEnv, existsSync)
  ], existsSync);
  if (psPath) {
    add({
      id: 'powershell',
      name: 'Windows PowerShell',
      shortName: 'PowerShell',
      shell: 'powershell.exe',
      icon: 'powershell'
    });
  }

  // 2. PowerShell 7 (pwsh)
  const pwshPath = firstExisting([
    findInPath('pwsh.exe', safeEnv, existsSync),
    path.join(progFiles, 'PowerShell', '7', 'pwsh.exe'),
    path.join(progFiles, 'PowerShell', '7-preview', 'pwsh.exe')
  ], existsSync);
  if (pwshPath) {
    add({
      id: 'pwsh',
      name: 'PowerShell 7',
      shortName: 'PowerShell 7',
      shell: pwshPath,
      icon: 'powershell'
    });
  }

  // 3. Command Prompt
  const cmdPath = firstExisting([
    path.join(sysRoot, 'System32', 'cmd.exe'),
    findInPath('cmd.exe', safeEnv, existsSync)
  ], existsSync);
  if (cmdPath) {
    add({
      id: 'cmd',
      name: 'Command Prompt',
      shortName: 'Command Prompt',
      shell: 'cmd.exe',
      icon: 'cmd'
    });
  }

  // 4. Git Bash
  const gitBashPath = firstExisting([
    path.join(progFiles, 'Git', 'bin', 'bash.exe'),
    path.join(progFiles, 'Git', 'usr', 'bin', 'bash.exe'),
    path.join(progFilesX86, 'Git', 'bin', 'bash.exe'),
    localAppData ? path.join(localAppData, 'Programs', 'Git', 'bin', 'bash.exe') : null
  ], existsSync);
  if (gitBashPath) {
    add({
      id: 'git-bash',
      name: 'Git Bash',
      shortName: 'Git Bash',
      shell: gitBashPath,
      icon: 'git'
    });
  }

  // 5. WSL
  const wslPath = firstExisting([
    path.join(sysRoot, 'System32', 'wsl.exe'),
    findInPath('wsl.exe', safeEnv, existsSync)
  ], existsSync);
  if (wslPath) {
    add({
      id: 'wsl',
      name: 'WSL (Linux)',
      shortName: 'WSL',
      shell: 'wsl.exe',
      icon: 'linux'
    });
  }

  if (detected.length === 0) {
    add({
      id: 'powershell',
      name: 'Windows PowerShell',
      shortName: 'PowerShell',
      shell: 'powershell.exe',
      icon: 'powershell'
    });
    add({
      id: 'cmd',
      name: 'Command Prompt',
      shortName: 'Command Prompt',
      shell: 'cmd.exe',
      icon: 'cmd'
    });
  }

  return detected;
}

function buildLocalShellLaunch(shell, settings = {}, baseEnv = process.env) {
  const termEnv = { ...baseEnv };
  if (settings && settings.useWindowsPath === false) {
    const sysRoot = baseEnv?.SystemRoot || process.env.SystemRoot || 'C:\\Windows';
    termEnv.PATH = `${sysRoot}\\System32;${sysRoot};${sysRoot}\\System32\\Wbem;${sysRoot}\\System32\\WindowsPowerShell\\v1.0\\`;
  }
  const promptMode = settings?.promptType || 'standard';
  const lower = String(shell || '').toLowerCase();
  let shellArgs = [];

  if (lower.includes('powershell') || lower.includes('pwsh')) {
    let psPromptFn;
    if (promptMode === 'nosep') {
      psPromptFn = 'function prompt { $e=[char]27; "$e[36m[$env:USERNAME.$env:COMPUTERNAME]$e[0m $e[33m$($executionContext.SessionState.Path.CurrentLocation)>$e[0m " }';
    } else if (promptMode === 'standard') {
      psPromptFn = 'function prompt { "`nPS $($executionContext.SessionState.Path.CurrentLocation)> " }';
    } else {
      psPromptFn = 'function prompt { $e=[char]27; $t=(Get-Date -Format "HH:mm:ss"); "`n$e[90m[$t]$e[0m $e[36m[$env:USERNAME.$env:COMPUTERNAME]$e[0m $e[33m$($executionContext.SessionState.Path.CurrentLocation)>$e[0m`n$e[32m> $e[0m" }';
    }
    shellArgs = ['-NoLogo', '-NoExit', '-Command', psPromptFn];
  } else if (lower.includes('cmd')) {
    if (promptMode === 'nosep') {
      termEnv.PROMPT = '[%USERNAME%.%COMPUTERNAME%] $P$G ';
    } else if (promptMode === 'standard') {
      termEnv.PROMPT = '$_$P$G ';
    } else {
      termEnv.PROMPT = '$_[$T] [%USERNAME%.%COMPUTERNAME%] $P$G$_$G ';
    }
  } else if (lower.includes('bash')) {
    shellArgs = ['--login', '-i'];
  } else if (lower.includes('wsl')) {
    shellArgs = [];
  }

  return { shellArgs, termEnv };
}

function resolveDefaultLocalShell(configuredShell, detectedShells = []) {
  const list = Array.isArray(detectedShells) ? detectedShells : [];
  const target = String(configuredShell || '').trim().toLowerCase();
  if (target) {
    const match = list.find((s) =>
      String(s.shell || '').toLowerCase() === target || String(s.id || '').toLowerCase() === target
    );
    if (match) return match;
  }
  return list[0] || {
    id: 'powershell',
    name: 'Windows PowerShell',
    shortName: 'PowerShell',
    shell: 'powershell.exe',
    icon: 'powershell'
  };
}

module.exports = {
  detectLocalShells,
  buildLocalShellLaunch,
  resolveDefaultLocalShell
};
