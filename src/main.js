const { app, BrowserWindow, ipcMain, dialog, Menu, nativeImage, shell, net: electronNet } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const https = require('https');
const crypto = require('crypto');
const { spawn, exec } = require('child_process');
const { Client: SshClient, utils: sshUtils } = require('ssh2');
const highlightEngine = require('./highlight-engine');

const hostAppDataDir = (() => {
  try {
    return app.getPath('appData');
  } catch {
    return process.env.APPDATA || os.tmpdir();
  }
})();

// In packaged portable builds, keep Electron/Chromium internal cache in OS Temp
// so no GPUCache / Network / Local Storage folders clutter the .exe directory or host %APPDATA%.
if (app.isPackaged) {
  try {
    const runtimeCacheDir = path.join(os.tmpdir(), 'NovaX_Runtime');
    fs.mkdirSync(runtimeCacheDir, { recursive: true });
    app.setPath('userData', runtimeCacheDir);
    app.setPath('sessionData', runtimeCacheDir);
  } catch {}
}

let nodePty = null;
try {
  const unpackedPty = path.join(process.resourcesPath || '', 'app.asar.unpacked', 'node_modules', 'node-pty');
  nodePty = app.isPackaged && fs.existsSync(unpackedPty)
    ? require(unpackedPty)
    : require('node-pty');
} catch (_err) {
  nodePty = null;
}

let mainWindow = null;
const terminals = new Map();
let lastNetSample = { rx: 0, tx: 0, ts: Date.now() };
let lastCpuInfo = os.cpus();

function getPortableBaseDir() {
  if (process.env.NOVAX_PORTABLE_DIR) {
    return path.resolve(process.env.NOVAX_PORTABLE_DIR);
  }
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return path.resolve(process.env.PORTABLE_EXECUTABLE_DIR);
  }
  if (app.isPackaged) {
    return path.dirname(process.execPath);
  }
  return path.join(hostAppDataDir, 'NovaX');
}

function getPreferredIniPath() {
  return path.join(getPortableBaseDir(), 'NovaX.ini');
}

function getFallbackIniPath() {
  return path.join(os.homedir(), 'Documents', 'NovaX', 'NovaX.ini');
}

function resolvePortableFilePath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return '';
  const trimmed = rawPath.trim();
  if (!trimmed) return '';
  const baseDir = getPortableBaseDir();
  if (!path.isAbsolute(trimmed)) {
    const relCandidate = path.resolve(baseDir, trimmed);
    if (fs.existsSync(relCandidate)) return relCandidate;
  }
  if (fs.existsSync(trimmed)) return trimmed;
  const byNameBesideExe = path.join(baseDir, path.basename(trimmed));
  if (fs.existsSync(byNameBesideExe)) return byNameBesideExe;
  const byNameInKeys = path.join(baseDir, 'keys', path.basename(trimmed));
  if (fs.existsSync(byNameInKeys)) return byNameInKeys;
  return trimmed;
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
  store.sessions = readArraySection('Sessions');
  store.folders = readArraySection('Folders');
  store.folderIcons = readPayloadSection('FolderIcons');
  store.customIcons = readArraySection('CustomIcons');
  store.sessionPresets = readPayloadSection('SessionPresets');
  store.lastSessions = readArraySection('LastSessions');
  store.masterKey = readPayloadSection('MasterKey');
  store.credentials = readPayloadSection('Credentials');
  store.knownHosts = readPayloadSection('KnownHosts');
  store.tunnels = readArraySection('Tunnels');
  store.snippets = readArraySection('Snippets');
  store.highlightRules = readPayloadSection('HighlightRules');

  return store;
}

let portableStoreCache = null;
let activeIniFilePath = null;

function writePortableStoreToDisk(store) {
  const serialized = serializeNovaXIni(store);
  const candidates = [getPreferredIniPath(), getFallbackIniPath()];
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
      return targetFile;
    } catch {}
  }
  return null;
}

function getPortableStore() {
  if (portableStoreCache) return portableStoreCache;

  const preferredIni = getPreferredIniPath();
  const fallbackIni = getFallbackIniPath();

  if (fs.existsSync(preferredIni)) {
    try {
      portableStoreCache = parseNovaXIni(fs.readFileSync(preferredIni, 'utf8'));
      activeIniFilePath = preferredIni;
      if (ensureStoreSecretsProtected(portableStoreCache)) {
        writePortableStoreToDisk(portableStoreCache);
      }
      return portableStoreCache;
    } catch {}
  }

  if (fs.existsSync(fallbackIni)) {
    try {
      portableStoreCache = parseNovaXIni(fs.readFileSync(fallbackIni, 'utf8'));
      activeIniFilePath = fallbackIni;
      if (ensureStoreSecretsProtected(portableStoreCache)) {
        writePortableStoreToDisk(portableStoreCache);
      }
      return portableStoreCache;
    } catch {}
  }

  portableStoreCache = createEmptyPortableStore();
  portableStoreCache.sessions = [];
  portableStoreCache.folders = [];
  portableStoreCache.settings = getDefaultSettings();
  portableStoreCache.credentials = encryptJsonWithMode([], getPortableVaultKey(), 'portable');
  writePortableStoreToDisk(portableStoreCache);
  return portableStoreCache;
}

const FILE_TO_STORE_KEY = {
  'sessions.json': 'sessions',
  'last_sessions.json': 'lastSessions',
  'folders.json': 'folders',
  'folder_icons.json': 'folderIcons',
  'custom_icons.json': 'customIcons',
  'session_presets.json': 'sessionPresets',
  'settings.json': 'settings',
  'master_key.json': 'masterKey',
  'credentials.json': 'credentials',
  'known_hosts.json': 'knownHosts',
  'tunnels.json': 'tunnels',
  'snippets.json': 'snippets',
  'highlight_rules.json': 'highlightRules'
};

function readStoreSection(fileName, getDefaults) {
  const key = FILE_TO_STORE_KEY[fileName] || fileName;
  const store = getPortableStore();
  if (store[key] === null || store[key] === undefined) {
    const defaults = getDefaults();
    store[key] = defaults;
    writePortableStoreToDisk(store);
    return defaults;
  }
  return store[key];
}

function writeStoreSection(fileName, value) {
  const key = FILE_TO_STORE_KEY[fileName] || fileName;
  const store = getPortableStore();
  store[key] = value;
  writePortableStoreToDisk(store);
  return value;
}

function readJsonList(fileName, getDefaults) {
  const val = readStoreSection(fileName, getDefaults);
  return Array.isArray(val) ? val : getDefaults();
}

function writeJsonList(fileName, list) {
  writeStoreSection(fileName, Array.isArray(list) ? list : []);
}

function getDefaultSessions() {
  return [];
}

const loadSessions = () => {
  const rawList = readJsonList('sessions.json', getDefaultSessions);
  return rawList.map((s) => unprotectSessionSecrets(s));
};
const saveSessions = (list) => {
  const existingRaw = getPortableStore().sessions;
  const existingMap = new Map(
    (Array.isArray(existingRaw) ? existingRaw : [])
      .filter((s) => s && s.id)
      .map((s) => [s.id, s])
  );
  const protectedList = (Array.isArray(list) ? list : []).map((s) =>
    protectSessionSecrets(s, s?.id ? existingMap.get(s.id) : null)
  );
  writeJsonList('sessions.json', protectedList);
};
const loadLastSessions = () => readJsonList('last_sessions.json', () => []);
const saveLastSessions = (list) => {
  const clean = (Array.isArray(list) ? list : []).map((s) => stripSessionSecrets(s));
  writeJsonList('last_sessions.json', clean);
};
function normalizeFolderPath(raw) {
  return String(raw || '')
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => seg.trim())
    .filter(Boolean)
    .join('/');
}

const loadFolders = () => {
  const saved = readJsonList('folders.json', () => []);
  const sessions = loadSessions();
  const merged = new Set();
  const addWithAncestors = (rawPath) => {
    const clean = normalizeFolderPath(rawPath);
    if (!clean) return;
    const parts = clean.split('/');
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      merged.add(acc);
    }
  };
  for (const f of saved) addWithAncestors(f);
  for (const s of sessions) {
    if (s.folder) addWithAncestors(s.folder);
  }
  return [...merged];
};
const saveFolders = (list) => {
  const normalized = list.map(normalizeFolderPath).filter(Boolean);
  writeJsonList('folders.json', [...new Set(normalized)]);
};
const loadFolderIcons = () => {
  const parsed = readStoreSection('folder_icons.json', () => ({}));
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
};
const saveFolderIcons = (map) => {
  const clean = map && typeof map === 'object' && !Array.isArray(map) ? map : {};
  writeStoreSection('folder_icons.json', clean);
  return clean;
};
const loadCustomIcons = () => readJsonList('custom_icons.json', () => []);
const saveCustomIcons = (list) => writeJsonList('custom_icons.json', list);
function getDefaultCredentials() {
  return [];
}

let masterKeyBuffer = null;
let cachedSettings = null;

const MXTCOLOR_KEYS = [
  'Black', 'BoldBlack', 'Red', 'BoldRed', 'Green', 'BoldGreen',
  'Yellow', 'BoldYellow', 'Blue', 'BoldBlue', 'Magenta', 'BoldMagenta',
  'Cyan', 'BoldCyan', 'White', 'BoldWhite',
  'ForegroundColour', 'BackgroundColour', 'CursorColour'
];

function resolveDefaultDocumentsDir() {
  try {
    const docs = app.getPath('documents');
    if (docs && fs.existsSync(docs)) return docs;
  } catch {}
  const oneDriveCandidates = [
    process.env.OneDriveCommercial,
    process.env.OneDriveConsumer,
    process.env.OneDrive
  ]
    .filter(Boolean)
    .map((base) => path.join(base, 'Documents'));
  for (const candidate of oneDriveCandidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  const stdDocs = path.join(os.homedir(), 'Documents');
  if (fs.existsSync(stdDocs)) return stdDocs;
  return os.homedir();
}

function ensureLogDirectoryPrepared(settingsObj) {
  if (!settingsObj || typeof settingsObj !== 'object') return;
  const homeDir = (settingsObj.terminalHomeDir || '').trim() || resolveDefaultDocumentsDir();
  settingsObj.terminalHomeDir = homeDir;
  const logDir = (settingsObj.logDirectory || '').trim() || path.join(homeDir, 'NovaX_Logs');
  settingsObj.logDirectory = logDir;
  if (settingsObj.logTerminalOutput !== false) {
    try {
      fs.mkdirSync(logDir, { recursive: true });
    } catch {}
  }
}

function getDefaultTerminalColors() {
  return {
    Black: '#1e1e1e',
    BoldBlack: '#808080',
    Red: '#ff6060',
    BoldRed: '#ff8080',
    Green: '#0eb16c',
    BoldGreen: '#18ed93',
    Yellow: '#bebe12',
    BoldYellow: '#dedc12',
    Blue: '#1296be',
    BoldBlue: '#1bbae9',
    Magenta: '#ff4dff',
    BoldMagenta: '#ff7dff',
    Cyan: '#54ccef',
    BoldCyan: '#8eddf4',
    White: '#cccccc',
    BoldWhite: '#cccccc',
    ForegroundColour: '#ececec',
    BackgroundColour: '#1e1e1e',
    CursorColour: '#b4b4c0'
  };
}

function parseColorTokenToHex(val) {
  if (!val) return null;
  const s = String(val).trim().replace(/^["']|["'],?$/g, '').trim();
  const rgbMatch = s.match(/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/);
  if (rgbMatch) {
    const [r, g, b] = [rgbMatch[1], rgbMatch[2], rgbMatch[3]].map((n) => Math.max(0, Math.min(255, Number(n))));
    return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  }
  const hex6 = s.match(/^#?([0-9a-fA-F]{6})$/);
  if (hex6) return `#${hex6[1].toLowerCase()}`;
  const hex3 = s.match(/^#([0-9a-fA-F]{3})$/);
  if (hex3) {
    return `#${hex3[1].split('').map((c) => c + c).join('').toLowerCase()}`;
  }
  const xrgb = s.match(/^rgb:([0-9a-fA-F]{2,4})\/([0-9a-fA-F]{2,4})\/([0-9a-fA-F]{2,4})$/i);
  if (xrgb) {
    return `#${[xrgb[1], xrgb[2], xrgb[3]].map((h) => h.slice(0, 2).toLowerCase()).join('')}`;
  }
  return null;
}

function hexToRgbTriplet(hex) {
  const clean = parseColorTokenToHex(hex) || '#000000';
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  return `${r},${g},${b}`;
}

function parseColorThemeContent(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // 1. Try JSON (Windows Terminal / iTerm / NovaX JSON scheme)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      let obj = JSON.parse(trimmed);
      if (Array.isArray(obj)) obj = obj[0];
      else if (obj && Array.isArray(obj.schemes) && obj.schemes.length) obj = obj.schemes[0];
      if (obj && typeof obj === 'object') {
        const jsonMap = {
          Black: obj.Black || obj.black,
          BoldBlack: obj.BoldBlack || obj.brightBlack,
          Red: obj.Red || obj.red,
          BoldRed: obj.BoldRed || obj.brightRed,
          Green: obj.Green || obj.green,
          BoldGreen: obj.BoldGreen || obj.brightGreen,
          Yellow: obj.Yellow || obj.yellow,
          BoldYellow: obj.BoldYellow || obj.brightYellow,
          Blue: obj.Blue || obj.blue,
          BoldBlue: obj.BoldBlue || obj.brightBlue,
          Magenta: obj.Magenta || obj.purple || obj.magenta,
          BoldMagenta: obj.BoldMagenta || obj.brightPurple || obj.brightMagenta,
          Cyan: obj.Cyan || obj.cyan,
          BoldCyan: obj.BoldCyan || obj.brightCyan,
          White: obj.White || obj.white,
          BoldWhite: obj.BoldWhite || obj.brightWhite,
          ForegroundColour: obj.ForegroundColour || obj.foreground,
          BackgroundColour: obj.BackgroundColour || obj.background,
          CursorColour: obj.CursorColour || obj.cursorColor || obj.cursor
        };
        const out = { ...getDefaultTerminalColors() };
        let hits = 0;
        for (const k of MXTCOLOR_KEYS) {
          const hex = parseColorTokenToHex(jsonMap[k]);
          if (hex) {
            out[k] = hex;
            hits++;
          }
        }
        if (hits >= 3) return { colors: out, embeddedName: typeof obj.name === 'string' ? obj.name.trim() : '' };
      }
    } catch {}
  }

  // 2. Try .ini or Xresources (.xres / .txt)
  const out = { ...getDefaultTerminalColors() };
  let hits = 0;
  const xresIndexMap = [
    'Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White',
    'BoldBlack', 'BoldRed', 'BoldGreen', 'BoldYellow', 'BoldBlue', 'BoldMagenta', 'BoldCyan', 'BoldWhite'
  ];
  const keyLookup = new Map(MXTCOLOR_KEYS.map((k) => [k.toLowerCase(), k]));
  keyLookup.set('foregroundcolor', 'ForegroundColour');
  keyLookup.set('backgroundcolor', 'BackgroundColour');
  keyLookup.set('cursorcolor', 'CursorColour');

  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';') || line.startsWith('!') || line.startsWith('[')) continue;

    const eqIdx = line.indexOf('=');
    if (eqIdx > 0) {
      const rawKey = line.slice(0, eqIdx).trim().toLowerCase();
      const rawVal = line.slice(eqIdx + 1).trim();
      const canonical = keyLookup.get(rawKey);
      if (canonical) {
        const hex = parseColorTokenToHex(rawVal);
        if (hex) {
          out[canonical] = hex;
          hits++;
          continue;
        }
      }
    }

    const colIdx = line.indexOf(':');
    if (colIdx > 0) {
      const rawKey = line.slice(0, colIdx).trim().replace(/^[*.]+/, '').replace(/^.*\./, '').toLowerCase();
      const rawVal = line.slice(colIdx + 1).trim();
      let canonical = keyLookup.get(rawKey);
      if (!canonical) {
        if (rawKey === 'foreground') canonical = 'ForegroundColour';
        else if (rawKey === 'background') canonical = 'BackgroundColour';
        else if (rawKey === 'cursorcolor' || rawKey === 'cursor') canonical = 'CursorColour';
        else if (rawKey === 'purple') canonical = 'Magenta';
        else if (rawKey === 'brightpurple') canonical = 'BoldMagenta';
        else {
          const m = rawKey.match(/^color(\d{1,2})$/);
          if (m && Number(m[1]) < 16) canonical = xresIndexMap[Number(m[1])];
          else {
            const camelMatch = MXTCOLOR_KEYS.find((k) => k.toLowerCase() === rawKey.replace('bright', 'bold'));
            if (camelMatch) canonical = camelMatch;
          }
        }
      }
      if (canonical) {
        const hex = parseColorTokenToHex(rawVal);
        if (hex) {
          out[canonical] = hex;
          hits++;
        }
      }
    }
  }

  return hits >= 3 ? { colors: out, embeddedName: '' } : null;
}

function getDefaultSettings() {
  const defaultHomeDir = resolveDefaultDocumentsDir();
  return {
    terminalHomeDir: defaultHomeDir,
    defaultTextEditor: '<NovaX Text Editor>',
    defaultShell: 'powershell.exe',
    fontFamily: 'Consolas',
    fontSize: 14,
    colorScheme: 'Dark background / Light text',
    terminalColors: getDefaultTerminalColors(),
    cursorType: 'block',
    boldAsBright: true,
    customColorThemes: {},
    scrollback: 5000,
    cursorBlink: false,
    syntaxHighlight: 'standard',
    highlightEnabled: true,
    activeHighlightSetId: 'builtin-linux-logs',
    pasteRightClick: true,
    pasteWarnMultiline: true,
    closePrompt: false,
    logTerminalOutput: true,
    logDirectory: path.join(defaultHomeDir, 'NovaX_Logs'),
    logFilename: '<default>',
    logType: 'printable',
    backspaceCtrlH: false,
    useWindowsPath: true,
    promptType: 'standard',
    followFolder: true,
    savePasswordsMode: 'ask',
    savePassphrases: false,
    sshEnableBrowser: false,
    sshAutoSwitchBrowser: true,
    sshRemoteMonitoring: true,
    sshPreserveDates: true,
    sshDefaultLogin: '',
    sshCompression: false,
    sshKeepalive: true,
    sshDisplayBanner: true,
    osUsername: os.userInfo().username || ''
  };
}

function loadSessionPresets() {
  const parsed = readStoreSection('session_presets.json', () => ({}));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const out = {};
  for (const [k, v] of Object.entries(parsed)) {
    out[k] = v && typeof v === 'object' ? unprotectSessionSecrets(v) : v;
  }
  return out;
}

function saveAllSessionPresets(presetsObj) {
  const existingRaw = getPortableStore().sessionPresets || {};
  const protectedObj = {};
  for (const [k, v] of Object.entries(presetsObj || {})) {
    protectedObj[k] = v && typeof v === 'object' ? protectSessionSecrets(v, existingRaw[k]) : v;
  }
  writeStoreSection('session_presets.json', protectedObj);
  return presetsObj;
}

function saveSessionPreset(type, preset) {
  const current = loadSessionPresets();
  if (!type) return current;
  if (preset === null) {
    delete current[type];
  } else {
    current[type] = preset;
  }
  saveAllSessionPresets(current);
  return current;
}

