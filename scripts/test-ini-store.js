const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const IniStore = require('../src/ini-store');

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

(async () => {
  console.log('Running NovaX INI Store tests...');

  await runTest('parseNovaXIni & serializeNovaXIni round-trip across all 13 sections', () => {
    const store = IniStore.createEmptyPortableStore();
    store.settings = { fontSize: 14, terminalWebgl: true, masterAutoLockMinutes: 15 };
    store.sessions = [{ id: 's1', name: 'Web01', type: 'ssh', host: '10.0.0.1', browserType: 'sftp' }];
    store.folders = ['Prod', 'Prod/Web'];
    store.folderIcons = { Prod: 'server' };
    store.customIcons = [{ id: 'ci1', name: 'a.png', dataUrl: 'data:image/png;base64,AA==' }];
    store.sessionPresets = { ssh: { port: 22, browserType: 'none' } };
    store.lastSessions = [{ type: 'ssh', name: 'Web01', browserType: 'sftp' }];
    store.masterKey = { enabled: false };
    store.credentials = { encrypted: true, mode: 'portable', iv: 'aa', tag: 'bb', data: 'cc' };
    store.knownHosts = { '10.0.0.1:22': { host: '10.0.0.1', port: 22, fingerprint: 'SHA256:abc' } };
    store.tunnels = [{ id: 't1', name: 'DB', mode: 'L', localPort: 5432 }];
    store.snippets = [{ id: 'sn1', name: 'Top', command: 'top' }];
    store.highlightRules = { activeSetId: 'builtin-linux-logs', ruleSets: [] };

    const serialized = IniStore.serializeNovaXIni(store);
    const parsed = IniStore.parseNovaXIni(serialized);

    assert.deepStrictEqual(parsed.settings, store.settings);
    assert.deepStrictEqual(parsed.sessions, store.sessions);
    assert.deepStrictEqual(parsed.folders, store.folders);
    assert.deepStrictEqual(parsed.folderIcons, store.folderIcons);
    assert.deepStrictEqual(parsed.customIcons, store.customIcons);
    assert.deepStrictEqual(parsed.sessionPresets, store.sessionPresets);
    assert.deepStrictEqual(parsed.lastSessions, store.lastSessions);
    assert.deepStrictEqual(parsed.masterKey, store.masterKey);
    assert.deepStrictEqual(parsed.credentials, store.credentials);
    assert.deepStrictEqual(parsed.knownHosts, store.knownHosts);
    assert.deepStrictEqual(parsed.tunnels, store.tunnels);
    assert.deepStrictEqual(parsed.snippets, store.snippets);
    assert.deepStrictEqual(parsed.highlightRules, store.highlightRules);
  });

  await runTest('Legacy browserType "scp" normalizes to "sftp" while "none" and "sftp" stay intact', () => {
    assert.strictEqual(IniStore.normalizeBrowserType('scp'), 'sftp');
    assert.strictEqual(IniStore.normalizeBrowserType('sftp'), 'sftp');
    assert.strictEqual(IniStore.normalizeBrowserType('none'), 'none');
    assert.strictEqual(IniStore.normalizeBrowserType('', 'none'), 'none');

    const store = IniStore.createEmptyPortableStore();
    store.sessions = [
      { id: 's1', name: 'OldScp', type: 'ssh', browserType: 'scp' },
      { id: 's2', name: 'SftpOk', type: 'ssh', browserType: 'sftp' },
      { id: 's3', name: 'OffOk', type: 'ssh', browserType: 'none' }
    ];
    store.lastSessions = [{ name: 'OldScp', browserType: 'scp' }];
    store.sessionPresets = { ssh: { browserType: 'scp' }, telnet: { browserType: 'none' } };

    const parsed = IniStore.parseNovaXIni(IniStore.serializeNovaXIni(store));
    assert.strictEqual(parsed.sessions[0].browserType, 'sftp');
    assert.strictEqual(parsed.sessions[1].browserType, 'sftp');
    assert.strictEqual(parsed.sessions[2].browserType, 'none');
    assert.strictEqual(parsed.lastSessions[0].browserType, 'sftp');
    assert.strictEqual(parsed.sessionPresets.ssh.browserType, 'sftp');
    assert.strictEqual(parsed.sessionPresets.telnet.browserType, 'none');
  });

  await runTest('Multiple rapid scheduleWrite() calls coalesce into a single disk write', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novax-ini-test-'));
    try {
      const iniPath = path.join(tmpDir, 'NovaX.ini');
      let writeCount = 0;
      const mgr = IniStore.createIniStoreManager({
        getPreferredPath: () => iniPath,
        getFallbackPath: () => path.join(tmpDir, 'fallback', 'NovaX.ini'),
        debounceMs: 80,
        onDiskWrite: () => { writeCount++; },
        onFirstLoad: (st, existed) => {
          if (!existed) {
            st.settings = { fontSize: 14 };
            return true;
          }
          return false;
        }
      });

      const store = mgr.getStore();
      assert.strictEqual(writeCount, 1, 'Initial seed writes once');

      for (let i = 1; i <= 10; i++) {
        store.settings = { fontSize: 10 + i };
        mgr.scheduleWrite();
      }
      assert.strictEqual(mgr.hasPendingWrite(), true);
      assert.strictEqual(writeCount, 1, 'Should not write synchronously during debounce window');

      await new Promise((r) => setTimeout(r, 160));
      assert.strictEqual(mgr.hasPendingWrite(), false);
      assert.strictEqual(writeCount, 2, '10 rapid mutations must coalesce into 1 debounced write');

      const reloaded = IniStore.parseNovaXIni(fs.readFileSync(iniPath, 'utf8'));
      assert.strictEqual(reloaded.settings.fontSize, 20);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await runTest('flushSync() cancels pending debounced write and persists immediately without double-writing', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novax-ini-test-'));
    try {
      const iniPath = path.join(tmpDir, 'NovaX.ini');
      let writeCount = 0;
      const mgr = IniStore.createIniStoreManager({
        getPreferredPath: () => iniPath,
        getFallbackPath: () => path.join(tmpDir, 'fallback', 'NovaX.ini'),
        debounceMs: 120,
        onDiskWrite: () => { writeCount++; },
        onFirstLoad: (st, existed) => {
          if (!existed) {
            st.settings = { scrollback: 5000 };
            return true;
          }
          return false;
        }
      });

      const store = mgr.getStore();
      store.settings = { scrollback: 12345 };
      mgr.scheduleWrite();
      assert.strictEqual(mgr.hasPendingWrite(), true);

      mgr.flushSync(false);
      assert.strictEqual(mgr.hasPendingWrite(), false);
      assert.strictEqual(writeCount, 2);

      const reloaded = IniStore.parseNovaXIni(fs.readFileSync(iniPath, 'utf8'));
      assert.strictEqual(reloaded.settings.scrollback, 12345);

      await new Promise((r) => setTimeout(r, 200));
      assert.strictEqual(writeCount, 2, 'Cancelled timer must not double-write');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await runTest('Fallback path is used when preferred path cannot be written', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novax-ini-test-'));
    try {
      // Create a regular file where preferred parent dir would be, forcing mkdir/write to fail
      const blockingFile = path.join(tmpDir, 'not-a-dir');
      fs.writeFileSync(blockingFile, 'blocker', 'utf8');
      const badPreferred = path.join(blockingFile, 'NovaX.ini');
      const fallbackPath = path.join(tmpDir, 'fallback', 'NovaX.ini');

      const mgr = IniStore.createIniStoreManager({
        getPreferredPath: () => badPreferred,
        getFallbackPath: () => fallbackPath,
        debounceMs: 50,
        onFirstLoad: (st, existed) => {
          if (!existed) {
            st.settings = { ok: true };
            return true;
          }
          return false;
        }
      });

      mgr.getStore();
      assert.strictEqual(mgr.getActiveIniPath(), fallbackPath);
      assert.strictEqual(fs.existsSync(fallbackPath), true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
