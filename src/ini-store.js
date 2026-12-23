const fs = require('fs');
const path = require('path');

function normalizeBrowserType(val, fallback = 'sftp') {
  if (val === 'none') return 'none';
  if (val === 'sftp' || val === 'scp') return 'sftp';
  return fallback;
}

function normalizeSessionBrowserType(session) {
  if (!session || typeof session !== 'object') return session;
  if (session.browserType === 'scp') {
    return { ...session, browserType: 'sftp' };
  }
  return session;
}

function createEmptyPortableStore() {
  return {
    settings: null,
    sessions: null,
    folders: null,
    folderIcons: null,
    customIcons: null,
    sessionPresets: null,
    lastSessions: null,
    masterKey: null,
    credentials: null,
    knownHosts: null,
    tunnels: null,
    snippets: null,
    highlightRules: null
  };
}

function serializeNovaXIni(store) {
  const lines = [
    '; NovaX Portable Configuration',
    '; Keep NovaX.ini in the same folder as NovaX.exe to carry sessions, settings, themes, and credentials.',
    '[NovaX]',
    'version=1',
    `updatedAt=${new Date().toISOString()}`,
    ''
  ];

  const writeObjectEntries = (sectionName, obj) => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    lines.push(`[${sectionName}]`);
    for (const [k, v] of Object.entries(obj)) {
      if (v === undefined) continue;
      const safeKey = String(k).replace(/[\r\n=]/g, '_');
      lines.push(`${safeKey}=${JSON.stringify(v)}`);
    }
    lines.push('');
  };

  const writeArrayEntries = (sectionName, arr) => {
    if (!Array.isArray(arr)) return;
    lines.push(`[${sectionName}]`);
    lines.push(`count=${arr.length}`);
    arr.forEach((item, idx) => {
      lines.push(`item_${idx}=${JSON.stringify(item)}`);
    });
    lines.push('');
  };

  const writePayloadEntry = (sectionName, val) => {
    if (val === null || val === undefined) return;
    lines.push(`[${sectionName}]`);
    lines.push(`data=${JSON.stringify(val)}`);
    lines.push('');
  };

  writeObjectEntries('Settings', store.settings);
  writeArrayEntries('Sessions', store.sessions);
  writeArrayEntries('Folders', store.folders);
  writePayloadEntry('FolderIcons', store.folderIcons);
  writeArrayEntries('CustomIcons', store.customIcons);
  writePayloadEntry('SessionPresets', store.sessionPresets);
  writeArrayEntries('LastSessions', store.lastSessions);
  writePayloadEntry('MasterKey', store.masterKey);
  writePayloadEntry('Credentials', store.credentials);
  writePayloadEntry('KnownHosts', store.knownHosts);
  writeArrayEntries('Tunnels', store.tunnels);
  writeArrayEntries('Snippets', store.snippets);
  writePayloadEntry('HighlightRules', store.highlightRules);

  return lines.join('\r\n');
}

