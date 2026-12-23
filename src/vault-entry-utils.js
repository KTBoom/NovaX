(function initVaultEntryUtils(root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NovaXVaultUtils = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  function normalizeGroupPath(raw, defaultGroup = 'General') {
    const cleaned = String(raw || '')
      .replace(/\\/g, '/')
      .split('/')
      .map((seg) => seg.trim())
      .filter(Boolean)
      .join('/');
    return cleaned || defaultGroup;
  }

  function normalizeVaultEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const kind = raw.kind === 'password' ? 'password' : 'credential';
    const base = {
      id: String(raw.id || `cred-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
      kind,
      name: String(raw.name || raw.title || raw.servername || 'Untitled').trim() || 'Untitled',
      username: String(raw.username || '').trim(),
      password: raw.password !== undefined && raw.password !== null ? String(raw.password) : '',
      updatedAt: Number(raw.updatedAt) || Date.now()
    };

    if (kind === 'password') {
      base.protocol = String(raw.protocol || 'ssh').trim().toLowerCase() || 'ssh';
      base.servername = String(raw.servername || raw.host || base.name).trim();
    } else {
      base.group = normalizeGroupPath(raw.group, 'General');
      base.url = String(raw.url || '').trim();
      base.notes = String(raw.notes || '');
      base.favorite = Boolean(raw.favorite);
    }
    return base;
  }

  function collectVaultGroups(entries, explicitGroups = []) {
    const allCreds = (Array.isArray(entries) ? entries : [])
      .filter((e) => e && (e.kind || 'credential') === 'credential');

    const groupSet = new Set();
    const addWithAncestors = (rawPath) => {
      const clean = normalizeGroupPath(rawPath, '');
      if (!clean) return;
      const parts = clean.split('/');
      let acc = '';
      for (const p of parts) {
        acc = acc ? `${acc}/${p}` : p;
        groupSet.add(acc);
      }
    };

    for (const g of Array.isArray(explicitGroups) ? explicitGroups : []) {
      addWithAncestors(g);
    }
    for (const e of allCreds) {
      addWithAncestors(e.group || 'General');
    }

    const sorted = [...groupSet].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    return sorted.map((groupPath) => {
      const prefix = `${groupPath}/`;
      const count = allCreds.filter((e) => {
        const g = normalizeGroupPath(e.group, 'General');
        return g === groupPath || g.startsWith(prefix);
      }).length;
      const parts = groupPath.split('/');
      return {
        path: groupPath,
        label: parts[parts.length - 1],
        depth: parts.length - 1,
        count
      };
    });
  }

  function filterVaultEntries(entries, { scope = 'all', group = '', query = '' } = {}) {
    const list = Array.isArray(entries) ? entries : [];
    const q = String(query || '').trim().toLowerCase();

    const scoped = list.filter((e) => {
      if (!e || typeof e !== 'object') return false;
      const kind = e.kind || 'credential';
      if (scope === 'session_passwords') return kind === 'password';
      if (kind !== 'credential') return false;
      if (scope === 'favorites') return Boolean(e.favorite);
      if (scope === 'group' && group) {
        const g = normalizeGroupPath(e.group, 'General');
        const target = normalizeGroupPath(group, '');
        return g === target || g.startsWith(`${target}/`);
      }
      return true;
    });

    const filtered = q
      ? scoped.filter((e) => {
          const hay = [
            e.name,
            e.group,
            e.username,
            e.url,
            e.notes,
            e.servername,
            e.protocol
          ].filter(Boolean).join(' ').toLowerCase();
          return hay.includes(q);
        })
      : scoped;

    return [...filtered].sort((a, b) => {
      const favDiff = Number(Boolean(b.favorite)) - Number(Boolean(a.favorite));
      if (favDiff !== 0) return favDiff;
      return String(a.name || a.servername || '').localeCompare(String(b.name || b.servername || ''), undefined, { sensitivity: 'base' });
    });
  }

  function randomIntBelow(max) {
    if (max <= 1) return 0;
    if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      const limit = Math.floor(0x100000000 / max) * max;
      let r = 0;
      do {
        globalThis.crypto.getRandomValues(buf);
        r = buf[0];
      } while (r >= limit);
      return r % max;
    }
    try {
      // eslint-disable-next-line global-require
      const nodeCrypto = require('crypto');
      return nodeCrypto.randomInt(0, max);
    } catch {
      return Math.floor(Math.random() * max);
    }
  }

  function generateSecurePassword(opts = {}) {
    const length = Math.min(64, Math.max(8, Math.round(Number(opts.length) || 20)));
    const excludeAmbiguous = Boolean(opts.excludeAmbiguous);
    const stripAmbiguous = (s) => (excludeAmbiguous ? s.replace(/[Il1O0]/g, '') : s);

    const pools = [];
    if (opts.upper !== false) pools.push(stripAmbiguous('ABCDEFGHIJKLMNOPQRSTUVWXYZ'));
    if (opts.lower !== false) pools.push(stripAmbiguous('abcdefghijklmnopqrstuvwxyz'));
    if (opts.digits !== false) pools.push(stripAmbiguous('0123456789'));
    if (opts.symbols !== false) pools.push('!@#$%^&*()-_=+[]{}');

    const activePools = pools.filter((p) => p.length > 0);
    if (activePools.length === 0) {
      activePools.push(stripAmbiguous('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'));
    }

    const combined = activePools.join('');
    const chars = [];
    for (const pool of activePools) {
      if (chars.length < length) {
        chars.push(pool[randomIntBelow(pool.length)]);
      }
    }
    while (chars.length < length) {
      chars.push(combined[randomIntBelow(combined.length)]);
    }

    for (let i = chars.length - 1; i > 0; i--) {
      const j = randomIntBelow(i + 1);
      const tmp = chars[i];
      chars[i] = chars[j];
      chars[j] = tmp;
    }
    return chars.join('');
  }

  function parseVaultImportJson(rawText) {
    if (!rawText || typeof rawText !== 'string') return [];
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return [];
    }
    const arr = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.entries)
        ? parsed.entries
        : Array.isArray(parsed?.credentials)
          ? parsed.credentials
          : [];
    const out = [];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      if (!item.name && !item.title && !item.servername && !item.username) continue;
      const norm = normalizeVaultEntry(item);
      if (norm) out.push(norm);
    }
    return out;
  }

  function renameGroupInEntries(entries, oldGroup, newGroup) {
    const oldClean = normalizeGroupPath(oldGroup, '');
    const newClean = normalizeGroupPath(newGroup, 'General');
    if (!oldClean || oldClean === newClean) return Array.isArray(entries) ? entries : [];
    const prefix = `${oldClean}/`;
    return (Array.isArray(entries) ? entries : []).map((e) => {
      if (!e || (e.kind || 'credential') !== 'credential') return e;
      const g = normalizeGroupPath(e.group, 'General');
      if (g === oldClean) return { ...e, group: newClean };
      if (g.startsWith(prefix)) return { ...e, group: `${newClean}/${g.slice(prefix.length)}` };
      return e;
    });
  }

  function deleteGroupInEntries(entries, targetGroup, deleteEntries = false) {
    const targetClean = normalizeGroupPath(targetGroup, '');
    if (!targetClean) return Array.isArray(entries) ? entries : [];
    const prefix = `${targetClean}/`;
    const list = Array.isArray(entries) ? entries : [];
    if (deleteEntries) {
      return list.filter((e) => {
        if (!e || (e.kind || 'credential') !== 'credential') return true;
        const g = normalizeGroupPath(e.group, 'General');
        return g !== targetClean && !g.startsWith(prefix);
      });
    }
    return list.map((e) => {
      if (!e || (e.kind || 'credential') !== 'credential') return e;
      const g = normalizeGroupPath(e.group, 'General');
      if (g === targetClean || g.startsWith(prefix)) {
        return { ...e, group: 'General' };
      }
      return e;
    });
  }

  return {
    normalizeGroupPath,
    normalizeVaultEntry,
    collectVaultGroups,
    filterVaultEntries,
    generateSecurePassword,
    parseVaultImportJson,
    renameGroupInEntries,
    deleteGroupInEntries
  };
});
