const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const mainJsPath = path.join(__dirname, '..', 'src', 'main.js');
const mainSrc = fs.readFileSync(mainJsPath, 'utf8');

let passed = 0;
let failed = 0;

async function runTest(name, fn) {
  try {
    await fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error('   ', err && err.stack ? err.stack : err);
    failed++;
  }
}

function extractIpcHandlerBlock(src, channel) {
  const marker = `ipcMain.handle('${channel}'`;
  const start = src.indexOf(marker);
  assert.ok(start >= 0, `Could not find ${marker} in source`);
  const nextHandle = src.indexOf('\n  ipcMain.', start + marker.length);
  return nextHandle > start ? src.slice(start, nextHandle) : src.slice(start);
}

(async () => {
  console.log('Running NovaX Main Security & Integrity tests...');

  await runTest('main.js top-level functions do not call functions declared inside app.whenReady()', () => {
    const marker = 'app.whenReady().then(';
    const idx = mainSrc.indexOf(marker);
    assert.ok(idx > 0, 'Expected app.whenReady().then( in src/main.js');
    const before = mainSrc.slice(0, idx);
    const after = mainSrc.slice(idx);

    const declaredBefore = new Set(
      [...before.matchAll(/^\s*function\s+([A-Za-z_$][\w$]*)\s*\(/gm)].map((m) => m[1])
    );
    const declaredAfter = [...after.matchAll(/^\s*function\s+([A-Za-z_$][\w$]*)\s*\(/gm)]
      .map((m) => m[1])
      .filter((fn) => !declaredBefore.has(fn));

    const leaked = [];
    for (const fn of declaredAfter) {
      const callRe = new RegExp(`\\b${fn}\\s*\\(`);
      if (callRe.test(before)) {
        leaked.push(fn);
      }
    }
    assert.deepStrictEqual(
      leaked,
      [],
      `Top-level code before app.whenReady() calls functions only declared inside app.whenReady(): ${leaked.join(', ')}`
    );
  });

  await runTest('sshKeys:deploy uses resolveSshTransport and main modules do not reference undefined proxy/jump helpers', () => {
    const sshKeysSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'ssh-keys.js'), 'utf8');
    const tunnelsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'tunnels.js'), 'utf8');
    for (const [label, src] of [['src/main.js', mainSrc], ['src/main/ssh-keys.js', sshKeysSrc], ['src/main/tunnels.js', tunnelsSrc]]) {
      for (const sym of ['forwardThroughSshJump', 'connectOverHttpProxy', 'connectOverSocks5Proxy']) {
        assert.strictEqual(
          new RegExp(`\\b${sym}\\b`).test(src),
          false,
          `${label} must not reference unimported symbol ${sym}`
        );
      }
    }
    const deployBlock = extractIpcHandlerBlock(sshKeysSrc, 'sshKeys:deploy');
    assert.ok(
      deployBlock.includes('resolveSshTransport('),
      'sshKeys:deploy must use resolveSshTransport()'
    );
  });

  await runTest('every IPC channel invoked by preload.js has a matching handler across main.js and src/main/*.js', () => {
    const preloadSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload.js'), 'utf8');
    const mainDir = path.join(__dirname, '..', 'src', 'main');
    const allMainSources = [
      mainSrc,
      ...fs.readdirSync(mainDir).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(mainDir, f), 'utf8'))
    ].join('\n');

    const registered = new Set(
      [...allMainSources.matchAll(/ipcMain\.(?:handle|on)\(['"]([^'"]+)['"]/g)].map((m) => m[1])
    );
    const invoked = [...new Set(
      [...preloadSrc.matchAll(/ipcRenderer\.(?:invoke|send)\(['"]([^'"]+)['"]/g)].map((m) => m[1])
    )];
    const missing = invoked.filter((ch) => !registered.has(ch));
    assert.deepStrictEqual(missing, [], `Missing ipcMain handlers for preload channels: ${missing.join(', ')}`);
  });

  await runTest('main/importers.js parses JSON/INI/Xresources color themes and SecureCRT XML sessions', () => {
    const { parseColorThemeContent, parseSecureCrtXmlSessions } = require('../src/main/importers');

    const jsonTheme = parseColorThemeContent(JSON.stringify({
      name: 'NovaDark',
      background: '#111213',
      foreground: '#eef0f2',
      red: '#ff5555',
      green: '#50fa7b'
    }));
    assert.ok(jsonTheme);
    assert.strictEqual(jsonTheme.embeddedName, 'NovaDark');
    assert.strictEqual(jsonTheme.colors.BackgroundColour, '#111213');
    assert.strictEqual(jsonTheme.colors.Red, '#ff5555');

    const xresTheme = parseColorThemeContent([
      '*.foreground: #d8dee9',
      '*.background: #2e3440',
      '*.color1: #bf616a',
      '*.color2: #a3be8c'
    ].join('\n'));
    assert.ok(xresTheme);
    assert.strictEqual(xresTheme.colors.ForegroundColour, '#d8dee9');
    assert.strictEqual(xresTheme.colors.Red, '#bf616a');

    assert.strictEqual(parseColorThemeContent('not a theme'), null);

    const xml = `
      <VanDyke version="3.0">
        <key name="Sessions">
          <key name="Prod">
            <key name="Core">
              <key name="Router01">
                <string name="Hostname">10.0.0.1</string>
                <string name="Protocol Name">SSH2</string>
                <string name="Username">netops</string>
                <dword name="[SSH2] Port">2222</dword>
                <dword name="Is Session">1</dword>
              </key>
              <key name="Switch02">
                <string name="Hostname">10.0.0.2</string>
                <string name="Protocol Name">Telnet</string>
                <dword name="Is Session">1</dword>
              </key>
            </key>
          </key>
        </key>
      </VanDyke>
    `;
    const parsed = parseSecureCrtXmlSessions(xml);
    assert.strictEqual(parsed.length, 2);
    assert.strictEqual(parsed[0].name, 'Router01');
    assert.strictEqual(parsed[0].folder, 'Prod/Core');
    assert.strictEqual(parsed[0].type, 'ssh');
    assert.strictEqual(parsed[0].port, 2222);
    assert.strictEqual(parsed[0].username, 'netops');
    assert.strictEqual(parsed[1].name, 'Switch02');
    assert.strictEqual(parsed[1].type, 'telnet');
    assert.strictEqual(parsed[1].port, 23);
  });

  await runTest('main.js enforces vault lock on credentials:exportFile, throttling on set/remove Master Password, and sanitizes sessions:exportFile', () => {
    const exportCredBlock = extractIpcHandlerBlock(mainSrc, 'credentials:exportFile');
    assert.ok(
      exportCredBlock.includes('loadMasterMeta()') && exportCredBlock.includes('!masterKeyBuffer') && exportCredBlock.includes('locked: true'),
      'credentials:exportFile must check vault lock state and return locked: true when locked'
    );

    const setMasterBlock = extractIpcHandlerBlock(mainSrc, 'credentials:setMasterPassword');
    assert.ok(
      setMasterBlock.includes('verifyMasterPasswordThrottled('),
      'credentials:setMasterPassword must use verifyMasterPasswordThrottled()'
    );

    const removeMasterBlock = extractIpcHandlerBlock(mainSrc, 'credentials:removeMasterPassword');
    assert.ok(
      removeMasterBlock.includes('verifyMasterPasswordThrottled('),
      'credentials:removeMasterPassword must use verifyMasterPasswordThrottled()'
    );

    const exportSessionsBlock = extractIpcHandlerBlock(mainSrc, 'sessions:exportFile');
    assert.ok(
      exportSessionsBlock.includes('sanitizeSessionsForExport('),
      'sessions:exportFile must sanitize exported sessions with sanitizeSessionsForExport()'
    );
  });

  await runTest('clipboard-utils writes non-secret text directly via clipboardApi.writeText', async () => {
    const { writeClipboardSafe } = require('../src/clipboard-utils');
    let written = null;
    let spawnCalled = false;
    const clipboardApi = { writeText: (t) => { written = t; } };
    const spawnFn = () => { spawnCalled = true; };

    const res = await writeClipboardSafe({
      text: 'hello',
      isSecret: false,
      platform: 'win32',
      clipboardApi,
      spawnFn
    });

    assert.strictEqual(written, 'hello');
    assert.strictEqual(spawnCalled, false);
    assert.deepStrictEqual(res, { ok: true, protected: false });
  });

  await runTest('clipboard-utils writes Windows secrets atomically via PowerShell stdin Base64 without leaking secret in CLI args', async () => {
    const { writeClipboardSafe, WIN_SECRET_CLIPBOARD_FORMATS } = require('../src/clipboard-utils');
    const secret = 'P@ss สวัสดี 日本語!';
    let fallbackCalled = false;
    let capturedCmd = null;
    let capturedArgs = null;
    let stdinData = '';

    const clipboardApi = { writeText: () => { fallbackCalled = true; } };
    const spawnFn = (cmd, args) => {
      capturedCmd = cmd;
      capturedArgs = args;
      const child = new EventEmitter();
      child.kill = () => {};
      child.stdin = {
        write: (chunk) => { stdinData += String(chunk); },
        end: (chunk) => {
          if (chunk) stdinData += String(chunk);
          setImmediate(() => child.emit('close', 0));
        }
      };
      return child;
    };

    const res = await writeClipboardSafe({
      text: secret,
      isSecret: true,
      platform: 'win32',
      clipboardApi,
      spawnFn
    });

    assert.strictEqual(capturedCmd, 'powershell.exe');
    assert.ok(capturedArgs.includes('-NoProfile'));
    assert.ok(capturedArgs.includes('-NonInteractive'));
    assert.ok(capturedArgs.includes('-STA'));
    assert.ok(capturedArgs.includes('-Command'));

    const allArgsStr = capturedArgs.join(' ');
    assert.strictEqual(allArgsStr.includes('P@ss'), false, 'Secret must never appear in CLI args');
    assert.strictEqual(allArgsStr.includes('สวัสดี'), false, 'Secret must never appear in CLI args');

    const cmdIdx = capturedArgs.indexOf('-Command');
    const psScript = capturedArgs[cmdIdx + 1] || '';
    assert.ok(psScript.includes('UnicodeText'));
    assert.ok(psScript.includes('SetDataObject'));
    for (const fmt of WIN_SECRET_CLIPBOARD_FORMATS) {
      assert.ok(psScript.includes(fmt), `PowerShell script must set ${fmt}`);
    }

    const decoded = Buffer.from(stdinData.trim(), 'base64').toString('utf8');
    assert.strictEqual(decoded, secret);
    assert.strictEqual(fallbackCalled, false);
    assert.deepStrictEqual(res, { ok: true, protected: true });
  });

  await runTest('clipboard-utils falls back to clipboardApi.writeText if PowerShell fails', async () => {
    const { writeClipboardSafe } = require('../src/clipboard-utils');
    let fallbackWritten = null;
    const clipboardApi = { writeText: (t) => { fallbackWritten = t; } };
    const spawnFn = () => {
      const child = new EventEmitter();
      child.kill = () => {};
      child.stdin = {
        write: () => {},
        end: () => { setImmediate(() => child.emit('close', 1)); }
      };
      return child;
    };

    const res = await writeClipboardSafe({
      text: 'FallbackSecret!1',
      isSecret: true,
      platform: 'win32',
      clipboardApi,
      spawnFn
    });

    assert.strictEqual(fallbackWritten, 'FallbackSecret!1');
    assert.deepStrictEqual(res, { ok: true, protected: false, fallback: true });
  });

  await runTest('main.js BrowserWindow enables contextIsolation, disables nodeIntegration, and enables sandbox', () => {
    const wpStart = mainSrc.indexOf('webPreferences:');
    assert.ok(wpStart > 0, 'Expected webPreferences block in src/main.js');
    const wpEnd = mainSrc.indexOf('}', wpStart);
    const wpBlock = mainSrc.slice(wpStart, wpEnd + 1);
    assert.ok(/contextIsolation:\s*true/.test(wpBlock), 'webPreferences must set contextIsolation: true');
    assert.ok(/nodeIntegration:\s*false/.test(wpBlock), 'webPreferences must set nodeIntegration: false');
    assert.ok(/sandbox:\s*true/.test(wpBlock), 'webPreferences must set sandbox: true');
  });

  await runTest('smoke-check.js launches Electron directly without shell: true (no DEP0190)', () => {
    const smokeSrc = fs.readFileSync(path.join(__dirname, 'smoke-check.js'), 'utf8');
    assert.ok(smokeSrc.includes("require('electron')"), 'smoke-check.js should resolve Electron binary via require("electron")');
    assert.strictEqual(smokeSrc.includes('electron.cmd'), false, 'smoke-check.js must not invoke electron.cmd');
    assert.strictEqual(/shell:\s*(!targetExe|true)/.test(smokeSrc), false, 'smoke-check.js must not pass shell: true with args');
  });

  await runTest('sanitizeDownloadFolderName and resolveSafeChildPath block SFTP Zip-Slip traversal', () => {
    const { sanitizeDownloadFolderName, resolveSafeChildPath } = require('../src/stability-utils');
    assert.strictEqual(sanitizeDownloadFolderName('../../Startup'), 'Startup');
    assert.strictEqual(sanitizeDownloadFolderName('..'), 'folder');
    assert.strictEqual(sanitizeDownloadFolderName('foo:bar*baz'), 'foo_bar_baz');

    const root = path.resolve(path.join('C:', 'novax-dl-root'));
    const sub = resolveSafeChildPath(root, root, 'logs');
    assert.strictEqual(sub, path.join(root, 'logs'));
    const nested = resolveSafeChildPath(root, sub, 'app.log');
    assert.strictEqual(nested, path.join(root, 'logs', 'app.log'));

    const badNames = [
      '',
      '.',
      '..',
      '../evil.bat',
      '..\\..\\Startup\\pwn.exe',
      '/etc/passwd',
      'sub/file.txt',
      'sub\\file.txt',
      'C:evil.txt',
      'foo\0bar.txt'
    ];
    for (const bad of badNames) {
      assert.throws(() => resolveSafeChildPath(root, sub, bad), /Unsafe remote path segment rejected/);
    }
  });

  await runTest('src/main/sftp.js enforces resolveSafeChildPath and reads defaultTextEditor from getSettings()', () => {
    const sftpSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'sftp.js'), 'utf8');
    assert.ok(sftpSrc.includes('resolveSafeChildPath(destRoot, curLocal, item.filename)'), 'sftp:downloadFolder must validate remote entries with resolveSafeChildPath');
    const editIdx = sftpSrc.indexOf("ipcMain.handle('sftp:editExternal'");
    assert.ok(editIdx > 0, 'Expected sftp:editExternal handler');
    const editBlock = sftpSrc.slice(editIdx, editIdx + 450);
    assert.ok(editBlock.includes('getSettings()?.defaultTextEditor'), 'sftp:editExternal must read editor path from main getSettings()');
    assert.strictEqual(editBlock.includes('editorPath'), false, 'sftp:editExternal must not trust untrusted IPC editorPath');
  });

  await runTest('main.js denies default session permissions and webview attachment', () => {
    assert.ok(mainSrc.includes('setPermissionCheckHandler'), 'main.js must register setPermissionCheckHandler');
    assert.ok(mainSrc.includes('setPermissionRequestHandler'), 'main.js must register setPermissionRequestHandler');
    assert.ok(mainSrc.includes("on('will-attach-webview'"), 'main.js must block will-attach-webview');
  });

  await runTest('renderer escapes host key banner, SFTP perms, and validates custom icon data URLs', () => {
    const rendDir = path.join(__dirname, '..', 'src', 'renderer');
    const modDir = path.join(rendDir, 'modules');
    const rendFiles = [
      path.join(rendDir, 'renderer.js'),
      ...fs.readdirSync(modDir).filter((f) => f.endsWith('.js')).map((f) => path.join(modDir, f))
    ];
    const allRendSrc = rendFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    assert.ok(allRendSrc.includes('function isSafeImageDataUrl('), 'renderer must define isSafeImageDataUrl');
    assert.strictEqual(allRendSrc.includes('<b>${req.host}:${req.port}</b>'), false, 'Host key banner must escape req.host and req.port');
    assert.ok(allRendSrc.includes('escapeHtmlSafe(item.perms ||'), 'Full SFTP pane must escape item.perms');
    assert.strictEqual(allRendSrc.includes('src="${iconVal}"'), false, 'Custom icon src must be validated and escaped');
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
