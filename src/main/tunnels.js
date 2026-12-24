const net = require('net');
const { Client: SshClient } = require('ssh2');
const {
  resolveSshTransport,
  closeTransport,
  computeReconnectDelayMs,
  isFatalTunnelError
} = require('../ssh-transport');

function createTunnelsService({
  readJsonList,
  writeJsonList,
  unprotectSessionSecrets,
  protectSessionSecrets,
  loadSessions,
  loadCredentials,
  isVaultLocked,
  buildSshConnectOpts,
  sendToRenderer
}) {
  const activeTunnels = new Map();

  function loadTunnels() {
    const raw = readJsonList('tunnels.json', () => []);
    return raw.map((t) => unprotectSessionSecrets(t));
  }

  function saveTunnels(list) {
    const existing = readJsonList('tunnels.json', () => []);
    const byId = new Map(existing.map((t) => [t.id, t]));
    const protectedList = (Array.isArray(list) ? list : []).map((t) =>
      protectSessionSecrets(t, byId.get(t.id))
    );
    writeJsonList('tunnels.json', protectedList);
    return loadTunnels();
  }

  function getTunnelRuntimeSnapshot(id) {
    const rt = activeTunnels.get(id);
    if (!rt) {
      return { status: 'stopped', activeConns: 0, error: '', reconnectAttempt: 0, nextRetrySec: 0 };
    }
    return {
      status: rt.status,
      activeConns: rt.activeConns || 0,
      error: rt.error || '',
      reconnectAttempt: rt.reconnectAttempt || 0,
      nextRetrySec: rt.nextRetrySec || 0
    };
  }

  function emitTunnelStatus(id) {
    sendToRenderer('tunnels:status', { id, ...getTunnelRuntimeSnapshot(id) });
  }

  function cleanupTunnelResources(rt) {
    if (!rt) return;
    try {
      if (rt.sockets) {
        for (const s of rt.sockets) {
          try { s.destroy(); } catch {}
        }
        rt.sockets.clear();
      }
      if (rt.server) {
        try { rt.server.close(); } catch {}
        rt.server = null;
      }
      if (rt.client) {
        try { rt.client.end(); } catch {}
      }
      closeTransport({ jumpClients: rt.jumpClients, proxySocket: rt.proxySocket });
      rt.proxySocket = null;
    } catch {}
  }

  function stopSshTunnel(id) {
    const rt = activeTunnels.get(id);
    if (!rt) return { ok: true };
    rt.stopping = true;
    if (rt.reconnectTimer) {
      clearTimeout(rt.reconnectTimer);
      rt.reconnectTimer = null;
    }
    activeTunnels.delete(id);
    cleanupTunnelResources(rt);
    emitTunnelStatus(id);
    return { ok: true };
  }

  function stopAllTunnels() {
    for (const id of [...activeTunnels.keys()]) {
      stopSshTunnel(id);
    }
  }

  function handleSocks5Client(sock, sshClient, _rt, onConnDelta) {
    let stage = 'greeting';
    let buf = Buffer.alloc(0);

    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (stage === 'greeting') {
        if (buf.length < 2) return;
        const nMethods = buf[1];
        if (buf.length < 2 + nMethods) return;
        if (buf[0] !== 0x05) {
          sock.destroy();
          return;
        }
        buf = buf.subarray(2 + nMethods);
        stage = 'request';
        sock.write(Buffer.from([0x05, 0x00]));
        if (buf.length === 0) return;
      }

      if (stage === 'request') {
        if (buf.length < 4) return;
        const ver = buf[0];
        const cmd = buf[1];
        const atyp = buf[3];
        if (ver !== 0x05 || cmd !== 0x01) {
          sock.end(Buffer.from([0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          return;
        }
        let targetHost = '';
        let portOffset = 0;
        if (atyp === 0x01) {
          if (buf.length < 10) return;
          targetHost = `${buf[4]}.${buf[5]}.${buf[6]}.${buf[7]}`;
          portOffset = 8;
        } else if (atyp === 0x03) {
          if (buf.length < 5) return;
          const len = buf[4];
          if (buf.length < 5 + len + 2) return;
          targetHost = buf.subarray(5, 5 + len).toString('utf8');
          portOffset = 5 + len;
        } else if (atyp === 0x04) {
          if (buf.length < 22) return;
          const parts = [];
          for (let i = 0; i < 16; i += 2) parts.push(buf.readUInt16BE(4 + i).toString(16));
          targetHost = parts.join(':');
          portOffset = 20;
        } else {
          sock.end(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          return;
        }
        const targetPort = buf.readUInt16BE(portOffset);
        const leftover = buf.subarray(portOffset + 2);
        sock.removeListener('data', onData);
        stage = 'piping';

        sshClient.forwardOut(sock.remoteAddress || '127.0.0.1', sock.remotePort || 0, targetHost, targetPort, (err, stream) => {
          if (err) {
            try { sock.end(Buffer.from([0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0])); } catch {}
            return;
          }
          onConnDelta(1);
          let closed = false;
          const cleanup = () => {
            if (closed) return;
            closed = true;
            onConnDelta(-1);
            try { sock.destroy(); } catch {}
            try { stream.end(); } catch {}
          };
          sock.on('close', cleanup);
          sock.on('error', cleanup);
          stream.on('close', cleanup);
          stream.on('error', cleanup);
          sock.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          if (leftover.length > 0) stream.write(leftover);
          sock.pipe(stream);
          stream.pipe(sock);
        });
      }
    };

    sock.on('data', onData);
  }

  function startSshTunnel(tunnelConfig, opts = {}) {
    const id = tunnelConfig?.id;
    if (!id) return Promise.resolve({ ok: false, error: 'Missing tunnel ID.' });

    const prev = activeTunnels.get(id);
    if (prev) {
      prev.stopping = true;
      if (prev.reconnectTimer) {
        clearTimeout(prev.reconnectTimer);
        prev.reconnectTimer = null;
      }
      cleanupTunnelResources(prev);
      activeTunnels.delete(id);
    }

    const attempt = Math.max(0, Number(opts.attempt) || 0);
    const autoReconnect = tunnelConfig.autoReconnect !== false;
    const client = new SshClient();
    const rt = {
      id,
      config: tunnelConfig,
      client,
      server: null,
      sockets: new Set(),
      jumpClients: [],
      proxySocket: null,
      reconnectTimer: null,
      reconnectAttempt: attempt,
      nextRetrySec: 0,
      stopping: false,
      status: attempt > 0 ? 'reconnecting' : 'connecting',
      activeConns: 0,
      error: ''
    };
    activeTunnels.set(id, rt);
    emitTunnelStatus(id);

    const bumpConns = (delta) => {
      if (activeTunnels.get(id) !== rt) return;
      rt.activeConns = Math.max(0, (rt.activeConns || 0) + delta);
      emitTunnelStatus(id);
    };

    return new Promise((resolve) => {
      let settled = false;
      const finish = (res) => {
        if (!settled) {
          settled = true;
          resolve(res);
        }
      };

      const scheduleReconnectOrFail = (msg, wasRunning = false) => {
        if (activeTunnels.get(id) !== rt || rt.stopping) return;
        cleanupTunnelResources(rt);

        const canRetry = autoReconnect && !isFatalTunnelError(msg);
        if (canRetry) {
          const nextAttempt = (wasRunning ? 0 : (rt.reconnectAttempt || 0)) + 1;
          const delayMs = computeReconnectDelayMs(nextAttempt);
          rt.status = 'reconnecting';
          rt.reconnectAttempt = nextAttempt;
          rt.nextRetrySec = Math.max(1, Math.round(delayMs / 1000));
          rt.activeConns = 0;
          rt.error = msg || 'Connection lost';
          emitTunnelStatus(id);
          rt.reconnectTimer = setTimeout(() => {
            if (activeTunnels.get(id) !== rt || rt.stopping) return;
            const latest = loadTunnels().find((t) => t.id === id) || tunnelConfig;
            startSshTunnel(latest, { attempt: nextAttempt }).catch(() => {});
          }, delayMs);
          finish({ ok: false, error: msg, reconnecting: true });
          return;
        }

        rt.status = 'error';
        rt.error = msg;
        rt.activeConns = 0;
        rt.nextRetrySec = 0;
        emitTunnelStatus(id);
        finish({ ok: false, error: msg });
      };

      const fail = (msg) => {
        const wasRunning = rt.status === 'running';
        scheduleReconnectOrFail(msg, wasRunning);
      };

      client.on('error', (err) => fail(err.message || 'SSH connection error'));
      client.on('close', () => {
        if (activeTunnels.get(id) !== rt || rt.stopping) return;
        if (rt.status === 'running') {
          scheduleReconnectOrFail('SSH connection closed', true);
        } else if (rt.status === 'connecting') {
          scheduleReconnectOrFail('SSH connection closed before ready', false);
        }
      });

      client.on('ready', () => {
        const mode = String(tunnelConfig.mode || 'L').toUpperCase();
        const bindAddr = (tunnelConfig.bindAddress || '127.0.0.1').trim() || '127.0.0.1';
        const localPort = Number(tunnelConfig.localPort) || 0;
        const remoteHost = (tunnelConfig.remoteHost || '127.0.0.1').trim() || '127.0.0.1';
        const remotePort = Number(tunnelConfig.remotePort) || 0;

        if (mode === 'L' || mode === 'D') {
          if (!localPort) return fail('Invalid local port.');
          const server = net.createServer((sock) => {
            rt.sockets.add(sock);
            sock.once('close', () => rt.sockets.delete(sock));
            if (mode === 'D') {
              handleSocks5Client(sock, client, rt, bumpConns);
            } else {
              client.forwardOut(sock.remoteAddress || '127.0.0.1', sock.remotePort || 0, remoteHost, remotePort, (err, stream) => {
                if (err) {
                  try { sock.destroy(); } catch {}
                  return;
                }
                bumpConns(1);
                let closed = false;
                const cleanup = () => {
                  if (closed) return;
                  closed = true;
                  bumpConns(-1);
                  try { sock.destroy(); } catch {}
                  try { stream.end(); } catch {}
                };
                sock.on('close', cleanup);
                sock.on('error', cleanup);
                stream.on('close', cleanup);
                stream.on('error', cleanup);
                sock.pipe(stream);
                stream.pipe(sock);
              });
            }
          });
          rt.server = server;
          server.on('error', (err) => fail(`Local port ${localPort}: ${err.message}`));
          server.listen(localPort, bindAddr, () => {
            rt.status = 'running';
            rt.error = '';
            rt.reconnectAttempt = 0;
            rt.nextRetrySec = 0;
            emitTunnelStatus(id);
            finish({ ok: true });
          });
        } else if (mode === 'R') {
          if (!remotePort || !localPort) return fail('Invalid remote or local port.');
          client.on('tcp connection', (_info, accept) => {
            const stream = accept();
            const localSock = net.createConnection({ host: bindAddr, port: localPort });
            rt.sockets.add(localSock);
            bumpConns(1);
            let closed = false;
            const cleanup = () => {
              if (closed) return;
              closed = true;
              rt.sockets.delete(localSock);
              bumpConns(-1);
              try { localSock.destroy(); } catch {}
              try { stream.end(); } catch {}
            };
            localSock.on('close', cleanup);
            localSock.on('error', cleanup);
            stream.on('close', cleanup);
            stream.on('error', cleanup);
            stream.pipe(localSock);
            localSock.pipe(stream);
          });
          client.forwardIn(remoteHost, remotePort, (err) => {
            if (err) return fail(`Remote forward ${remoteHost}:${remotePort}: ${err.message}`);
            rt.status = 'running';
            rt.error = '';
            rt.reconnectAttempt = 0;
            rt.nextRetrySec = 0;
            emitTunnelStatus(id);
            finish({ ok: true });
          });
        } else {
          fail(`Unsupported tunnel mode: ${mode}`);
        }
      });

      let resolvedUser = tunnelConfig.sshUsername || 'root';
      let resolvedPass = tunnelConfig.password || tunnelConfig.sshPassword || '';
      let resolvedKeyPath = tunnelConfig.privateKeyPath || tunnelConfig.sshPrivateKeyPath || '';
      let resolvedPassphrase = tunnelConfig.passphrase || '';
      let resolvedProxy = tunnelConfig.proxy || null;
      let resolvedJumpHosts = Array.isArray(tunnelConfig.jumpHosts) ? tunnelConfig.jumpHosts : [];
      const matchedSess = tunnelConfig.sessionId
        ? loadSessions().find((s) => s.id === tunnelConfig.sessionId)
        : null;
      if (matchedSess) {
        if (!resolvedPass && matchedSess.password) resolvedPass = matchedSess.password;
        if (!resolvedKeyPath && matchedSess.privateKeyPath) {
          resolvedKeyPath = matchedSess.privateKeyPath;
          if (!resolvedPassphrase && matchedSess.passphrase) resolvedPassphrase = matchedSess.passphrase;
        }
        if (!resolvedProxy && matchedSess.proxy) resolvedProxy = matchedSess.proxy;
        if ((!resolvedJumpHosts || resolvedJumpHosts.length === 0) && Array.isArray(matchedSess.jumpHosts)) {
          resolvedJumpHosts = matchedSess.jumpHosts;
        }
        if (matchedSess.credentialId && !resolvedPass) {
          const cred = loadCredentials().find((c) => c.id === matchedSess.credentialId);
          if (cred) {
            if (!resolvedUser) resolvedUser = cred.username;
            if (!resolvedPass) resolvedPass = cred.password;
          }
        }
      }

      if (isVaultLocked() && (tunnelConfig.hasLockedSecret || matchedSess?.hasLockedSecret)) {
        fail('Master Password vault is locked. Please unlock first.');
        return;
      }

      let kbdUsed = false;
      client.on('keyboard-interactive', (_name, _instructions, _lang, prompts, finishPrompts) => {
        if (!kbdUsed && Array.isArray(prompts) && prompts.length === 1 && resolvedPass) {
          kbdUsed = true;
          finishPrompts([resolvedPass]);
        } else {
          finishPrompts([]);
        }
      });

      const connectOpts = buildSshConnectOpts({
        host: tunnelConfig.sshHost,
        port: Number(tunnelConfig.sshPort) || 22,
        username: resolvedUser,
        password: resolvedPass,
        privateKeyPath: resolvedKeyPath,
        passphrase: resolvedPassphrase,
        sshKeepalive: true
      }, resolvedUser, resolvedPass);

      (async () => {
        try {
          const transport = await resolveSshTransport({
            target: { host: tunnelConfig.sshHost, port: Number(tunnelConfig.sshPort) || 22 },
            proxy: resolvedProxy,
            jumpHosts: resolvedJumpHosts,
            createSshClient: () => new SshClient(),
            buildSshConnectOpts
          });
          if (activeTunnels.get(id) !== rt || rt.stopping) {
            closeTransport(transport);
            return;
          }
          rt.jumpClients = transport.jumpClients;
          rt.proxySocket = transport.proxySocket;
          if (transport.sock) connectOpts.sock = transport.sock;
          client.connect(connectOpts);
        } catch (err) {
          fail(`Gateway/Proxy error: ${err.message || err}`);
        }
      })();
    });
  }

  function autoStartTunnels() {
    const locked = isVaultLocked();
    const sessions = loadSessions();
    for (const tun of loadTunnels()) {
      if (!tun.autoStart) continue;
      const linked = tun.sessionId ? sessions.find((s) => s.id === tun.sessionId) : null;
      if (locked && (tun.hasLockedSecret || linked?.hasLockedSecret)) continue;
      startSshTunnel(tun).catch(() => {});
    }
  }

  function registerHandlers(ipcMain) {
    ipcMain.handle('tunnels:list', () => {
      return loadTunnels().map((t) => ({ ...t, ...getTunnelRuntimeSnapshot(t.id) }));
    });

    ipcMain.handle('tunnels:save', (_event, tunnel) => {
      const list = loadTunnels();
      const id = tunnel.id || `tun-${Date.now()}`;
      const nextItem = { ...tunnel, id };
      const idx = list.findIndex((t) => t.id === id);
      if (idx >= 0) list[idx] = nextItem;
      else list.push(nextItem);
      return saveTunnels(list).map((t) => ({ ...t, ...getTunnelRuntimeSnapshot(t.id) }));
    });

    ipcMain.handle('tunnels:delete', (_event, id) => {
      stopSshTunnel(id);
      const next = loadTunnels().filter((t) => t.id !== id);
      return saveTunnels(next).map((t) => ({ ...t, ...getTunnelRuntimeSnapshot(t.id) }));
    });

    ipcMain.handle('tunnels:start', (_event, id) => {
      const found = loadTunnels().find((t) => t.id === id);
      if (!found) return { ok: false, error: 'Tunnel not found.' };
      return startSshTunnel(found);
    });

    ipcMain.handle('tunnels:stop', (_event, id) => stopSshTunnel(id));
  }

  return {
    loadTunnels,
    saveTunnels,
    getTunnelRuntimeSnapshot,
    startSshTunnel,
    stopSshTunnel,
    stopAllTunnels,
    autoStartTunnels,
    registerHandlers
  };
}

module.exports = {
  createTunnelsService
};
