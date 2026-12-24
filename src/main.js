const { app, BrowserWindow, ipcMain, dialog, Menu, nativeImage, shell, clipboard, session, net: electronNet } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Client: SshClient } = require('ssh2');
const highlightEngine = require('./highlight-engine');
const {
  createIniStoreManager,
  normalizeSessionBrowserType
} = require('./ini-store');
const vaultUtils = require('./vault-utils');
const vaultEntryUtils = require('./vault-entry-utils');
const { resolveSshTransport } = require('./ssh-transport');
const { writeClipboardSafe } = require('./clipboard-utils');
const {
  createTabLogWriter,
  cleanupExternalEditFiles,
  createTelnetParser,
  createHostKeyPromptRegistry
} = require('./stability-utils');
const {
  getDefaultTerminalColors,
  parseColorThemeContent,
  parseSecureCrtXmlSessions,
  parseImportedSessions
} = require('./main/importers');
const { registerMonitorHandlers } = require('./main/monitor');
const { registerNetToolsHandlers } = require('./main/net-tools');
const { registerSftpHandlers } = require('./main/sftp');
const { registerSshKeysHandlers } = require('./main/ssh-keys');
const { createTunnelsService } = require('./main/tunnels');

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

const iniManager = createIniStoreManager({
  getPreferredPath: getPreferredIniPath,
  getFallbackPath: getFallbackIniPath,
  debounceMs: 250,
  onFirstLoad: (store, existed) => {
    if (existed) {
      return ensureStoreSecretsProtected(store);
    }
    store.sessions = [];
    store.folders = [];
    store.settings = getDefaultSettings();
    store.credentials = encryptJsonWithMode([], getPortableVaultKey(), 'portable');
    return true;
  }
});

function getPortableStore() {
  return iniManager.getStore();
}

const IMMEDIATE_WRITE_SECTIONS = new Set([
  'master_key.json',
  'credentials.json',
  'sessions.json',
  'session_presets.json',
  'tunnels.json'
]);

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
    if (IMMEDIATE_WRITE_SECTIONS.has(fileName)) {
      iniManager.flushSync(true);
    } else {
      iniManager.scheduleWrite();
    }
    return defaults;
  }
  return store[key];
}