function loadSettings() {
  try {
    const rawSettings = readStoreSection('settings.json', getDefaultSettings);
    if (rawSettings && typeof rawSettings === 'object' && !Array.isArray(rawSettings)) {
      const loaded = { ...getDefaultSettings(), ...rawSettings };
      if (loaded.terminalHomeDir && !fs.existsSync(loaded.terminalHomeDir)) {
        loaded.terminalHomeDir = resolveDefaultDocumentsDir();
      }
      loaded.terminalColors = { ...getDefaultTerminalColors(), ...(loaded.terminalColors || {}) };
      if (!loaded.customColorThemes || typeof loaded.customColorThemes !== 'object' || Array.isArray(loaded.customColorThemes)) {
        loaded.customColorThemes = {};
      }
      // One-time migration from legacy syntaxHighlight setting
      if (rawSettings.activeHighlightSetId === undefined && rawSettings.highlightEnabled === undefined && rawSettings.syntaxHighlight) {
        if (rawSettings.syntaxHighlight === 'none') {
          loaded.highlightEnabled = false;
        } else if (rawSettings.syntaxHighlight === 'cisco') {
          loaded.highlightEnabled = true;
          loaded.activeHighlightSetId = 'builtin-network-cisco';
        } else {
          loaded.highlightEnabled = true;
          loaded.activeHighlightSetId = 'builtin-linux-logs';
        }
      }
      ensureLogDirectoryPrepared(loaded);
      cachedSettings = loaded;
      return cachedSettings;
    }
  } catch {}
  cachedSettings = getDefaultSettings();
  ensureLogDirectoryPrepared(cachedSettings);
  return cachedSettings;
}

function saveSettings(settings) {
  const merged = { ...getDefaultSettings(), ...(settings || {}) };
  ensureLogDirectoryPrepared(merged);
  writeStoreSection('settings.json', merged);
  cachedSettings = merged;
  return merged;
}

function loadHighlightRuleSets() {
  const raw = readStoreSection('highlight_rules.json', () => highlightEngine.getBuiltinRuleSets());
  return highlightEngine.normalizeRuleSets(raw);
}

function saveHighlightRuleSets(ruleSets) {
  const normalized = highlightEngine.normalizeRuleSets(ruleSets);
  writeStoreSection('highlight_rules.json', normalized);
  return normalized;
}

function loadMasterMeta() {
  const meta = readStoreSection('master_key.json', () => ({ enabled: false }));
  return meta && typeof meta === 'object' && !Array.isArray(meta) ? meta : { enabled: false };
}

function saveMasterMeta(meta) {
  writeStoreSection('master_key.json', meta || { enabled: false });
}

function deriveMasterKey(password, saltHex) {
  return crypto.scryptSync(String(password), Buffer.from(saltHex, 'hex'), 32);
}

function computeVerifierHash(keyBuf) {
  return crypto.createHmac('sha256', keyBuf).update('novax-master-verify').digest('hex');
}

function verifyMasterPassword(password, meta) {
  if (!meta?.enabled || !meta.salt || !meta.verifierHash) return null;
  const candidate = deriveMasterKey(password, meta.salt);
  const candidateHash = computeVerifierHash(candidate);
  const a = Buffer.from(candidateHash, 'hex');
  const b = Buffer.from(meta.verifierHash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return candidate;
}

let portableVaultKeyCache = null;

function getPortableVaultKey() {
  if (!portableVaultKeyCache) {
    // Portable cross-machine AES-256 key so secrets are never stored in plaintext in NovaX.ini
    portableVaultKeyCache = crypto.scryptSync(
      'NovaX::PortableVault::v1::8f3c91a4e72b50d6',
      'novax-ini-secret-salt-2026',
      32
    );
  }
  return portableVaultKeyCache;
}

function encryptJson(obj, keyBuf) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    encrypted: true,
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    data: enc.toString('hex')
  };
}

function encryptJsonWithMode(obj, keyBuf, mode) {
  return { ...encryptJson(obj, keyBuf), mode };
}

function decryptJson(payload, keyBuf) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, Buffer.from(payload.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(payload.tag, 'hex'));
  const dec = Buffer.concat([decipher.update(Buffer.from(payload.data, 'hex')), decipher.final()]);
  return JSON.parse(dec.toString('utf8'));
}

function isEncryptedToken(val) {
  return typeof val === 'string' && (val.startsWith('ENC1:') || val.startsWith('ENC2:'));
}

function encryptSecretString(rawVal, existingRawVal = '') {
  if (rawVal === null || rawVal === undefined) return '';
  const str = String(rawVal);
  const meta = getPortableStore().masterKey || { enabled: false };
  const masterEnabled = Boolean(meta?.enabled);

  // If Master Password is locked and incoming field is empty while disk holds an ENC2 token, preserve it.
  if (!str) {
    if (masterEnabled && !masterKeyBuffer && typeof existingRawVal === 'string' && existingRawVal.startsWith('ENC2:')) {
      return existingRawVal;
    }
    return '';
  }

  // Never double-encrypt a locked ENC2 token
  if (str.startsWith('ENC2:') && !masterKeyBuffer) {
    return str;
  }

  const plain = isEncryptedToken(str) ? decryptSecretString(str) : str;
  if (!plain) return '';

  const useMaster = masterEnabled && Boolean(masterKeyBuffer);
  const keyBuf = useMaster ? masterKeyBuffer : getPortableVaultKey();
  const prefix = useMaster ? 'ENC2' : 'ENC1';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${prefix}:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

function decryptSecretString(val) {
  if (typeof val !== 'string' || !val) return '';
  if (!val.startsWith('ENC1:') && !val.startsWith('ENC2:')) {
    return val;
  }
  const parts = val.split(':');
  if (parts.length !== 4) return '';
  const [prefix, ivB64, tagB64, dataB64] = parts;
  let keyBuf = null;
  if (prefix === 'ENC1') {
    keyBuf = getPortableVaultKey();
  } else if (prefix === 'ENC2') {
    if (!masterKeyBuffer) return '';
    keyBuf = masterKeyBuffer;
  } else {
    return '';
  }
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const dec = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    return '';
  }
}

function stripSessionSecrets(session) {
  if (!session || typeof session !== 'object') return session;
  const copy = { ...session };
  delete copy.password;
  delete copy.passphrase;
  if (copy.proxy && typeof copy.proxy === 'object') {
    copy.proxy = { ...copy.proxy };
    delete copy.proxy.password;
  }
  if (Array.isArray(copy.jumpHosts)) {
    copy.jumpHosts = copy.jumpHosts.map((jh) => {
      if (!jh || typeof jh !== 'object') return jh;
      const jc = { ...jh };
      delete jc.password;
      delete jc.passphrase;
      return jc;
    });
  }
  return copy;
}

function protectSessionSecrets(session, existingRaw = null) {
  if (!session || typeof session !== 'object') return session;
  const copy = { ...session };
  if ('password' in copy || existingRaw?.password) {
    copy.password = encryptSecretString(copy.password || '', existingRaw?.password || '');
  }
  if ('passphrase' in copy || existingRaw?.passphrase) {
    copy.passphrase = encryptSecretString(copy.passphrase || '', existingRaw?.passphrase || '');
  }
  if (copy.proxy && typeof copy.proxy === 'object') {
    copy.proxy = { ...copy.proxy };
    if ('password' in copy.proxy || existingRaw?.proxy?.password) {
      copy.proxy.password = encryptSecretString(copy.proxy.password || '', existingRaw?.proxy?.password || '');
    }
  }
  if (Array.isArray(copy.jumpHosts)) {
    const rawJumps = Array.isArray(existingRaw?.jumpHosts) ? existingRaw.jumpHosts : [];
    copy.jumpHosts = copy.jumpHosts.map((jh, idx) => {
      if (!jh || typeof jh !== 'object') return jh;
      const jc = { ...jh };
      const rj = rawJumps[idx] || {};
      if ('password' in jc || rj.password) {
        jc.password = encryptSecretString(jc.password || '', rj.password || '');
      }
      if ('passphrase' in jc || rj.passphrase) {
        jc.passphrase = encryptSecretString(jc.passphrase || '', rj.passphrase || '');
      }
      return jc;
    });
  }
  return copy;
}

function unprotectSessionSecrets(session) {
  if (!session || typeof session !== 'object') return session;
  const copy = { ...session };
  if (typeof copy.password === 'string' && copy.password) {
    copy.password = decryptSecretString(copy.password);
  }
  if (typeof copy.passphrase === 'string' && copy.passphrase) {
    copy.passphrase = decryptSecretString(copy.passphrase);
  }
  if (copy.proxy && typeof copy.proxy === 'object') {
    copy.proxy = { ...copy.proxy };
    if (typeof copy.proxy.password === 'string' && copy.proxy.password) {
      copy.proxy.password = decryptSecretString(copy.proxy.password);
    }
  }
  if (Array.isArray(copy.jumpHosts)) {
    copy.jumpHosts = copy.jumpHosts.map((jh) => {
      if (!jh || typeof jh !== 'object') return jh;
      const jc = { ...jh };
      if (typeof jc.password === 'string' && jc.password) {
        jc.password = decryptSecretString(jc.password);
      }
      if (typeof jc.passphrase === 'string' && jc.passphrase) {
        jc.passphrase = decryptSecretString(jc.passphrase);
      }
      return jc;
    });
  }
  return copy;
}

function hasPlaintextSessionSecret(obj) {
  if (!obj || typeof obj !== 'object') return false;
  const isPlain = (v) => typeof v === 'string' && v.length > 0 && !isEncryptedToken(v);
  if (isPlain(obj.password) || isPlain(obj.passphrase)) return true;
  if (obj.proxy && isPlain(obj.proxy.password)) return true;
  if (Array.isArray(obj.jumpHosts)) {
    for (const jh of obj.jumpHosts) {
      if (jh && (isPlain(jh.password) || isPlain(jh.passphrase))) return true;
    }
  }
  return false;
}

function ensureStoreSecretsProtected(store) {
  let dirty = false;
  if (!store || typeof store !== 'object') return false;

  if (Array.isArray(store.sessions)) {
    store.sessions = store.sessions.map((s) => {
      if (hasPlaintextSessionSecret(s)) {
        dirty = true;
        return protectSessionSecrets(s, s);
      }
      return s;
    });
  }

  if (store.sessionPresets && typeof store.sessionPresets === 'object' && !Array.isArray(store.sessionPresets)) {
    for (const [k, v] of Object.entries(store.sessionPresets)) {
      if (hasPlaintextSessionSecret(v)) {
        dirty = true;
        store.sessionPresets[k] = protectSessionSecrets(v, v);
      }
    }
  }

  if (Array.isArray(store.lastSessions)) {
    const cleaned = store.lastSessions.map((s) => {
      if (s && (s.password || s.passphrase || s.proxy?.password || (Array.isArray(s.jumpHosts) && s.jumpHosts.some((j) => j?.password || j?.passphrase)))) {
        dirty = true;
        return stripSessionSecrets(s);
      }
      return s;
    });
    store.lastSessions = cleaned;
  }

  if (Array.isArray(store.tunnels)) {
    store.tunnels = store.tunnels.map((t) => {
      if (hasPlaintextSessionSecret(t)) {
        dirty = true;
        return protectSessionSecrets(t, t);
      }
      return t;
    });
  }

  if (Array.isArray(store.credentials)) {
    store.credentials = encryptJsonWithMode(store.credentials, getPortableVaultKey(), 'portable');
    dirty = true;
  }

  return dirty;
}

function loadCredentials() {
  try {
    const raw = readStoreSection('credentials.json', () =>
      encryptJsonWithMode(getDefaultCredentials(), getPortableVaultKey(), 'portable')
    );
    if (raw && raw.encrypted) {
      if (raw.mode === 'portable') {
        return decryptJson(raw, getPortableVaultKey());
      }
      if (!masterKeyBuffer) return [];
      return decryptJson(raw, masterKeyBuffer);
    }
    if (Array.isArray(raw)) {
      // Auto-upgrade any legacy plaintext array to portable AES-256-GCM encryption
      saveCredentials(raw);
      return raw;
    }
    return getDefaultCredentials();
  } catch {
    return [];
  }
}

function saveCredentials(list) {
  const cleanList = Array.isArray(list) ? list : [];
  const meta = loadMasterMeta();
  if (meta?.enabled) {
    if (!masterKeyBuffer) {
      throw new Error('Credentials store is locked. Please unlock with your Master Password.');
    }
    writeStoreSection('credentials.json', encryptJsonWithMode(cleanList, masterKeyBuffer, 'master'));
  } else {
    writeStoreSection('credentials.json', encryptJsonWithMode(cleanList, getPortableVaultKey(), 'portable'));
  }
}

// Parse NovaX JSON sessions export
function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseSecureCrtXmlSessions(xmlText) {
  const text = String(xmlText || '');
  if (!text.trim()) return [];

  const tagRe = /<(\/?)(key|string|dword)\b([^>]*?)(\/?)>/gi;
  const stack = [];
  let inSessions = false;
  let sessionsDepth = -1;
  const imported = [];
  let match;

  while ((match = tagRe.exec(text)) !== null) {
    const isClose = match[1] === '/';
    const tag = match[2].toLowerCase();
    const attrs = match[3] || '';
    const isSelfClose = match[4] === '/';
    const nameMatch = attrs.match(/\bname="([^"]*)"/i);
    const attrName = nameMatch ? decodeXmlEntities(nameMatch[1]) : '';

    if (tag === 'key') {
      if (!isClose) {
        if (!inSessions && attrName === 'Sessions') {
          inSessions = true;
          sessionsDepth = stack.length;
        }
        const node = { name: attrName, props: {}, isSession: false };
        stack.push(node);
        if (isSelfClose) stack.pop();
      } else if (stack.length) {
        const popped = stack.pop();
        if (inSessions && stack.length === sessionsDepth) {
          inSessions = false;
          sessionsDepth = -1;
        } else if (inSessions && stack.length > sessionsDepth) {
          const p = popped.props;
          const host = String(p.Hostname || '').trim();
          const protoRaw = String(p['Protocol Name'] || '').trim().toUpperCase();
          if (host && (popped.isSession || protoRaw)) {
            let type = 'ssh';
            if (protoRaw.includes('TELNET')) type = 'telnet';
            else if (protoRaw === 'SFTP') type = 'sftp';
            const folderParts = stack.slice(sessionsDepth + 1).map((s) => s.name).filter(Boolean);
            const port = Number(p['[SSH2] Port'] || p.Port) || (type === 'telnet' ? 23 : 22);
            imported.push({
              id: `imp-scrt-${Date.now()}-${imported.length}`,
              name: popped.name || host,
              folder: folderParts.join('/'),
              type,
              host,
              port,
              username: String(p.Username || '').trim(),
              privateKeyPath: String(p['Identity Filename V2'] || p['Identity Filename'] || '').trim()
            });
          }
        }
      }
      continue;
    }

    if (!inSessions || !stack.length || isClose) continue;
    const current = stack[stack.length - 1];
    if (!isSelfClose) {
      const endTag = `</${tag}>`;
      const endIdx = text.indexOf(endTag, tagRe.lastIndex);
      if (endIdx >= 0) {
        const val = decodeXmlEntities(text.slice(tagRe.lastIndex, endIdx).trim());
        current.props[attrName] = val;
        if (attrName === 'Is Session' && val === '1') current.isSession = true;
        tagRe.lastIndex = endIdx + endTag.length;
      }
    }
  }
  return imported;
}

function parseImportedSessions(content) {
  const trimmed = String(content || '').trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed);
  return Array.isArray(parsed) ? parsed : [];
}

