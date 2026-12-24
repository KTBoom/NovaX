const net = require('net');

function connectOverHttpProxy(proxy, targetHost, targetPort, opts = {}) {
  const timeoutMs = Math.max(50, Number(opts.timeoutMs) || 15000);
  const maxHeaderBytes = 16384;
  const host = String(targetHost || '').trim();
  const port = Number(targetPort);
  if (!host || /[\r\n\s\x00-\x1f]/.test(host)) {
    return Promise.reject(new Error('Invalid HTTP proxy target host'));
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return Promise.reject(new Error('Invalid HTTP proxy target port'));
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let buf = Buffer.alloc(0);

    const sock = net.connect(Number(proxy.port) || 8080, proxy.host, () => {
      let req = `CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n`;
      if (proxy.login) {
        const token = Buffer.from(`${proxy.login}:${proxy.password || ''}`).toString('base64');
        req += `Proxy-Authorization: Basic ${token}\r\n`;
      }
      req += '\r\n';
      sock.write(req);
    });

    const cleanupListeners = () => {
      sock.removeListener('readable', onReadable);
      sock.removeListener('error', onError);
      sock.removeListener('close', onClose);
      sock.removeListener('end', onEnd);
      sock.removeListener('timeout', onTimeout);
      sock.setTimeout(0);
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanupListeners();
      try { sock.destroy(); } catch {}
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    const onError = (err) => fail(err);
    const onClose = () => fail(new Error('HTTP Proxy connection closed before handshake completed'));
    const onEnd = () => fail(new Error('HTTP Proxy connection ended before handshake completed'));
    const onTimeout = () => fail(new Error(`HTTP Proxy handshake timed out (${timeoutMs}ms)`));

    const processChunk = (chunk) => {
      if (settled) return;
      buf = Buffer.concat([buf, chunk]);
      const headerEnd = buf.indexOf('\r\n\r\n');
      if (headerEnd < 0) {
        if (buf.length > maxHeaderBytes) {
          fail(new Error('HTTP Proxy response header too large'));
        }
        return;
      }

      const headerStr = buf.subarray(0, headerEnd).toString('utf8');
      const line = headerStr.split('\r\n')[0] || '';
      const leftover = buf.subarray(headerEnd + 4);

      if (!/^HTTP\/\d\.\d\s+200/i.test(line)) {
        return fail(new Error(`HTTP Proxy error: ${line}`));
      }

      settled = true;
      cleanupListeners();
      if (leftover.length > 0) {
        sock.unshift(leftover);
      }
      resolve(sock);
    };

    const onReadable = () => {
      while (!settled) {
        const chunk = sock.read();
        if (chunk === null) break;
        processChunk(chunk);
      }
    };

    sock.setTimeout(timeoutMs);
    sock.on('readable', onReadable);
    sock.on('error', onError);
    sock.on('close', onClose);
    sock.on('end', onEnd);
    sock.on('timeout', onTimeout);
  });
}

function connectOverSocks5Proxy(proxy, targetHost, targetPort, opts = {}) {
  const timeoutMs = Math.max(50, Number(opts.timeoutMs) || 15000);

  return new Promise((resolve, reject) => {
    let settled = false;
    let stage = 'greeting';
    let buf = Buffer.alloc(0);

    const sock = net.connect(Number(proxy.port) || 1080, proxy.host, () => {
      const methods = proxy.login ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00]);
      sock.write(methods);
    });

    const cleanupListeners = () => {
      sock.removeListener('readable', onReadable);
      sock.removeListener('error', onError);
      sock.removeListener('close', onClose);
      sock.removeListener('end', onEnd);
      sock.removeListener('timeout', onTimeout);
      sock.setTimeout(0);
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanupListeners();
      try { sock.destroy(); } catch {}
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    const sendConnectRequest = () => {
      const h = Buffer.from(targetHost);
      const portBuf = Buffer.alloc(2);
      portBuf.writeUInt16BE(Number(targetPort) || 22);
      sock.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00, 0x03, h.length]), h, portBuf]));
    };

    const onError = (err) => fail(err);
    const onClose = () => fail(new Error('SOCKS5 connection closed before handshake completed'));
    const onEnd = () => fail(new Error('SOCKS5 connection ended before handshake completed'));
    const onTimeout = () => fail(new Error(`SOCKS5 handshake timed out (${timeoutMs}ms)`));

    const processChunk = (chunk) => {
      if (settled) return;
      buf = Buffer.concat([buf, chunk]);

      while (!settled) {
        if (stage === 'greeting') {
          if (buf.length < 2) return;
          const ver = buf[0];
          const method = buf[1];
          buf = buf.subarray(2);
          if (ver !== 0x05 || method === 0xff) {
            return fail(new Error('SOCKS5 handshake rejected'));
          }
          if (method === 0x02) {
            stage = 'auth';
            const u = Buffer.from(proxy.login || '');
            const p = Buffer.from(proxy.password || '');
            sock.write(Buffer.concat([Buffer.from([0x01, u.length]), u, Buffer.from([p.length]), p]));
          } else {
            stage = 'connect';
            sendConnectRequest();
          }
        } else if (stage === 'auth') {
          if (buf.length < 2) return;
          const status = buf[1];
          buf = buf.subarray(2);
          if (status !== 0x00) {
            return fail(new Error('SOCKS5 authentication failed'));
          }
          stage = 'connect';
          sendConnectRequest();
        } else if (stage === 'connect') {
          if (buf.length < 4) return;
          if (buf[1] !== 0x00) {
            return fail(new Error(`SOCKS5 connect failed (code ${buf[1]})`));
          }
          const atyp = buf[3];
          let replyLen = 0;
          if (atyp === 0x01) {
            replyLen = 10;
          } else if (atyp === 0x03) {
            if (buf.length < 5) return;
            replyLen = 7 + buf[4];
          } else if (atyp === 0x04) {
            replyLen = 22;
          } else {
            return fail(new Error(`SOCKS5 unsupported address type (${atyp})`));
          }
          if (buf.length < replyLen) return;

          const leftover = buf.subarray(replyLen);
          settled = true;
          cleanupListeners();
          if (leftover.length > 0) {
            sock.unshift(leftover);
          }
          resolve(sock);
          return;
        }
      }
    };

    const onReadable = () => {
      while (!settled) {
        const chunk = sock.read();
        if (chunk === null) break;
        processChunk(chunk);
      }
    };

    sock.setTimeout(timeoutMs);
    sock.on('readable', onReadable);
    sock.on('error', onError);
    sock.on('close', onClose);
    sock.on('end', onEnd);
    sock.on('timeout', onTimeout);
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
    let settled = false;
    const done = (err, stream) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(stream);
    };

    const jc = createSshClient();
    jumpClients.push(jc);
    jc.on('ready', () => {
      jc.forwardOut('127.0.0.1', 0, targetHost, Number(targetPort) || 22, (err, stream) => {
        if (err) done(err);
        else done(null, stream);
      });
    });
    jc.on('error', (err) => done(err));
    jc.once('close', () => done(new Error('Jump host connection closed before ready')));
    jc.once('end', () => done(new Error('Jump host connection ended before ready')));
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
