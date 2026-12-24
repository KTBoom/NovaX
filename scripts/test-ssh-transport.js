const assert = require('assert');
const net = require('net');
const { EventEmitter } = require('events');

const Transport = require('../src/ssh-transport');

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

function createFakeSshClient({ failOnConnect = false, failForward = false, log = [] } = {}) {
  return () => {
    const client = new EventEmitter();
    client.ended = false;
    client.connect = (opts) => {
      log.push({ action: 'connect', host: opts.host, port: opts.port, hasSock: Boolean(opts.sock) });
      setImmediate(() => {
        if (failOnConnect) {
          client.emit('error', new Error(`connect failed: ${opts.host}`));
        } else {
          client.emit('ready');
        }
      });
    };
    client.forwardOut = (_srcIp, _srcPort, dstHost, dstPort, cb) => {
      log.push({ action: 'forwardOut', dstHost, dstPort });
      if (failForward) return cb(new Error(`forwardOut failed: ${dstHost}:${dstPort}`));
      cb(null, { fakeStreamTo: `${dstHost}:${dstPort}` });
    };
    client.end = () => {
      client.ended = true;
      log.push({ action: 'end' });
    };
    return client;
  };
}

(async () => {
  console.log('Running NovaX SSH Transport & Tunnel Reconnect tests...');

  await runTest('computeReconnectDelayMs follows capped exponential backoff and respects jitter bounds', () => {
    assert.strictEqual(Transport.computeReconnectDelayMs(1, { jitterRatio: 0 }), 2000);
    assert.strictEqual(Transport.computeReconnectDelayMs(2, { jitterRatio: 0 }), 4000);
    assert.strictEqual(Transport.computeReconnectDelayMs(3, { jitterRatio: 0 }), 8000);
    assert.strictEqual(Transport.computeReconnectDelayMs(4, { jitterRatio: 0 }), 16000);
    assert.strictEqual(Transport.computeReconnectDelayMs(5, { jitterRatio: 0 }), 30000);
    assert.strictEqual(Transport.computeReconnectDelayMs(10, { jitterRatio: 0 }), 30000);

    const low = Transport.computeReconnectDelayMs(2, { jitterRatio: 0.15, randomFn: () => 0 });
    const high = Transport.computeReconnectDelayMs(2, { jitterRatio: 0.15, randomFn: () => 1 });
    assert.strictEqual(low, 3400);
    assert.strictEqual(high, 4600);
  });

  await runTest('isFatalTunnelError distinguishes non-retryable errors from transient network drops', () => {
    assert.strictEqual(Transport.isFatalTunnelError('All configured authentication methods failed'), true);
    assert.strictEqual(Transport.isFatalTunnelError('Local port 5432: listen EADDRINUSE: address already in use'), true);
    assert.strictEqual(Transport.isFatalTunnelError('Host key verification failed'), true);
    assert.strictEqual(Transport.isFatalTunnelError('Master Password vault is locked'), true);
    assert.strictEqual(Transport.isFatalTunnelError('Invalid local port.'), true);

    assert.strictEqual(Transport.isFatalTunnelError('read ECONNRESET'), false);
    assert.strictEqual(Transport.isFatalTunnelError('connect ETIMEDOUT 10.0.0.1:22'), false);
    assert.strictEqual(Transport.isFatalTunnelError('Keepalive timeout'), false);
    assert.strictEqual(Transport.isFatalTunnelError('Socket closed unexpectedly'), false);
  });

  await runTest('resolveSshTransport chains HTTP proxy + 2 jump hosts in order and closes cleanly', async () => {
    const log = [];
    const progressMsgs = [];
    let proxyDestroyed = false;
    const fakeProxySock = { destroy: () => { proxyDestroyed = true; } };

    const result = await Transport.resolveSshTransport({
      target: { host: '10.0.2.50', port: 22 },
      proxy: { type: 'http', host: 'proxy.corp', port: 8080 },
      jumpHosts: [
        { host: 'bastion1', port: 22, username: 'ops' },
        { host: 'bastion2', port: 2222, username: 'net' }
      ],
      createSshClient: createFakeSshClient({ log }),
      buildSshConnectOpts: (node) => ({ host: node.host, port: node.port || 22 }),
      connectHttpProxyFn: async (proxy, h, p) => {
        log.push({ action: 'httpProxy', proxyHost: proxy.host, firstTarget: `${h}:${p}` });
        return fakeProxySock;
      },
      onProgress: (ev) => progressMsgs.push(ev.message)
    });

    assert.strictEqual(result.jumpClients.length, 2);
    assert.strictEqual(result.proxySocket, fakeProxySock);
    assert.deepStrictEqual(result.sock, { fakeStreamTo: '10.0.2.50:22' });
    assert.strictEqual(progressMsgs.length, 3);
    assert.strictEqual(log[0].action, 'httpProxy');
    assert.strictEqual(log[0].firstTarget, 'bastion1:22');
    assert.strictEqual(log[1].host, 'bastion1');
    assert.strictEqual(log[1].hasSock, true);
    assert.strictEqual(log[2].dstHost, 'bastion2');
    assert.strictEqual(log[3].host, 'bastion2');
    assert.strictEqual(log[4].dstHost, '10.0.2.50');

    Transport.closeTransport(result);
    assert.strictEqual(result.jumpClients.length, 0);
    assert.strictEqual(proxyDestroyed, true);
  });

  await runTest('resolveSshTransport cleans up proxy and earlier jump hops when hop 2 fails', async () => {
    const log = [];
    let proxyDestroyed = false;
    let clientCount = 0;
    const fakeProxySock = { destroy: () => { proxyDestroyed = true; } };

    const factory = () => {
      clientCount++;
      return createFakeSshClient({ failOnConnect: clientCount === 2, log })();
    };

    await assert.rejects(
      () => Transport.resolveSshTransport({
        target: { host: '10.0.2.50', port: 22 },
        proxy: { type: 'socks5', host: '127.0.0.1', port: 1080 },
        jumpHosts: [
          { host: 'bastion1', port: 22 },
          { host: 'bastion2', port: 22 }
        ],
        createSshClient: factory,
        buildSshConnectOpts: (node) => ({ host: node.host, port: node.port || 22 }),
        connectSocks5ProxyFn: async () => fakeProxySock
      }),
      /connect failed: bastion2/
    );

    assert.strictEqual(proxyDestroyed, true, 'Proxy socket must be destroyed on mid-chain failure');
    assert.ok(log.some((e) => e.action === 'end'), 'First jump client must be ended on mid-chain failure');
  });

  function withTcpServer(onConnection) {
    return new Promise((resolve, reject) => {
      const conns = new Set();
      const server = net.createServer((c) => {
        conns.add(c);
        c.once('close', () => conns.delete(c));
        onConnection(c);
      });
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        resolve({
          port,
          close: () => new Promise((r) => {
            for (const c of conns) { try { c.destroy(); } catch {} }
            server.close(() => r());
          })
        });
      });
    });
  }

  function readOnceWithTimeout(sock, timeoutMs = 1500) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out reading leftover bytes')), timeoutMs);
      sock.once('data', (buf) => {
        clearTimeout(timer);
        resolve(buf.toString('utf8'));
      });
      sock.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  await runTest('connectOverHttpProxy buffers split HTTP headers and unshifts coalesced SSH banner bytes', async () => {
    const srv = await withTcpServer((c) => {
      c.once('data', () => {
        c.write('HTTP/1.1 200 ');
        setTimeout(() => {
          c.write('Connection Established\r\nProxy-Agent: test\r\n\r\nSSH-2.0-OpenSSH_9.0\r\n');
        }, 25);
      });
    });
    try {
      const sock = await Transport.connectOverHttpProxy(
        { host: '127.0.0.1', port: srv.port },
        'target.internal',
        22,
        { timeoutMs: 2000 }
      );
      const banner = await readOnceWithTimeout(sock);
      sock.destroy();
      assert.strictEqual(banner, 'SSH-2.0-OpenSSH_9.0\r\n');
    } finally {
      await srv.close();
    }
  });

  await runTest('connectOverHttpProxy rejects on premature close and timeout', async () => {
    const closingSrv = await withTcpServer((c) => c.destroy());
    try {
      await assert.rejects(
        () => Transport.connectOverHttpProxy({ host: '127.0.0.1', port: closingSrv.port }, 'target.internal', 22, { timeoutMs: 1000 }),
        /closed|ended|ECONNRESET/i
      );
    } finally {
      await closingSrv.close();
    }

    const hangingSrv = await withTcpServer(() => {});
    try {
      await assert.rejects(
        () => Transport.connectOverHttpProxy({ host: '127.0.0.1', port: hangingSrv.port }, 'target.internal', 22, { timeoutMs: 150 }),
        /timed out/i
      );
    } finally {
      await hangingSrv.close();
    }
  });

  await runTest('connectOverSocks5Proxy buffers split handshake/auth/connect packets and unshifts coalesced SSH banner bytes', async () => {
    const srv = await withTcpServer((c) => {
      let step = 0;
      c.on('data', () => {
        step += 1;
        if (step === 1) {
          c.write(Buffer.from([0x05]));
          setTimeout(() => c.write(Buffer.from([0x02])), 15);
        } else if (step === 2) {
          c.write(Buffer.from([0x01]));
          setTimeout(() => c.write(Buffer.from([0x00])), 15);
        } else if (step === 3) {
          c.write(Buffer.from([0x05, 0x00, 0x00, 0x01]));
          setTimeout(() => {
            c.write(Buffer.concat([
              Buffer.from([127, 0, 0, 1, 0, 22]),
              Buffer.from('SSH-2.0-SocksTest\r\n', 'utf8')
            ]));
          }, 15);
        }
      });
    });
    try {
      const sock = await Transport.connectOverSocks5Proxy(
        { host: '127.0.0.1', port: srv.port, login: 'ops', password: 'pw' },
        '10.0.0.5',
        22,
        { timeoutMs: 2000 }
      );
      const banner = await readOnceWithTimeout(sock);
      sock.destroy();
      assert.strictEqual(banner, 'SSH-2.0-SocksTest\r\n');
    } finally {
      await srv.close();
    }
  });

  await runTest('connectOverSocks5Proxy rejects on premature close and timeout', async () => {
    const closingSrv = await withTcpServer((c) => c.destroy());
    try {
      await assert.rejects(
        () => Transport.connectOverSocks5Proxy({ host: '127.0.0.1', port: closingSrv.port }, '10.0.0.5', 22, { timeoutMs: 1000 }),
        /closed|ended|ECONNRESET/i
      );
    } finally {
      await closingSrv.close();
    }

    const hangingSrv = await withTcpServer(() => {});
    try {
      await assert.rejects(
        () => Transport.connectOverSocks5Proxy({ host: '127.0.0.1', port: hangingSrv.port }, '10.0.0.5', 22, { timeoutMs: 150 }),
        /timed out/i
      );
    } finally {
      await hangingSrv.close();
    }
  });

  await runTest('forwardThroughSshJump rejects if jump client closes before ready', async () => {
    const jumpClients = [];
    const closingClientFactory = () => {
      const client = new EventEmitter();
      client.connect = () => setImmediate(() => client.emit('close'));
      client.end = () => {};
      return client;
    };
    await assert.rejects(
      () => Transport.forwardThroughSshJump({
        jumpNode: { host: 'bastion1', port: 22 },
        targetHost: '10.0.0.9',
        targetPort: 22,
        jumpClients,
        createSshClient: closingClientFactory,
        buildSshConnectOpts: (node) => ({ host: node.host, port: node.port })
      }),
      /closed before ready/i
    );
  });

  await runTest('connectOverHttpProxy rejects CRLF/whitespace targetHost and invalid targetPort before connecting', async () => {
    await assert.rejects(
      () => Transport.connectOverHttpProxy({ host: '127.0.0.1', port: 1 }, 'target.internal\r\nX-Injected: 1', 22),
      /Invalid HTTP proxy target host/
    );
    await assert.rejects(
      () => Transport.connectOverHttpProxy({ host: '127.0.0.1', port: 1 }, 'bad host', 22),
      /Invalid HTTP proxy target host/
    );
    await assert.rejects(
      () => Transport.connectOverHttpProxy({ host: '127.0.0.1', port: 1 }, 'target.internal', 0),
      /Invalid HTTP proxy target port/
    );
    await assert.rejects(
      () => Transport.connectOverHttpProxy({ host: '127.0.0.1', port: 1 }, 'target.internal', 70000),
      /Invalid HTTP proxy target port/
    );
    await assert.rejects(
      () => Transport.connectOverHttpProxy({ host: '127.0.0.1', port: 1 }, 'target.internal', Number.NaN),
      /Invalid HTTP proxy target port/
    );
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
