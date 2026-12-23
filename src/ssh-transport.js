const net = require('net');

function connectOverHttpProxy(proxy, targetHost, targetPort) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(Number(proxy.port) || 8080, proxy.host, () => {
      let req = `CONNECT ${targetHost}:${targetPort} HTTP/1.1\r\nHost: ${targetHost}:${targetPort}\r\n`;
      if (proxy.login) {
        const token = Buffer.from(`${proxy.login}:${proxy.password || ''}`).toString('base64');
        req += `Proxy-Authorization: Basic ${token}\r\n`;
      }
      req += '\r\n';
      sock.write(req);
    });
    sock.once('data', (chunk) => {
      const line = chunk.toString('utf8').split('\r\n')[0] || '';
      if (/^HTTP\/\d\.\d\s+200/i.test(line)) resolve(sock);
      else {
        sock.destroy();
        reject(new Error(`HTTP Proxy error: ${line}`));
      }
    });
    sock.once('error', reject);
  });
}

function connectOverSocks5Proxy(proxy, targetHost, targetPort) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(Number(proxy.port) || 1080, proxy.host, () => {
      const methods = proxy.login ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00]);
      sock.write(methods);
    });
    let stage = 'greeting';
    const onData = (buf) => {
      if (stage === 'greeting') {
        if (buf[0] !== 0x05 || buf[1] === 0xff) {
          sock.destroy();
          return reject(new Error('SOCKS5 handshake rejected'));
        }
        if (buf[1] === 0x02) {
          stage = 'auth';
          const u = Buffer.from(proxy.login || '');
          const p = Buffer.from(proxy.password || '');
          sock.write(Buffer.concat([Buffer.from([0x01, u.length]), u, Buffer.from([p.length]), p]));
        } else {
          stage = 'connect';
          const h = Buffer.from(targetHost);
          const portBuf = Buffer.alloc(2);
          portBuf.writeUInt16BE(Number(targetPort) || 22);
          sock.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00, 0x03, h.length]), h, portBuf]));
        }
      } else if (stage === 'auth') {
        if (buf[1] !== 0x00) {
          sock.destroy();
          return reject(new Error('SOCKS5 authentication failed'));
        }
        stage = 'connect';
        const h = Buffer.from(targetHost);
        const portBuf = Buffer.alloc(2);
        portBuf.writeUInt16BE(Number(targetPort) || 22);
        sock.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00, 0x03, h.length]), h, portBuf]));
      } else if (stage === 'connect') {
        sock.removeListener('data', onData);
        if (buf[1] !== 0x00) {
          sock.destroy();
          return reject(new Error(`SOCKS5 connect failed (code ${buf[1]})`));
        }
        resolve(sock);
      }
    };
    sock.on('data', onData);
    sock.once('error', reject);
  });
}

function forwardThroughSshJump({
  jumpNode,
  targetHost,
  targetPort,
  jumpClients,
  sockInput = null,
  createSshClient,
  buildSshConnectOpts
}) {
  return new Promise((resolve, reject) => {
    const jc = createSshClient();
    jumpClients.push(jc);
    jc.on('ready', () => {
      jc.forwardOut('127.0.0.1', 0, targetHost, Number(targetPort) || 22, (err, stream) => {
        if (err) reject(err);
        else resolve(stream);
      });
    });
    jc.on('error', reject);
    const opts = buildSshConnectOpts(jumpNode);
    if (sockInput) opts.sock = sockInput;
    jc.connect(opts);
  });
}

function closeTransport({ jumpClients = [], proxySocket = null } = {}) {
  if (Array.isArray(jumpClients)) {
    for (let i = jumpClients.length - 1; i >= 0; i--) {
      try { jumpClients[i]?.end?.(); } catch {}
    }
    jumpClients.length = 0;
  }
  if (proxySocket) {
    try { proxySocket.destroy(); } catch {}
  }
}