function formatMobaLogFilename(template, entry) {
  const now = new Date();
  const isLocal = !entry || entry.kind === 'pty' || entry.kind === 'spawn';
  const sessionType = isLocal ? 'local' : String(entry.config?.type || entry.kind || 'ssh').toLowerCase();
  const localHost = os.hostname() || 'localhost';
  const localLogin = os.userInfo().username || 'user';
  const remoteHost = isLocal ? localHost : (entry.config?.host || 'unknown');
  const remoteUser = isLocal ? localLogin : (entry.config?.username || localLogin);
  const defaultPort = sessionType === 'telnet' ? 23 : 22;
  const remotePort = isLocal ? '0' : String(entry.config?.port || defaultPort);
  const sessionName = entry?.config?.name || (isLocal ? (entry?.shell || 'Local') : remoteHost);

  const vars = {
    '&S': sessionType,
    '&H': remoteHost,
    '&U': remoteUser,
    '&P': remotePort,
    '&Y': String(now.getFullYear()),
    '&M': String(now.getMonth() + 1).padStart(2, '0'),
    '&D': String(now.getDate()).padStart(2, '0'),
    '&T': `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`,
    '&C': localHost,
    '&L': localLogin,
    '&N': sessionName
  };

  const defaultPattern = '[&S &U@&H] (&Y-&M-&D_&T) &N';
  const rawTpl = (!template || template === '<default>')
    ? defaultPattern
    : template.replace(/<default>/gi, defaultPattern);

  const expanded = rawTpl.replace(/&[SHUPYMDTCLN]/g, (token) => vars[token] ?? token);
  const sanitized = expanded.replace(/[<>:"/\\|?*]+/g, '_').trim() || 'NovaX_Session';
  return /\.[a-z0-9]+$/i.test(sanitized) ? sanitized : `${sanitized}.log`;
}

function resolveTerminalLogContext(tabId, ensureDir = false) {
  const s = cachedSettings || loadSettings();
  const baseHome = (s.terminalHomeDir || '').trim() || resolveDefaultDocumentsDir();
  let logDir = (s.logDirectory || '').trim() || path.join(baseHome, 'NovaX_Logs');
  if (ensureDir) {
    try {
      fs.mkdirSync(logDir, { recursive: true });
    } catch {
      logDir = path.join(resolveDefaultDocumentsDir(), 'NovaX_Logs');
      fs.mkdirSync(logDir, { recursive: true });
    }
  }
  const entry = terminals.get(tabId);
  let logFile = entry?.logFilePath || '';
  if (!logFile) {
    const fileName = formatMobaLogFilename((s.logFilename || '').trim(), entry);
    logFile = path.join(logDir, fileName);
    if (entry && ensureDir) entry.logFilePath = logFile;
  }
  const enabled = entry
    ? (entry.logEnabled !== undefined ? Boolean(entry.logEnabled) : s.logTerminalOutput !== false)
    : (s.logTerminalOutput !== false);
  return { s, entry, logDir, logFile, enabled };
}

function appendTerminalLog(tabId, rawData) {
  try {
    if (!rawData) return;
    const { s, entry, logFile, enabled } = resolveTerminalLogContext(tabId, true);
    if (!enabled) return;

    let content = '';
    if (s.logType === 'all') {
      content = String(rawData);
    } else {
      const printable = String(rawData).replace(/\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07/g, '');
      if (s.logType === 'timestamps' && printable) {
        const now = new Date();
        const ts = `[${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}] `;
        let atStart = entry ? entry.logAtLineStart !== false : true;
        let built = '';
        for (let i = 0; i < printable.length; i++) {
          const ch = printable[i];
          if (atStart && ch !== '\r' && ch !== '\n') {
            built += ts;
            atStart = false;
          }
          built += ch;
          if (ch === '\n') {
            atStart = true;
          }
        }
        if (entry) entry.logAtLineStart = atStart;
        content = built;
      } else {
        content = printable;
      }
    }
    if (content) {
      fs.appendFile(logFile, content, 'utf8', () => {});
    }
  } catch {}
}

function sendToRenderer(channel, payload) {
  if (channel === 'term:data' && payload?.data) {
    appendTerminalLog(payload.tabId, payload.data);
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function detectCwdFromOutput(tabId, entry, chunkText) {
  if (!chunkText) return;
  const clean = chunkText.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');

  const winMatch = clean.match(/(?:PS\s+)?([A-Za-z]:\\[^\r\n>]{0,180})>/);
  if (winMatch && winMatch[1]) {
    const candidate = winMatch[1].trim();
    if (candidate && candidate !== entry.cwd) {
      entry.cwd = candidate;
      sendToRenderer('term:cwd', { tabId, cwd: candidate });
    }
    return;
  }

  const nixMatch = clean.match(/[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+:([~/][^\r\n$#%]{0,160})[$#%]/);
  if (nixMatch && nixMatch[1]) {
    let candidate = nixMatch[1].trim();
    if (candidate.startsWith('~')) {
      const home = entry.remoteHome || (entry.config?.username === 'root' ? '/root' : `/home/${entry.config?.username || 'user'}`);
      candidate = candidate.replace(/^~/, home);
    }
    if (candidate && candidate !== entry.cwd) {
      entry.cwd = candidate;
      sendToRenderer('term:cwd', { tabId, cwd: candidate });
    }
  }
}

function closeTerminal(tabId) {
  const entry = terminals.get(tabId);
  if (!entry) return;
  terminals.delete(tabId);
  try {
    if (Array.isArray(entry.watchedTempFiles)) {
      for (const tempFile of entry.watchedTempFiles) {
        try { fs.unwatchFile(tempFile); } catch {}
      }
    }
    if (entry.kind === 'pty' && entry.pty) {
      entry.pty.kill();
    } else if (entry.kind === 'spawn' && entry.proc) {
      entry.proc.kill();
    } else if (entry.kind === 'ssh') {
      if (entry.stream) entry.stream.end();
      if (entry.sftp) entry.sftp.end();
      if (entry.client) entry.client.end();
      if (Array.isArray(entry.jumpClients)) {
        for (const jc of entry.jumpClients) {
          try { jc.end(); } catch {}
        }
      }
      if (entry.proxySocket) {
        try { entry.proxySocket.destroy(); } catch {}
      }
    } else if (entry.kind === 'telnet') {
      if (entry.socket) {
        try { entry.socket.destroy(); } catch {}
      }
    }
  } catch {}
}

function buildLocalShellLaunch(shell, settings, baseEnv) {
  const termEnv = { ...baseEnv };
  if (settings.useWindowsPath === false) {
    const sysRoot = process.env.SystemRoot || 'C:\\Windows';
    termEnv.PATH = `${sysRoot}\\System32;${sysRoot};${sysRoot}\\System32\\Wbem;${sysRoot}\\System32\\WindowsPowerShell\\v1.0\\`;
  }
  const promptMode = settings.promptType || 'standard';
  const lower = String(shell || '').toLowerCase();
  let shellArgs = [];

  if (lower.includes('powershell') || lower.includes('pwsh')) {
    let psPromptFn;
    if (promptMode === 'nosep') {
      psPromptFn = 'function prompt { $e=[char]27; "$e[36m[$env:USERNAME.$env:COMPUTERNAME]$e[0m $e[33m$($executionContext.SessionState.Path.CurrentLocation)>$e[0m " }';
    } else if (promptMode === 'standard') {
      psPromptFn = 'function prompt { "`nPS $($executionContext.SessionState.Path.CurrentLocation)> " }';
    } else {
      psPromptFn = 'function prompt { $e=[char]27; $t=(Get-Date -Format "HH:mm:ss"); "`n$e[90m[$t]$e[0m $e[36m[$env:USERNAME.$env:COMPUTERNAME]$e[0m $e[33m$($executionContext.SessionState.Path.CurrentLocation)>$e[0m`n$e[32m> $e[0m" }';
    }
    shellArgs = ['-NoLogo', '-NoExit', '-Command', psPromptFn];
  } else if (lower.includes('cmd')) {
    if (promptMode === 'nosep') {
      termEnv.PROMPT = '[%USERNAME%.%COMPUTERNAME%] $P$G ';
    } else if (promptMode === 'standard') {
      termEnv.PROMPT = '$_$P$G ';
    } else {
      termEnv.PROMPT = '$_[$T] [%USERNAME%.%COMPUTERNAME%] $P$G$_$G ';
    }
  }
  return { shellArgs, termEnv };
}

function openLocalTerminal({ tabId, shell = 'powershell.exe', cwd, cols = 100, rows = 30, startupCmd = '' }) {
  closeTerminal(tabId);
  const s = cachedSettings || loadSettings();
  const preferredHome = (s.terminalHomeDir || '').trim();
  const fallbackHome = preferredHome && fs.existsSync(preferredHome) ? preferredHome : os.homedir();
  const workingDir = cwd && fs.existsSync(cwd) ? cwd : fallbackHome;
  const { shellArgs, termEnv } = buildLocalShellLaunch(shell, s, process.env);

  if (nodePty) {
    try {
      const ptyProc = nodePty.spawn(shell, shellArgs, {
        name: 'xterm-256color',
        cols,
        rows,
        cwd: workingDir,
        env: termEnv
      });

      const entry = { kind: 'pty', pty: ptyProc, shell, cwd: workingDir };
      terminals.set(tabId, entry);
      sendToRenderer('term:status', { tabId, status: 'connected', label: shell, isSsh: false, cwd: workingDir });

      ptyProc.onData((data) => {
        sendToRenderer('term:data', { tabId, data });
        detectCwdFromOutput(tabId, entry, data);
      });

      ptyProc.onExit(({ exitCode }) => {
        terminals.delete(tabId);
        sendToRenderer('term:exit', { tabId, exitCode });
      });

      if (startupCmd) {
        setTimeout(() => {
          try { ptyProc.write(`${startupCmd}\r`); } catch {}
        }, 400);
      }
      return { ok: true, backend: 'node-pty', cwd: workingDir };
    } catch {}
  }

  const proc = spawn(shell, shellArgs, {
    cwd: workingDir,
    env: termEnv,
    stdio: ['pipe', 'pipe', 'pipe']
  });

  const entry = { kind: 'spawn', proc, shell, cwd: workingDir };
  terminals.set(tabId, entry);
  sendToRenderer('term:status', {
    tabId,
    status: 'connected',
    label: `${shell} (pipe)`,
    isSsh: false,
    cwd: workingDir
  });
  sendToRenderer('term:data', {
    tabId,
    data: `\x1b[36m[NovaX Local Shell] Working directory: ${workingDir}\x1b[0m\r\n`
  });

  const emitChunk = (chunk) => {
    const text = chunk.toString('utf8').replace(/\r?\n/g, '\r\n');
    sendToRenderer('term:data', { tabId, data: text });
    detectCwdFromOutput(tabId, entry, text);
  };

  proc.stdout.on('data', emitChunk);
  proc.stderr.on('data', emitChunk);
  proc.on('exit', (exitCode) => {
    terminals.delete(tabId);
    sendToRenderer('term:exit', { tabId, exitCode: exitCode ?? 0 });
  });
  proc.on('error', (err) => {
    sendToRenderer('term:data', { tabId, data: `\r\n\x1b[31mError: ${err.message}\x1b[0m\r\n` });
  });

  if (startupCmd && proc.stdin.writable) {
    setTimeout(() => {
      try { proc.stdin.write(`${startupCmd}\r\n`); } catch {}
    }, 400);
  }

  return { ok: true, backend: 'spawn', cwd: workingDir };
}

const loadKnownHosts = () => {
  const parsed = readStoreSection('known_hosts.json', () => ({}));
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
};
const saveKnownHosts = (map) => {
  const clean = map && typeof map === 'object' && !Array.isArray(map) ? map : {};
  writeStoreSection('known_hosts.json', clean);
  return clean;
};

const pendingHostKeyPrompts = new Map();
let hostKeyPromptSeq = 0;

function parseSshHostKeyInfo(keyBuf) {
  const buf = Buffer.isBuffer(keyBuf) ? keyBuf : Buffer.from(keyBuf || '');
  let keyType = 'unknown';
  try {
    if (buf.length >= 4) {
      const len = buf.readUInt32BE(0);
      if (len > 0 && len <= 64 && 4 + len <= buf.length) {
        keyType = buf.subarray(4, 4 + len).toString('ascii');
      }
    }
  } catch {}
  const fingerprint = `SHA256:${crypto.createHash('sha256').update(buf).digest('base64').replace(/=+$/, '')}`;
  const md5Hex = crypto.createHash('md5').update(buf).digest('hex');
  const md5 = (md5Hex.match(/.{2}/g) || []).join(':');
  return { keyType, fingerprint, md5 };
}

function createSshHostVerifier(host, port) {
  const hostStr = String(host || '').trim();
  const portNum = Number(port) || 22;
  const hostId = `${hostStr.toLowerCase()}:${portNum}`;

  return (keyBuf, verify) => {
    try {
      const info = parseSshHostKeyInfo(keyBuf);
      const known = loadKnownHosts();
      const saved = known[hostId];

      if (saved && saved.fingerprint === info.fingerprint) {
        return verify(true);
      }

      if (!mainWindow || mainWindow.isDestroyed()) {
        return verify(false);
      }

      const requestId = `hk-${++hostKeyPromptSeq}-${Date.now()}`;
      const status = saved ? 'changed' : 'new';
      pendingHostKeyPrompts.set(requestId, {
        resolveDecision: (decision) => {
          if (decision === 'accept-save') {
            const nextMap = loadKnownHosts();
            const now = new Date().toISOString();
            nextMap[hostId] = {
              id: hostId,
              host: hostStr,
              port: portNum,
              keyType: info.keyType,
              fingerprint: info.fingerprint,
              md5: info.md5,
              firstSeen: saved?.firstSeen || now,
              updatedAt: now
            };
            saveKnownHosts(nextMap);
            verify(true);
          } else if (decision === 'accept-once') {
            verify(true);
          } else {
            verify(false);
          }
        }
      });

      sendToRenderer('ssh:hostKeyPrompt', {
        requestId,
        status,
        host: hostStr,
        port: portNum,
        keyType: info.keyType,
        fingerprint: info.fingerprint,
        md5: info.md5,
        previousFingerprint: saved?.fingerprint || '',
        previousKeyType: saved?.keyType || '',
        previousSeen: saved?.updatedAt || saved?.firstSeen || ''
      });
    } catch {
      verify(false);
    }
  };
}

function buildSshConnectOpts(node, resolvedUsername, resolvedPassword) {
  const s = cachedSettings || loadSettings();
  const opts = {
    host: node.host,
    port: Number(node.port) || 22,
    username: resolvedUsername || node.username || 'root',
    readyTimeout: 60000,
    tryKeyboard: true,
    hostVerifier: createSshHostVerifier(node.host, node.port),
    compress: node.compression !== undefined ? Boolean(node.compression) : Boolean(s.sshCompression),
    keepaliveInterval: node.sshKeepalive !== false ? 60000 : 0,
    algorithms: {
      kex: [
        'curve25519-sha256',
        'curve25519-sha256@libssh.org',
        'ecdh-sha2-nistp256',
        'ecdh-sha2-nistp384',
        'ecdh-sha2-nistp521',
        'diffie-hellman-group-exchange-sha256',
        'diffie-hellman-group14-sha256',
        'diffie-hellman-group16-sha512',
        'diffie-hellman-group18-sha512',
        'diffie-hellman-group14-sha1',
        'diffie-hellman-group-exchange-sha1',
        'diffie-hellman-group1-sha1'
      ],
      serverHostKey: [
        'ssh-ed25519',
        'ecdsa-sha2-nistp256',
        'ecdsa-sha2-nistp384',
        'ecdsa-sha2-nistp521',
        'rsa-sha2-512',
        'rsa-sha2-256',
        'ssh-rsa'
      ],
      cipher: [
        'aes128-ctr',
        'aes192-ctr',
        'aes256-ctr',
        'aes128-gcm@openssh.com',
        'aes256-gcm@openssh.com',
        'aes256-cbc',
        'aes192-cbc',
        'aes128-cbc',
        '3des-cbc'
      ],
      hmac: [
        'hmac-sha2-256-etm@openssh.com',
        'hmac-sha2-512-etm@openssh.com',
        'hmac-sha2-256',
        'hmac-sha2-512',
        'hmac-sha1'
      ]
    }
  };
  const keyPath = resolvePortableFilePath(node.privateKeyPath);
  const pass = resolvedPassword !== undefined ? resolvedPassword : node.password;
  if (keyPath && fs.existsSync(keyPath)) {
    opts.privateKey = fs.readFileSync(keyPath);
    if (node.passphrase) opts.passphrase = node.passphrase;
  } else if (pass) {
    opts.password = pass;
  }
  return opts;
}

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

function forwardThroughSshJump(jumpNode, targetHost, targetPort, jumpClients, sockInput = null) {
  return new Promise((resolve, reject) => {
    const jc = new SshClient();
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

function openSshTerminal({ tabId, config, cols = 100, rows = 30 }) {
  closeTerminal(tabId);
  const client = new SshClient();
  const entry = {
    kind: 'ssh',
    client,
    stream: null,
    sftp: null,
    jumpClients: [],
    proxySocket: null,
    config,
    cwd: config.remoteDir || '.',
    remoteHome: config.username === 'root' ? '/root' : `/home/${config.username || 'user'}`
  };
  terminals.set(tabId, entry);

  sendToRenderer('term:status', {
    tabId,
    status: 'connecting',
    label: `${config.username}@${config.host}:${config.port || 22}`,
    isSsh: true
  });

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };

    client.on('banner', (message) => {
      if (loadSettings().sshDisplayBanner !== false && message) {
        sendToRenderer('term:data', { tabId, data: `${String(message).replace(/\r?\n/g, '\r\n')}\r\n` });
      }
    });

    let kbdAutoPasswordUsed = false;
    client.on('keyboard-interactive', (_name, instructions, _lang, prompts, finishPrompts) => {
      if (!Array.isArray(prompts) || prompts.length === 0) {
        finishPrompts([]);
        return;
      }
      if (instructions && String(instructions).trim()) {
        sendToRenderer('term:data', { tabId, data: `${String(instructions).replace(/\r?\n/g, '\r\n')}\r\n` });
      }
      if (!kbdAutoPasswordUsed && prompts.length === 1 && resolvedPassword) {
        kbdAutoPasswordUsed = true;
        finishPrompts([resolvedPassword]);
        return;
      }
      entry.kbdIntPrompt = {
        prompts,
        idx: 0,
        answers: [],
        buffer: '',
        finishPrompts
      };
      sendToRenderer('term:status', {
        tabId,
        status: 'connecting',
        label: 'Keyboard-interactive authentication...',
        isSsh: true
      });
      sendToRenderer('term:data', { tabId, data: prompts[0].prompt || 'Password: ' });
    });

    const isSftpOnly = String(config.type || '').toLowerCase() === 'sftp';
    client.on('ready', () => {
      if (isSftpOnly) {
        client.sftp((err, sftp) => {
          if (err) {
            sendToRenderer('term:data', { tabId, data: `\r\n\x1b[31mSFTP error: ${err.message}\x1b[0m\r\n` });
            sendToRenderer('term:status', { tabId, status: 'error', label: err.message, isSsh: true });
            finish({ ok: false, error: err.message });
            return;
          }
          entry.sftp = sftp;
          sendToRenderer('term:status', {
            tabId,
            status: 'connected',
            label: `SFTP ${config.username}@${config.host}:${config.port || 22}`,
            isSsh: true
          });
          finish({ ok: true, mode: 'sftp-only' });
        });
        return;
      }

      client.shell({ term: 'xterm-256color', cols, rows }, (err, stream) => {
        if (err) {
          sendToRenderer('term:data', { tabId, data: `\r\n\x1b[31mSSH shell error: ${err.message}\x1b[0m\r\n` });
          sendToRenderer('term:status', { tabId, status: 'error', label: err.message, isSsh: true });
          finish({ ok: false, error: err.message });
          return;
        }

        entry.stream = stream;
        sendToRenderer('term:status', {
          tabId,
          status: 'connected',
          label: `${config.username}@${config.host}:${config.port || 22}`,
          isSsh: true
        });

        if (config.startupCmd) {
          setTimeout(() => {
            try { stream.write(`${config.startupCmd}\n`); } catch {}
          }, 450);
        }

        stream.on('data', (data) => {
          const text = data.toString('utf8');
          sendToRenderer('term:data', { tabId, data: text });
          detectCwdFromOutput(tabId, entry, text);
        });
        stream.stderr.on('data', (data) => {
          sendToRenderer('term:data', { tabId, data: data.toString('utf8') });
        });
        stream.on('close', () => {
          closeTerminal(tabId);
          sendToRenderer('term:exit', { tabId, exitCode: 0 });
        });

        finish({ ok: true });
      });
    });

    client.on('error', (err) => {
      sendToRenderer('term:data', { tabId, data: `\r\n\x1b[31mSSH connection error: ${err.message}\x1b[0m\r\n` });
      sendToRenderer('term:status', { tabId, status: 'error', label: err.message, isSsh: true });
      closeTerminal(tabId);
      finish({ ok: false, error: err.message });
    });

    client.on('close', () => {
      if (terminals.has(tabId)) {
        terminals.delete(tabId);
        sendToRenderer('term:exit', { tabId, exitCode: 0 });
      }
    });

    let resolvedUsername = config.username;
    let resolvedPassword = config.password;
    if (config.credentialId) {
      const cred = loadCredentials().find((c) => c.id === config.credentialId);
      if (cred) {
        if (!resolvedUsername) resolvedUsername = cred.username;
        if (!resolvedPassword) resolvedPassword = cred.password;
      }
    }

    const connectOpts = buildSshConnectOpts(config, resolvedUsername, resolvedPassword);

    (async () => {
      try {
        let transportSock = null;
        const hops = Array.isArray(config.jumpHosts) ? config.jumpHosts.filter((h) => h.host) : [];

        // 1. Optional Proxy Layer (SSH forwarding / HTTP / SOCKS5)
        if (config.proxy && config.proxy.type && config.proxy.type !== 'none' && config.proxy.host) {
          const firstTarget = hops.length > 0 ? hops[0] : { host: config.host, port: config.port || 22 };
          sendToRenderer('term:data', { tabId, data: `\x1b[36m[Proxy] Connecting via ${config.proxy.type} (${config.proxy.host}:${config.proxy.port})...\x1b[0m\r\n` });
          if (config.proxy.type === 'ssh_forwarding') {
            transportSock = await forwardThroughSshJump(
              { host: config.proxy.host, port: config.proxy.port || 22, username: config.proxy.login || 'root', password: config.proxy.password || '' },
              firstTarget.host,
              firstTarget.port || 22,
              entry.jumpClients
            );
          } else if (config.proxy.type === 'http') {
            transportSock = await connectOverHttpProxy(config.proxy, firstTarget.host, firstTarget.port || 22);
            entry.proxySocket = transportSock;
          } else if (config.proxy.type === 'socks5') {
            transportSock = await connectOverSocks5Proxy(config.proxy, firstTarget.host, firstTarget.port || 22);
            entry.proxySocket = transportSock;
          }
        }

        // 2. Multi-hop SSH Gateway (Jump Hosts)
        for (let i = 0; i < hops.length; i++) {
          const hop = hops[i];
          const nextTarget = i + 1 < hops.length ? hops[i + 1] : { host: config.host, port: config.port || 22 };
          sendToRenderer('term:data', { tabId, data: `\x1b[36m[Jump Host ${i + 1}/${hops.length}] Hopping through ${hop.username || 'root'}@${hop.host}:${hop.port || 22}...\x1b[0m\r\n` });
          transportSock = await forwardThroughSshJump(
            hop,
            nextTarget.host,
            nextTarget.port || 22,
            entry.jumpClients,
            transportSock
          );
        }

        if (transportSock) connectOpts.sock = transportSock;
        client.connect(connectOpts);
      } catch (err) {
        sendToRenderer('term:data', { tabId, data: `\r\n\x1b[31mGateway/Proxy error: ${err.message}\x1b[0m\r\n` });
        sendToRenderer('term:status', { tabId, status: 'error', label: err.message, isSsh: true });
        closeTerminal(tabId);
        finish({ ok: false, error: err.message });
      }
    })();
  });
}

function sendTelnetNaws(socket, cols, rows) {
  if (!socket || socket.destroyed) return;
  const buf = Buffer.from([
    255, 250, 31,
    (cols >> 8) & 0xff, cols & 0xff,
    (rows >> 8) & 0xff, rows & 0xff,
    255, 240
  ]);
  socket.write(buf);
}

function openTelnetTerminal({ tabId, config, cols = 100, rows = 30 }) {
  closeTerminal(tabId);
  const host = config.host;
  const port = Number(config.port) || 23;
  const socket = net.createConnection({ host, port });
  const entry = {
    kind: 'telnet',
    socket,
    config,
    cols,
    rows,
    nawsEnabled: false
  };
  terminals.set(tabId, entry);

  sendToRenderer('term:status', {
    tabId,
    status: 'connecting',
    label: `Telnet ${host}:${port}`,
    isSsh: false
  });
  sendToRenderer('term:data', { tabId, data: `\x1b[36mConnecting via Telnet to ${host}:${port}...\x1b[0m\r\n` });

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    socket.on('connect', () => {
      sendToRenderer('term:status', {
        tabId,
        status: 'connected',
        label: `Telnet ${host}:${port}`,
        isSsh: false
      });
      finish({ ok: true });
    });

    socket.on('data', (chunk) => {
      const out = [];
      let i = 0;
      while (i < chunk.length) {
        if (chunk[i] === 255 && i + 1 < chunk.length) {
          const cmd = chunk[i + 1];
          if (cmd === 255) {
            out.push(255);
            i += 2;
          } else if (cmd >= 251 && cmd <= 254 && i + 2 < chunk.length) {
            const opt = chunk[i + 2];
            if (cmd === 253) { // DO
              if (opt === 31) {
                entry.nawsEnabled = true;
                socket.write(Buffer.from([255, 251, 31]));
                sendTelnetNaws(socket, entry.cols, entry.rows);
              } else if (opt === 24 || opt === 1 || opt === 3) {
                socket.write(Buffer.from([255, 251, opt]));
              } else {
                socket.write(Buffer.from([255, 252, opt]));
              }
            } else if (cmd === 251) { // WILL
              if (opt === 1 || opt === 3) {
                socket.write(Buffer.from([255, 253, opt]));
              } else {
                socket.write(Buffer.from([255, 254, opt]));
              }
            }
            i += 3;
          } else if (cmd === 250) { // SB ... IAC SE
            let end = i + 2;
            while (end + 1 < chunk.length && !(chunk[end] === 255 && chunk[end + 1] === 240)) {
              end++;
            }
            if (chunk[i + 2] === 24 && chunk[i + 3] === 1) {
              const ttype = Buffer.from('xterm-256color', 'ascii');
              socket.write(Buffer.concat([Buffer.from([255, 250, 24, 0]), ttype, Buffer.from([255, 240])]));
            }
            i = end + 2;
          } else {
            i += 2;
          }
        } else {
          out.push(chunk[i]);
          i += 1;
        }
      }
      if (out.length) {
        sendToRenderer('term:data', { tabId, data: Buffer.from(out).toString('utf8') });
      }
    });

    socket.on('error', (err) => {
      sendToRenderer('term:data', { tabId, data: `\r\n\x1b[31mTelnet error: ${err.message}\x1b[0m\r\n` });
      sendToRenderer('term:status', { tabId, status: 'error', label: err.message, isSsh: false });
      finish({ ok: false, error: err.message });
    });

    socket.on('close', () => {
      sendToRenderer('term:status', { tabId, status: 'closed', label: 'Telnet disconnected', isSsh: false });
      sendToRenderer('term:exit', { tabId, code: 0 });
    });
  });
}

function getSftp(tabId) {
  const entry = terminals.get(tabId);
  if (!entry || entry.kind !== 'ssh' || !entry.client) {
    return Promise.reject(new Error('Active tab is not an SSH session.'));
  }
  if (entry.sftp) return Promise.resolve(entry.sftp);

  return new Promise((resolve, reject) => {
    entry.client.sftp((err, sftp) => {
      if (err) return reject(err);
      entry.sftp = sftp;
      resolve(sftp);
    });
  });
}

function isLocalTab(tabId) {
  const entry = terminals.get(tabId);
  return !entry || entry.kind !== 'ssh';
}

function listLocalFiles(dirPath) {
  const resolved = dirPath && fs.existsSync(dirPath) ? path.resolve(dirPath) : os.homedir();
  const raw = fs.readdirSync(resolved, { withFileTypes: true });
  const entries = [];
  for (const d of raw) {
    const full = path.join(resolved, d.name);
    let size = 0;
    let mtime = 0;
    try {
      const st = fs.statSync(full);
      size = st.size || 0;
      mtime = st.mtimeMs || 0;
    } catch {}
    entries.push({
      name: d.name,
      isDir: d.isDirectory(),
      size,
      mtime,
      perms: d.isDirectory() ? 'drwxr-xr-x' : '-rw-r--r--'
    });
  }
  entries.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
  return { path: resolved, entries, mode: 'local' };
}

function sampleLocalCpuPercent() {
  const current = os.cpus();
  let idleDiff = 0;
  let totalDiff = 0;
  for (let i = 0; i < current.length; i++) {
    const prev = lastCpuInfo[i] || current[i];
    const cur = current[i];
    const prevTotal = Object.values(prev.times).reduce((a, b) => a + b, 0);
    const curTotal = Object.values(cur.times).reduce((a, b) => a + b, 0);
    idleDiff += cur.times.idle - prev.times.idle;
    totalDiff += curTotal - prevTotal;
  }
  lastCpuInfo = current;
  if (totalDiff <= 0) return 8;
  return Math.max(1, Math.min(100, Math.round(((totalDiff - idleDiff) / totalDiff) * 100)));
}

function escMonHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMobaUptimeShort(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const days = Math.floor(s / 86400);
  if (days >= 1) return `${days} ${days === 1 ? 'day' : 'days'}`;
  const hours = Math.floor(s / 3600);
  if (hours >= 1) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const mins = Math.floor(s / 60);
  if (mins >= 1) return `${mins} min`;
  return `${s} sec`;
}

function formatMobaUptimeTooltip(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const parts = [];
  if (days > 0) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`);
  if (hours > 0 || days > 0) parts.push(`${hours} ${hours === 1 ? 'hour' : 'hours'}`);
  parts.push(`${mins} min`);
  return `<b>Uptime</b>:  ${parts.join(', ')} (${s} seconds)`;
}

function formatMobaNetSpeed(bytesPerSec) {
  const mbps = (Math.max(0, Number(bytesPerSec) || 0) * 8) / 1000000;
  return `${mbps.toFixed(2)} Mb/s`;
}

function buildMobaRamTooltip({ totalMb, usedMb, availMb, cachedMb, buffersMb }) {
  const rows = [
    ['Total RAM:', totalMb],
    ['Used RAM:', usedMb],
    ['Available RAM:', availMb]
  ];
  if (cachedMb !== undefined && cachedMb !== null) rows.push(['Cached RAM:', cachedMb]);
  if (buffersMb !== undefined && buffersMb !== null) rows.push(['Buffers:', buffersMb]);
  const numWidth = Math.max(...rows.map(([, v]) => String(v).length), 4);
  const lines = rows.map(([label, val]) => {
    const padLabel = label.padEnd(15, ' ');
    const padNum = String(val).padStart(numWidth, ' ');
    return `<b>${padLabel.trimEnd()}</b>${padLabel.slice(padLabel.trimEnd().length)}${padNum} MB`;
  });
  return `<div class="moba-mono-tip">${lines.join('\n')}</div>`;
}

function detectDistroId(osText) {
  const lower = String(osText || '').toLowerCase();
  if (lower.includes('ubun')) return 'ubuntu';
  if (lower.includes('debian')) return 'debian';
  if (lower.includes('red-hat') || lower.includes('redhat') || lower.includes('red hat') || lower.includes('centos') || lower.includes('rocky') || lower.includes('alma') || lower.includes('fedora')) return 'redhat';
  if (lower.includes('suse')) return 'suse';
  if (lower.includes('rasp')) return 'raspberry';
  if (lower.includes('alpine')) return 'alpine';
  if (lower.includes('microsoft') || lower.includes('windows')) return 'windows';
  return 'linux';
}

function pollSshMonitor(entry) {
  return new Promise((resolve) => {
    const script = [
      'echo "===HOST==="; cat /proc/sys/kernel/hostname 2>/dev/null || uname -n',
      'echo "===OS==="; (grep -E "^(ID|PRETTY_NAME)=" /etc/os-release 2>/dev/null; uname -sr) | head -n 6',
      'echo "===CPU==="; head -n 1 /proc/stat 2>/dev/null; grep -m1 "model name" /proc/cpuinfo 2>/dev/null; grep -c "^processor" /proc/cpuinfo 2>/dev/null',
      'echo "===MEM==="; grep -E "^(MemTotal|MemFree|MemAvailable|Buffers|Cached):" /proc/meminfo 2>/dev/null',
      'echo "===NET==="; cat /proc/net/dev 2>/dev/null',
      'echo "===UP==="; cat /proc/uptime 2>/dev/null',
      'echo "===WHO==="; who 2>/dev/null',
      'echo "===DF==="; df -PTk 2>/dev/null || df -Pk 2>/dev/null',
      'echo "===SYS==="; cat /proc/loadavg 2>/dev/null; cat /proc/sys/fs/file-nr 2>/dev/null'
    ].join('; ');

    entry.client.exec(`sh -c '${script}'`, (err, stream) => {
      if (err) return resolve(null);
      let out = '';
      stream.on('data', (d) => { out += d.toString('utf8'); });
      stream.on('close', () => {
        try {
          const sections = {};
          let curSec = '';
          for (const rawLine of out.split(/\r?\n/)) {
            const m = rawLine.match(/^===([A-Z]+)===$/);
            if (m) {
              curSec = m[1];
              sections[curSec] = [];
            } else if (curSec) {
              sections[curSec].push(rawLine);
            }
          }

          // 1. Hostname & OS Distro
          const hostname = (sections.HOST?.[0] || '').trim() || entry.config.host || 'remote';
          const osLines = (sections.OS || []).map((l) => l.trim()).filter(Boolean);
          let prettyOs = '';
          let kernelVer = '';
          for (const l of osLines) {
            if (l.startsWith('PRETTY_NAME=')) {
              prettyOs = l.slice(12).replace(/^["']|["']$/g, '').trim();
            } else if (!l.startsWith('ID=')) {
              kernelVer = l;
            }
          }
          const distro = detectDistroId(osLines.join(' '));
          const verLabel = prettyOs && kernelVer ? `${prettyOs} (${kernelVer})` : (prettyOs || kernelVer || 'Linux');
          const hostTooltip = `<b>Hostname</b>: ${escMonHtml(hostname)}<br><b>Version</b>:  ${escMonHtml(verLabel)}`;

          // 2. CPU (/proc/stat real delta)
          const cpuLines = (sections.CPU || []).map((l) => l.trim()).filter(Boolean);
          let cpuPct = 0;
          let cpuModel = '';
          let cpuCores = '';
          for (const l of cpuLines) {
            if (l.startsWith('cpu ')) {
              const nums = l.replace(/^cpu\s+/, '').split(/\s+/).map((n) => Number(n) || 0);
              const idleAll = (nums[3] || 0) + (nums[4] || 0);
              const total = nums.slice(0, 8).reduce((a, b) => a + b, 0);
              if (entry.lastCpuStat && total > entry.lastCpuStat.total) {
                const dTotal = total - entry.lastCpuStat.total;
                const dIdle = idleAll - entry.lastCpuStat.idleAll;
                cpuPct = Math.min(100, Math.max(0, Math.round(((dTotal - dIdle) / dTotal) * 100)));
              } else if (total > 0) {
                cpuPct = Math.min(100, Math.max(0, Math.round(((total - idleAll) / total) * 100)));
              }
              entry.lastCpuStat = { idleAll, total };
            } else if (l.toLowerCase().startsWith('model name')) {
              cpuModel = l.split(':').slice(1).join(':').trim();
            } else if (/^\d+$/.test(l)) {
              cpuCores = l;
            }
          }
          const sysLines = (sections.SYS || []).map((l) => l.trim()).filter(Boolean);
          const loadParts = (sysLines[0] || '').split(/\s+/);
          const loadStr = loadParts.length >= 3 ? `${loadParts[0]} ${loadParts[1]} ${loadParts[2]}` : '';
          const procRatio = loadParts[3] || '';
          const fdParts = (sysLines[1] || '').split(/\s+/);
          const fdOpen = fdParts[0] || '';
          const fdMax = fdParts[2] || '';

          let cpuTooltip = `<b>Current CPU load</b>:  ${cpuPct}%`;
          if (cpuModel) cpuTooltip += `<br><b>Processor</b>:         ${escMonHtml(cpuModel)}${cpuCores ? ` (${cpuCores} cores)` : ''}`;
          if (loadStr) cpuTooltip += `<br><b>Load average</b>:      ${escMonHtml(loadStr)}`;

          // 3. RAM (/proc/meminfo exact MB & GB)
          const memMap = {};
          for (const l of sections.MEM || []) {
            const mm = l.match(/^([A-Za-z_]+):\s+(\d+)/);
            if (mm) memMap[mm[1]] = Number(mm[2]) || 0;
          }
          const totalKb = memMap.MemTotal || 1048576;
          const freeKb = memMap.MemFree || 0;
          const buffersKb = memMap.Buffers || 0;
          const cachedKb = memMap.Cached || 0;
          const availKb = memMap.MemAvailable !== undefined ? memMap.MemAvailable : (freeKb + buffersKb + cachedKb);
          const usedKb = Math.max(0, totalKb - availKb);
          const totalMb = Math.round(totalKb / 1024);
          const usedMb = Math.round(usedKb / 1024);
          const availMb = Math.max(0, totalMb - usedMb);
          const cachedMb = Math.round(cachedKb / 1024);
          const buffersMb = Math.round(buffersKb / 1024);
          const ramPct = Math.min(100, Math.round((usedKb / Math.max(1, totalKb)) * 100));
          const ramLabel = `${(usedKb / 1048576).toFixed(2)} GB / ${(totalKb / 1048576).toFixed(2)} GB`;
          const ramTooltip = buildMobaRamTooltip({ totalMb, usedMb, availMb, cachedMb, buffersMb });

          // 4. Network (/proc/net/dev per-tab delta + per-interface tooltip)
          let rxBytes = 0;
          let txBytes = 0;
          const netTipLines = [];
          for (const l of sections.NET || []) {
            const idx = l.indexOf(':');
            if (idx <= 0) continue;
            const iface = l.slice(0, idx).trim();
            if (!iface || iface === 'lo') continue;
            const cols = l.slice(idx + 1).trim().split(/\s+/).map((n) => Number(n) || 0);
            if (cols.length < 12) continue;
            rxBytes += cols[0];
            txBytes += cols[8];
            const inKb = Math.round(cols[0] / 1024);
            const outKb = Math.round(cols[8] / 1024);
            const errs = cols[2] + cols[10];
            const drop = cols[3] + cols[11];
            const padIf = iface.padEnd(8, ' ');
            netTipLines.push(
              `<b>${escMonHtml(padIf)} total in</b> : ${String(inKb).padStart(10, ' ')} kB`,
              `<b>${escMonHtml(padIf)} total out</b>: ${String(outKb).padStart(10, ' ')} kB`,
              `<b>${escMonHtml(padIf)} errors</b>   : ${String(errs).padStart(10, ' ')}`,
              `<b>${escMonHtml(padIf)} dropped</b>  : ${String(drop).padStart(10, ' ')}`
            );
          }
          const now = Date.now();
          let rxRate = 0;
          let txRate = 0;
          if (entry.lastNetStat && now > entry.lastNetStat.ts) {
            const dt = (now - entry.lastNetStat.ts) / 1000;
            rxRate = Math.max(0, (rxBytes - entry.lastNetStat.rxBytes) / dt);
            txRate = Math.max(0, (txBytes - entry.lastNetStat.txBytes) / dt);
          }
          entry.lastNetStat = { rxBytes, txBytes, ts: now };
          const netTooltip = netTipLines.length
            ? `<div class="moba-mono-tip">${netTipLines.join('\n')}</div>`
            : '<b>Network</b>: 0 kB';

          // 5. Uptime (/proc/uptime)
          const upRaw = (sections.UP?.[0] || '').trim().split(/\s+/)[0];
          const uptimeSec = Math.floor(parseFloat(upRaw) || 0);
          const uptimeLabel = formatMobaUptimeShort(uptimeSec);
          const uptimeTooltip = formatMobaUptimeTooltip(uptimeSec);

          // 6. Users (who)
          const whoLines = (sections.WHO || []).filter((l) => l.trim());
          const userCounts = new Map();
          for (const l of whoLines) {
            const u = l.trim().split(/\s+/)[0];
            if (u) userCounts.set(u, (userCounts.get(u) || 0) + 1);
          }
          let usersLabel = entry.config.username || 'root';
          if (userCounts.size > 0) {
            usersLabel = [...userCounts.entries()]
              .map(([u, cnt]) => (cnt > 1 ? `${u} (x${cnt})` : u))
              .join(', ');
          }
          const usersTooltip = `<b>Output of the "who" command</b>:<div class="moba-mono-tip" style="margin-top:4px">${escMonHtml(whoLines.join('\n') || usersLabel)}</div>`;

          // 7. Disks / Partitions (df -PTk)
          const dfRawLines = (sections.DF || []).filter((l) => l.trim());
          const disks = [];
          const keptDfLines = [];
          if (dfRawLines.length > 0) keptDfLines.push(dfRawLines[0]);
          const seenMounts = new Set();
          const skipFs = /^(tmpfs|devtmpfs|squashfs|efivarfs|proc|sysfs|cgroup|overlay|devpts|mqueue|hugetlbfs|fuse\.portal)/i;
          const skipMount = /^(\/run|\/sys|\/proc|\/dev\/|\/snap\/|\/etc\/(resolv\.conf|hostname|hosts|cups|printcap)|\/\.state_mount)/;

          for (let i = 1; i < dfRawLines.length; i++) {
            const line = dfRawLines[i].trim();
            const cols = line.split(/\s+/);
            if (cols.length < 6) continue;
            const hasType = cols.length >= 7 && !cols[1].match(/^\d+$/);
            const fsName = cols[0];
            const fsType = hasType ? cols[1] : '';
            const pctStr = hasType ? cols[5] : cols[4];
            const mount = hasType ? cols.slice(6).join(' ') : cols.slice(5).join(' ');
            if (!mount || seenMounts.has(mount)) continue;
            if (skipFs.test(fsName) || (fsType && skipFs.test(fsType))) continue;
            if (fsName.startsWith('/dev/loop') || fsName.startsWith('/dev/sr') || fsName.startsWith('/dev/scd')) continue;
            if (mount !== '/' && skipMount.test(mount)) continue;
            const pct = parseInt(String(pctStr).replace('%', ''), 10);
            if (Number.isNaN(pct)) continue;
            seenMounts.add(mount);
            keptDfLines.push(dfRawLines[i]);
            disks.push({ mount, pct: Math.min(100, Math.max(0, pct)) });
          }
          disks.sort((a, b) => (a.mount === '/' ? -1 : b.mount === '/' ? 1 : a.mount.localeCompare(b.mount)));
          const disksTooltip = `<b>Output of the "df" command</b>:<div class="moba-mono-tip" style="margin-top:4px">${escMonHtml(keptDfLines.join('\n') || 'N/A')}</div>`;

          resolve({
            isRemote: true,
            distro,
            hostname,
            hostTooltip,
            cpuPct,
            cpuTooltip,
            ramPct,
            ramLabel,
            ramTooltip,
            netUpLabel: formatMobaNetSpeed(txRate),
            netDownLabel: formatMobaNetSpeed(rxRate),
            netTooltip,
            uptimeLabel,
            uptimeTooltip,
            usersLabel,
            usersTooltip,
            disks,
            disksTooltip,
            procLabel: procRatio || '',
            procTooltip: procRatio ? `<b>Number of processes (active/total)</b>:  ${escMonHtml(procRatio)}` : '',
            fdLabel: fdOpen || '',
            fdTooltip: fdOpen ? `<b>Number of opened file descriptors</b>:  ${escMonHtml(fdOpen)}<br><b>Maximum number of file descriptors</b>:  ${escMonHtml(fdMax)}` : ''
          });
        } catch {
          resolve(null);
        }
      });
    });
  });
}

function pollLocalMonitor() {
  const cpuPct = sampleLocalCpuPercent();
  const cpus = os.cpus();
  const cpuModel = cpus[0]?.model ? cpus[0].model.trim() : 'Processor';
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const ramPct = Math.round((usedMem / Math.max(1, totalMem)) * 100);
  const totalMb = Math.round(totalMem / 1048576);
  const usedMb = Math.round(usedMem / 1048576);
  const availMb = Math.max(0, totalMb - usedMb);
  const ramLabel = `${(usedMem / (1024 ** 3)).toFixed(2)} GB / ${(totalMem / (1024 ** 3)).toFixed(2)} GB`;
  const ramTooltip = buildMobaRamTooltip({ totalMb, usedMb, availMb });

  const uptimeSec = Math.floor(os.uptime());
  const hostname = os.hostname();
  const username = os.userInfo().username || 'user';

  const disks = [];
  const dfLines = ['Drive      Total       Used      Avail  Use%'];
  for (const letter of ['C', 'D', 'E', 'F', 'G']) {
    const root = `${letter}:\\`;
    try {
      if (fs.existsSync(root) && fs.statfsSync) {
        const st = fs.statfsSync(root);
        const totalBytes = (st.blocks || 0) * (st.bsize || 4096);
        const availBytes = (st.bavail ?? st.bfree ?? 0) * (st.bsize || 4096);
        if (totalBytes > 0) {
          const usedBytes = Math.max(0, totalBytes - availBytes);
          const pct = Math.min(100, Math.max(0, Math.round((usedBytes / totalBytes) * 100)));
          disks.push({ mount: `${letter}:`, pct });
          const totG = `${(totalBytes / (1024 ** 3)).toFixed(1)}G`.padStart(9, ' ');
          const useG = `${(usedBytes / (1024 ** 3)).toFixed(1)}G`.padStart(9, ' ');
          const avlG = `${(availBytes / (1024 ** 3)).toFixed(1)}G`.padStart(9, ' ');
          const pStr = `${pct}%`.padStart(5, ' ');
          dfLines.push(`${(letter + ':\\').padEnd(8, ' ')} ${totG}  ${useG}  ${avlG} ${pStr}`);
        }
      }
    } catch {}
  }

  return new Promise((resolve) => {
    exec('netstat -e', { timeout: 1500 }, (_err, stdout) => {
      let rxRate = 0;
      let txRate = 0;
      let rxBytes = 0;
      let txBytes = 0;
      if (stdout) {
        const bLine = stdout.split(/\r?\n/).find((l) => /^\s*Bytes\s+\d+/i.test(l));
        if (bLine) {
          const nums = bLine.trim().split(/\s+/);
          rxBytes = Number(nums[1]) || 0;
          txBytes = Number(nums[2]) || 0;
          const now = Date.now();
          if (lastNetSample.ts && lastNetSample.rx && now > lastNetSample.ts) {
            const dt = (now - lastNetSample.ts) / 1000;
            rxRate = Math.max(0, (rxBytes - lastNetSample.rx) / dt);
            txRate = Math.max(0, (txBytes - lastNetSample.tx) / dt);
          }
          lastNetSample = { rx: rxBytes, tx: txBytes, ts: now };
        }
      }
      const netTooltip = `<div class="moba-mono-tip"><b>Local     total in</b> : ${String(Math.round(rxBytes / 1024)).padStart(10, ' ')} kB\n<b>Local     total out</b>: ${String(Math.round(txBytes / 1024)).padStart(10, ' ')} kB</div>`;

      resolve({
        isRemote: false,
        distro: 'windows',
        hostname,
        hostTooltip: `<b>Hostname</b>: ${escMonHtml(hostname)}<br><b>Version</b>:  Windows (${escMonHtml(os.release())})`,
        cpuPct,
        cpuTooltip: `<b>Current CPU load</b>:  ${cpuPct}%<br><b>Processor</b>:         ${escMonHtml(cpuModel)} (${cpus.length} cores)`,
        ramPct,
        ramLabel,
        ramTooltip,
        netUpLabel: formatMobaNetSpeed(txRate),
        netDownLabel: formatMobaNetSpeed(rxRate),
        netTooltip,
        uptimeLabel: formatMobaUptimeShort(uptimeSec),
        uptimeTooltip: formatMobaUptimeTooltip(uptimeSec),
        usersLabel: username,
        usersTooltip: `<b>Connected user</b>:<div class="moba-mono-tip" style="margin-top:4px">${escMonHtml(username)} (${escMonHtml(hostname)})</div>`,
        disks,
        disksTooltip: `<b>Local drives usage</b>:<div class="moba-mono-tip" style="margin-top:4px">${escMonHtml(dfLines.join('\n'))}</div>`,
        procLabel: '',
        procTooltip: '',
        fdLabel: '',
        fdTooltip: ''
      });
    });
  });
}

if (process.platform === 'win32') {
  app.setAppUserModelId('com.novax.terminal');
}

const isSmokeTest = process.argv.includes('--smoke-test');
const hasSingleInstanceLock = isSmokeTest ? true : app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else if (!isSmokeTest) {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

function createWindow() {
  Menu.setApplicationMenu(null);
  const icoPath = path.join(__dirname, 'icon.ico');
  const pngPath = path.join(__dirname, 'icon.png');
  const iconCandidate = fs.existsSync(icoPath) ? icoPath : (fs.existsSync(pngPath) ? pngPath : null);
  const appIcon = iconCandidate ? nativeImage.createFromPath(iconCandidate) : null;
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#141414',
    title: 'NovaX',
    ...(appIcon && !appIcon.isEmpty() ? { icon: appIcon } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  if (appIcon && !appIcon.isEmpty() && process.platform === 'win32') {
    mainWindow.setIcon(appIcon);
  }

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  if (process.argv.includes('--smoke-test')) {
    const errors = [];
    mainWindow.webContents.on('console-message', (_e, level, message) => {
      if (level >= 3) errors.push(message);
    });
    mainWindow.webContents.on('did-fail-load', (_e, code, desc) => {
      errors.push(`did-fail-load ${code}: ${desc}`);
    });
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        await new Promise((r) => setTimeout(r, 1200));
        const summary = await mainWindow.webContents.executeJavaScript(
          '({ title: document.title, sessions: document.querySelectorAll(".session-item").length, wizardTypes: document.querySelectorAll(".wiz-type-btn").length, panes: document.querySelectorAll(".terminal-pane").length, hasTunnelModal: Boolean(document.getElementById("tunnel-modal")), hasScannerModal: Boolean(document.getElementById("scanner-modal")), hasContextMenu: Boolean(document.getElementById("context-menu")), hasTerminal: typeof window.Terminal === "function" })'
        );
        if (process.env.CAPTURE_PATH) {
          const img = await mainWindow.webContents.capturePage();
          fs.writeFileSync(process.env.CAPTURE_PATH, img.toPNG());
        }
        const report = {
          ...summary,
          errors,
          nodePtyLoaded: Boolean(nodePty),
          isPackaged: app.isPackaged,
          portableIniPath: activeIniFilePath || getPreferredIniPath()
        };
        if (process.env.SMOKE_JSON) {
          fs.writeFileSync(process.env.SMOKE_JSON, JSON.stringify(report, null, 2), 'utf8');
        }
        app.exit(errors.length > 0 || !summary.hasTerminal ? 1 : 0);
      } catch (err) {
        if (process.env.SMOKE_JSON) {
          fs.writeFileSync(process.env.SMOKE_JSON, JSON.stringify({ fatal: err.message, stack: err.stack, errors }, null, 2), 'utf8');
        }
        app.exit(1);
      }
    });
  }

  mainWindow.on('closed', () => {
    for (const tabId of [...terminals.keys()]) {
      closeTerminal(tabId);
    }
    mainWindow = null;
  });
}

if (hasSingleInstanceLock) app.whenReady().then(() => {
  ipcMain.on('app:exit', () => {
    app.quit();
  });

  // Sessions CRUD + Export / Import (.json) + Folder Management
  ipcMain.handle('sessions:list', () => loadSessions());

  // Bulk edit selected settings across saved sessions (user-triggered; supports dry-run preview).
  const BULK_EDIT_FIELDS = {
    icon: { kind: 'string', allowEmpty: true },
    username: { kind: 'string', allowEmpty: true, remoteOnly: true },
    compression: { kind: 'bool', remoteOnly: true },
    sshKeepalive: { kind: 'bool', remoteOnly: true },
    followFolder: { kind: 'bool', remoteOnly: true },
    browserType: { kind: 'enum', values: ['sftp', 'scp', 'none'], types: ['ssh'] },
    colorScheme: { kind: 'string' },
    scrollback: { kind: 'number', min: 100, max: 200000 },
    fontSize: { kind: 'number', min: 6, max: 48 },
    cursorBlink: { kind: 'bool' }
  };

  ipcMain.handle('sessions:bulkEdit', (_event, patch = {}, opts = {}) => {
    const sessions = loadSessions();
    const scope = String(opts.scope || 'all').toLowerCase();
    const idSet = Array.isArray(opts.sessionIds) ? new Set(opts.sessionIds) : null;
    const targetFolder = typeof opts.folder === 'string' ? opts.folder.trim() : '';
    const clean = {};
    for (const [key, spec] of Object.entries(BULK_EDIT_FIELDS)) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
      const v = patch[key];
      if (spec.kind === 'bool') clean[key] = Boolean(v);
      else if (spec.kind === 'enum') {
        if (spec.values.includes(v)) clean[key] = v;
      } else if (spec.kind === 'number') {
        const n = Math.round(Number(v));
        if (Number.isFinite(n)) clean[key] = Math.min(spec.max, Math.max(spec.min, n));
      } else if (spec.kind === 'string') {
        const str = String(v ?? '').trim();
        if (str || spec.allowEmpty) clean[key] = str;
      }
    }

    let matched = 0;
    let changed = 0;
    const next = sessions.map((s) => {
      const type = String(s.type || 'ssh').toLowerCase();
      if (idSet) {
        if (!idSet.has(s.id)) return s;
      } else if (targetFolder) {
        const sf = String(s.folder || '').trim();
        if (sf !== targetFolder && !sf.startsWith(`${targetFolder}/`)) return s;
      } else if (scope !== 'all' && type !== scope) {
        return s;
      }
      matched += 1;
      const updated = { ...s };
      for (const [key, value] of Object.entries(clean)) {
        const spec = BULK_EDIT_FIELDS[key];
        if (spec.remoteOnly && type === 'local') continue;
        if (spec.types && !spec.types.includes(type)) continue;
        updated[key] = value;
        if (key === 'colorScheme') delete updated.customColors;
      }
      if (JSON.stringify(updated) !== JSON.stringify(s)) {
        changed += 1;
        return updated;
      }
      return s;
    });

    if (!opts.dryRun && changed > 0) saveSessions(next);
    return { ok: true, total: sessions.length, matched, changed, dryRun: Boolean(opts.dryRun), sessions: opts.dryRun ? undefined : next };
  });
  ipcMain.handle('sessions:save', (_event, session) => {
    const sessions = loadSessions();
    const idx = sessions.findIndex((s) => s.id === session.id);
    if (idx >= 0) {
      sessions[idx] = session;
    } else {
      sessions.push(session);
    }
    saveSessions(sessions);
    if (session.folder) {
      const folders = loadFolders();
      if (!folders.includes(session.folder)) {
        folders.push(session.folder);
        saveFolders(folders);
      }
    }
    return sessions;
  });

  ipcMain.handle('sessions:delete', (_event, sessionId) => {
    const sessions = loadSessions().filter((s) => s.id !== sessionId);
    saveSessions(sessions);
    return sessions;
  });

  ipcMain.handle('sessions:getLast', () => loadLastSessions());
  ipcMain.handle('sessions:saveLast', (_event, list) => {
    const sanitized = (Array.isArray(list) ? list : []).map((item) => {
      const copy = { ...item };
      delete copy.password;
      return copy;
    });
    saveLastSessions(sanitized);
    return { ok: true, count: sanitized.length };
  });

  ipcMain.handle('sessions:deleteMany', (_event, sessionIds) => {
    const idSet = new Set(Array.isArray(sessionIds) ? sessionIds : []);
    const sessions = loadSessions().filter((s) => !idSet.has(s.id));
    saveSessions(sessions);
    return sessions;
  });

  ipcMain.handle('sessions:moveToFolder', (_event, { sessionId, sessionIds, folderName }) => {
    const targetFolder = folderName !== undefined ? normalizeFolderPath(folderName) : '';
    const idSet = new Set(Array.isArray(sessionIds) ? sessionIds : (sessionId ? [sessionId] : []));
    const sessions = loadSessions().map((s) =>
      idSet.has(s.id) ? { ...s, folder: targetFolder } : s
    );
    saveSessions(sessions);
    if (targetFolder) {
      const folders = loadFolders();
      if (!folders.includes(targetFolder)) {
        folders.push(targetFolder);
        saveFolders(folders);
      }
    }
    return { sessions, folders: loadFolders() };
  });

  ipcMain.handle('folders:list', () => loadFolders());
  ipcMain.handle('folders:icons', () => loadFolderIcons());

  const renameSubtreeInState = (oldPath, nextPath) => {
    const prefix = `${oldPath}/`;
    const remapPath = (p) => {
      const clean = normalizeFolderPath(p);
      if (clean === oldPath) return nextPath;
      if (clean.startsWith(prefix)) return `${nextPath}/${clean.slice(prefix.length)}`;
      return clean;
    };
    const folders = loadFolders().map(remapPath);
    if (!folders.includes(nextPath)) folders.push(nextPath);
    saveFolders(folders);

    const sessions = loadSessions().map((s) => {
      const sf = normalizeFolderPath(s.folder);
      if (sf === oldPath || sf.startsWith(prefix)) {
        return { ...s, folder: remapPath(sf) };
      }
      return s;
    });
    saveSessions(sessions);

    const oldIcons = loadFolderIcons();
    const nextIcons = {};
    for (const [k, v] of Object.entries(oldIcons)) {
      const nk = (k === oldPath || k.startsWith(prefix)) ? remapPath(k) : k;
      nextIcons[nk] = v;
    }
    saveFolderIcons(nextIcons);
    return { sessions, folders: loadFolders(), folderIcons: nextIcons };
  };

  ipcMain.handle('folders:save', (_event, { oldName, name, icon }) => {
    const oldPath = normalizeFolderPath(oldName);
    const nextPath = normalizeFolderPath(name);
    if (!nextPath || (oldPath && nextPath.startsWith(`${oldPath}/`))) {
      return { sessions: loadSessions(), folders: loadFolders(), folderIcons: loadFolderIcons() };
    }
    let folderIcons = loadFolderIcons();
    let sessions = loadSessions();
    let folders = loadFolders();

    if (oldPath && oldPath !== nextPath) {
      const renamed = renameSubtreeInState(oldPath, nextPath);
      sessions = renamed.sessions;
      folders = renamed.folders;
      folderIcons = renamed.folderIcons;
    } else if (!folders.includes(nextPath)) {
      folders.push(nextPath);
      saveFolders(folders);
    }

    if (icon) folderIcons[nextPath] = icon;
    else delete folderIcons[nextPath];
    saveFolderIcons(folderIcons);

    return { sessions, folders: loadFolders(), folderIcons };
  });

  ipcMain.handle('folders:create', (_event, name) => {
    const clean = normalizeFolderPath(name);
    if (!clean) return loadFolders();
    const folders = loadFolders();
    if (!folders.includes(clean)) {
      folders.push(clean);
      saveFolders(folders);
    }
    return loadFolders();
  });

  ipcMain.handle('folders:rename', (_event, { oldName, newName }) => {
    const oldPath = normalizeFolderPath(oldName);
    const nextPath = normalizeFolderPath(newName);
    if (!oldPath || !nextPath || oldPath === nextPath || nextPath.startsWith(`${oldPath}/`)) {
      return { sessions: loadSessions(), folders: loadFolders(), folderIcons: loadFolderIcons() };
    }
    return renameSubtreeInState(oldPath, nextPath);
  });

  ipcMain.handle('folders:delete', (_event, { name, deleteSessions }) => {
    const target = normalizeFolderPath(name);
    if (!target) return { sessions: loadSessions(), folders: loadFolders(), folderIcons: loadFolderIcons() };
    const prefix = `${target}/`;
    const isSub = (p) => {
      const c = normalizeFolderPath(p);
      return c === target || c.startsWith(prefix);
    };
    const parentFallback = target.includes('/') ? target.slice(0, target.lastIndexOf('/')) : '';

    let sessions = loadSessions();
    if (deleteSessions) {
      sessions = sessions.filter((s) => !isSub(s.folder));
    } else {
      sessions = sessions.map((s) => (isSub(s.folder) ? { ...s, folder: parentFallback } : s));
    }
    saveSessions(sessions);

    const folders = loadFolders().filter((f) => !isSub(f));
    saveFolders(folders);

    const folderIcons = loadFolderIcons();
    let changedIcons = false;
    for (const k of Object.keys(folderIcons)) {
      if (isSub(k)) {
        delete folderIcons[k];
        changedIcons = true;
      }
    }
    if (changedIcons) saveFolderIcons(folderIcons);
    return { sessions, folders: loadFolders(), folderIcons };
  });

  ipcMain.handle('sessions:exportFile', async (_event, opts = {}) => {
    const targetFolder = opts?.folder ? normalizeFolderPath(opts.folder) : '';
    const allSessions = loadSessions();
    const sessions = targetFolder
      ? allSessions.filter((s) => {
          const sf = normalizeFolderPath(s.folder);
          return sf === targetFolder || sf.startsWith(`${targetFolder}/`);
        })
      : allSessions;
    const safePrefix = targetFolder
      ? `${String(targetFolder).replace(/[<>:"/\\|?*]/g, '_')}_Sessions`
      : 'NovaX_Sessions';
    const save = await dialog.showSaveDialog(mainWindow, {
      title: targetFolder ? `Export sessions from "${targetFolder}"` : 'Export NovaX Sessions',
      defaultPath: `${safePrefix}.json`,
      filters: [
        { name: 'NovaX Sessions (*.json)', extensions: ['json'] }
      ]
    });
    if (save.canceled || !save.filePath) return { canceled: true };

    const outPath = save.filePath.toLowerCase().endsWith('.json') ? save.filePath : `${save.filePath}.json`;
    fs.writeFileSync(outPath, JSON.stringify(sessions, null, 2), 'utf8');
    return { ok: true, filePath: outPath, count: sessions.length };
  });

  ipcMain.handle('sessions:importFile', async (_event, opts = {}) => {
    const targetFolder = opts?.targetFolder ? String(opts.targetFolder).trim() : '';
    const pick = await dialog.showOpenDialog(mainWindow, {
      title: targetFolder
        ? `Import sessions into "${targetFolder}" (.json or SecureCRT .xml)`
        : 'Import Sessions (.json or SecureCRT .xml)',
      properties: ['openFile'],
      filters: [
        { name: 'Supported Sessions (*.json, *.xml)', extensions: ['json', 'xml'] },
        { name: 'NovaX Sessions (*.json)', extensions: ['json'] },
        { name: 'SecureCRT Export (*.xml)', extensions: ['xml'] }
      ]
    });
    if (pick.canceled || !pick.filePaths.length) return { canceled: true };

    const filePath = pick.filePaths[0];
    const raw = fs.readFileSync(filePath, 'utf8');
    const isXml = filePath.toLowerCase().endsWith('.xml') || /^\s*<\?xml|^\s*<VanDyke/i.test(raw);
    const imported = isXml ? parseSecureCrtXmlSessions(raw) : parseImportedSessions(raw);
    if (!imported.length) {
      return { ok: false, error: isXml ? 'No valid SSH/Telnet/SFTP sessions found in SecureCRT XML.' : 'No sessions found in file.' };
    }

    const current = loadSessions();
    const extraFolders = new Set();
    for (const rawItem of imported) {
      const mergedFolder = targetFolder
        ? (rawItem.folder ? `${targetFolder}/${rawItem.folder}` : targetFolder)
        : (rawItem.folder || '');
      const item = { ...rawItem, folder: mergedFolder };
      if (mergedFolder) extraFolders.add(mergedFolder);
      const existingIdx = current.findIndex((s) => s.name === item.name && s.folder === item.folder);
      if (existingIdx >= 0) current[existingIdx] = { ...current[existingIdx], ...item };
      else current.push(item);
    }
    saveSessions(current);
    if (extraFolders.size > 0) {
      const folders = new Set(loadFolders());
      for (const f of extraFolders) folders.add(f);
      saveFolders([...folders]);
    }
    return { ok: true, sessions: current, folders: loadFolders(), importedCount: imported.length };
  });
  ipcMain.handle('sessions:saveMany', (_event, updatedList) => {
    if (!Array.isArray(updatedList)) return loadSessions();
    const current = loadSessions();
    const byId = new Map(updatedList.map((s) => [s.id, s]));
    const next = current.map((s) => (byId.has(s.id) ? byId.get(s.id) : s));
    for (const s of updatedList) {
      if (!current.some((c) => c.id === s.id)) next.push(s);
    }
    saveSessions(next);
    return next;
  });

  ipcMain.handle('dialog:pickFile', async (_event, options) => {
    const res = await dialog.showOpenDialog(mainWindow, options || { properties: ['openFile'] });
    return res.canceled ? null : res.filePaths[0];
  });

  ipcMain.handle('customIcons:list', () => loadCustomIcons());

  ipcMain.handle('customIcons:addFromDialog', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose custom session icon image',
      properties: ['openFile'],
      filters: [{ name: 'Images (*.png, *.ico, *.jpg, *.svg, *.webp)', extensions: ['png', 'ico', 'jpg', 'jpeg', 'svg', 'webp'] }]
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const filePath = res.filePaths[0];
    const ext = path.extname(filePath).toLowerCase().replace('.', '') || 'png';
    const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : ext === 'ico' ? 'image/x-icon' : `image/${ext}`;
    const b64 = fs.readFileSync(filePath).toString('base64');
    const dataUrl = `data:${mime};base64,${b64}`;
    const icons = loadCustomIcons();
    const item = { id: `custom-${Date.now()}`, name: path.basename(filePath), dataUrl };
    icons.push(item);
    saveCustomIcons(icons);
    return { ok: true, item, icons };
  });

  ipcMain.handle('customIcons:delete', (_event, id) => {
    const icons = loadCustomIcons().filter((i) => i.id !== id);
    saveCustomIcons(icons);
    return icons;
  });

  // Passwords & Credentials CRUD + Master Password + Export
  ipcMain.handle('settings:get', () => ({ ...loadSettings(), osUsername: os.userInfo().username || '' }));
  ipcMain.handle('settings:save', (_event, next) => ({ ...saveSettings(next), osUsername: os.userInfo().username || '' }));
  ipcMain.handle('colors:importFile', async (_event, opts = {}) => {
    let targetPath = opts?.filePath || '';
    if (!targetPath) {
      const pick = await dialog.showOpenDialog(mainWindow, {
        title: 'Open a color theme file',
        properties: ['openFile'],
        filters: [
          { name: 'Color theme files (*.json;*.ini;*.txt;*.xres)', extensions: ['json', 'ini', 'txt', 'xres'] },
          { name: 'All Files (*.*)', extensions: ['*'] }
        ]
      });
      if (pick.canceled || !pick.filePaths.length) return { canceled: true };
      targetPath = pick.filePaths[0];
    }
    const raw = fs.readFileSync(targetPath, 'utf8');
    const parsed = parseColorThemeContent(raw);
    if (!parsed) {
      return { ok: false, error: 'Sorry, this color theme file format is not supported.' };
    }
    const baseName = parsed.embeddedName || path.basename(targetPath, path.extname(targetPath)).replace(/_/g, ' ').trim() || 'Imported theme';
    return { ok: true, name: baseName, colors: parsed.colors, filePath: targetPath };
  });
  ipcMain.handle('colors:exportFile', async (_event, payload = {}) => {
    const rawName = String(payload?.name || 'Current_global_color_theme').trim();
    const safeFileBase = rawName.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') || 'Current_global_color_theme';
    const save = await dialog.showSaveDialog(mainWindow, {
      title: 'Save color theme as...',
      defaultPath: `${safeFileBase}.json`,
      filters: [
        { name: 'NovaX Color Theme (*.json)', extensions: ['json'] }
      ]
    });
    if (save.canceled || !save.filePath) return { canceled: true };
    const outPath = save.filePath.toLowerCase().endsWith('.json') ? save.filePath : `${save.filePath}.json`;
    const themePayload = {
      name: rawName,
      ...getDefaultTerminalColors(),
      ...(payload?.colors || {})
    };
    fs.writeFileSync(outPath, JSON.stringify(themePayload, null, 2), 'utf8');
    return { ok: true, filePath: outPath };
  });

  // Custom Keyword Highlighting Rule Sets CRUD + Import/Export (.ini / .json)
  ipcMain.handle('highlights:list', () => loadHighlightRuleSets());
  ipcMain.handle('highlights:save', (_event, ruleSets) => saveHighlightRuleSets(ruleSets));
  ipcMain.handle('highlights:importFile', async () => {
    const pick = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Keyword Highlighting Rules (SecureCRT .ini or NovaX .json)',
      properties: ['openFile'],
      filters: [
        { name: 'Keyword Highlighting Files (*.ini;*.json)', extensions: ['ini', 'json'] },
        { name: 'SecureCRT Keyword List (*.ini)', extensions: ['ini'] },
        { name: 'NovaX Highlight Rules (*.json)', extensions: ['json'] },
        { name: 'All Files (*.*)', extensions: ['*'] }
      ]
    });
    if (pick.canceled || !pick.filePaths.length) return { canceled: true };
    const targetPath = pick.filePaths[0];
    try {
      const content = fs.readFileSync(targetPath, 'utf8');
      const fileName = path.basename(targetPath);
      const ext = path.extname(targetPath).toLowerCase();
      return { ok: true, fileName, ext, content, filePath: targetPath };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Failed to read file.' };
    }
  });
  ipcMain.handle('highlights:exportFile', async (_event, payload = {}) => {
    const format = payload?.format === 'ini' ? 'ini' : 'json';
    const rawName = String(payload?.defaultName || 'NovaX_Highlight_Rules').trim();
    const safeBase = rawName.replace(/[\\/:*?"<>|]+/g, '_').replace(/^_+|_+$/g, '') || 'NovaX_Highlight_Rules';
    const save = await dialog.showSaveDialog(mainWindow, {
      title: format === 'ini' ? 'Export SecureCRT Keyword List (.ini)' : 'Export NovaX Highlight Rules (.json)',
      defaultPath: `${safeBase}.${format}`,
      filters: format === 'ini'
        ? [{ name: 'SecureCRT Keyword List (*.ini)', extensions: ['ini'] }]
        : [{ name: 'NovaX Highlight Rules (*.json)', extensions: ['json'] }]
    });
    if (save.canceled || !save.filePath) return { canceled: true };
    const extSuffix = `.${format}`;
    const outPath = save.filePath.toLowerCase().endsWith(extSuffix) ? save.filePath : `${save.filePath}${extSuffix}`;
    try {
      fs.writeFileSync(outPath, String(payload?.content ?? ''), 'utf8');
      return { ok: true, filePath: outPath };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Failed to save file.' };
    }
  });
  ipcMain.handle('presets:get', () => loadSessionPresets());
  ipcMain.handle('presets:save', (_event, { type, preset }) => saveSessionPreset(type, preset));

  ipcMain.handle('credentials:status', () => {
    const meta = loadMasterMeta();
    return {
      hasMasterPassword: Boolean(meta?.enabled),
      unlocked: !meta?.enabled || Boolean(masterKeyBuffer)
    };
  });

  ipcMain.handle('credentials:unlock', (_event, password) => {
    const meta = loadMasterMeta();
    const key = verifyMasterPassword(password, meta);
    if (!key) return { ok: false, error: 'Incorrect Master Password.' };
    masterKeyBuffer = key;
    return { ok: true, credentials: loadCredentials(), sessions: loadSessions(), presets: loadSessionPresets() };
  });

  ipcMain.handle('credentials:setMasterPassword', (_event, { currentPassword, newPassword }) => {
    if (!newPassword || String(newPassword).length < 4) {
      return { ok: false, error: 'Master Password must be at least 4 characters.' };
    }
    const meta = loadMasterMeta();
    if (meta?.enabled) {
      const verified = verifyMasterPassword(currentPassword || '', meta);
      if (!verified) return { ok: false, error: 'Current Master Password is incorrect.' };
      masterKeyBuffer = verified;
    }
    const currentList = loadCredentials();
    const currentSessions = loadSessions();
    const currentPresets = loadSessionPresets();
    const salt = crypto.randomBytes(16).toString('hex');
    const newKey = deriveMasterKey(newPassword, salt);
    masterKeyBuffer = newKey;
    saveMasterMeta({
      enabled: true,
      salt,
      verifierHash: computeVerifierHash(newKey)
    });
    saveCredentials(currentList);
    saveSessions(currentSessions);
    saveAllSessionPresets(currentPresets);
    return { ok: true };
  });

  ipcMain.handle('credentials:removeMasterPassword', (_event, currentPassword) => {
    const meta = loadMasterMeta();
    if (meta?.enabled) {
      const verified = verifyMasterPassword(currentPassword || '', meta);
      if (!verified) return { ok: false, error: 'Current Master Password is incorrect.' };
      masterKeyBuffer = verified;
    }
    const currentList = loadCredentials();
    const currentSessions = loadSessions();
    const currentPresets = loadSessionPresets();
    saveMasterMeta({ enabled: false });
    masterKeyBuffer = null;
    saveCredentials(currentList);
    saveSessions(currentSessions);
    saveAllSessionPresets(currentPresets);
    return { ok: true };
  });

  ipcMain.handle('credentials:list', () => loadCredentials());

  ipcMain.handle('credentials:save', (_event, item) => {
    const list = loadCredentials();
    const idx = list.findIndex((c) => c.id === item.id);
    if (idx >= 0) list[idx] = item;
    else list.push(item);
    saveCredentials(list);
    return list;
  });

  ipcMain.handle('credentials:delete', (_event, id) => {
    const list = loadCredentials().filter((c) => c.id !== id);
    saveCredentials(list);
    return list;
  });

  ipcMain.handle('credentials:deleteAll', (_event, kind) => {
    const list = kind ? loadCredentials().filter((c) => c.kind !== kind) : [];
    saveCredentials(list);
    return list;
  });

  ipcMain.handle('credentials:exportFile', async () => {
    const list = loadCredentials();
    const save = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Passwords & Credentials',
      defaultPath: 'NovaX_Credentials.json',
      filters: [{ name: 'JSON (*.json)', extensions: ['json'] }]
    });
    if (save.canceled || !save.filePath) return { canceled: true };
    fs.writeFileSync(save.filePath, JSON.stringify(list, null, 2), 'utf8');
    return { ok: true, filePath: save.filePath, count: list.length };
  });

  ipcMain.handle('term:openLocal', (_event, payload) => openLocalTerminal(payload));
  ipcMain.handle('term:openSsh', (_event, payload) => openSshTerminal(payload));
  ipcMain.handle('term:openTelnet', (_event, payload) => openTelnetTerminal(payload));
  ipcMain.handle('term:probeSsh', (_event, { host, port = 22, timeoutMs = 6000 }) => {
    return new Promise((resolve) => {
      if (!host) return resolve({ ok: false, error: 'Missing host.' });
      let done = false;
      const finish = (res) => {
        if (done) return;
        done = true;
        try { sock.destroy(); } catch {}
        resolve(res);
      };
      const sock = net.createConnection({ host: String(host).trim(), port: Number(port) || 22 });
      sock.setTimeout(Number(timeoutMs) || 6000);
      sock.once('connect', () => finish({ ok: true }));
      sock.once('timeout', () => finish({ ok: false, error: `Connection timed out (${host}:${Number(port) || 22})` }));
      sock.once('error', (err) => finish({ ok: false, error: err.message || 'Connection failed' }));
    });
  });

  ipcMain.on('term:write', (_event, { tabId, data }) => {
    const entry = terminals.get(tabId);
    if (!entry) return;
    if (entry.kind === 'pty' && entry.pty) {
      entry.pty.write(data);
    } else if (entry.kind === 'spawn' && entry.proc && entry.proc.stdin.writable) {
      const normalized = data === '\r' ? '\r\n' : data;
      entry.proc.stdin.write(normalized);
      sendToRenderer('term:data', { tabId, data: normalized });
    } else if (entry.kind === 'ssh' && entry.kbdIntPrompt) {
      const k = entry.kbdIntPrompt;
      const curPrompt = k.prompts[k.idx] || { echo: false };
      for (const ch of data) {
        if (ch === '\r' || ch === '\n') {
          sendToRenderer('term:data', { tabId, data: '\r\n' });
          k.answers.push(k.buffer);
          k.buffer = '';
          k.idx += 1;
          if (k.idx < k.prompts.length) {
            sendToRenderer('term:data', { tabId, data: k.prompts[k.idx].prompt || 'Response: ' });
          } else {
            entry.kbdIntPrompt = null;
            try { k.finishPrompts(k.answers); } catch {}
            break;
          }
        } else if (ch === '\x7f' || ch === '\b') {
          if (k.buffer.length > 0) {
            k.buffer = k.buffer.slice(0, -1);
            if (curPrompt.echo) sendToRenderer('term:data', { tabId, data: '\b \b' });
          }
        } else if (ch >= ' ') {
          k.buffer += ch;
          if (curPrompt.echo) sendToRenderer('term:data', { tabId, data: ch });
        }
      }
    } else if (entry.kind === 'ssh' && entry.stream && entry.stream.writable) {
      entry.stream.write(data);
    } else if (entry.kind === 'telnet' && entry.socket && !entry.socket.destroyed) {
      entry.socket.write(data);
    }
  });

  ipcMain.on('term:resize', (_event, { tabId, cols, rows }) => {
    const entry = terminals.get(tabId);
    if (!entry || cols < 1 || rows < 1) return;
    if (entry.kind === 'pty' && entry.pty) {
      entry.pty.resize(cols, rows);
    } else if (entry.kind === 'ssh' && entry.stream) {
      entry.stream.setWindow(rows, cols, 0, 0);
    } else if (entry.kind === 'telnet') {
      entry.cols = cols;
      entry.rows = rows;
      if (entry.nawsEnabled && entry.socket) sendTelnetNaws(entry.socket, cols, rows);
    }
  });

  ipcMain.on('term:close', (_event, { tabId }) => {
    closeTerminal(tabId);
  });

  ipcMain.handle('sftp:list', async (_event, { tabId, remotePath }) => {
    const entry = terminals.get(tabId);
    if (isLocalTab(tabId)) {
      const target = remotePath && remotePath !== '/' && remotePath !== '.'
        ? remotePath
        : (entry?.cwd || os.homedir());
      return listLocalFiles(target);
    }

    const sftp = await getSftp(tabId);
    const targetPath = await new Promise((resolve, reject) => {
      sftp.realpath(remotePath || '.', (err, absPath) => {
        if (err) reject(err);
        else resolve(absPath);
      });
    });

    const list = await new Promise((resolve, reject) => {
      sftp.readdir(targetPath, (err, entries) => {
        if (err) reject(err);
        else resolve(entries);
      });
    });

    const entries = list
      .map((item) => ({
        name: item.filename,
        isDir: item.longname.startsWith('d'),
        size: item.attrs?.size ?? 0,
        mtime: item.attrs?.mtime ? item.attrs.mtime * 1000 : 0,
        perms: item.longname.split(/\s+/)[0] || ''
      }))
      .sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));

    return { path: targetPath, entries, mode: 'sftp' };
  });

  ipcMain.handle('sftp:mkdir', async (_event, { tabId, remotePath }) => {
    if (isLocalTab(tabId)) {
      fs.mkdirSync(remotePath, { recursive: true });
      return { ok: true };
    }
    const sftp = await getSftp(tabId);
    await new Promise((resolve, reject) => {
      sftp.mkdir(remotePath, (err) => (err ? reject(err) : resolve()));
    });
    return { ok: true };
  });

  ipcMain.handle('sftp:delete', async (_event, { tabId, remotePath, isDir }) => {
    if (isLocalTab(tabId)) {
      fs.rmSync(remotePath, { recursive: Boolean(isDir), force: true });
      return { ok: true };
    }
    const sftp = await getSftp(tabId);
    await new Promise((resolve, reject) => {
      const fn = isDir ? sftp.rmdir.bind(sftp) : sftp.unlink.bind(sftp);
      fn(remotePath, (err) => (err ? reject(err) : resolve()));
    });
    return { ok: true };
  });

  ipcMain.handle('sftp:rename', async (_event, { tabId, oldPath, newPath }) => {
    if (isLocalTab(tabId)) {
      fs.renameSync(oldPath, newPath);
      return { ok: true };
    }
    const sftp = await getSftp(tabId);
    await new Promise((resolve, reject) => {
      sftp.rename(oldPath, newPath, (err) => (err ? reject(err) : resolve()));
    });
    return { ok: true };
  });

  const applyUploadPreserveDate = async (sftp, localPath, remotePath) => {
    if ((cachedSettings || loadSettings()).sshPreserveDates === false) return;
    try {
      const st = fs.statSync(localPath);
      await new Promise((resolve) => {
        sftp.utimes(remotePath, Math.floor(st.atimeMs / 1000), Math.floor(st.mtimeMs / 1000), () => resolve());
      });
    } catch {}
  };

  const applyDownloadPreserveDate = async (sftp, remotePath, localPath) => {
    if ((cachedSettings || loadSettings()).sshPreserveDates === false) return;
    try {
      const st = await new Promise((resolve, reject) => {
        sftp.stat(remotePath, (err, stats) => (err ? reject(err) : resolve(stats)));
      });
      if (st?.mtime) {
        fs.utimesSync(localPath, st.atime || st.mtime, st.mtime);
      }
    } catch {}
  };

  const emitSftpProgress = (tabId, payload) => {
    sendToRenderer('sftp:progress', { tabId, ...payload });
  };

  ipcMain.handle('sftp:upload', async (_event, { tabId, remoteDir }) => {
    const pick = await dialog.showOpenDialog(mainWindow, {
      title: 'Upload file(s) to current directory',
      properties: ['openFile', 'multiSelections']
    });
    if (pick.canceled || !pick.filePaths.length) return { canceled: true };

    const totalFiles = pick.filePaths.length;
    if (isLocalTab(tabId)) {
      const destDir = remoteDir && fs.existsSync(remoteDir) ? remoteDir : os.homedir();
      pick.filePaths.forEach((localPath, idx) => {
        const name = path.basename(localPath);
        emitSftpProgress(tabId, {
          direction: 'upload',
          fileName: totalFiles > 1 ? `(${idx + 1}/${totalFiles}) ${name}` : name,
          pct: Math.round(((idx + 1) / totalFiles) * 100),
          done: idx + 1 === totalFiles
        });
        fs.copyFileSync(localPath, path.join(destDir, name));
      });
      return { ok: true, count: totalFiles };
    }

    const sftp = await getSftp(tabId);
    for (let i = 0; i < totalFiles; i++) {
      const localPath = pick.filePaths[i];
      const name = path.basename(localPath);
      const label = totalFiles > 1 ? `(${i + 1}/${totalFiles}) ${name}` : name;
      const remotePath = path.posix.join(remoteDir || '/', name);
      let lastEmit = 0;
      emitSftpProgress(tabId, { direction: 'upload', fileName: label, pct: 0, done: false });
      await new Promise((resolve, reject) => {
        sftp.fastPut(localPath, remotePath, {
          step: (transferred, _chunk, total) => {
            const now = Date.now();
            if (now - lastEmit < 80 && transferred < total) return;
            lastEmit = now;
            const pct = total > 0 ? Math.min(100, Math.round((transferred / total) * 100)) : 100;
            emitSftpProgress(tabId, { direction: 'upload', fileName: label, transferred, total, pct, done: false });
          }
        }, (err) => (err ? reject(err) : resolve()));
      });
      await applyUploadPreserveDate(sftp, localPath, remotePath);
      emitSftpProgress(tabId, { direction: 'upload', fileName: label, pct: 100, done: i + 1 === totalFiles });
    }
    return { ok: true, count: totalFiles };
  });

  ipcMain.handle('sftp:uploadPaths', async (_event, { tabId, remoteDir, localPaths }) => {
    if (!Array.isArray(localPaths) || !localPaths.length) return { ok: false };
    const filesOnly = localPaths.filter((p) => fs.existsSync(p) && fs.statSync(p).isFile());
    if (!filesOnly.length) return { ok: false };

    const totalFiles = filesOnly.length;
    if (isLocalTab(tabId)) {
      const destDir = remoteDir && fs.existsSync(remoteDir) ? remoteDir : os.homedir();
      filesOnly.forEach((localPath, idx) => {
        const name = path.basename(localPath);
        fs.copyFileSync(localPath, path.join(destDir, name));
        emitSftpProgress(tabId, {
          direction: 'upload',
          fileName: totalFiles > 1 ? `(${idx + 1}/${totalFiles}) ${name}` : name,
          pct: Math.round(((idx + 1) / totalFiles) * 100),
          done: idx + 1 === totalFiles
        });
      });
      return { ok: true, count: totalFiles };
    }

    const sftp = await getSftp(tabId);
    for (let i = 0; i < totalFiles; i++) {
      const localPath = filesOnly[i];
      const name = path.basename(localPath);
      const label = totalFiles > 1 ? `(${i + 1}/${totalFiles}) ${name}` : name;
      const remotePath = path.posix.join(remoteDir || '/', name);
      let lastEmit = 0;
      emitSftpProgress(tabId, { direction: 'upload', fileName: label, pct: 0, done: false });
      await new Promise((resolve, reject) => {
        sftp.fastPut(localPath, remotePath, {
          step: (transferred, _chunk, total) => {
            const now = Date.now();
            if (now - lastEmit < 80 && transferred < total) return;
            lastEmit = now;
            const pct = total > 0 ? Math.min(100, Math.round((transferred / total) * 100)) : 100;
            emitSftpProgress(tabId, { direction: 'upload', fileName: label, transferred, total, pct, done: false });
          }
        }, (err) => (err ? reject(err) : resolve()));
      });
      await applyUploadPreserveDate(sftp, localPath, remotePath);
      emitSftpProgress(tabId, { direction: 'upload', fileName: label, pct: 100, done: i + 1 === totalFiles });
    }
    return { ok: true, count: totalFiles };
  });

  ipcMain.handle('sftp:download', async (_event, { tabId, remotePath, fileName }) => {
    const baseName = fileName || path.basename(remotePath);
    const save = await dialog.showSaveDialog(mainWindow, {
      title: 'Save file as...',
      defaultPath: baseName
    });
    if (save.canceled || !save.filePath) return { canceled: true };

    if (isLocalTab(tabId)) {
      emitSftpProgress(tabId, { direction: 'download', fileName: baseName, pct: 0, done: false });
      fs.copyFileSync(remotePath, save.filePath);
      emitSftpProgress(tabId, { direction: 'download', fileName: baseName, pct: 100, done: true });
      return { ok: true, localPath: save.filePath };
    }

    const sftp = await getSftp(tabId);
    let lastEmit = 0;
    emitSftpProgress(tabId, { direction: 'download', fileName: baseName, pct: 0, done: false });
    await new Promise((resolve, reject) => {
      sftp.fastGet(remotePath, save.filePath, {
        step: (transferred, _chunk, total) => {
          const now = Date.now();
          if (now - lastEmit < 80 && transferred < total) return;
          lastEmit = now;
          const pct = total > 0 ? Math.min(100, Math.round((transferred / total) * 100)) : 100;
          emitSftpProgress(tabId, { direction: 'download', fileName: baseName, transferred, total, pct, done: false });
        }
      }, (err) => (err ? reject(err) : resolve()));
    });
    await applyDownloadPreserveDate(sftp, remotePath, save.filePath);
    emitSftpProgress(tabId, { direction: 'download', fileName: baseName, pct: 100, done: true });
    return { ok: true, localPath: save.filePath };
  });

  ipcMain.handle('sftp:downloadFolder', async (_event, { tabId, remotePath, folderName }) => {
    const pick = await dialog.showOpenDialog(mainWindow, {
      title: `Select destination folder for "${folderName || path.posix.basename(remotePath)}"`,
      properties: ['openDirectory', 'createDirectory']
    });
    if (pick.canceled || !pick.filePaths.length) return { canceled: true };

    const safeName = folderName || path.posix.basename(remotePath) || 'folder';
    const destRoot = path.join(pick.filePaths[0], safeName);
    fs.mkdirSync(destRoot, { recursive: true });

    if (isLocalTab(tabId)) {
      emitSftpProgress(tabId, { direction: 'download', fileName: `${safeName}/`, pct: 0, done: false });
      fs.cpSync(remotePath, destRoot, { recursive: true });
      emitSftpProgress(tabId, { direction: 'download', fileName: `${safeName}/`, pct: 100, done: true });
      return { ok: true, localDir: destRoot, fileCount: 1 };
    }

    const sftp = await getSftp(tabId);
    const filesToGet = [];
    const dirsToMake = [destRoot];

    const walkRemote = async (curRemote, curLocal) => {
      const entries = await new Promise((resolve, reject) => {
        sftp.readdir(curRemote, (err, list) => (err ? reject(err) : resolve(list || [])));
      });
      for (const item of entries) {
        if (!item.filename || item.filename === '.' || item.filename === '..') continue;
        const nextRemote = curRemote === '/' ? `/${item.filename}` : `${curRemote}/${item.filename}`;
        const nextLocal = path.join(curLocal, item.filename);
        const isDir = Boolean(item.longname && item.longname.startsWith('d'));
        const isLink = Boolean(item.longname && item.longname.startsWith('l'));
        if (isDir) {
          dirsToMake.push(nextLocal);
          await walkRemote(nextRemote, nextLocal);
        } else if (!isLink) {
          filesToGet.push({ remote: nextRemote, local: nextLocal, name: item.filename });
        }
      }
    };

    emitSftpProgress(tabId, { direction: 'download', fileName: `Scanning ${safeName}/...`, pct: 0, done: false });
    await walkRemote(remotePath, destRoot);
    for (const d of dirsToMake) fs.mkdirSync(d, { recursive: true });

    const totalFiles = filesToGet.length;
    if (totalFiles === 0) {
      emitSftpProgress(tabId, { direction: 'download', fileName: `${safeName}/ (empty)`, pct: 100, done: true });
      return { ok: true, localDir: destRoot, fileCount: 0 };
    }

    for (let i = 0; i < totalFiles; i++) {
      const f = filesToGet[i];
      const label = `(${i + 1}/${totalFiles}) ${f.name}`;
      let lastEmit = 0;
      const basePct = (i / totalFiles) * 100;
      const slicePct = 100 / totalFiles;
      emitSftpProgress(tabId, { direction: 'download', fileName: label, pct: Math.round(basePct), done: false });
      await new Promise((resolve, reject) => {
        sftp.fastGet(f.remote, f.local, {
          step: (transferred, _chunk, total) => {
            const now = Date.now();
            if (now - lastEmit < 80 && transferred < total) return;
            lastEmit = now;
            const fileFrac = total > 0 ? transferred / total : 1;
            const pct = Math.min(100, Math.round(basePct + fileFrac * slicePct));
            emitSftpProgress(tabId, { direction: 'download', fileName: label, pct, done: false });
          }
        }, (err) => (err ? reject(err) : resolve()));
      });
      await applyDownloadPreserveDate(sftp, f.remote, f.local);
    }

    emitSftpProgress(tabId, { direction: 'download', fileName: `${safeName}/ (${totalFiles} files)`, pct: 100, done: true });
    return { ok: true, localDir: destRoot, fileCount: totalFiles };
  });

  ipcMain.handle('sftp:chmod', async (_event, { tabId, remotePath, mode }) => {
    const cleanMode = String(mode || '').trim();
    if (!/^[0-7]{3,4}$/.test(cleanMode)) {
      throw new Error('Invalid octal permission (use 3 or 4 digits, e.g. 755 or 644).');
    }
    const numericMode = parseInt(cleanMode, 8);
    if (isLocalTab(tabId)) {
      fs.chmodSync(remotePath, numericMode);
      return { ok: true, mode: cleanMode };
    }
    const sftp = await getSftp(tabId);
    await new Promise((resolve, reject) => {
      sftp.chmod(remotePath, numericMode, (err) => (err ? reject(err) : resolve()));
    });
    return { ok: true, mode: cleanMode };
  });

  ipcMain.handle('sftp:readFile', async (_event, { tabId, remotePath }) => {
    if (isLocalTab(tabId)) {
      const content = fs.readFileSync(remotePath, 'utf8');
      return { ok: true, content };
    }
    const sftp = await getSftp(tabId);
    const chunks = [];
    await new Promise((resolve, reject) => {
      const stream = sftp.createReadStream(remotePath, { encoding: 'utf8' });
      stream.on('data', (chunk) => chunks.push(chunk));
      stream.on('error', reject);
      stream.on('end', resolve);
    });
    return { ok: true, content: chunks.join('') };
  });

  ipcMain.handle('sftp:writeFile', async (_event, { tabId, remotePath, content }) => {
    if (isLocalTab(tabId)) {
      fs.writeFileSync(remotePath, content, 'utf8');
      return { ok: true };
    }
    const sftp = await getSftp(tabId);
    await new Promise((resolve, reject) => {
      const stream = sftp.createWriteStream(remotePath, { encoding: 'utf8' });
      stream.on('error', reject);
      stream.on('close', resolve);
      stream.end(content, 'utf8');
    });
    return { ok: true };
  });

  ipcMain.handle('sftp:editExternal', async (_event, { tabId, remotePath, isNewFile, editorPath }) => {
    const exe = String(editorPath || '').trim().replace(/^"(.*)"$/, '$1');
    if (!exe) throw new Error('No external editor configured.');

    if (isLocalTab(tabId)) {
      if (isNewFile && !fs.existsSync(remotePath)) {
        fs.writeFileSync(remotePath, '', 'utf8');
      }
      const child = spawn(exe, [remotePath], { detached: true, stdio: 'ignore' });
      child.unref();
      return { ok: true, localPath: remotePath, mode: 'local' };
    }

    const entry = terminals.get(tabId);
    if (!entry) throw new Error('Session is no longer active.');

    const editDir = path.join(os.tmpdir(), 'NovaX_Edit', String(tabId).replace(/[^a-zA-Z0-9_-]/g, '_'));
    fs.mkdirSync(editDir, { recursive: true });
    const tempFile = path.join(editDir, path.posix.basename(remotePath) || 'remote_file.txt');

    if (isNewFile) {
      fs.writeFileSync(tempFile, '', 'utf8');
    } else {
      const sftp = await getSftp(tabId);
      await new Promise((resolve, reject) => {
        sftp.fastGet(remotePath, tempFile, (err) => (err ? reject(err) : resolve()));
      });
    }

    if (!Array.isArray(entry.watchedTempFiles)) entry.watchedTempFiles = [];
    if (!entry.watchedTempFiles.includes(tempFile)) {
      entry.watchedTempFiles.push(tempFile);
      fs.watchFile(tempFile, { interval: 800 }, async (curr, prev) => {
        if (!terminals.has(tabId) || curr.mtimeMs <= prev.mtimeMs) return;
        try {
          const sftp = await getSftp(tabId);
          await new Promise((resolve, reject) => {
            sftp.fastPut(tempFile, remotePath, (err) => (err ? reject(err) : resolve()));
          });
        } catch {}
      });
    }

    const child = spawn(exe, [tempFile], { detached: true, stdio: 'ignore' });
    child.unref();
    return { ok: true, localPath: tempFile, mode: 'remote-sync' };
  });

const activeTunnels = new Map();

function loadTunnels() {
  const raw = readJsonList('tunnels.json', () => []);
  return raw.map((t) => revealSessionSecrets(t));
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
  if (!rt) return { status: 'stopped', activeConns: 0, error: '' };
  return { status: rt.status, activeConns: rt.activeConns || 0, error: rt.error || '' };
}

function emitTunnelStatus(id) {
  sendToRenderer('tunnels:status', { id, ...getTunnelRuntimeSnapshot(id) });
}

function stopSshTunnel(id) {
  const rt = activeTunnels.get(id);
  if (!rt) return { ok: true };
  activeTunnels.delete(id);
  try {
    if (rt.sockets) {
      for (const s of rt.sockets) {
        try { s.destroy(); } catch {}
      }
    }
    if (rt.server) {
      try { rt.server.close(); } catch {}
    }
    if (rt.client) {
      try { rt.client.end(); } catch {}
    }
  } catch {}
  emitTunnelStatus(id);
  return { ok: true };
}

function handleSocks5Client(sock, sshClient, rt, onConnDelta) {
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

function startSshTunnel(tunnelConfig) {
  const id = tunnelConfig?.id;
  if (!id) return Promise.resolve({ ok: false, error: 'Missing tunnel ID.' });
  stopSshTunnel(id);

  const client = new SshClient();
  const rt = {
    id,
    config: tunnelConfig,
    client,
    server: null,
    sockets: new Set(),
    status: 'connecting',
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

    const fail = (msg) => {
      if (activeTunnels.get(id) === rt) {
        rt.status = 'error';
        rt.error = msg;
        try { if (rt.server) rt.server.close(); } catch {}
        try { rt.client.end(); } catch {}
        emitTunnelStatus(id);
      }
      finish({ ok: false, error: msg });
    };

    client.on('error', (err) => fail(err.message || 'SSH connection error'));
    client.on('close', () => {
      if (activeTunnels.get(id) === rt && rt.status !== 'error') {
        stopSshTunnel(id);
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
    if (tunnelConfig.sessionId) {
      const matchedSess = loadSessions().find((s) => s.id === tunnelConfig.sessionId);
      if (matchedSess) {
        if (!resolvedPass && matchedSess.password) resolvedPass = matchedSess.password;
        if (!resolvedKeyPath && matchedSess.privateKeyPath) {
          resolvedKeyPath = matchedSess.privateKeyPath;
          if (!resolvedPassphrase && matchedSess.passphrase) resolvedPassphrase = matchedSess.passphrase;
        }
        if (matchedSess.credentialId && !resolvedPass) {
          const cred = loadCredentials().find((c) => c.id === matchedSess.credentialId);
          if (cred) {
            if (!resolvedUser) resolvedUser = cred.username;
            if (!resolvedPass) resolvedPass = cred.password;
          }
        }
      }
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

    try {
      client.connect(connectOpts);
    } catch (err) {
      fail(err.message || 'SSH connect error');
    }
  });
}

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

  ipcMain.handle('snippets:list', () => {
    return readJsonList('snippets.json', () => []);
  });

  ipcMain.handle('snippets:save', (_event, snippet) => {
    const list = readJsonList('snippets.json', () => []);
    const id = snippet?.id || `snip-${Date.now()}`;
    const nextItem = {
      id,
      name: String(snippet?.name || 'Untitled Snippet').trim() || 'Untitled Snippet',
      category: String(snippet?.category || 'General').trim() || 'General',
      command: String(snippet?.command || ''),
      autoEnter: snippet?.autoEnter !== false,
      description: String(snippet?.description || '').trim()
    };
    const idx = list.findIndex((s) => s.id === id);
    if (idx >= 0) list[idx] = nextItem;
    else list.push(nextItem);
    writeJsonList('snippets.json', list);
    return list;
  });

  ipcMain.handle('snippets:delete', (_event, id) => {
    const next = readJsonList('snippets.json', () => []).filter((s) => s.id !== id);
    writeJsonList('snippets.json', next);
    return next;
  });

  ipcMain.handle('snippets:renameCategory', (_event, oldCategory, newCategory) => {
    const oldCat = String(oldCategory || '').trim() || 'General';
    const nextCat = String(newCategory || '').trim() || 'General';
    const list = readJsonList('snippets.json', () => []);
    if (oldCat === nextCat) return list;
    const next = list.map((s) => {
      const cat = String(s.category || 'General').trim() || 'General';
      return cat === oldCat ? { ...s, category: nextCat } : s;
    });
    writeJsonList('snippets.json', next);
    return next;
  });

  ipcMain.handle('snippets:deleteCategory', (_event, category) => {
    const targetCat = String(category || '').trim() || 'General';
    const next = readJsonList('snippets.json', () => []).filter((s) => {
      const cat = String(s.category || 'General').trim() || 'General';
      return cat !== targetCat;
    });
    writeJsonList('snippets.json', next);
    return next;
  });

  ipcMain.handle('knownHosts:list', () => {
    const map = loadKnownHosts();
    return Object.entries(map)
      .map(([id, v]) => ({ id, ...v }))
      .sort((a, b) => String(a.host || a.id).localeCompare(String(b.host || b.id)));
  });

  ipcMain.handle('knownHosts:delete', (_event, id) => {
    const map = loadKnownHosts();
    if (id && map[id]) {
      delete map[id];
      saveKnownHosts(map);
    }
    return Object.entries(map)
      .map(([k, v]) => ({ id: k, ...v }))
      .sort((a, b) => String(a.host || a.id).localeCompare(String(b.host || b.id)));
  });

  ipcMain.handle('knownHosts:deleteAll', () => {
    saveKnownHosts({});
    return [];
  });

  // SSH Key Generator & One-Click Deploy (ssh-copy-id)
  const getSshKeysDir = () => path.join(os.homedir(), '.ssh');

  const computeSshPubFingerprint = (pubLine) => {
    try {
      const parts = String(pubLine || '').trim().split(/\s+/);
      if (parts.length < 2) return '';
      const raw = Buffer.from(parts[1], 'base64');
      if (!raw.length) return '';
      const digest = crypto.createHash('sha256').update(raw).digest('base64').replace(/=+$/, '');
      return `SHA256:${digest}`;
    } catch {
      return '';
    }
  };

  const parseSshPubEntry = (sshDir, pubFileName) => {
    const pubPath = path.join(sshDir, pubFileName);
    const privName = pubFileName.replace(/\.pub$/i, '');
    const privPath = path.join(sshDir, privName);
    const hasPrivate = fs.existsSync(privPath);
    const rawPub = fs.readFileSync(pubPath, 'utf8').trim();
    const firstLine = rawPub.split(/\r?\n/).find((l) => l.trim()) || '';
    const parts = firstLine.trim().split(/\s+/);
    const keyTypeRaw = parts[0] || '';
    let keyType = 'KEY';
    if (keyTypeRaw.includes('ed25519')) keyType = 'ED25519';
    else if (keyTypeRaw.includes('rsa')) keyType = 'RSA';
    else if (keyTypeRaw.includes('ecdsa')) keyType = 'ECDSA';
    const comment = parts.slice(2).join(' ');
    return {
      name: privName,
      pubFileName,
      pubPath,
      privatePath: hasPrivate ? privPath : '',
      hasPrivate,
      keyType,
      keyTypeRaw,
      comment,
      fingerprint: computeSshPubFingerprint(firstLine),
      publicKey: firstLine
    };
  };

  const listSshKeysInDir = () => {
    const sshDir = getSshKeysDir();
    if (!fs.existsSync(sshDir)) return { sshDir, keys: [] };
    const entries = fs.readdirSync(sshDir, { withFileTypes: true });
    const pubFiles = entries
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.pub'))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b));
    const keys = pubFiles.map((fn) => parseSshPubEntry(sshDir, fn));
    return { sshDir, keys };
  };

  ipcMain.handle('sshKeys:list', () => {
    return listSshKeysInDir();
  });

  ipcMain.handle('sshKeys:generate', (_event, opts = {}) => {
    try {
      const sshDir = getSshKeysDir();
      const rawName = path.basename(String(opts.name || '').trim() || 'id_ed25519').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
      const safeName = rawName.replace(/\.pub$/i, '') || 'id_ed25519';
      const privPath = path.join(sshDir, safeName);
      const pubPath = path.join(sshDir, `${safeName}.pub`);

      if ((fs.existsSync(privPath) || fs.existsSync(pubPath)) && !opts.overwrite) {
        return { ok: false, exists: true, error: `Key "${safeName}" already exists in ${sshDir}` };
      }

      const algo = String(opts.algorithm || 'ed25519').toLowerCase();
      const defaultComment = `${os.userInfo().username || 'user'}@NovaX`;
      const comment = String(opts.comment ?? defaultComment).trim();
      const passphrase = String(opts.passphrase || '');

      const genOpts = { comment };
      if (passphrase) {
        genOpts.passphrase = passphrase;
        genOpts.cipher = 'aes256-cbc';
      }

      let pair;
      if (algo === 'rsa-4096') {
        pair = sshUtils.generateKeyPairSync('rsa', { ...genOpts, bits: 4096 });
      } else if (algo === 'rsa-2048') {
        pair = sshUtils.generateKeyPairSync('rsa', { ...genOpts, bits: 2048 });
      } else if (algo === 'ecdsa-256') {
        pair = sshUtils.generateKeyPairSync('ecdsa', { ...genOpts, bits: 256 });
      } else {
        pair = sshUtils.generateKeyPairSync('ed25519', genOpts);
      }

      fs.mkdirSync(sshDir, { recursive: true });
      fs.writeFileSync(privPath, pair.private, { encoding: 'utf8', mode: 0o600 });
      fs.writeFileSync(pubPath, `${String(pair.public).trim()}\n`, { encoding: 'utf8', mode: 0o644 });

      return {
        ok: true,
        key: parseSshPubEntry(sshDir, `${safeName}.pub`),
        ...listSshKeysInDir()
      };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  // Network Tools: Ping Monitor, DNS Lookup & Traceroute
  const { parseTracerouteLine, createLineSplitter } = require('./traceroute-parser');
  const isValidNetHost = (h) => /^[A-Za-z0-9]([A-Za-z0-9._:-]{0,251}[A-Za-z0-9])?$/.test(String(h || '').trim());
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
    const dnsp = require('dns').promises;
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

  ipcMain.handle('sshKeys:delete', (_event, name) => {
    try {
      const sshDir = getSshKeysDir();
      const safeName = path.basename(String(name || '').trim()).replace(/\.pub$/i, '');
      if (!safeName) return { ok: false, error: 'Invalid key name' };
      const privPath = path.join(sshDir, safeName);
      const pubPath = path.join(sshDir, `${safeName}.pub`);
      if (fs.existsSync(privPath)) fs.unlinkSync(privPath);
      if (fs.existsSync(pubPath)) fs.unlinkSync(pubPath);
      return { ok: true, ...listSshKeysInDir() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('termLog:getStatus', (_event, tabId) => {
    const ctx = resolveTerminalLogContext(tabId, false);
    return {
      ok: true,
      enabled: ctx.enabled,
      logDir: ctx.logDir,
      logFilePath: ctx.logFile,
      fileExists: Boolean(ctx.logFile && fs.existsSync(ctx.logFile))
    };
  });

  ipcMain.handle('termLog:toggle', (_event, tabId, nextEnabled) => {
    const entry = terminals.get(tabId);
    if (!entry) return { ok: false, error: 'Terminal session not found.' };
    const s = cachedSettings || loadSettings();
    const current = entry.logEnabled !== undefined ? Boolean(entry.logEnabled) : s.logTerminalOutput !== false;
    entry.logEnabled = nextEnabled !== undefined && nextEnabled !== null ? Boolean(nextEnabled) : !current;
    const ctx = resolveTerminalLogContext(tabId, entry.logEnabled);
    return {
      ok: true,
      enabled: ctx.enabled,
      logDir: ctx.logDir,
      logFilePath: ctx.logFile,
      fileExists: Boolean(ctx.logFile && fs.existsSync(ctx.logFile))
    };
  });

  ipcMain.handle('termLog:saveOutput', async (_event, payload = {}) => {
    const rawTitle = String(payload.title || 'NovaX_Output').replace(/[<>:"/\\|?*\s]+/g, '_').replace(/^_+|_+$/g, '') || 'NovaX_Output';
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
    const ctx = resolveTerminalLogContext(payload.tabId || '', true);
    const defaultPath = path.join(ctx.logDir, `${rawTitle}_${stamp}.log`);

    const save = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Terminal Output',
      defaultPath,
      filters: [
        { name: 'Log Files (*.log)', extensions: ['log'] },
        { name: 'Text Files (*.txt)', extensions: ['txt'] },
        { name: 'All Files (*.*)', extensions: ['*'] }
      ]
    });
    if (save.canceled || !save.filePath) return { canceled: true };
    fs.writeFileSync(save.filePath, String(payload.content || ''), 'utf8');
    return { ok: true, filePath: save.filePath };
  });

  ipcMain.handle('termLog:openFile', async (_event, tabId) => {
    const ctx = resolveTerminalLogContext(tabId, false);
    if (!ctx.logFile || !fs.existsSync(ctx.logFile)) {
      return { ok: false, error: 'Log file has not been created yet for this tab.' };
    }
    const errMsg = await shell.openPath(ctx.logFile);
    return errMsg ? { ok: false, error: errMsg } : { ok: true, filePath: ctx.logFile };
  });

  ipcMain.handle('termLog:openFolder', async () => {
    const ctx = resolveTerminalLogContext('', true);
    const errMsg = await shell.openPath(ctx.logDir);
    return errMsg ? { ok: false, error: errMsg } : { ok: true, logDir: ctx.logDir };
  });

  // Check for Updates via GitHub Releases
  const resolveGithubRepoSlug = () => {
    try {
      const pkg = require(path.join(__dirname, '..', 'package.json'));
      const raw = typeof pkg.repository === 'string' ? pkg.repository : (pkg.repository?.url || '');
      const m = String(raw).match(/github\.com[/:]([^/]+\/[^/.]+)/i);
      return m ? m[1] : '';
    } catch {
      return '';
    }
  };

  const compareSemver = (a, b) => {
    const pa = String(a || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] || 0) > (pb[i] || 0)) return 1;
      if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    }
    return 0;
  };

  ipcMain.handle('app:openExternal', (_event, url) => {
    const target = String(url || '').trim();
    if (!/^https:\/\//i.test(target)) return { ok: false, error: 'Invalid URL' };
    shell.openExternal(target);
    return { ok: true };
  });

  ipcMain.handle('app:checkUpdate', async () => {
    const currentVersion = app.getVersion();
    const slug = resolveGithubRepoSlug();
    if (!slug) {
      return { ok: false, currentVersion, error: 'GitHub repository is not configured in package.json.' };
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await electronNet.fetch(`https://api.github.com/repos/${slug}/releases/latest`, {
        headers: {
          'User-Agent': `NovaX/${currentVersion}`,
          Accept: 'application/vnd.github+json'
        },
        signal: ctrl.signal
      });
      if (res.status === 404) {
        return { ok: false, currentVersion, error: 'No releases published on GitHub yet.' };
      }
      if (!res.ok) {
        return { ok: false, currentVersion, error: `GitHub API returned status ${res.status}` };
      }
      const data = await res.json();
      const latestVersion = String(data.tag_name || '').replace(/^v/i, '');
      const hasUpdate = Boolean(latestVersion && compareSemver(latestVersion, currentVersion) > 0);
      const exeAsset = Array.isArray(data.assets)
        ? data.assets.find((a) => String(a.name || '').toLowerCase().endsWith('.exe'))
        : null;
      return {
        ok: true,
        currentVersion,
        latestVersion: latestVersion || currentVersion,
        hasUpdate,
        releaseName: data.name || `v${latestVersion}`,
        releaseUrl: data.html_url || `https://github.com/${slug}/releases`,
        downloadUrl: exeAsset?.browser_download_url || data.html_url || `https://github.com/${slug}/releases`
      };
    } catch (err) {
      return {
        ok: false,
        currentVersion,
        error: err?.name === 'AbortError' ? 'Connection timed out.' : (err?.message || 'Update check failed.')
      };
    } finally {
      clearTimeout(timer);
    }
  });

  ipcMain.handle('sshKeys:deploy', async (_event, payload = {}) => {
    const publicKey = String(payload.publicKey || '').trim().split(/\r?\n/)[0]?.trim();
    if (!publicKey || !/^(ssh-|ecdsa-)/.test(publicKey)) {
      return { ok: false, error: 'Please select or paste a valid OpenSSH public key.' };
    }

    const sessions = loadSessions();
    const baseSession = payload.sessionId ? sessions.find((s) => s.id === payload.sessionId) : null;
    const node = {
      ...(baseSession || {}),
      host: String(payload.host || baseSession?.host || '').trim(),
      port: Number(payload.port || baseSession?.port) || 22,
      username: String(payload.username || baseSession?.username || 'root').trim() || 'root',
      password: payload.password !== undefined && payload.password !== '' ? String(payload.password) : (baseSession?.password || ''),
      privateKeyPath: payload.privateKeyPath !== undefined ? String(payload.privateKeyPath) : (baseSession?.privateKeyPath || ''),
      passphrase: payload.passphrase !== undefined && payload.passphrase !== '' ? String(payload.passphrase) : (baseSession?.passphrase || '')
    };

    if (!node.host) {
      return { ok: false, error: 'Target host is required.' };
    }

    let resolvedUsername = node.username;
    let resolvedPassword = node.password;
    if (baseSession?.credentialId && !payload.password) {
      const cred = loadCredentials().find((c) => c.id === baseSession.credentialId);
      if (cred) {
        if (!resolvedUsername) resolvedUsername = cred.username;
        if (!resolvedPassword) resolvedPassword = cred.password;
      }
    }

    const client = new SshClient();
    const jumpClients = [];
    let proxySocket = null;
    const cleanupTransport = () => {
      try { client.end(); } catch {}
      for (const jc of jumpClients) {
        try { jc.end(); } catch {}
      }
      if (proxySocket) {
        try { proxySocket.destroy(); } catch {}
      }
    };

    return new Promise((resolve) => {
      let settled = false;
      const done = (res) => {
        if (!settled) {
          settled = true;
          cleanupTransport();
          resolve(res);
        }
      };

      client.on('keyboard-interactive', (_name, _inst, _lang, prompts, finishPrompts) => {
        if (Array.isArray(prompts) && prompts.length === 1 && resolvedPassword) {
          finishPrompts([resolvedPassword]);
        } else {
          finishPrompts([]);
        }
      });

      client.on('error', (err) => {
        done({ ok: false, error: err.message });
      });

      client.on('ready', () => {
        const remoteCmd = [
          'umask 077',
          'mkdir -p ~/.ssh',
          'chmod 700 ~/.ssh',
          'touch ~/.ssh/authorized_keys',
          'chmod 600 ~/.ssh/authorized_keys',
          'KEY=$(cat)',
          'if grep -qxF "$KEY" ~/.ssh/authorized_keys; then echo "__NOVAX_KEY_EXISTS__"; else printf "%s\\n" "$KEY" >> ~/.ssh/authorized_keys && echo "__NOVAX_KEY_ADDED__"; fi'
        ].join(' && ');

        client.exec(remoteCmd, (err, stream) => {
          if (err) return done({ ok: false, error: err.message });
          let stdout = '';
          let stderr = '';
          stream.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
          stream.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
          stream.on('close', (code) => {
            if (code !== 0 && !stdout.includes('__NOVAX_KEY_')) {
              return done({ ok: false, error: stderr.trim() || `Remote command exited with code ${code}` });
            }
            const status = stdout.includes('__NOVAX_KEY_EXISTS__') ? 'exists' : 'added';
            let updatedSessions = null;
            if (payload.bindToSession && baseSession && payload.privateKeyToBind) {
              const nextSessions = sessions.map((s) => (
                s.id === baseSession.id
                  ? { ...s, privateKeyPath: String(payload.privateKeyToBind) }
                  : s
              ));
              saveSessions(nextSessions);
              updatedSessions = nextSessions;
            }
            done({
              ok: true,
              status,
              target: `${resolvedUsername}@${node.host}:${node.port}`,
              updatedSessions
            });
          });
          stream.end(`${publicKey}\n`);
        });
      });

      (async () => {
        try {
          const connectOpts = buildSshConnectOpts(node, resolvedUsername, resolvedPassword);
          let transportSock = null;
          const hops = Array.isArray(node.jumpHosts) ? node.jumpHosts.filter((h) => h.host) : [];

          if (node.proxy && node.proxy.type && node.proxy.type !== 'none' && node.proxy.host) {
            const firstTarget = hops.length > 0 ? hops[0] : { host: node.host, port: node.port || 22 };
            if (node.proxy.type === 'ssh_forwarding') {
              transportSock = await forwardThroughSshJump(
                { host: node.proxy.host, port: node.proxy.port || 22, username: node.proxy.login || 'root', password: node.proxy.password || '' },
                firstTarget.host,
                firstTarget.port || 22,
                jumpClients
              );
            } else if (node.proxy.type === 'http') {
              transportSock = await connectOverHttpProxy(node.proxy, firstTarget.host, firstTarget.port || 22);
              proxySocket = transportSock;
            } else if (node.proxy.type === 'socks5') {
              transportSock = await connectOverSocks5Proxy(node.proxy, firstTarget.host, firstTarget.port || 22);
              proxySocket = transportSock;
            }
          }

          for (let i = 0; i < hops.length; i++) {
            const hop = hops[i];
            const nextTarget = i + 1 < hops.length ? hops[i + 1] : { host: node.host, port: node.port || 22 };
            transportSock = await forwardThroughSshJump(
              hop,
              nextTarget.host,
              nextTarget.port || 22,
              jumpClients,
              transportSock
            );
          }

          if (transportSock) connectOpts.sock = transportSock;
          client.connect(connectOpts);
        } catch (err) {
          done({ ok: false, error: err.message });
        }
      })();
    });
  });

  ipcMain.on('ssh:hostKeyResponse', (_event, { requestId, decision }) => {
    const pending = pendingHostKeyPrompts.get(requestId);
    if (!pending) return;
    pendingHostKeyPrompts.delete(requestId);
    pending.resolveDecision(decision);
  });

  ipcMain.handle('monitor:poll', async (_event, { tabId }) => {
    const entry = terminals.get(tabId);
    if (entry && entry.kind === 'ssh' && entry.client && entry.stream) {
      const sshStats = await pollSshMonitor(entry);
      if (sshStats) return sshStats;
    }
    return pollLocalMonitor();
  });

  createWindow();

  if (!process.argv.includes('--smoke-test')) {
    setTimeout(() => {
      for (const tun of loadTunnels()) {
        if (tun.autoStart) startSshTunnel(tun).catch(() => {});
      }
    }, 1500);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  app.on('before-quit', () => {
    stopAllTraceroutes();
    for (const id of [...activeTunnels.keys()]) {
      stopSshTunnel(id);
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
