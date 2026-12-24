const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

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
  console.log('Running NovaX Stability & Performance Utils tests...');

  await runTest('createTabLogWriter preserves ordering across 200 rapid writes without per-chunk mkdirSync and closes cleanly', async () => {
    const { createTabLogWriter } = require('../src/stability-utils');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novax-log-test-'));
    const logPath = path.join(tmpDir, 'nested', 'session.log');
    let mkdirCalls = 0;
    const wrappedFs = {
      ...fs,
      mkdirSync: (...args) => {
        mkdirCalls += 1;
        return fs.mkdirSync(...args);
      }
    };
    try {
      const writer = createTabLogWriter(logPath, { fsMod: wrappedFs });
      const expected = [];
      for (let i = 0; i < 200; i++) {
        const line = `line-${i}\n`;
        expected.push(line);
        writer.write(line);
      }
      await writer.close();
      await writer.close(); // idempotent
      assert.strictEqual(writer.getPath(), logPath);
      assert.ok(mkdirCalls <= 1, `Expected at most 1 mkdirSync call, got ${mkdirCalls}`);
      assert.strictEqual(fs.readFileSync(logPath, 'utf8'), expected.join(''));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await runTest('buildExternalEditTempPath avoids basename collisions and cleanupExternalEditFiles removes temp files and dir', () => {
    const { buildExternalEditTempPath, cleanupExternalEditFiles } = require('../src/stability-utils');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'novax-edit-test-'));
    try {
      const p1 = buildExternalEditTempPath(root, 'tab-1', '/app1/.env');
      const p2 = buildExternalEditTempPath(root, 'tab-1', '/app2/.env');
      assert.notStrictEqual(p1, p2, 'Different remote paths with same basename must not collide');
      assert.ok(p1.endsWith('.env') && p2.endsWith('.env'));
      assert.strictEqual(path.dirname(p1), path.join(root, 'tab-1'));
      assert.strictEqual(path.dirname(p2), path.join(root, 'tab-1'));

      fs.mkdirSync(path.dirname(p1), { recursive: true });
      fs.writeFileSync(p1, 'SECRET_1=1', 'utf8');
      fs.writeFileSync(p2, 'SECRET_2=2', 'utf8');
      cleanupExternalEditFiles([p1, p2], path.dirname(p1));
      assert.strictEqual(fs.existsSync(p1), false);
      assert.strictEqual(fs.existsSync(p2), false);
      assert.strictEqual(fs.existsSync(path.dirname(p1)), false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  await runTest('readLocalFileWithLimit and readSftpFileWithLimit reject files exceeding maxBytes and read smaller UTF-8 files', async () => {
    const { readLocalFileWithLimit, readSftpFileWithLimit } = require('../src/stability-utils');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novax-read-test-'));
    try {
      const smallPath = path.join(tmpDir, 'small.txt');
      const bigPath = path.join(tmpDir, 'big.txt');
      fs.writeFileSync(smallPath, 'hello ไทย', 'utf8');
      fs.writeFileSync(bigPath, 'x'.repeat(200), 'utf8');

      assert.strictEqual(readLocalFileWithLimit(smallPath, 100), 'hello ไทย');
      assert.throws(() => readLocalFileWithLimit(bigPath, 100), /too large|exceeds/i);

      // SFTP stat pre-check rejection
      let streamOpened = false;
      const bigStatSftp = {
        stat: (_p, cb) => cb(null, { size: 500 }),
        createReadStream: () => {
          streamOpened = true;
          return new EventEmitter();
        }
      };
      await assert.rejects(() => readSftpFileWithLimit(bigStatSftp, '/big.log', 100), /too large|exceeds/i);
      assert.strictEqual(streamOpened, false, 'Should reject before opening read stream when stat reports oversize');

      // SFTP stream cap when stat fails
      let destroyed = false;
      const growingSftp = {
        stat: (_p, cb) => cb(new Error('stat unsupported')),
        createReadStream: () => {
          const st = new EventEmitter();
          st.destroy = () => { destroyed = true; };
          setImmediate(() => {
            st.emit('data', Buffer.alloc(60, 'a'));
            st.emit('data', Buffer.alloc(60, 'b'));
          });
          return st;
        }
      };
      await assert.rejects(() => readSftpFileWithLimit(growingSftp, '/grow.log', 100), /too large|exceeds/i);
      assert.strictEqual(destroyed, true, 'Oversized stream must be destroyed');

      // SFTP valid UTF-8 read
      const okSftp = {
        stat: (_p, cb) => cb(null, { size: 12 }),
        createReadStream: () => {
          const st = new EventEmitter();
          st.destroy = () => {};
          setImmediate(() => {
            st.emit('data', Buffer.from('ok ', 'utf8'));
            st.emit('data', Buffer.from('ไทย', 'utf8'));
            st.emit('end');
          });
          return st;
        }
      };
      assert.strictEqual(await readSftpFileWithLimit(okSftp, '/ok.txt', 100), 'ok ไทย');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await runTest('deleteSftpPathRecursive deletes nested non-empty remote directories and refuses root/dot paths', async () => {
    const { deleteSftpPathRecursive } = require('../src/stability-utils');
    const ops = [];
    const tree = {
      '/work': [
        { filename: '.', longname: 'drwxr-xr-x 2 u g 0 Jan 1 . ' },
        { filename: '..', longname: 'drwxr-xr-x 2 u g 0 Jan 1 ..' },
        { filename: 'sub', longname: 'drwxr-xr-x 2 u g 0 Jan 1 sub' },
        { filename: 'link', longname: 'lrwxrwxrwx 1 u g 0 Jan 1 link -> /etc' },
        { filename: 'b.txt', longname: '-rw-r--r-- 1 u g 10 Jan 1 b.txt' }
      ],
      '/work/sub': [
        { filename: 'a.txt', longname: '-rw-r--r-- 1 u g 5 Jan 1 a.txt' }
      ]
    };
    const mockSftp = {
      readdir: (dir, cb) => cb(null, tree[dir] || []),
      unlink: (p, cb) => { ops.push(['unlink', p]); cb(null); },
      rmdir: (p, cb) => { ops.push(['rmdir', p]); cb(null); }
    };

    await deleteSftpPathRecursive(mockSftp, '/work', true);
    assert.deepStrictEqual(ops, [
      ['unlink', '/work/sub/a.txt'],
      ['rmdir', '/work/sub'],
      ['unlink', '/work/link'],
      ['unlink', '/work/b.txt'],
      ['rmdir', '/work']
    ]);

    for (const bad of ['', '/', '.', '..', '/work/..', '/work/.']) {
      await assert.rejects(() => deleteSftpPathRecursive(mockSftp, bad, true), /refusing|invalid/i);
    }
  });

  await runTest('createTelnetParser buffers split IAC negotiations and subnegotiations across TCP chunks', () => {
    const { createTelnetParser } = require('../src/stability-utils');
    const replies = [];
    let nawsEnabled = false;
    const parser = createTelnetParser({
      onWrite: (buf) => replies.push(Buffer.from(buf)),
      onNawsEnabled: () => { nawsEnabled = true; },
      getColsRows: () => ({ cols: 120, rows: 40 })
    });

    // Split IAC DO NAWS across two chunks
    const out1 = parser.push(Buffer.from([0x48, 0x69, 255]));
    assert.strictEqual(out1.toString('utf8'), 'Hi');
    assert.strictEqual(nawsEnabled, false);

    const out2 = parser.push(Buffer.from([253, 31, 0x21]));
    assert.strictEqual(out2.toString('utf8'), '!');
    assert.strictEqual(nawsEnabled, true);
    assert.ok(replies.some((b) => b.equals(Buffer.from([255, 251, 31]))), 'Expected WILL NAWS');
    assert.ok(replies.some((b) => b.equals(Buffer.from([255, 250, 31, 0, 120, 0, 40, 255, 240]))), 'Expected NAWS subnegotiation');

    // Split IAC SB TTYPE SEND IAC SE across 3 chunks
    replies.length = 0;
    assert.strictEqual(parser.push(Buffer.from([255, 250, 24])).length, 0);
    assert.strictEqual(parser.push(Buffer.from([1, 255])).length, 0);
    assert.strictEqual(parser.push(Buffer.from([240])).length, 0);
    assert.strictEqual(replies.length, 1);
    assert.ok(replies[0].includes(Buffer.from('xterm-256color', 'ascii')));

    // Escaped IAC IAC -> literal 255
    const escOut = parser.push(Buffer.from([65, 255, 255, 66]));
    assert.deepStrictEqual([...escOut], [65, 255, 66]);
  });

  await runTest('createHostKeyPromptRegistry auto-expires abandoned prompts without leaking and resolves once', async () => {
    const { createHostKeyPromptRegistry } = require('../src/stability-utils');
    const reg = createHostKeyPromptRegistry({ timeoutMs: 60 });

    let timedOut = false;
    reg.add('hk-timeout', () => { throw new Error('should not resolve'); }, () => { timedOut = true; });
    assert.strictEqual(reg.size(), 1);
    await new Promise((r) => setTimeout(r, 110));
    assert.strictEqual(timedOut, true);
    assert.strictEqual(reg.size(), 0);

    let decisions = [];
    reg.add('hk-ok', (d) => decisions.push(d), () => { throw new Error('should not timeout'); });
    assert.strictEqual(reg.resolve('hk-ok', 'accept-once'), true);
    assert.strictEqual(reg.resolve('hk-ok', 'accept-once'), false);
    assert.deepStrictEqual(decisions, ['accept-once']);
    assert.strictEqual(reg.size(), 0);
  });

  await runTest('main.js and src/main/sftp.js integrate stability fixes (reconnect guards, Telnet exitCode, logWriter & temp cleanup, recursive SFTP delete & read limit)', () => {
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
    const sftpSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'sftp.js'), 'utf8');
    assert.strictEqual(
      mainSrc.includes("sendToRenderer('term:exit', { tabId, code: 0 })"),
      false,
      'Telnet must emit exitCode: 0 instead of code: 0'
    );
    assert.ok(mainSrc.includes('terminals.get(tabId) === entry') || mainSrc.includes('terminals.get(tabId) !== entry'), 'Expected reconnect identity guard in main.js');
    assert.ok(mainSrc.includes('cleanupExternalEditFiles('), 'closeTerminal must call cleanupExternalEditFiles');
    assert.ok(mainSrc.includes('entry.logWriter'), 'main.js must use entry.logWriter');
    assert.ok(sftpSrc.includes('deleteSftpPathRecursive('), 'sftp:delete must use deleteSftpPathRecursive');
    assert.ok(sftpSrc.includes('readSftpFileWithLimit('), 'sftp:readFile must use readSftpFileWithLimit');
    assert.ok(sftpSrc.includes('readLocalFileWithLimit('), 'sftp:readFile must use readLocalFileWithLimit');
    assert.ok(sftpSrc.includes('buildExternalEditTempPath('), 'sftp:editExternal must use buildExternalEditTempPath');
    assert.ok(mainSrc.includes('createTelnetParser('), 'openTelnetTerminal must use createTelnetParser');
    assert.ok(mainSrc.includes('createHostKeyPromptRegistry('), 'main.js must use createHostKeyPromptRegistry');
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