function writeStoreSection(fileName, value, opts = {}) {
  const key = FILE_TO_STORE_KEY[fileName] || fileName;
  const store = getPortableStore();
  store[key] = value;
  if (opts.immediate || IMMEDIATE_WRITE_SECTIONS.has(fileName)) {
    iniManager.flushSync(true);
  } else {
    iniManager.scheduleWrite();
  }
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
  const meta = loadMasterMeta();
  const canWriteVault = !meta?.enabled || Boolean(masterKeyBuffer);
  let normalizedList = (Array.isArray(list) ? list : []).map((s) => normalizeSessionBrowserType(s));

  if (canWriteVault) {
    const mig = vaultUtils.migrateSessionPasswordsToVault(normalizedList, loadCredentials());
    normalizedList = mig.sessions;
    if (mig.credsChanged) {
      saveCredentials(mig.credentials);
    }
  }

  const protectedList = normalizedList.map((s) => {
    const existing = s?.id ? existingMap.get(s.id) : null;
    const existingForProtect = canWriteVault && existing ? { ...existing, password: '' } : existing;
    const out = protectSessionSecrets(s, existingForProtect);
    if (canWriteVault && out && typeof out === 'object') {
      delete out.password;
    }
    return out;
  });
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
    terminalWebgl: true,
    masterAutoLockMinutes: 15,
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

function getVaultContext() {
  const store = getPortableStore();
  const meta = store.masterKey && typeof store.masterKey === 'object' ? store.masterKey : { enabled: false };
  const rawCreds = store.credentials;
  return {
    masterEnabled: Boolean(meta.enabled),
    masterKeyBuffer,
    saltHex: meta.salt || '',
    credLockTags: Array.isArray(rawCreds?.lockTags) ? rawCreds.lockTags : null,
    credEnvelopeIsMaster: Boolean(rawCreds?.encrypted && rawCreds?.mode === 'master'),
    defaultLogin: String(store.settings?.sshDefaultLogin || '').trim()
  };
}

const {
  STRONG_MASTER_KDF,
  deriveMasterKey,
  computeVerifierHash,
  verifyMasterPasswordThrottled,
  createUnlockThrottler,
  getPortableVaultKey,
  encryptJsonWithMode,
  decryptJson,
  computeCredentialLockTags,
  stripSessionSecrets,
  sanitizeSessionsForExport,
  hasPlaintextSessionSecret
} = vaultUtils;

const masterUnlockThrottler = createUnlockThrottler({ freeAttempts: 2, baseDelayMs: 2000, maxDelayMs: 30000 });
let lastCopiedSecretText = '';
let clipboardWriteSeq = 0;

function scrubSecretClipboardNow() {
  if (!lastCopiedSecretText) return;
  try {
    if (clipboard.readText() === lastCopiedSecretText) {
      clipboard.clear();
    }
  } catch {}
  lastCopiedSecretText = '';
}

function protectSessionSecrets(session, existingRaw = null) {
  return vaultUtils.protectSessionSecrets(session, existingRaw, getVaultContext());
}

function unprotectSessionSecrets(session) {
  return vaultUtils.unprotectSessionSecrets(session, getVaultContext());
}

function ensureStoreSecretsProtected(store) {
  let dirty = false;
  if (!store || typeof store !== 'object') return false;
  const meta = store.masterKey && typeof store.masterKey === 'object' ? store.masterKey : { enabled: false };
  const canEncrypt = !meta.enabled || Boolean(masterKeyBuffer);
  const ctx = {
    masterEnabled: Boolean(meta.enabled),
    masterKeyBuffer
  };

  if (canEncrypt && Array.isArray(store.sessions)) {
    const currentCreds = (() => {
      if (Array.isArray(store.credentials)) return store.credentials;
      if (store.credentials?.encrypted) {
        try {
          const k = store.credentials.mode === 'portable' ? getPortableVaultKey() : masterKeyBuffer;
          return k ? decryptJson(store.credentials, k) : [];
        } catch { return []; }
      }
      return [];
    })();
    const decryptedSessions = store.sessions.map((s) => vaultUtils.unprotectSessionSecrets(s, ctx));
    const mig = vaultUtils.migrateSessionPasswordsToVault(decryptedSessions, currentCreds);
    if (mig.changed) {
      dirty = true;
      store.sessions = mig.sessions.map((s) => {
        const out = vaultUtils.protectSessionSecrets(s, null, ctx);
        if (out && typeof out === 'object') delete out.password;
        return out;
      });
      if (mig.credsChanged) {
        if (meta.enabled && masterKeyBuffer) {
          const lockTags = computeCredentialLockTags(mig.credentials, meta.salt);
          store.credentials = encryptJsonWithMode(mig.credentials, masterKeyBuffer, 'master', { lockTags });
        } else {
          store.credentials = encryptJsonWithMode(mig.credentials, getPortableVaultKey(), 'portable');
        }
      }
    } else {
      store.sessions = store.sessions.map((s) => {
        if (hasPlaintextSessionSecret(s)) {
          dirty = true;
          return vaultUtils.protectSessionSecrets(s, s, ctx);
        }
        return s;
      });
    }
  }

  if (canEncrypt && store.sessionPresets && typeof store.sessionPresets === 'object' && !Array.isArray(store.sessionPresets)) {
    for (const [k, v] of Object.entries(store.sessionPresets)) {
      if (hasPlaintextSessionSecret(v)) {
        dirty = true;
        store.sessionPresets[k] = vaultUtils.protectSessionSecrets(v, v, ctx);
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

  if (canEncrypt && Array.isArray(store.tunnels)) {
    store.tunnels = store.tunnels.map((t) => {
      if (hasPlaintextSessionSecret(t)) {
        dirty = true;
        return vaultUtils.protectSessionSecrets(t, t, ctx);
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
    const lockTags = computeCredentialLockTags(cleanList, meta.salt);
    writeStoreSection(
      'credentials.json',
      encryptJsonWithMode(cleanList, masterKeyBuffer, 'master', { lockTags })
    );
  } else {
    writeStoreSection('credentials.json', encryptJsonWithMode(cleanList, getPortableVaultKey(), 'portable'));
  }
}

function lockMasterVault() {
  const meta = loadMasterMeta();
  if (!meta?.enabled) {
    return { ok: true, hasMasterPassword: false, unlocked: true };
  }
  if (masterKeyBuffer) {
    try { masterKeyBuffer.fill(0); } catch {}
    masterKeyBuffer = null;
  }
  scrubSecretClipboardNow();
  for (const entry of terminals.values()) {
    if (entry && entry.config) {
      entry.config = stripSessionSecrets(entry.config);
    }
  }
  const payload = {
    ok: true,
    hasMasterPassword: true,
    unlocked: false,
    sessions: loadSessions(),
    presets: loadSessionPresets(),
    tunnels: loadTunnels().map((t) => ({ ...t, ...getTunnelRuntimeSnapshot(t.id) }))
  };
  sendToRenderer('credentials:locked', payload);
  return payload;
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
  const entry = terminals.get(tabId);
  if (ensureDir && (!entry || !entry.logDirPrepared)) {
    try {
      fs.mkdirSync(logDir, { recursive: true });
    } catch {
      logDir = path.join(resolveDefaultDocumentsDir(), 'NovaX_Logs');
      fs.mkdirSync(logDir, { recursive: true });
    }
    if (entry) entry.logDirPrepared = true;
  }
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
      if (entry) {
        if (!entry.logWriter || entry.logWriter.getPath() !== logFile) {
          if (entry.logWriter) {
            try { entry.logWriter.close(); } catch {}
          }
          entry.logWriter = createTabLogWriter(logFile);
        }
        entry.logWriter.write(content);
      } else {
        fs.appendFile(logFile, content, 'utf8', () => {});
      }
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
    if (entry.logWriter) {
      try { entry.logWriter.close(); } catch {}
      entry.logWriter = null;
    }
    cleanupExternalEditFiles(entry.watchedTempFiles, entry.editTempDir);
    entry.editTempDir = '';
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
        if (terminals.get(tabId) !== entry) return;
        closeTerminal(tabId);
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
    if (terminals.get(tabId) !== entry) return;
    closeTerminal(tabId);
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

const hostKeyPromptRegistry = createHostKeyPromptRegistry({ timeoutMs: 65000 });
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
      hostKeyPromptRegistry.add(
        requestId,
        (decision) => {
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
        },
        () => verify(false)
      );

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
          if (terminals.get(tabId) !== entry) return;
          closeTerminal(tabId);
          sendToRenderer('term:exit', { tabId, exitCode: 0 });
        });

        finish({ ok: true });
      });
    });

    client.on('error', (err) => {
      if (terminals.get(tabId) === entry) {
        sendToRenderer('term:data', { tabId, data: `\r\n\x1b[31mSSH connection error: ${err.message}\x1b[0m\r\n` });
        sendToRenderer('term:status', { tabId, status: 'error', label: err.message, isSsh: true });
        closeTerminal(tabId);
      }
      finish({ ok: false, error: err.message });
    });

    client.on('close', () => {
      if (terminals.get(tabId) === entry) {
        closeTerminal(tabId);
        sendToRenderer('term:exit', { tabId, exitCode: 0 });
      }
    });

    let resolvedUsername = config.username;
    let resolvedPassword = config.password;
    if (config.credentialId) {
      const cred = loadCredentials().find((c) => c.id === config.credentialId);
      if (cred) {
        if (!resolvedUsername && cred.username) resolvedUsername = cred.username;
        if (cred.password) resolvedPassword = cred.password;
      }
    }

    const connectOpts = buildSshConnectOpts(config, resolvedUsername, resolvedPassword);

    (async () => {
      try {
        const transport = await resolveSshTransport({
          target: { host: config.host, port: config.port || 22 },
          proxy: config.proxy,
          jumpHosts: config.jumpHosts,
          createSshClient: () => new SshClient(),
          buildSshConnectOpts,
          onProgress: ({ message }) => {
            sendToRenderer('term:data', { tabId, data: `\x1b[36m${message}\x1b[0m\r\n` });
          }
        });
        entry.jumpClients = transport.jumpClients;
        entry.proxySocket = transport.proxySocket;
        if (transport.sock) connectOpts.sock = transport.sock;
        client.connect(connectOpts);
      } catch (err) {
        if (terminals.get(tabId) === entry) {
          sendToRenderer('term:data', { tabId, data: `\r\n\x1b[31mGateway/Proxy error: ${err.message}\x1b[0m\r\n` });
          sendToRenderer('term:status', { tabId, status: 'error', label: err.message, isSsh: true });
          closeTerminal(tabId);
        }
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

    const telnetParser = createTelnetParser({
      onWrite: (buf) => {
        if (!socket.destroyed) socket.write(buf);
      },
      onNawsEnabled: () => {
        entry.nawsEnabled = true;
      },
      getColsRows: () => ({ cols: entry.cols, rows: entry.rows })
    });

    socket.on('data', (chunk) => {
      const outBuf = telnetParser.push(chunk);
      if (outBuf.length) {
        sendToRenderer('term:data', { tabId, data: outBuf.toString('utf8') });
      }
    });

    socket.on('error', (err) => {
      if (terminals.get(tabId) === entry) {
        sendToRenderer('term:data', { tabId, data: `\r\n\x1b[31mTelnet error: ${err.message}\x1b[0m\r\n` });
        sendToRenderer('term:status', { tabId, status: 'error', label: err.message, isSsh: false });
      }
      finish({ ok: false, error: err.message });
    });

    socket.on('close', () => {
      if (terminals.get(tabId) === entry) {
        closeTerminal(tabId);
        sendToRenderer('term:status', { tabId, status: 'closed', label: 'Telnet disconnected', isSsh: false });
        sendToRenderer('term:exit', { tabId, exitCode: 0 });
      }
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

function openSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: 'Invalid URL protocol' };
    }
    shell.openExternal(parsed.toString());
    return { ok: true };
  } catch {
    return { ok: false, error: 'Invalid URL' };
  }
}

const tunnelsService = createTunnelsService({
  readJsonList,
  writeJsonList,
  unprotectSessionSecrets,
  protectSessionSecrets,
  loadSessions,
  loadCredentials,
  isVaultLocked: () => Boolean(loadMasterMeta()?.enabled && !masterKeyBuffer),
  buildSshConnectOpts,
  sendToRenderer
});
const { loadTunnels, saveTunnels, getTunnelRuntimeSnapshot } = tunnelsService;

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
      nodeIntegration: false,
      sandbox: true
    }
  });
  if (appIcon && !appIcon.isEmpty() && process.platform === 'win32') {
    mainWindow.setIcon(appIcon);
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openSafeExternalUrl(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow.webContents.getURL()) {
      event.preventDefault();
      openSafeExternalUrl(url);
    }
  });
  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  if (process.argv.includes('--smoke-test')) {
    const errors = [];
    mainWindow.webContents.on('console-message', (event, level, message) => {
      const isErr = typeof level === 'number'
        ? level >= 3
        : (event?.level === 'error' || Number(event?.level) >= 3);
      const msg = typeof message === 'string' ? message : String(event?.message || '');
      if (isErr && msg) errors.push(msg);
    });
    mainWindow.webContents.on('did-fail-load', (_e, code, desc) => {
      errors.push(`did-fail-load ${code}: ${desc}`);
    });
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        await new Promise((r) => setTimeout(r, 1200));
        const summary = await mainWindow.webContents.executeJavaScript(
          '({ title: document.title, sessions: document.querySelectorAll(".session-item").length, wizardTypes: document.querySelectorAll(".wiz-type-btn").length, panes: document.querySelectorAll(".terminal-pane").length, hasTunnelsModal: Boolean(document.getElementById("tunnels-modal")), hasNetToolsModal: Boolean(document.getElementById("net-tools-modal")), hasVaultModal: Boolean(document.getElementById("credentials-modal")), hasHighlightModal: Boolean(document.getElementById("highlight-modal")), hasConfirmModal: Boolean(document.getElementById("confirm-modal")), hasToastContainer: Boolean(document.getElementById("toast-container")), hasContextMenu: Boolean(document.getElementById("context-menu")), hasTerminal: typeof window.Terminal === "function" })'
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
          portableIniPath: iniManager.getActiveIniPath() || getPreferredIniPath()
        };
        if (process.env.SMOKE_JSON) {
          fs.writeFileSync(process.env.SMOKE_JSON, JSON.stringify(report, null, 2), 'utf8');
        }
        iniManager.flushSync(false);
        app.exit(errors.length > 0 || !summary.hasTerminal ? 1 : 0);
      } catch (err) {
        if (process.env.SMOKE_JSON) {
          fs.writeFileSync(process.env.SMOKE_JSON, JSON.stringify({ fatal: err.message, stack: err.stack, errors }, null, 2), 'utf8');
        }
        iniManager.flushSync(false);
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
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => permission === 'clipboard-sanitized-write');
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'clipboard-sanitized-write');
  });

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
    browserType: { kind: 'enum', values: ['sftp', 'none'], types: ['ssh'] },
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
    const sanitized = sanitizeSessionsForExport(sessions);
    fs.writeFileSync(outPath, JSON.stringify(sanitized, null, 2), 'utf8');
    return { ok: true, filePath: outPath, count: sanitized.length };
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
      const item = normalizeSessionBrowserType({ ...rawItem, folder: mergedFolder });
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
    const auth = verifyMasterPasswordThrottled(password, meta, masterUnlockThrottler);
    if (!auth.ok) {
      return {
        ok: false,
        retryAfterSec: auth.retryAfterSec,
        error: auth.error
      };
    }
    masterKeyBuffer = auth.key;
    let creds = loadCredentials();
    const rawSessions = getPortableStore().sessions;
    if (Array.isArray(rawSessions) && rawSessions.some((s) => s && Object.prototype.hasOwnProperty.call(s, 'password'))) {
      const unlockedSessions = loadSessions();
      const mig = vaultUtils.migrateSessionPasswordsToVault(unlockedSessions, creds);
      if (mig.credsChanged) {
        creds = mig.credentials;
        try { saveCredentials(creds); } catch {}
      }
      if (mig.changed) {
        try { saveSessions(mig.sessions); } catch {}
      }
    }
    const rawCreds = getPortableStore().credentials;
    if (rawCreds?.encrypted && rawCreds?.mode === 'master' && !Array.isArray(rawCreds.lockTags)) {
      try { saveCredentials(creds); } catch {}
    }
    return {
      ok: true,
      credentials: creds,
      sessions: loadSessions(),
      presets: loadSessionPresets(),
      tunnels: loadTunnels().map((t) => ({ ...t, ...getTunnelRuntimeSnapshot(t.id) }))
    };
  });

  ipcMain.handle('credentials:lock', () => lockMasterVault());

  ipcMain.handle('credentials:setMasterPassword', (_event, { currentPassword, newPassword }) => {
    if (!newPassword || String(newPassword).length < 4) {
      return { ok: false, error: 'Master Password must be at least 4 characters.' };
    }
    const meta = loadMasterMeta();
    if (meta?.enabled) {
      const auth = verifyMasterPasswordThrottled(currentPassword || '', meta, masterUnlockThrottler);
      if (!auth.ok) {
        return {
          ok: false,
          retryAfterSec: auth.retryAfterSec,
          error: auth.throttled ? auth.error : auth.error.replace('Incorrect Master Password.', 'Current Master Password is incorrect.')
        };
      }
      masterKeyBuffer = auth.key;
    }
    const currentList = loadCredentials();
    const currentSessions = loadSessions();
    const currentPresets = loadSessionPresets();
    const currentTunnels = loadTunnels();
    const salt = crypto.randomBytes(16).toString('hex');
    const newKey = deriveMasterKey(newPassword, salt, STRONG_MASTER_KDF);
    masterKeyBuffer = newKey;
    masterUnlockThrottler.reset();
    saveMasterMeta({
      enabled: true,
      salt,
      kdf: STRONG_MASTER_KDF,
      verifierHash: computeVerifierHash(newKey)
    });
    saveCredentials(currentList);
    saveSessions(currentSessions);
    saveAllSessionPresets(currentPresets);
    saveTunnels(currentTunnels);
    return { ok: true };
  });

  ipcMain.handle('credentials:removeMasterPassword', (_event, currentPassword) => {
    const meta = loadMasterMeta();
    if (meta?.enabled) {
      const auth = verifyMasterPasswordThrottled(currentPassword || '', meta, masterUnlockThrottler);
      if (!auth.ok) {
        return {
          ok: false,
          retryAfterSec: auth.retryAfterSec,
          error: auth.throttled ? auth.error : auth.error.replace('Incorrect Master Password.', 'Current Master Password is incorrect.')
        };
      }
      masterKeyBuffer = auth.key;
    }
    const currentList = loadCredentials();
    const currentSessions = loadSessions();
    const currentPresets = loadSessionPresets();
    const currentTunnels = loadTunnels();
    saveMasterMeta({ enabled: false });
    if (masterKeyBuffer) {
      try { masterKeyBuffer.fill(0); } catch {}
    }
    masterKeyBuffer = null;
    saveCredentials(currentList);
    saveSessions(currentSessions);
    saveAllSessionPresets(currentPresets);
    saveTunnels(currentTunnels);
    return { ok: true };
  });

  ipcMain.handle('credentials:list', () => loadCredentials().map((c) => vaultEntryUtils.normalizeVaultEntry(c)).filter(Boolean));

  ipcMain.handle('credentials:save', (_event, item) => {
    const normalized = vaultEntryUtils.normalizeVaultEntry(item);
    if (!normalized) return loadCredentials();
    const list = loadCredentials();
    const idx = list.findIndex((c) => c.id === normalized.id);
    if (idx >= 0) list[idx] = normalized;
    else list.push(normalized);
    saveCredentials(list);
    return list.map((c) => vaultEntryUtils.normalizeVaultEntry(c)).filter(Boolean);
  });

  ipcMain.handle('credentials:delete', (_event, id) => {
    const list = loadCredentials().filter((c) => c.id !== id);
    saveCredentials(list);
    return list.map((c) => vaultEntryUtils.normalizeVaultEntry(c)).filter(Boolean);
  });

  ipcMain.handle('credentials:deleteAll', (_event, kind) => {
    const list = kind ? loadCredentials().filter((c) => (c.kind || 'credential') !== kind) : [];
    saveCredentials(list);
    return list.map((c) => vaultEntryUtils.normalizeVaultEntry(c)).filter(Boolean);
  });

  ipcMain.handle('credentials:renameGroup', (_event, { oldGroup, newGroup }) => {
    const next = vaultEntryUtils.renameGroupInEntries(loadCredentials(), oldGroup, newGroup);
    saveCredentials(next);
    return next.map((c) => vaultEntryUtils.normalizeVaultEntry(c)).filter(Boolean);
  });

  ipcMain.handle('credentials:deleteGroup', (_event, { group, deleteEntries = false }) => {
    const next = vaultEntryUtils.deleteGroupInEntries(loadCredentials(), group, Boolean(deleteEntries));
    saveCredentials(next);
    return next.map((c) => vaultEntryUtils.normalizeVaultEntry(c)).filter(Boolean);
  });

  ipcMain.handle('credentials:exportFile', async () => {
    const meta = loadMasterMeta();
    if (meta?.enabled && !masterKeyBuffer) {
      return { ok: false, locked: true, error: 'Master Password vault is locked. Please unlock first.' };
    }
    const list = loadCredentials().map((c) => vaultEntryUtils.normalizeVaultEntry(c)).filter(Boolean);
    const save = await dialog.showSaveDialog(mainWindow, {
      title: 'Export NovaX Password Vault',
      defaultPath: 'NovaX_Vault.json',
      filters: [{ name: 'NovaX Vault JSON (*.json)', extensions: ['json'] }]
    });
    if (save.canceled || !save.filePath) return { canceled: true };
    fs.writeFileSync(save.filePath, JSON.stringify(list, null, 2), 'utf8');
    return { ok: true, filePath: save.filePath, count: list.length };
  });

  ipcMain.handle('credentials:importFile', async () => {
    const meta = loadMasterMeta();
    if (meta?.enabled && !masterKeyBuffer) {
      return { ok: false, locked: true, error: 'Master Password vault is locked. Please unlock first.' };
    }
    const pick = await dialog.showOpenDialog(mainWindow, {
      title: 'Import NovaX Password Vault (.json)',
      properties: ['openFile'],
      filters: [{ name: 'NovaX Vault JSON (*.json)', extensions: ['json'] }]
    });
    if (pick.canceled || !pick.filePaths.length) return { canceled: true };

    const raw = fs.readFileSync(pick.filePaths[0], 'utf8');
    const imported = vaultEntryUtils.parseVaultImportJson(raw);
    if (!imported.length) {
      return { ok: false, error: 'No valid credential entries found in JSON file.' };
    }

    const list = loadCredentials().map((c) => vaultEntryUtils.normalizeVaultEntry(c)).filter(Boolean);
    for (const item of imported) {
      const idx = list.findIndex((c) => c.id === item.id);
      if (idx >= 0) list[idx] = item;
      else list.push(item);
    }
    saveCredentials(list);
    return { ok: true, credentials: list, importedCount: imported.length };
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

  registerSftpHandlers(ipcMain, {
    dialog,
    getMainWindow: () => mainWindow,
    terminals,
    getSettings: () => cachedSettings || loadSettings(),
    sendToRenderer
  });

  tunnelsService.registerHandlers(ipcMain);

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

  registerSshKeysHandlers(ipcMain, {
    loadSessions,
    saveSessions,
    loadCredentials,
    isVaultLocked: () => Boolean(loadMasterMeta()?.enabled && !masterKeyBuffer),
    buildSshConnectOpts
  });

  const { stopAllTraceroutes } = registerNetToolsHandlers(ipcMain);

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
    if (!entry.logEnabled && entry.logWriter) {
      try { entry.logWriter.close(); } catch {}
      entry.logWriter = null;
    }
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

  ipcMain.handle('app:openExternal', (_event, url) => openSafeExternalUrl(url));

  ipcMain.handle('app:clipboardWrite', async (_event, text, opts = {}) => {
    try {
      const val = String(text ?? '');
      const isSecret = Boolean(opts?.isSecret);
      const seq = ++clipboardWriteSeq;
      const result = await writeClipboardSafe({
        text: val,
        isSecret,
        platform: process.platform,
        clipboardApi: clipboard
      });
      if (seq === clipboardWriteSeq) {
        lastCopiedSecretText = isSecret ? val : '';
      }
      return { ok: true, protected: Boolean(result.protected) };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('app:clipboardClearIfMatch', (_event, expectedText) => {
    try {
      const target = String(expectedText ?? '');
      const current = clipboard.readText();
      if (current === target) {
        clipboard.clear();
        if (lastCopiedSecretText === target) lastCopiedSecretText = '';
        return { ok: true, cleared: true };
      }
      return { ok: true, cleared: false };
    } catch (err) {
      return { ok: false, error: err.message };
    }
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

  ipcMain.on('ssh:hostKeyResponse', (_event, { requestId, decision }) => {
    hostKeyPromptRegistry.resolve(requestId, decision);
  });

  registerMonitorHandlers(ipcMain, { terminals });

  createWindow();

  if (!process.argv.includes('--smoke-test')) {
    setTimeout(() => {
      tunnelsService.autoStartTunnels();
    }, 1500);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  app.on('before-quit', () => {
    scrubSecretClipboardNow();
    hostKeyPromptRegistry.clearAll();
    for (const tabId of [...terminals.keys()]) {
      closeTerminal(tabId);
    }
    iniManager.flushSync(false);
    stopAllTraceroutes();
    tunnelsService.stopAllTunnels();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
