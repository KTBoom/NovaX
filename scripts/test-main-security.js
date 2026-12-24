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
  assert.ok(start >= 0, `Could not find ${marker} in src/main.js`);
  const nextHandle = src.indexOf('\n  ipcMain.', start + marker.length);
  return nextHandle > start ? src.slice(start, nextHandle) : src.slice(start, start + 3000);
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

  await runTest('main.js sshKeys:deploy uses resolveSshTransport and does not reference undefined proxy/jump helpers', () => {
    for (const sym of ['forwardThroughSshJump', 'connectOverHttpProxy', 'connectOverSocks5Proxy']) {
      assert.strictEqual(
        new RegExp(`\\b${sym}\\b`).test(mainSrc),
        false,
        `src/main.js must not reference unimported symbol ${sym}`
      );
    }
    const deployBlock = extractIpcHandlerBlock(mainSrc, 'sshKeys:deploy');
    assert.ok(
      deployBlock.includes('resolveSshTransport('),
      'sshKeys:deploy must use resolveSshTransport()'
    );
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

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
