(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.NovaXMultiPing = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const HOST_TOKEN_RE = /^[A-Za-z0-9]([A-Za-z0-9._:-]{0,251}[A-Za-z0-9])?$/;

  function parseHostList(text, maxHosts = 64) {
    const cap = Math.max(1, Math.min(Number(maxHosts) || 64, 256));
    const lines = String(text || '').split(/\r?\n/);
    const seen = new Set();
    const result = [];

    const pushItem = (host, label = '') => {
      const h = String(host || '').trim();
      if (!h || !HOST_TOKEN_RE.test(h)) return;
      const key = h.toLowerCase();
      if (seen.has(key) || result.length >= cap) return;
      seen.add(key);
      result.push({ host: h, label: String(label || '').trim() });
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      // Comma-separated hosts on a single line (e.g. "8.8.8.8, 1.1.1.1")
      if (line.includes(',') || line.includes(';')) {
        for (const part of line.split(/[,;]+/)) {
          const tokens = part.trim().split(/\s+/).filter(Boolean);
          if (tokens.length === 1) pushItem(tokens[0], '');
          else if (tokens.length >= 2) pushItem(tokens[tokens.length - 1], tokens.slice(0, -1).join(' '));
        }
        continue;
      }
      const tokens = line.split(/\s+/).filter(Boolean);
      if (tokens.length === 1) {
        pushItem(tokens[0], '');
      } else if (tokens.length === 2 && HOST_TOKEN_RE.test(tokens[1])) {
        // Support "Label Host" (e.g. "Core-SW 10.0.0.1") or two hosts separated by space
        const looksLikeHost = (s) => /^(\d{1,3}\.){3}\d{1,3}$/.test(s) || s.includes('.');
        if (looksLikeHost(tokens[0]) && looksLikeHost(tokens[1])) {
          pushItem(tokens[0], '');
          pushItem(tokens[1], '');
        } else {
          pushItem(tokens[1], tokens[0]);
        }
      } else {
        for (const tok of tokens) pushItem(tok, '');
      }
    }

    return result;
  }

  function createHostState({ host, label = '', sessionId = '' }) {
    return {
      host: String(host || '').trim(),
      label: String(label || '').trim(),
      sessionId: String(sessionId || ''),
      status: 'pending', // 'pending' | 'up' | 'down'
      sent: 0,
      lost: 0,
      lossPct: 0,
      lastMs: null,
      minMs: null,
      maxMs: null,
      avgMs: null,
      rttSum: 0,
      rttCount: 0,
      lastError: '',
      lastChangedAt: 0,
      lastTransition: null
    };
  }

  function applyPingSample(row, sample) {
    const prevStatus = row.status;
    row.sent += 1;
    const alive = Boolean(sample && sample.alive);
    if (alive) {
      const rtt = Math.round((Number(sample.rtt) || 0) * 10) / 10;
      row.status = 'up';
      row.lastMs = rtt;
      row.rttSum += rtt;
      row.rttCount += 1;
      row.minMs = row.minMs === null ? rtt : Math.min(row.minMs, rtt);
      row.maxMs = row.maxMs === null ? rtt : Math.max(row.maxMs, rtt);
      row.avgMs = Math.round((row.rttSum / row.rttCount) * 10) / 10;
      row.lastError = '';
    } else {
      row.status = 'down';
      row.lost += 1;
      row.lastMs = null;
      row.lastError = String(sample?.error || 'Timed out');
    }
    row.lossPct = row.sent ? Math.round((row.lost / row.sent) * 100) : 0;

    let transition = null;
    if (prevStatus === 'up' && row.status === 'down') transition = 'up->down';
    else if (prevStatus === 'down' && row.status === 'up') transition = 'down->up';

    if (transition) {
      row.lastTransition = transition;
      row.lastChangedAt = Date.now();
    }
    return { transition };
  }

  function csvEscape(v) {
    const s = v === null || v === undefined ? '' : String(v);
    if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  function formatMultiPingCsv(rows) {
    const header = 'Label,Host,Status,Sent,Lost,Loss %,Last (ms),Min (ms),Avg (ms),Max (ms)';
    const lines = (rows || []).map((r) => [
      r.label || r.host,
      r.host,
      (r.status || 'pending').toUpperCase(),
      r.sent,
      r.lost,
      `${r.lossPct}%`,
      r.lastMs !== null ? r.lastMs : '-',
      r.minMs !== null ? r.minMs : '-',
      r.avgMs !== null ? r.avgMs : '-',
      r.maxMs !== null ? r.maxMs : '-'
    ].map(csvEscape).join(','));
    return [header, ...lines].join('\n');
  }

  return {
    parseHostList,
    createHostState,
    applyPingSample,
    formatMultiPingCsv
  };
});
