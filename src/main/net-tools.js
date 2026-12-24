const net = require('net');
const dnsp = require('dns').promises;
const { spawn } = require('child_process');
const { parseTracerouteLine, createLineSplitter } = require('../traceroute-parser');

const isValidNetHost = (h) => /^[A-Za-z0-9]([A-Za-z0-9._:-]{0,251}[A-Za-z0-9])?$/.test(String(h || '').trim());

function registerNetToolsHandlers(ipcMain) {
  const activeTraceroutes = new Map();
  let tracerouteSeq = 0;

  function killTracerouteChild(entry) {
    if (!entry || !entry.child) return;
    entry.stopped = true;
    try {
      if (process.platform === 'win32' && entry.child.pid) {
        try { entry.child.kill(); } catch {}
      } else {
        entry.child.kill('SIGTERM');
      }
    } catch {}
  }

  function stopAllTraceroutes(senderId = null) {
    for (const [id, entry] of [...activeTraceroutes.entries()]) {
      if (senderId !== null && entry.senderId !== senderId) continue;
      killTracerouteChild(entry);
      activeTraceroutes.delete(id);
    }
  }

  ipcMain.handle('netTools:ping', (_event, host, timeoutMs = 2000) => {
    const target = String(host || '').trim();
    if (!isValidNetHost(target)) return Promise.resolve({ ok: false, error: 'Invalid host name or IP address.' });
    const tmo = Math.min(Math.max(Number(timeoutMs) || 2000, 500), 10000);
    const isWin = process.platform === 'win32';
    const args = isWin ? ['-n', '1', '-w', String(tmo), target] : ['-c', '1', '-W', String(Math.ceil(tmo / 1000)), target];
    return new Promise((resolve) => {
      const started = Date.now();
      let out = '';
      let child;
      try {
        child = spawn('ping', args, { windowsHide: true });
      } catch (err) {
        return resolve({ ok: false, error: err.message });
      }
      const killer = setTimeout(() => { try { child.kill(); } catch {} }, tmo + 2000);
      child.stdout.on('data', (d) => { out += d.toString('utf8'); });
      child.stderr.on('data', (d) => { out += d.toString('utf8'); });
      child.on('error', (err) => {
        clearTimeout(killer);
        resolve({ ok: false, error: err.message });
      });
      child.on('close', (code) => {
        clearTimeout(killer);
        const replied = /ttl[=:]/i.test(out) && code === 0;
        if (!replied) {
          const unresolved = /could not find host|unknown host|name or service not known/i.test(out);
          return resolve({ ok: true, alive: false, error: unresolved ? 'Host not found' : 'Request timed out' });
        }
        const m = out.match(/[=<]\s*(\d+(?:\.\d+)?)\s*ms/i);
        const rtt = m ? Number(m[1]) : Date.now() - started;
        resolve({ ok: true, alive: true, rtt });
      });
    });
  });

  ipcMain.handle('netTools:dns', async (_event, host) => {
    const target = String(host || '').trim();
    if (!isValidNetHost(target)) return { ok: false, error: 'Invalid host name or IP address.' };
    const result = { ok: true, host: target, records: [] };
    const add = (type, values) => {
      for (const v of values) result.records.push({ type, value: typeof v === 'string' ? v : JSON.stringify(v) });
    };
    if (net.isIP(target)) {
      try { add('PTR', await dnsp.reverse(target)); } catch (err) { result.error = err.code || err.message; }
      return result;
    }
    const jobs = [
      ['A', () => dnsp.resolve4(target)],
      ['AAAA', () => dnsp.resolve6(target)],
      ['CNAME', () => dnsp.resolveCname(target)],
      ['MX', async () => (await dnsp.resolveMx(target)).map((r) => `${r.priority} ${r.exchange}`)],
      ['NS', () => dnsp.resolveNs(target)],
      ['TXT', async () => (await dnsp.resolveTxt(target)).map((r) => r.join(''))]
    ];
    for (const [type, fn] of jobs) {
      try { add(type, await fn()); } catch {}
    }
    if (!result.records.length) result.error = 'No DNS records found.';
    return result;
  });

  ipcMain.handle('netTools:tracerouteStart', (event, opts = {}) => {
    const target = String(opts?.host || '').trim();
    if (!isValidNetHost(target)) {
      return { ok: false, error: 'Invalid host name or IP address.' };
    }
    const resolveHostnames = Boolean(opts?.resolveHostnames);
    const maxHops = Math.min(Math.max(Math.round(Number(opts?.maxHops) || 30), 1), 64);
    const timeoutMs = Math.min(Math.max(Math.round(Number(opts?.timeoutMs) || 2000), 500), 10000);
    const sender = event.sender;
    const senderId = sender.id;

    // Stop any previous trace for this window before starting a new one
    stopAllTraceroutes(senderId);

    const runId = `tr-${Date.now()}-${++tracerouteSeq}`;
    const isWin = process.platform === 'win32';
    const cmd = isWin ? 'tracert' : 'traceroute';
    const args = isWin
      ? ['-h', String(maxHops), '-w', String(timeoutMs), ...(resolveHostnames ? [] : ['-d']), target]
      : ['-m', String(maxHops), '-w', String(Math.ceil(timeoutMs / 1000)), ...(resolveHostnames ? [] : ['-n']), target];

    let child;
    try {
      child = spawn(cmd, args, { windowsHide: true });
    } catch (err) {
      return { ok: false, error: err.message };
    }

    const entry = { child, senderId, stopped: false };
    activeTraceroutes.set(runId, entry);

    const sendEvent = (payload) => {
      if (!sender.isDestroyed()) {
        sender.send('netTools:tracerouteEvent', { runId, ...payload });
      }
    };

    const handleLine = (line) => {
      const trimmed = String(line || '').trim();
      if (!trimmed) return;
      const hop = parseTracerouteLine(line);
      if (hop) {
        sendEvent({ type: 'hop', hop });
      } else {
        sendEvent({ type: 'info', text: trimmed });
      }
    };

    const stdoutSplitter = createLineSplitter(handleLine);
    const stderrSplitter = createLineSplitter((line) => {
      const trimmed = String(line || '').trim();
      if (trimmed) sendEvent({ type: 'info', text: trimmed });
    });

    child.stdout.on('data', (chunk) => stdoutSplitter.push(chunk));
    child.stderr.on('data', (chunk) => stderrSplitter.push(chunk));
    child.on('error', (err) => {
      activeTraceroutes.delete(runId);
      sendEvent({ type: 'error', error: err.message });
    });
    child.on('close', (code) => {
      stdoutSplitter.flush();
      stderrSplitter.flush();
      activeTraceroutes.delete(runId);
      sendEvent({ type: 'done', code, stopped: entry.stopped });
    });

    return { ok: true, runId };
  });

  ipcMain.handle('netTools:tracerouteStop', (event, runId) => {
    if (runId && activeTraceroutes.has(runId)) {
      const entry = activeTraceroutes.get(runId);
      killTracerouteChild(entry);
      activeTraceroutes.delete(runId);
    } else {
      stopAllTraceroutes(event.sender.id);
    }
    return { ok: true };
  });

  return { stopAllTraceroutes };
}

module.exports = {
  registerNetToolsHandlers
};
