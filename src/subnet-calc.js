(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.NovaXSubnetCalc = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function parseIp(ipStr) {
    if (typeof ipStr !== 'string') return null;
    const trimmed = ipStr.trim();
    const parts = trimmed.split('.');
    if (parts.length !== 4) return null;
    let acc = 0;
    for (let i = 0; i < 4; i++) {
      if (!/^\d{1,3}$/.test(parts[i])) return null;
      const n = Number(parts[i]);
      if (n < 0 || n > 255) return null;
      acc = ((acc << 8) | n) >>> 0;
    }
    return acc >>> 0;
  }

  function intToIp(num) {
    const u = num >>> 0;
    return [
      (u >>> 24) & 255,
      (u >>> 16) & 255,
      (u >>> 8) & 255,
      u & 255
    ].join('.');
  }

  function cidrToMaskInt(prefix) {
    const p = Number(prefix);
    if (!Number.isInteger(p) || p < 0 || p > 32) return null;
    if (p === 0) return 0;
    return ((0xffffffff << (32 - p)) >>> 0);
  }

  function maskToCidr(maskStr) {
    const maskInt = parseIp(maskStr);
    if (maskInt === null) return null;
    if (maskInt === 0) return 0;
    // Check contiguous 1s followed by 0s: (~maskInt) + 1 must be power of 2
    const inv = (~maskInt) >>> 0;
    if (((inv + 1) & inv) !== 0) return null;
    let bits = 0;
    let m = maskInt;
    while (m !== 0) {
      bits += 1;
      m = (m << 1) >>> 0;
    }
    return bits;
  }

  function detectScope(ipInt) {
    const a = (ipInt >>> 24) & 255;
    const b = (ipInt >>> 16) & 255;
    if (a === 10) return 'Private (RFC 1918)';
    if (a === 172 && b >= 16 && b <= 31) return 'Private (RFC 1918)';
    if (a === 192 && b === 168) return 'Private (RFC 1918)';
    if (a === 127) return 'Loopback (RFC 1122)';
    if (a === 169 && b === 254) return 'Link-Local (RFC 3927)';
    if (a === 100 && b >= 64 && b <= 127) return 'CGNAT (RFC 6598)';
    if (a >= 224 && a <= 239) return 'Multicast';
    if (a >= 240) return 'Reserved';
    if (a === 0) return 'This Network';
    return 'Public';
  }

  function calculateSubnet(ipInput, prefixOrMask) {
    const raw = String(ipInput || '').trim();
    if (!raw) return { ok: false, error: 'Enter an IPv4 address (e.g. 192.168.10.25/24).' };

    let ipPart = raw;
    let prefix = null;

    if (raw.includes('/')) {
      const idx = raw.indexOf('/');
      ipPart = raw.slice(0, idx).trim();
      const pStr = raw.slice(idx + 1).trim();
      if (!/^\d{1,2}$/.test(pStr)) {
        return { ok: false, error: 'Invalid CIDR prefix (must be /0 to /32).' };
      }
      prefix = Number(pStr);
    }

    if (prefix === null && prefixOrMask !== undefined && prefixOrMask !== null && String(prefixOrMask).trim() !== '') {
      const pm = String(prefixOrMask).trim();
      if (pm.includes('.')) {
        prefix = maskToCidr(pm);
        if (prefix === null) {
          return { ok: false, error: 'Invalid subnet mask (bits must be contiguous).' };
        }
      } else {
        const cleaned = pm.replace(/^\//, '');
        if (!/^\d{1,2}$/.test(cleaned)) {
          return { ok: false, error: 'Invalid CIDR prefix (must be 0 to 32).' };
        }
        prefix = Number(cleaned);
      }
    }

    if (prefix === null) prefix = 24;
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
      return { ok: false, error: 'CIDR prefix must be between /0 and /32.' };
    }

    const ipInt = parseIp(ipPart);
    if (ipInt === null) {
      return { ok: false, error: 'Invalid IPv4 address.' };
    }

    const maskInt = cidrToMaskInt(prefix);
    const wildcardInt = (~maskInt) >>> 0;
    const networkInt = (ipInt & maskInt) >>> 0;
    const broadcastInt = (networkInt | wildcardInt) >>> 0;
    const totalAddresses = Math.pow(2, 32 - prefix);

    let usableHosts;
    let firstUsableInt;
    let lastUsableInt;
    if (prefix === 32) {
      usableHosts = 1;
      firstUsableInt = networkInt;
      lastUsableInt = networkInt;
    } else if (prefix === 31) {
      usableHosts = 2;
      firstUsableInt = networkInt;
      lastUsableInt = broadcastInt;
    } else {
      usableHosts = Math.max(0, totalAddresses - 2);
      firstUsableInt = (networkInt + 1) >>> 0;
      lastUsableInt = (broadcastInt - 1) >>> 0;
    }

    const ip = intToIp(ipInt);
    const mask = intToIp(maskInt);
    const wildcard = intToIp(wildcardInt);
    const network = intToIp(networkInt);
    const broadcast = intToIp(broadcastInt);
    const firstUsable = intToIp(firstUsableInt);
    const lastUsable = intToIp(lastUsableInt);
    const usableRange = prefix === 32 ? firstUsable : `${firstUsable} - ${lastUsable}`;
    const scope = detectScope(ipInt);

    return {
      ok: true,
      ip,
      ipInt,
      prefix,
      mask,
      maskInt,
      wildcard,
      wildcardInt,
      network,
      networkInt,
      broadcast,
      broadcastInt,
      totalAddresses,
      usableHosts,
      firstUsable,
      lastUsable,
      usableRange,
      scope,
      snippets: {
        ospf: `network ${network} ${wildcard} area 0`,
        aclStd: `access-list 10 permit ${network} ${wildcard}`,
        aclExt: `permit ip ${network} ${wildcard} any`,
        staticRoute: `ip route ${network} ${mask} <next-hop>`,
        iface: `ip address ${ip} ${mask}`
      }
    };
  }

  function splitSubnets(networkInt, prefix, targetPrefix, maxRows = 256) {
    const p = Number(prefix);
    const t = Number(targetPrefix);
    if (!Number.isInteger(p) || !Number.isInteger(t) || p < 0 || p >= 32 || t <= p || t > 32) {
      return { ok: false, error: 'Target prefix must be larger than current prefix (up to /32).' };
    }
    const cap = Math.max(1, Math.min(Number(maxRows) || 256, 1024));
    const totalSubnets = Math.pow(2, t - p);
    const blockSize = Math.pow(2, 32 - t);
    const base = networkInt >>> 0;
    const count = Math.min(totalSubnets, cap);
    const rows = [];

    for (let i = 0; i < count; i++) {
      const net = (base + i * blockSize) >>> 0;
      const bcast = (net + blockSize - 1) >>> 0;
      let usableHosts;
      let usableRange;
      if (t === 32) {
        usableHosts = 1;
        usableRange = intToIp(net);
      } else if (t === 31) {
        usableHosts = 2;
        usableRange = `${intToIp(net)} - ${intToIp(bcast)}`;
      } else {
        usableHosts = Math.max(0, blockSize - 2);
        usableRange = `${intToIp((net + 1) >>> 0)} - ${intToIp((bcast - 1) >>> 0)}`;
      }
      const netStr = intToIp(net);
      rows.push({
        index: i + 1,
        network: netStr,
        cidr: `${netStr}/${t}`,
        usableRange,
        broadcast: intToIp(bcast),
        usableHosts
      });
    }

    return {
      ok: true,
      totalSubnets,
      truncated: totalSubnets > cap,
      rows
    };
  }

  return {
    parseIp,
    intToIp,
    cidrToMaskInt,
    maskToCidr,
    calculateSubnet,
    splitSubnets
  };
});