async function resolveSshTransport({
  target,
  proxy = null,
  jumpHosts = [],
  createSshClient,
  buildSshConnectOpts,
  onProgress = null,
  connectHttpProxyFn = connectOverHttpProxy,
  connectSocks5ProxyFn = connectOverSocks5Proxy
}) {
  const jumpClients = [];
  let proxySocket = null;
  let transportSock = null;
  const hops = Array.isArray(jumpHosts) ? jumpHosts.filter((h) => h && h.host) : [];
  const targetHost = target?.host || '';
  const targetPort = Number(target?.port) || 22;

  try {
    // 1. Optional Proxy Layer (SSH forwarding / HTTP / SOCKS5)
    if (proxy && proxy.type && proxy.type !== 'none' && proxy.host) {
      const firstTarget = hops.length > 0 ? hops[0] : { host: targetHost, port: targetPort };
      if (typeof onProgress === 'function') {
        onProgress({
          stage: 'proxy',
          message: `[Proxy] Connecting via ${proxy.type} (${proxy.host}:${proxy.port || ''})...`
        });
      }
      if (proxy.type === 'ssh_forwarding') {
        transportSock = await forwardThroughSshJump({
          jumpNode: {
            host: proxy.host,
            port: proxy.port || 22,
            username: proxy.login || 'root',
            password: proxy.password || ''
          },
          targetHost: firstTarget.host,
          targetPort: firstTarget.port || 22,
          jumpClients,
          sockInput: null,
          createSshClient,
          buildSshConnectOpts
        });
      } else if (proxy.type === 'http') {
        transportSock = await connectHttpProxyFn(proxy, firstTarget.host, firstTarget.port || 22);
        proxySocket = transportSock;
      } else if (proxy.type === 'socks5') {
        transportSock = await connectSocks5ProxyFn(proxy, firstTarget.host, firstTarget.port || 22);
        proxySocket = transportSock;
      }
    }

    // 2. Multi-hop SSH Gateway (Jump Hosts)
    for (let i = 0; i < hops.length; i++) {
      const hop = hops[i];
      const nextTarget = i + 1 < hops.length ? hops[i + 1] : { host: targetHost, port: targetPort };
      if (typeof onProgress === 'function') {
        onProgress({
          stage: 'jump',
          index: i + 1,
          total: hops.length,
          message: `[Jump Host ${i + 1}/${hops.length}] Hopping through ${hop.username || 'root'}@${hop.host}:${hop.port || 22}...`
        });
      }
      transportSock = await forwardThroughSshJump({
        jumpNode: hop,
        targetHost: nextTarget.host,
        targetPort: nextTarget.port || 22,
        jumpClients,
        sockInput: transportSock,
        createSshClient,
        buildSshConnectOpts
      });
    }

    return { sock: transportSock, jumpClients, proxySocket };
  } catch (err) {
    closeTransport({ jumpClients, proxySocket });
    throw err;
  }
}

function computeReconnectDelayMs(attempt, opts = {}) {
  const n = Math.max(1, Math.floor(Number(attempt) || 1));
  const baseMs = Math.max(250, Number(opts.baseMs) || 2000);
  const maxMs = Math.max(baseMs, Number(opts.maxMs) || 30000);
  const jitterRatio = opts.jitterRatio !== undefined ? Math.max(0, Math.min(0.5, Number(opts.jitterRatio))) : 0.15;
  const randomFn = typeof opts.randomFn === 'function' ? opts.randomFn : Math.random;

  const raw = Math.min(maxMs, baseMs * (2 ** (n - 1)));
  if (jitterRatio === 0) return Math.round(raw);
  const factor = 1 + ((randomFn() * 2 - 1) * jitterRatio);
  return Math.max(250, Math.round(raw * factor));
}

function isFatalTunnelError(message) {
  const msg = String(message || '').trim();
  if (!msg) return false;
  return (
    /all configured authentication methods failed/i.test(msg)
    || /authentication failed|permission denied|bad password|passphrase/i.test(msg)
    || /eaddrinuse|address already in use|eacces/i.test(msg)
    || /invalid (local|remote) port|unsupported tunnel mode|missing tunnel id/i.test(msg)
    || /host key verification failed|host key rejected/i.test(msg)
    || /vault is locked|master password/i.test(msg)
  );
}

module.exports = {
  connectOverHttpProxy,
  connectOverSocks5Proxy,
  forwardThroughSshJump,
  closeTransport,
  resolveSshTransport,
  computeReconnectDelayMs,
  isFatalTunnelError
};