function parseNovaXIni(rawText) {
  const store = createEmptyPortableStore();
  if (!rawText || typeof rawText !== 'string') return store;

  const sections = {};
  let current = '';
  for (const rawLine of rawText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith(';') || trimmed.startsWith('#')) continue;
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      current = trimmed.slice(1, -1).trim();
      if (!sections[current]) sections[current] = [];
      continue;
    }
    if (current) {
      const eq = rawLine.indexOf('=');
      if (eq > 0) {
        const k = rawLine.slice(0, eq).trim();
        const v = rawLine.slice(eq + 1).trim();
        sections[current].push([k, v]);
      }
    }
  }

  const parseJsonSafe = (str, fallback = undefined) => {
    try {
      return JSON.parse(str);
    } catch {
      return fallback;
    }
  };

  const readArraySection = (name) => {
    const entries = sections[name];
    if (!entries) return null;
    const items = [];
    for (const [k, v] of entries) {
      if (k.startsWith('item_')) {
        const parsed = parseJsonSafe(v);
        if (parsed !== undefined) items.push(parsed);
      }
    }
    return items;
  };

  const readPayloadSection = (name) => {
    const entries = sections[name];
    if (!entries) return null;
    const found = entries.find(([k]) => k === 'data');
    return found ? parseJsonSafe(found[1], null) : null;
  };

  if (sections.Settings) {
    const obj = {};
    for (const [k, v] of sections.Settings) {
      obj[k] = parseJsonSafe(v, v);
    }
    store.settings = obj;
  }

  const rawSessions = readArraySection('Sessions');
  store.sessions = Array.isArray(rawSessions) ? rawSessions.map(normalizeSessionBrowserType) : rawSessions;

  store.folders = readArraySection('Folders');
  store.folderIcons = readPayloadSection('FolderIcons');
  store.customIcons = readArraySection('CustomIcons');

  const rawPresets = readPayloadSection('SessionPresets');
  if (rawPresets && typeof rawPresets === 'object' && !Array.isArray(rawPresets)) {
    const normalizedPresets = {};
    for (const [k, v] of Object.entries(rawPresets)) {
      normalizedPresets[k] = normalizeSessionBrowserType(v);
    }
    store.sessionPresets = normalizedPresets;
  } else {
    store.sessionPresets = rawPresets;
  }

  const rawLastSessions = readArraySection('LastSessions');
  store.lastSessions = Array.isArray(rawLastSessions) ? rawLastSessions.map(normalizeSessionBrowserType) : rawLastSessions;

  store.masterKey = readPayloadSection('MasterKey');
  store.credentials = readPayloadSection('Credentials');
  store.knownHosts = readPayloadSection('KnownHosts');
  store.tunnels = readArraySection('Tunnels');
  store.snippets = readArraySection('Snippets');
  store.highlightRules = readPayloadSection('HighlightRules');

  return store;
}

function createIniStoreManager({
  getPreferredPath,
  getFallbackPath,
  debounceMs = 250,
  onFirstLoad = null,
  onDiskWrite = null
}) {
  let storeCache = null;
  let activeIniFilePath = null;
  let pendingTimer = null;
  let dirty = false;

  const writeDiskNow = (store) => {
    const serialized = serializeNovaXIni(store);
    const candidates = [getPreferredPath(), getFallbackPath()].filter(Boolean);
    for (const targetFile of candidates) {
      try {
        const dir = path.dirname(targetFile);
        fs.mkdirSync(dir, { recursive: true });
        const tmpFile = `${targetFile}.tmp`;
        try {
          fs.writeFileSync(tmpFile, serialized, 'utf8');
          fs.renameSync(tmpFile, targetFile);
        } catch {
          try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch {}
          fs.writeFileSync(targetFile, serialized, 'utf8');
        }
        activeIniFilePath = targetFile;
        dirty = false;
        if (typeof onDiskWrite === 'function') onDiskWrite(targetFile);
        return targetFile;
      } catch {}
    }
    return null;
  };

  const clearPendingTimer = () => {
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
  };

  const flushSync = (force = true) => {
    clearPendingTimer();
    if (!storeCache) return null;
    if (!force && !dirty) return activeIniFilePath;
    return writeDiskNow(storeCache);
  };

  const scheduleWrite = () => {
    if (!storeCache) return;
    dirty = true;
    clearPendingTimer();
    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      if (storeCache && dirty) {
        writeDiskNow(storeCache);
      }
    }, Math.max(0, Number(debounceMs) || 0));
    if (typeof pendingTimer.unref === 'function') {
      pendingTimer.unref();
    }
  };

  const getStore = () => {
    if (storeCache) return storeCache;

    const candidates = [getPreferredPath(), getFallbackPath()].filter(Boolean);
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        try {
          const parsed = parseNovaXIni(fs.readFileSync(candidate, 'utf8'));
          storeCache = parsed;
          activeIniFilePath = candidate;
          if (typeof onFirstLoad === 'function' && onFirstLoad(storeCache, true)) {
            flushSync(true);
          }
          return storeCache;
        } catch {}
      }
    }

    storeCache = createEmptyPortableStore();
    if (typeof onFirstLoad === 'function') {
      onFirstLoad(storeCache, false);
    }
    flushSync(true);
    return storeCache;
  };

  const hasPendingWrite = () => Boolean(pendingTimer) || dirty;
  const getActiveIniPath = () => activeIniFilePath;

  return {
    getStore,
    getActiveIniPath,
    scheduleWrite,
    flushSync,
    hasPendingWrite
  };
}

module.exports = {
  normalizeBrowserType,
  normalizeSessionBrowserType,
  createEmptyPortableStore,
  serializeNovaXIni,
  parseNovaXIni,
  createIniStoreManager
};
