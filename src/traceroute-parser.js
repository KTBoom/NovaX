'use strict';

const PROBE_RE = '(?:<\\s*\\d+\\s*ms|\\d+(?:\\.\\d+)?\\s*ms|\\*)';
const WIN_HOP_RE = new RegExp(
  `^\\s*(\\d+)\\s+(${PROBE_RE})\\s+(${PROBE_RE})\\s+(${PROBE_RE})(?:\\s+(.*))?$`,
  'i'
);

function parseRttNumber(token) {
  if (!token || token === '*') return null;
  const trimmed = token.trim();
  if (/^<\s*1\s*ms$/i.test(trimmed)) return 0.5;
  const m = trimmed.match(/(\d+(?:\.\d+)?)\s*ms/i);
  return m ? Number(m[1]) : null;
}

function normalizeProbe(token) {
  if (!token) return '*';
  const t = token.trim();
  if (t === '*') return '*';
  return t.replace(/\s+/g, ' ');
}

function parseTargetTail(tail) {
  const clean = String(tail || '').trim();
  if (!clean || /request timed out/i.test(clean) || clean === '*') {
    return { ip: '*', hostname: '' };
  }
  const bracketMatch = clean.match(/^(\S+)\s+\[([^\]]+)\]/);
  if (bracketMatch) {
    return { hostname: bracketMatch[1], ip: bracketMatch[2] };
  }
  const parenMatch = clean.match(/^(\S+)\s+\(([^)]+)\)/);
  if (parenMatch) {
    return { hostname: parenMatch[1], ip: parenMatch[2] };
  }
  const firstTok = clean.split(/\s+/)[0];
  return { ip: firstTok, hostname: '' };
}

function parseTracerouteLine(line) {
  const raw = String(line || '').replace(/\r$/, '');
  if (!raw.trim()) return null;

  // Windows tracert format: "  1   <1 ms   1 ms   1 ms  192.168.1.1"
  const m = raw.match(WIN_HOP_RE);
  if (m) {
    const hop = Number(m[1]);
    const rtt1 = normalizeProbe(m[2]);
    const rtt2 = normalizeProbe(m[3]);
    const rtt3 = normalizeProbe(m[4]);
    const probes = [rtt1, rtt2, rtt3];
    const nums = probes.map(parseRttNumber).filter((v) => v !== null);
    const avgMs = nums.length
      ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10
      : null;
    const { ip, hostname } = parseTargetTail(m[5]);
    const allTimedOut = probes.every((p) => p === '*');
    const someTimedOut = !allTimedOut && probes.some((p) => p === '*');
    return {
      hop,
      rtt1,
      rtt2,
      rtt3,
      avgMs,
      ip: allTimedOut ? '*' : ip,
      hostname: allTimedOut ? '' : hostname,
      timedOut: allTimedOut,
      partial: someTimedOut,
      raw
    };
  }

  // Unix traceroute fallback: " 1  192.168.1.1 (192.168.1.1)  0.512 ms  0.488 ms  0.451 ms"
  const unixMatch = raw.match(/^\s*(\d+)\s+(.+)$/);
  if (unixMatch && (/\bms\b/i.test(unixMatch[2]) || /^\*(?:\s+\*)*$/.test(unixMatch[2].trim()))) {
    const hop = Number(unixMatch[1]);
    const body = unixMatch[2].trim();
    if (/^\*(?:\s+\*)*$/.test(body)) {
      return {
        hop,
        rtt1: '*',
        rtt2: '*',
        rtt3: '*',
        avgMs: null,
        ip: '*',
        hostname: '',
        timedOut: true,
        partial: false,
        raw
      };
    }
    const rtts = (body.match(/(?:<\s*\d+|\d+(?:\.\d+)?)\s*ms|\*/gi) || []).slice(0, 3).map(normalizeProbe);
    while (rtts.length < 3) rtts.push('*');
    const nums = rtts.map(parseRttNumber).filter((v) => v !== null);
    const avgMs = nums.length
      ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10
      : null;
    const { ip, hostname } = parseTargetTail(body);
    const allTimedOut = rtts.every((p) => p === '*');
    const someTimedOut = !allTimedOut && rtts.some((p) => p === '*');
    return {
      hop,
      rtt1: rtts[0],
      rtt2: rtts[1],
      rtt3: rtts[2],
      avgMs,
      ip: allTimedOut ? '*' : ip,
      hostname: allTimedOut ? '' : hostname,
      timedOut: allTimedOut,
      partial: someTimedOut,
      raw
    };
  }

  return null;
}

function createLineSplitter(onLine) {
  let buffer = '';
  return {
    push(chunk) {
      buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop() || '';
      for (const line of parts) {
        onLine(line);
      }
    },
    flush() {
      if (buffer.length > 0) {
        const last = buffer;
        buffer = '';
        onLine(last);
      }
    }
  };
}

module.exports = {
  parseTracerouteLine,
  createLineSplitter
};
