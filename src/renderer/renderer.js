const { Terminal } = window;
const { FitAddon } = window.FitAddon;
const { SearchAddon } = window.SearchAddon;
const { WebLinksAddon } = window.WebLinksAddon;
const Unicode11AddonCtor = window.Unicode11Addon?.Unicode11Addon || null;
const WebglAddonCtor = window.WebglAddon?.WebglAddon || null;
const MAX_WEBGL_CONTEXTS = 8;

const HOME_TAB_ID = 'home';

const PROTOCOL_DEFAULTS = {
  ssh: { legend: 'Basic SSH settings', port: 22, mode: 'ssh' },
  telnet: { legend: 'Basic Telnet settings', port: 23, mode: 'ssh' },
  sftp: { legend: 'Basic SFTP settings', port: 22, mode: 'ssh' },
  local: { legend: 'Basic Shell settings', port: 0, mode: 'local' }
};

const state = {
  sessions: [],
  folders: [],
  folderIcons: {},
  customIcons: [],
  credentials: [],
  tunnels: [],
  snippets: [],
  localShells: [],
  highlightRuleSets: [],
  collapsedSnippetCats: new Set(),
  credStatus: { hasMasterPassword: false, unlocked: true },
  presets: {},
  editingPresetMode: false,
  settings: {
    defaultShell: 'powershell.exe',
    fontFamily: 'Consolas',
    fontSize: 14,
    colorScheme: 'dark',
    scrollback: 5000,
    cursorBlink: true,
    followFolder: true
  },
  credActiveKind: 'credential',
  credShowPasswords: false,
  selectedCredId: null,
  editingJumpHosts: [],
  tabs: [],
  homeTabOpen: true,
  activeTabId: HOME_TAB_ID,
  selectedSessionId: null,
  selectedSessionIds: new Set(),
  copiedSessionSettings: null,
  copiedSessionName: null,
  splitMode: 'single', // 'single' | 'v2' | 'h2' | 'quad'
  multiExec: false,
  multiExecSyncScroll: false,
  multiExecExcludedIds: new Set(),
  sftpPath: '.',
  sftpEntries: [],
  sftpMode: 'local',
  followTerminalFolder: true,
  editorFilePath: null,
  cpuHistory: [10, 14, 12, 18, 15, 11, 13, 16, 12, 14, 15, 12],
  tabCounter: 1,
  expandedFolders: new Set() // folders are collapsed by default; expanded ones are remembered across restarts
};

const els = {
  sidebar: document.getElementById('sidebar'),
  quickConnectPane: document.getElementById('quick-connect-pane'),
  sidebarResizer: document.getElementById('sidebar-resizer'),
  sessionFilter: document.getElementById('session-filter'),
  homeSessionSearch: document.getElementById('home-session-search'),
  sessionTree: document.getElementById('session-tree'),
  welcomeView: document.getElementById('welcome-view'),
  welcomeSessionList: document.getElementById('welcome-session-list'),
  multiExecBanner: document.getElementById('multiexec-banner'),
  multiExecBannerText: document.getElementById('multiexec-banner-text'),
  multiExecGrid: document.getElementById('multiexec-grid'),
  terminalStage: document.getElementById('terminal-stage'),
  panes: [
    { root: document.getElementById('pane-1'), title: document.getElementById('pane-title-1'), body: document.getElementById('pane-body-1') },
    { root: document.getElementById('pane-2'), title: document.getElementById('pane-title-2'), body: document.getElementById('pane-body-2') },
    { root: document.getElementById('pane-3'), title: document.getElementById('pane-title-3'), body: document.getElementById('pane-body-3') },
    { root: document.getElementById('pane-4'), title: document.getElementById('pane-title-4'), body: document.getElementById('pane-body-4') }
  ],
  splitPopover: document.getElementById('split-popover'),
  splitBtnLabel: document.getElementById('split-btn-label'),
  tabList: document.getElementById('tab-list'),
  findBar: document.getElementById('find-bar'),
  findInput: document.getElementById('find-input'),
  statusDot: document.getElementById('status-dot'),
  statusText: document.getElementById('status-text'),
  statusSize: document.getElementById('status-size'),
  statusMultiExec: document.getElementById('status-multiexec'),
  // SFTP elements
  sftpEmpty: document.getElementById('sftp-empty'),
  sftpBrowser: document.getElementById('sftp-browser'),
  sftpPathInput: document.getElementById('sftp-path-input'),
  sftpFilterInput: document.getElementById('sftp-filter-input'),
  sftpModeBadge: document.getElementById('sftp-mode-badge'),
  sftpStatus: document.getElementById('sftp-status'),
  sftpList: document.getElementById('sftp-list'),
  sftpDropzone: document.getElementById('sftp-dropzone'),
  sftpDropOverlay: document.getElementById('sftp-drop-overlay'),
  chkSftpFollow: document.getElementById('chk-sftp-follow'),
  // Session Wizard Modal elements
  modal: document.getElementById('session-modal'),
  sessionForm: document.getElementById('session-form'),
  wizBasicLegend: document.getElementById('wiz-basic-legend'),
  fieldId: document.getElementById('field-id'),
  fieldType: document.getElementById('field-type'),
  fieldName: document.getElementById('field-name'),
  fieldFolder: document.getElementById('field-folder'),
  fieldIcon: document.getElementById('field-icon'),
  sessionIconPreview: document.getElementById('session-icon-preview'),
  iconPickerModal: document.getElementById('icon-picker-modal'),
  builtinIconGrid: document.getElementById('builtin-icon-grid'),
  customIconGrid: document.getElementById('custom-icon-grid'),
  fieldHost: document.getElementById('field-host'),
  fieldPort: document.getElementById('field-port'),
  fieldUsername: document.getElementById('field-username'),
  fieldCredential: document.getElementById('field-credential'),
  fieldPassword: document.getElementById('field-password'),
  // Credentials Modal elements
  credentialsModal: document.getElementById('credentials-modal'),
  fieldKeypath: document.getElementById('field-keypath'),
  fieldBrowserType: document.getElementById('field-browser-type'),
  fieldStartupCmd: document.getElementById('field-startup-cmd'),
  chkSpecifyUser: document.getElementById('chk-specify-user'),
  chkCompression: document.getElementById('chk-compression'),
  chkFollowFolder: document.getElementById('chk-follow-folder'),
  chkSshKeepalive: document.getElementById('chk-ssh-keepalive'),
  fieldProxyType: document.getElementById('field-proxy-type'),
  fieldProxyHost: document.getElementById('field-proxy-host'),
  fieldProxyLogin: document.getElementById('field-proxy-login'),
  fieldProxyPort: document.getElementById('field-proxy-port'),
  fieldProxyPass: document.getElementById('field-proxy-pass'),
  jumphostModal: document.getElementById('jumphost-modal'),
  jumphostList: document.getElementById('jumphost-list'),
  jumphostCountBadge: document.getElementById('jumphost-count-badge'),
  fieldShell: document.getElementById('field-shell'),
  fieldCwd: document.getElementById('field-cwd'),
  fieldFont: document.getElementById('field-font'),
  fieldFontsize: document.getElementById('field-fontsize'),
  fieldScheme: document.getElementById('field-scheme'),
  fieldHighlightSet: document.getElementById('field-highlight-set'),
  fieldScrollback: document.getElementById('field-scrollback'),
  fieldCursorBlink: document.getElementById('field-cursor-blink'),
  fieldComments: document.getElementById('field-comments'),
  fieldLockTitle: document.getElementById('field-lock-title'),
  fieldUseTabColor: document.getElementById('field-use-tab-color'),
  fieldTabColor: document.getElementById('field-tab-color'),
  settingsModal: document.getElementById('settings-modal'),
  masterPassModal: document.getElementById('master-pass-modal'),
  fieldSave: document.getElementById('field-save'),
  groupSsh: document.getElementById('group-ssh'),
  groupLocal: document.getElementById('group-local'),
  // Editor Modal elements
  editorModal: document.getElementById('editor-modal'),
  editorFilepath: document.getElementById('editor-filepath'),
  editorStatus: document.getElementById('editor-status'),
  editorTextarea: document.getElementById('editor-textarea'),
  // Context Menu & Input Modal
  contextMenu: document.getElementById('context-menu'),
  inputModal: document.getElementById('input-modal'),
  inputModalTitle: document.getElementById('input-modal-title'),
  inputModalLabel: document.getElementById('input-modal-label'),
  inputModalField: document.getElementById('input-modal-field'),
  inputModalForm: document.getElementById('input-modal-form'),
  // Remote Monitoring Bar elements
  monBar: document.getElementById('remote-monitor-bar'),
  monScrollTrack: document.getElementById('mon-scroll-track'),
  monCellHost: document.getElementById('mon-cell-host'),
  monDistroIco: document.getElementById('mon-distro-ico'),
  monSource: document.getElementById('mon-source'),
  monCellCpu: document.getElementById('mon-cell-cpu'),
  monCpuVal: document.getElementById('mon-cpu-val'),
  monCpuSpark: document.getElementById('mon-cpu-spark'),
  monCellRam: document.getElementById('mon-cell-ram'),
  monRamBar: document.getElementById('mon-ram-bar'),
  monRamDetail: document.getElementById('mon-ram-detail'),
  monCellNetUp: document.getElementById('mon-cell-net-up'),
  monNetUpVal: document.getElementById('mon-net-up-val'),
  monCellNetDown: document.getElementById('mon-cell-net-down'),
  monNetDownVal: document.getElementById('mon-net-down-val'),
  monCellUptime: document.getElementById('mon-cell-uptime'),
  monUptimeVal: document.getElementById('mon-uptime-val'),
  monCellUsers: document.getElementById('mon-cell-users'),
  monUsersVal: document.getElementById('mon-users-val'),
  monCellProcs: document.getElementById('mon-cell-procs'),
  monProcsVal: document.getElementById('mon-procs-val'),
  monCellFd: document.getElementById('mon-cell-fd'),
  monFdVal: document.getElementById('mon-fd-val'),
  monDisksContainer: document.getElementById('mon-disks-container')
};

const FOLDER_PALETTES = {
  folder: { label: 'Classic Yellow Folder', back: '#ca8a04', front: '#facc15', stroke: '#a16207', sheet: '#fef9c3' },
  'folder-blue': { label: 'Blue Folder', back: '#1d4ed8', front: '#60a5fa', stroke: '#1e40af', sheet: '#dbeafe' },
  'folder-green': { label: 'Green Folder', back: '#15803d', front: '#4ade80', stroke: '#166534', sheet: '#dcfce7' },
  'folder-red': { label: 'Red Folder', back: '#b91c1c', front: '#f87171', stroke: '#991b1b', sheet: '#fee2e2' },
  'folder-purple': { label: 'Purple Folder', back: '#6d28d9', front: '#a78bfa', stroke: '#5b21b6', sheet: '#ede9fe' },
  'folder-teal': { label: 'Teal Folder (Network)', back: '#0f766e', front: '#2dd4bf', stroke: '#115e59', sheet: '#ccfbf1' },
  'folder-orange': { label: 'Orange Folder (ELK)', back: '#c2410c', front: '#fb923c', stroke: '#9a3412', sheet: '#ffedd5' },
  'folder-slate': { label: 'Slate Folder (Infra)', back: '#334155', front: '#94a3b8', stroke: '#1e293b', sheet: '#e2e8f0' }
};

function buildFolderSvgHtml(paletteKey = 'folder', isOpen = true) {
  const p = FOLDER_PALETTES[paletteKey] || FOLDER_PALETTES.folder;
  if (isOpen) {
    return `<svg viewBox="0 0 24 20" width="19" height="16">
      <path d="M1.5 3.5A1.5 1.5 0 0 1 3 2h5.4l2.1 2.2H21A1.5 1.5 0 0 1 22.5 5.7v11.3a1.5 1.5 0 0 1-1.5 1.5H3a1.5 1.5 0 0 1-1.5-1.5V3.5z" fill="${p.back}" stroke="${p.stroke}" stroke-width="0.9"/>
      <rect x="3.4" y="4.9" width="17.2" height="3.8" rx="0.7" fill="${p.sheet}"/>
      <path d="M1.1 8.1A1.2 1.2 0 0 1 2.3 6.9h19.4a1.2 1.2 0 0 1 1.16 1.5l-1.35 8.9a1.4 1.4 0 0 1-1.4 1.2H2.5a1.4 1.4 0 0 1-1.4-1.2L1.1 8.1z" fill="${p.front}" stroke="${p.back}" stroke-width="0.85"/>
      <line x1="2.5" y1="7.8" x2="21.3" y2="7.8" stroke="#ffffff" stroke-opacity="0.45" stroke-width="0.9"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 24 20" width="19" height="16">
    <path d="M1.5 3.5A1.5 1.5 0 0 1 3 2h5.4l2.1 2.2H21A1.5 1.5 0 0 1 22.5 5.7v11.3a1.5 1.5 0 0 1-1.5 1.5H3a1.5 1.5 0 0 1-1.5-1.5V3.5z" fill="${p.back}" stroke="${p.stroke}" stroke-width="0.9"/>
    <rect x="1.5" y="6.2" width="21" height="12.3" rx="1.4" fill="${p.front}" stroke="${p.back}" stroke-width="0.85"/>
    <line x1="2.8" y1="7.1" x2="21.2" y2="7.1" stroke="#ffffff" stroke-opacity="0.4" stroke-width="0.9"/>
  </svg>`;
}

const BUILTIN_ICONS = [
  { id: 'folder', label: 'Yellow Folder', html: buildFolderSvgHtml('folder', true) },
  { id: 'folder-blue', label: 'Blue Folder', html: buildFolderSvgHtml('folder-blue', true) },
  { id: 'folder-green', label: 'Green Folder', html: buildFolderSvgHtml('folder-green', true) },
  { id: 'folder-red', label: 'Red Folder', html: buildFolderSvgHtml('folder-red', true) },
  { id: 'folder-purple', label: 'Purple Folder', html: buildFolderSvgHtml('folder-purple', true) },
  { id: 'folder-teal', label: 'Teal Folder (Network)', html: buildFolderSvgHtml('folder-teal', true) },
  { id: 'folder-orange', label: 'Orange Folder (ELK)', html: buildFolderSvgHtml('folder-orange', true) },
  { id: 'folder-slate', label: 'Slate Folder (Infra)', html: buildFolderSvgHtml('folder-slate', true) },
  { id: 'folder-linux', label: 'Linux Folder', html: '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M2 6a2 2 0 0 1 2-2h4l2 2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6z" fill="#60a5fa" stroke="#3b82f6" stroke-width="1"/><ellipse cx="15" cy="14" rx="4.2" ry="5" fill="#18181b"/><ellipse cx="15" cy="15" rx="2.4" ry="3.2" fill="#fafafa"/><polygon points="13.8,11.8 16.2,11.8 15,13.4" fill="#f59e0b"/></svg>' },
  { id: 'key', label: 'SSH Key', html: '<span class="key-badge">&#128273;</span>' },
  { id: 'terminal', label: 'Terminal', html: '<span class="key-badge local">&gt;_</span>' },
  { id: 'database', label: 'Database', html: '<svg viewBox="0 0 24 24" width="15" height="15"><ellipse cx="12" cy="5" rx="8" ry="3" fill="#38bdf8"/><path d="M4 5v5c0 1.7 3.6 3 8 3s8-1.3 8-3V5" fill="#0284c7"/><path d="M4 10v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5" fill="#0369a1"/><path d="M4 15v4c0 1.7 3.6 3 8 3s8-1.3 8-3v-4" fill="#075985"/></svg>' },
  { id: 'engine', label: 'Engine / Gear', html: '<svg viewBox="0 0 24 24" width="15" height="15"><circle cx="10" cy="14" r="5" fill="#f97316" stroke="#fed7aa" stroke-width="1.5"/><circle cx="10" cy="14" r="2" fill="#18181b"/><circle cx="17" cy="7" r="3.5" fill="#eab308"/></svg>' },
  { id: 'web', label: 'Web Globe', html: '<svg viewBox="0 0 24 24" width="15" height="15"><circle cx="12" cy="12" r="9" fill="#16a34a" stroke="#4ade80" stroke-width="1.5"/><ellipse cx="12" cy="12" rx="4" ry="9" fill="none" stroke="#bbf7d0" stroke-width="1.2"/><path d="M3 12h18" stroke="#bbf7d0" stroke-width="1.2"/></svg>' },
  { id: 'server', label: 'Server Rack', html: '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="4" y="3" width="16" height="5" rx="1" fill="#64748b"/><rect x="4" y="10" width="16" height="5" rx="1" fill="#475569"/><rect x="4" y="17" width="16" height="5" rx="1" fill="#334155"/><circle cx="7" cy="5.5" r="1" fill="#22c55e"/><circle cx="7" cy="12.5" r="1" fill="#22c55e"/><circle cx="7" cy="19.5" r="1" fill="#38bdf8"/></svg>' },
  { id: 'monitor', label: 'Monitor', html: '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="2" y="3" width="20" height="14" rx="2" fill="#0284c7" stroke="#93c5fd" stroke-width="1.5"/><path d="M8 21h8M12 17v4" stroke="#94a3b8" stroke-width="2"/></svg>' },
  { id: 'linux', label: 'Linux Tux', html: '<svg viewBox="0 0 24 24" width="15" height="15"><ellipse cx="12" cy="13" rx="7" ry="8" fill="#18181b" stroke="#e4e4e7" stroke-width="1.2"/><ellipse cx="12" cy="14" rx="4" ry="5.5" fill="#fafafa"/><polygon points="10,9 14,9 12,11.5" fill="#f59e0b"/></svg>' },
  { id: 'ubuntu', label: 'Ubuntu', html: '<svg viewBox="0 0 24 24" width="15" height="15"><circle cx="12" cy="12" r="9" fill="#ea580c"/><circle cx="12" cy="12" r="4" fill="none" stroke="#fff" stroke-width="2"/><circle cx="12" cy="5.5" r="1.5" fill="#fff"/><circle cx="6.5" cy="15.5" r="1.5" fill="#fff"/><circle cx="17.5" cy="15.5" r="1.5" fill="#fff"/></svg>' },
  { id: 'debian', label: 'Debian', html: '<svg viewBox="0 0 24 24" width="15" height="15"><circle cx="12" cy="12" r="9" fill="#be123c"/><path d="M12 7a5 5 0 1 1-4 8" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>' },
  { id: 'redhat', label: 'RedHat', html: '<svg viewBox="0 0 24 24" width="15" height="15"><ellipse cx="12" cy="15" rx="9" ry="3.5" fill="#dc2626"/><path d="M7 14c1-5 9-5 10 0" fill="#ef4444"/></svg>' },
  { id: 'windows', label: 'Windows', html: '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="3" y="3" width="8.5" height="8.5" fill="#38bdf8"/><rect x="12.5" y="3" width="8.5" height="8.5" fill="#38bdf8"/><rect x="3" y="12.5" width="8.5" height="8.5" fill="#38bdf8"/><rect x="12.5" y="12.5" width="8.5" height="8.5" fill="#38bdf8"/></svg>' },
  { id: 'powershell', label: 'PowerShell', html: '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="2" y="4" width="20" height="16" rx="2" fill="#0f4c81"/><text x="5" y="16" fill="#fff" font-size="11" font-weight="bold" font-family="Consolas">&gt;_</text></svg>' },
  { id: 'cmd', label: 'CMD C:\\', html: '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="2" y="4" width="20" height="16" rx="2" fill="#18181b" stroke="#52525b"/><text x="4" y="15" fill="#4ade80" font-size="9" font-weight="bold" font-family="Consolas">C:\\</text></svg>' },
  { id: 'docker', label: 'Docker / Container', html: '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="3" y="12" width="18" height="6" rx="2" fill="#0284c7"/><rect x="6" y="7" width="4" height="4" fill="#38bdf8"/><rect x="11" y="7" width="4" height="4" fill="#38bdf8"/><rect x="11" y="2" width="4" height="4" fill="#7dd3fc"/></svg>' },
  { id: 'cloud', label: 'Cloud', html: '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M6 18h12a4 4 0 0 0 .5-7.9A5.5 5.5 0 0 0 8 9a4.5 4.5 0 0 0-2 9z" fill="#38bdf8"/></svg>' },
  { id: 'firewall', label: 'Firewall', html: '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="3" y="5" width="18" height="14" rx="1" fill="#b91c1c"/><path d="M3 10h18M3 14h18M9 5v5M15 10v4M9 14v5" stroke="#fca5a5" stroke-width="1.2"/></svg>' },
  { id: 'shield', label: 'Security Shield', html: '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M12 2l8 4v6c0 5-3.4 9-8 10-4.6-1-8-5-8-10V6l8-4z" fill="#16a34a" stroke="#86efac" stroke-width="1.2"/></svg>' },
  { id: 'lock', label: 'Locked', html: '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="5" y="10" width="14" height="11" rx="2" fill="#eab308"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="#fde047" stroke-width="2"/></svg>' },
  { id: 'star', label: 'Star / Favorite', html: '<svg viewBox="0 0 24 24" width="15" height="15"><polygon points="12,2 15,9 22,9 16.5,14 18.5,21 12,17 5.5,21 7.5,14 2,9 9,9" fill="#facc15"/></svg>' },
  { id: 'network', label: 'Network Hub', html: '<svg viewBox="0 0 24 24" width="15" height="15"><circle cx="12" cy="12" r="3" fill="#22c55e"/><circle cx="5" cy="6" r="2.2" fill="#38bdf8"/><circle cx="19" cy="6" r="2.2" fill="#38bdf8"/><circle cx="5" cy="18" r="2.2" fill="#38bdf8"/><circle cx="19" cy="18" r="2.2" fill="#38bdf8"/><path d="M7 7l3 3M17 7l-3 3M7 17l3-3M17 17l-3-3" stroke="#94a3b8" stroke-width="1.5"/></svg>' },
  { id: 'warning', label: 'Alert', html: '<svg viewBox="0 0 24 24" width="15" height="15"><polygon points="12,3 22,20 2,20" fill="#eab308"/><text x="12" y="18" text-anchor="middle" fill="#111" font-size="12" font-weight="bold">!</text></svg>' },
  { id: 'cube', label: '3D Cube', html: '<svg viewBox="0 0 24 24" width="15" height="15"><polygon points="12,2 21,7 12,12 3,7" fill="#4ade80"/><polygon points="3,7 12,12 12,22 3,17" fill="#22c55e"/><polygon points="21,7 12,12 12,22 21,17" fill="#15803d"/></svg>' },
  { id: 'git', label: 'Git', html: '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="4" y="4" width="16" height="16" rx="3" transform="rotate(45 12 12)" fill="#f97316"/><circle cx="12" cy="9" r="1.8" fill="#fff"/><circle cx="12" cy="15" r="1.8" fill="#fff"/><path d="M12 9v6" stroke="#fff" stroke-width="1.8"/></svg>' },
  { id: 'zabbix', label: 'Zabbix', html: '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="3" y="3" width="18" height="18" rx="3" fill="#dc2626"/><text x="12" y="17" text-anchor="middle" fill="#fff" font-size="14" font-weight="bold">Z</text></svg>' },
  { id: 'router', label: 'Router (Network)', html: '<svg viewBox="0 0 24 24" width="15" height="15"><circle cx="12" cy="12" r="9.5" fill="#0369a1" stroke="#38bdf8" stroke-width="1.4"/><path d="M12 5v5M12 19v-5M5 12h5M19 12h-5" stroke="#e0f2fe" stroke-width="1.6" stroke-linecap="round"/><polygon points="12,3.8 10.2,6.5 13.8,6.5" fill="#7dd3fc"/><polygon points="12,20.2 10.2,17.5 13.8,17.5" fill="#7dd3fc"/><polygon points="3.8,12 6.5,10.2 6.5,13.8" fill="#7dd3fc"/><polygon points="20.2,12 17.5,10.2 17.5,13.8" fill="#7dd3fc"/></svg>' },
  { id: 'switch', label: 'Switch (Network)', html: '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="2.5" y="6" width="19" height="12" rx="2.5" fill="#0f766e" stroke="#2dd4bf" stroke-width="1.4"/><path d="M6 10h9M18 14H9" stroke="#ccfbf1" stroke-width="1.6" stroke-linecap="round"/><polygon points="16.5,8.2 19,10 16.5,11.8" fill="#5eead4"/><polygon points="7.5,12.2 5,14 7.5,15.8" fill="#5eead4"/></svg>' },
  { id: 'wlc', label: 'Wireless / WLC', html: '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M4.5 9.5a11 11 0 0 1 15 0" fill="none" stroke="#a78bfa" stroke-width="2" stroke-linecap="round"/><path d="M7.5 12.8a6.8 6.8 0 0 1 9 0" fill="none" stroke="#c4b5fd" stroke-width="2" stroke-linecap="round"/><path d="M10.2 16a2.8 2.8 0 0 1 3.6 0" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="19" r="1.6" fill="#38bdf8"/></svg>' },
  { id: 'isp', label: 'ISP / WAN Link', html: '<svg viewBox="0 0 24 24" width="15" height="15"><circle cx="12" cy="10" r="7" fill="#0284c7" stroke="#7dd3fc" stroke-width="1.3"/><ellipse cx="12" cy="10" rx="3.2" ry="7" fill="none" stroke="#bae6fd" stroke-width="1.1"/><path d="M5 10h14M12 17v3M6 20h12" stroke="#4ade80" stroke-width="1.7" stroke-linecap="round"/></svg>' },
  { id: 'loadbalancer', label: 'Load Balancer / Proxy', html: '<svg viewBox="0 0 24 24" width="15" height="15"><circle cx="5" cy="12" r="2.5" fill="#38bdf8"/><circle cx="19" cy="6" r="2.3" fill="#4ade80"/><circle cx="19" cy="12" r="2.3" fill="#4ade80"/><circle cx="19" cy="18" r="2.3" fill="#4ade80"/><path d="M7.5 12h4.5M12 12l4.7-5.5M12 12h4.7M12 12l4.7 5.5" stroke="#94a3b8" stroke-width="1.5" stroke-linecap="round"/></svg>' },
  { id: 'elk', label: 'ELK / Logs', html: '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="3" y="4" width="18" height="4.5" rx="1.5" fill="#facc15"/><rect x="3" y="9.8" width="14" height="4.5" rx="1.5" fill="#38bdf8"/><rect x="3" y="15.5" width="18" height="4.5" rx="1.5" fill="#ec4899"/></svg>' },
  { id: 'plant', label: 'Plant / Factory', html: '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M3 20V11l5 3v-3l5 3V8l8 4v8H3z" fill="#f59e0b" stroke="#fde68a" stroke-width="1.2" stroke-linejoin="round"/><rect x="16" y="4" width="2.5" height="5" fill="#94a3b8"/></svg>' },
  { id: 'supplier', label: 'Supplier / Partner', html: '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="3" y="7" width="8" height="13" rx="1.5" fill="#8b5cf6"/><rect x="13" y="4" width="8" height="16" rx="1.5" fill="#6366f1"/><path d="M5.5 11h3M5.5 14h3M15.5 8h3M15.5 11h3M15.5 14h3" stroke="#ede9fe" stroke-width="1.3" stroke-linecap="round"/></svg>' }
];

function isSafeImageDataUrl(val) {
  return typeof val === 'string' && /^data:image\/(?:png|jpeg|jpg|gif|webp|x-icon|vnd\.microsoft\.icon|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(val.trim());
}

function renderSessionIconHtml(sessionOrIcon, fallbackType = 'ssh') {
  const iconVal = typeof sessionOrIcon === 'string'
    ? sessionOrIcon
    : (sessionOrIcon?.icon || '');

  if (isSafeImageDataUrl(iconVal)) {
    return `<span class="session-icon-slot"><img class="session-custom-img" src="${escapeHtmlSafe(iconVal.trim())}" alt="" /></span>`;
  }
  const found = BUILTIN_ICONS.find((i) => i.id === iconVal);
  if (found) {
    return `<span class="session-icon-slot" title="${found.label}">${found.html}</span>`;
  }
  const type = typeof sessionOrIcon === 'object' ? sessionOrIcon?.type : fallbackType;
  const def = type === 'local' ? BUILTIN_ICONS.find((i) => i.id === 'terminal') : BUILTIN_ICONS.find((i) => i.id === 'key');
  return `<span class="session-icon-slot">${(def || BUILTIN_ICONS[0]).html}</span>`;
}

function renderFolderIconHtml(folderNameOrIcon, isLookupName = true, isCollapsed = false) {
  const iconVal = isLookupName
    ? (state.folderIcons?.[folderNameOrIcon] || 'folder')
    : (folderNameOrIcon || 'folder');
  const isOpen = !isCollapsed;

  if (!iconVal || FOLDER_PALETTES[iconVal]) {
    const key = FOLDER_PALETTES[iconVal] ? iconVal : 'folder';
    return `<span class="folder-composite-slot" title="${FOLDER_PALETTES[key].label}">${buildFolderSvgHtml(key, isOpen)}</span>`;
  }

  if (iconVal === 'folder-linux') {
    const tuxBadge = BUILTIN_ICONS.find((i) => i.id === 'linux')?.html || '';
    return `<span class="folder-composite-slot" title="Linux Folder">${buildFolderSvgHtml('folder-blue', isOpen)}<span class="folder-badge-overlay">${tuxBadge}</span></span>`;
  }

  if (isSafeImageDataUrl(iconVal)) {
    return `<span class="folder-composite-slot">${buildFolderSvgHtml('folder-blue', isOpen)}<span class="folder-badge-overlay"><img src="${escapeHtmlSafe(iconVal.trim())}" alt="" /></span></span>`;
  }

  const found = BUILTIN_ICONS.find((i) => i.id === iconVal);
  if (found) {
    return `<span class="folder-composite-slot" title="Folder (${found.label})">${buildFolderSvgHtml('folder-blue', isOpen)}<span class="folder-badge-overlay">${found.html}</span></span>`;
  }

  return `<span class="folder-composite-slot">${buildFolderSvgHtml('folder', isOpen)}</span>`;
}

function getTab(tabId) {
  return state.tabs.find((t) => t.id === tabId) || null;
}

function updateStatusBar() {
  const active = getTab(state.activeTabId);
  els.statusMultiExec.classList.toggle('hidden', !state.multiExec);
  const zoomBtn = document.getElementById('btn-status-zoom');
  if (!active) {
    els.statusDot.className = 'status-dot idle';
    els.statusText.textContent = 'Ready';
    els.statusSize.textContent = 'Ready';
    if (zoomBtn) zoomBtn.classList.add('hidden');
    refreshTerminalLogStatusBar(null);
    return;
  }
  els.statusDot.className = `status-dot ${active.status || 'connected'}`;
  els.statusText.textContent = `${active.title} — ${active.statusLabel || 'Connected'}`;
  els.statusSize.textContent = `${active.term.cols} x ${active.term.rows}`;
  if (zoomBtn) {
    if (active.isSftpOnly || !active.term) {
      zoomBtn.classList.add('hidden');
    } else {
      const cur = Number(active.term.options?.fontSize) || active.baseFontSize || 14;
      const base = Number(active.baseFontSize) || 14;
      const isZoomed = cur !== base;
      const pct = Math.round((cur / base) * 100);
      zoomBtn.textContent = isZoomed ? `${cur}px (${pct}%)` : `${cur}px`;
      zoomBtn.classList.toggle('zoomed', isZoomed);
      zoomBtn.classList.remove('hidden');
    }
  }
  refreshTerminalLogStatusBar(active);
}

const TERM_FONT_MIN = 6;
const TERM_FONT_MAX = 48;

function setTabFontSize(tab, nextSize) {
  if (!tab || tab.isSftpOnly || !tab.term) return;
  const clamped = Math.min(Math.max(Math.round(Number(nextSize) || 14), TERM_FONT_MIN), TERM_FONT_MAX);
  if (tab.term.options.fontSize === clamped) return;
  tab.term.options.fontSize = clamped;
  try {
    tab.fitAddon?.fit();
    window.mobaApi.term.resize(tab.id, tab.term.cols, tab.term.rows);
  } catch {}
  updateStatusBar();
}

function adjustTabFontSize(tab, delta) {
  if (!tab || tab.isSftpOnly || !tab.term) return;
  const cur = Number(tab.term.options?.fontSize) || tab.baseFontSize || 14;
  setTabFontSize(tab, cur + delta);
}

function resetTabFontSize(tab) {
  if (!tab || tab.isSftpOnly || !tab.term) return;
  const base = Number(tab.baseFontSize) || Number(state.settings?.fontSize) || 14;
  setTabFontSize(tab, base);
}

async function refreshTerminalLogStatusBar(activeTab) {
  const logBtn = document.getElementById('btn-status-log');
  const saveBtn = document.getElementById('btn-status-save-output');
  if (!logBtn || !saveBtn) return;
  if (!activeTab || activeTab.isSftpOnly || !activeTab.term) {
    logBtn.classList.add('hidden');
    saveBtn.classList.add('hidden');
    return;
  }
  logBtn.classList.remove('hidden');
  saveBtn.classList.remove('hidden');
  try {
    const st = await window.mobaApi.termLog.getStatus(activeTab.id);
    if (getTab(state.activeTabId)?.id !== activeTab.id) return;
    const isOn = Boolean(st?.enabled);
    logBtn.classList.toggle('active', isOn);
    logBtn.textContent = isOn ? '● LOG ON' : 'LOG OFF';
    logBtn.title = isOn
      ? `Session logging ON\nFile: ${st.logFilePath || ''}\nClick to pause, right-click for options`
      : 'Session logging OFF\nClick to start logging this tab, right-click for options';
  } catch {
    logBtn.classList.remove('active');
    logBtn.textContent = 'LOG OFF';
  }
}

function extractTerminalBufferText(tab) {
  const buf = tab?.term?.buffer?.active;
  if (!buf) return '';
  const lines = [];
  for (let i = 0; i < buf.length; i++) {
    const line = buf.getLine(i);
    if (!line) continue;
    lines.push(line.translateToString(true));
  }
  while (lines.length && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines.join('\r\n');
}

async function toggleTabLogging(tabId) {
  const tab = getTab(tabId);
  if (!tab || tab.isSftpOnly) {
    els.statusText.textContent = 'Open a terminal tab first to toggle logging.';
    return;
  }
  const res = await window.mobaApi.termLog.toggle(tab.id);
  if (!res?.ok) {
    els.statusText.textContent = res?.error || 'Could not toggle session logging.';
    return;
  }
  if (state.activeTabId === tab.id) {
    refreshTerminalLogStatusBar(tab);
  }
  els.statusText.textContent = res.enabled
    ? `Logging started: ${res.logFilePath}`
    : `Logging paused for "${tab.title}".`;
}

async function saveTabOutputToFile(tabId) {
  const tab = getTab(tabId);
  if (!tab || !tab.term || tab.isSftpOnly) {
    els.statusText.textContent = 'Open a terminal tab first to save output.';
    return;
  }
  const content = extractTerminalBufferText(tab);
  const res = await window.mobaApi.termLog.saveOutput({
    tabId: tab.id,
    title: tab.title,
    content
  });
  if (res?.ok) {
    els.statusText.textContent = `Saved terminal output to ${res.filePath}`;
  }
}

async function copyTabAllOutput(tabId) {
  const tab = getTab(tabId);
  if (!tab || !tab.term || tab.isSftpOnly) {
    els.statusText.textContent = 'Open a terminal tab first to copy output.';
    return;
  }
  const content = extractTerminalBufferText(tab);
  try {
    await navigator.clipboard.writeText(content);
    els.statusText.textContent = `Copied ${content ? content.split(/\r?\n/).length : 0} lines of terminal output to clipboard.`;
  } catch {
    els.statusText.textContent = 'Clipboard copy failed.';
  }
}

async function openTabLogFile(tabId) {
  const tab = getTab(tabId);
  if (!tab || tab.isSftpOnly) return;
  const res = await window.mobaApi.termLog.openFile(tab.id);
  if (!res?.ok) {
    els.statusText.textContent = res?.error || 'Log file not available yet.';
  }
}

async function openLogsFolder() {
  const res = await window.mobaApi.termLog.openFolder();
  if (!res?.ok) {
    els.statusText.textContent = res?.error || 'Could not open logs folder.';
  }
}

function fitAllVisible() {
  for (const tab of state.tabs) {
    if (!tab.hostEl.classList.contains('hidden')) {
      try {
        tab.fitAddon.fit();
        window.mobaApi.term.resize(tab.id, tab.term.cols, tab.term.rows);
      } catch {}
    }
  }
  updateStatusBar();
}

// Item 4: Custom Context Menu helper
function showContextMenu(x, y, items) {
  els.contextMenu.innerHTML = '';
  const hasAnyIcon = items.some((it) => !it.sep && it.icon);
  for (const item of items) {
    if (item.sep) {
      const sep = document.createElement('div');
      sep.className = 'ctx-sep';
      els.contextMenu.appendChild(sep);
      continue;
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ctx-item';
    if (item.disabled) btn.disabled = true;
    if (item.icon || hasAnyIcon) {
      const ico = document.createElement('span');
      ico.className = 'ctx-ico';
      if (item.icon) ico.innerHTML = item.icon;
      btn.appendChild(ico);
    }
    const lbl = document.createElement('span');
    lbl.textContent = item.label;
    btn.appendChild(lbl);
    btn.addEventListener('click', () => {
      hideContextMenu();
      item.onClick();
    });
    els.contextMenu.appendChild(btn);
  }
  els.contextMenu.classList.remove('hidden');
  const w = els.contextMenu.offsetWidth || 230;
  const h = els.contextMenu.offsetHeight || 280;
  const maxX = Math.max(8, window.innerWidth - w - 8);
  const maxY = Math.max(8, window.innerHeight - h - 8);
  els.contextMenu.style.left = `${Math.min(x, maxX)}px`;
  els.contextMenu.style.top = `${Math.min(y, maxY)}px`;
}

function hideContextMenu() {
  els.contextMenu.classList.add('hidden');
}

const { showConfirmModal, showToast, askInputModal, registerModalDismissHandlers } = window.NovaXDialogs.create({
  state,
  els,
  getTab
});

const {
  initVaultEvents,
  renderCredentialDropdown,
  recordUserActivity,
  getLastUserActivityTs,
  isVaultLocked,
  hasPlainSecrets,
  updateMasterStatusText,
  applyLockedVaultState,
  lockMasterVaultNow,
  openMasterPassModal,
  closeMasterPassModal,
  openCredentialsModal,
  closeCredentialsModal,
  renderSidebarVault,
  maybeSaveSessionPassword,
  copySecretWithAutoClear
} = window.NovaXVaultUi.create({
  state,
  els,
  getTab,
  escapeHtmlSafe,
  showContextMenu,
  showConfirmModal,
  showToast,
  askInputModal,
  renderSessions: () => renderSessions(),
  closeSessionModal: () => closeSessionModal()
});

const {
  initSshKeysEvents,
  openSshKeysModal,
  closeSshKeysModal
} = window.NovaXSshKeysUi.create({
  state,
  els,
  escapeHtmlSafe,
  showConfirmModal,
  renderSessions: () => renderSessions()
});

const {
  initSnippetsEvents,
  resolveSnippetVarsPrompt,
  runSnippet,
  renderSnippetsList,
  openSnippetModal,
  closeSnippetModal
} = window.NovaXSnippetsUi.create({
  state,
  els,
  getTab,
  escapeHtmlSafe,
  showContextMenu,
  askInputModal,
  showConfirmModal
});

const {
  initSftpEvents,
  showFullSftpPane,
  hideFullSftpPane,
  mountFullSftpPane,
  refreshSftpPanel,
  saveEditorFile,
  closeEditorModal
} = window.NovaXSftpUi.create({
  state,
  els,
  HOME_TAB_ID,
  getTab,
  escapeHtmlSafe,
  showContextMenu,
  askInputModal
});

const {
  initSessionTreeEvents,
  handleExportSessions,
  handleImportSessions,
  openFolderModal,
  closeFolderModal,
  renderSessions,
  openBulkEditModal,
  closeBulkEditModal
} = window.NovaXSessionTree.create({
  state,
  els,
  escapeHtmlSafe,
  renderSessionIconHtml,
  renderFolderIconHtml,
  showContextMenu,
  showConfirmModal,
  askInputModal,
  openSessionModal: (...args) => openSessionModal(...args),
  openIconPickerModal: (...args) => openIconPickerModal(...args),
  createTerminalTab: (...args) => createTerminalTab(...args),
  resolveDefaultSshLogin: () => resolveDefaultSshLogin(),
  isVaultLocked: () => isVaultLocked(),
  openMasterPassModal: (...args) => openMasterPassModal(...args)
});

const {
  updateTunnelToolbarBadge,
  renderTunnelsList,
  openTunnelsModal,
  closeTunnelsModal,
  setTunnelWizardMode,
  openTunnelEditorModal,
  closeTunnelEditorModal,
  saveTunnelFromWizard
} = window.NovaXTunnelsUi.create({
  state,
  escapeHtmlSafe,
  isVaultLocked: () => isVaultLocked(),
  hasPlainSecrets: (obj) => hasPlainSecrets(obj),
  openMasterPassModal: (...args) => openMasterPassModal(...args)
});

const {
  initNetToolsHelpers,
  openNetToolsModal,
  closeNetToolsModal
} = window.NovaXNetToolsUi.create({
  state,
  escapeHtmlSafe,
  openCredentialsModal: (...args) => openCredentialsModal(...args),
  openSshKeysModal: (...args) => openSshKeysModal(...args),
  openTunnelsModal: (...args) => openTunnelsModal(...args),
  createTerminalTab: (...args) => createTerminalTab(...args)
});

const {
  initShortcutsEvents,
  openShortcutsModal,
  closeShortcutsModal,
  toggleShortcutsModal
} = window.NovaXShortcutsUi.create({
  escapeHtmlSafe
});

const {
  invalidateHighlightCache,
  getCompiledHighlightSet,
  resolveHighlightSetIdForTab,
  populateSettingsHighlightSelect,
  populateSessionHighlightSelect,
  populateHighlightDropdowns,
  updateHighlightQuickPill,
  toggleGlobalHighlight,
  setGlobalHighlightSet,
  openHighlightModal,
  closeHighlightModal,
  initHighlightUiEvents
} = window.NovaXHighlightUi.create({
  state,
  els,
  HOME_TAB_ID,
  getTab,
  escapeHtmlSafe,
  askInputModal
});

const CLOSE_OTHER_TABS_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none"><path d="M1.8 5.5c0-.83.67-1.5 1.5-1.5h4.9c.83 0 1.5.67 1.5 1.5v6H3.3c-.83 0-1.5-.67-1.5-1.5v-4.5Z" stroke="#94a3b8" stroke-width="1.3"/><path d="M5.8 2.5h5.4c.83 0 1.5.67 1.5 1.5v3.2" stroke="#fb923c" stroke-width="1.3" stroke-linecap="round"/><path d="M10.6 9.6l3.8 3.8M14.4 9.6l-3.8 3.8" stroke="#f87171" stroke-width="1.6" stroke-linecap="round"/></svg>';
const CLOSE_ALL_TABS_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none"><rect x="1.8" y="4.2" width="8.4" height="8" rx="1.4" stroke="#f87171" stroke-width="1.3"/><path d="M5 2.4h6.8c.83 0 1.5.67 1.5 1.5v6.4" stroke="#ef4444" stroke-width="1.3" stroke-linecap="round"/><path d="M4.3 6.5l3.4 3.4M7.7 6.5l-3.4 3.4" stroke="#fca5a5" stroke-width="1.5" stroke-linecap="round"/></svg>';

let draggedTabId = null;

function cycleActiveTab(step) {
  const openIds = [
    ...(state.homeTabOpen ? [HOME_TAB_ID] : []),
    ...state.tabs.map((t) => t.id)
  ];
  if (openIds.length <= 1) return;
  const curIdx = openIds.indexOf(state.activeTabId);
  const baseIdx = curIdx >= 0 ? curIdx : 0;
  const nextIdx = (baseIdx + step + openIds.length) % openIds.length;
  activateTab(openIds[nextIdx]);
}

function renderTabs() {
  els.tabList.innerHTML = '';
  if (state.tabs.length === 0) {
    state.homeTabOpen = true;
  }

  let tabNumber = 1;
  if (state.homeTabOpen) {
    const canCloseHome = state.tabs.length > 0;
    const homeEl = document.createElement('div');
    homeEl.className = `tab ${state.activeTabId === HOME_TAB_ID ? 'active' : ''}`;
    homeEl.innerHTML = `
      <span class="tab-icon" style="color:#ef4444">&#127968;</span>
      <span class="tab-title">${tabNumber++}. Home</span>
      ${canCloseHome ? '<button class="tab-close" title="Close Tab">x</button>' : ''}
    `;
    homeEl.addEventListener('click', (e) => {
      if (e.target.classList.contains('tab-close')) {
        closeTab(HOME_TAB_ID);
      } else {
        activateTab(HOME_TAB_ID);
      }
    });
    if (canCloseHome) {
      homeEl.addEventListener('mousedown', (e) => {
        if (e.button === 1) e.preventDefault();
      });
      homeEl.addEventListener('auxclick', (e) => {
        if (e.button === 1) {
          e.preventDefault();
          closeTab(HOME_TAB_ID);
        }
      });
      homeEl.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        showContextMenu(e.clientX, e.clientY, [
          {
            icon: CLOSE_OTHER_TABS_ICON,
            label: 'Close other tabs',
            onClick: async () => {
              for (const other of [...state.tabs]) {
                await closeTab(other.id);
              }
            }
          },
          {
            icon: CLOSE_ALL_TABS_ICON,
            label: 'Close all tabs',
            onClick: async () => {
              for (const t of [...state.tabs]) {
                await closeTab(t.id);
              }
            }
          },
          {
            icon: '<span style="color:#f87171">&#128465;</span>',
            label: 'Close this tab',
            onClick: () => closeTab(HOME_TAB_ID)
          }
        ]);
      });
    }
    els.tabList.appendChild(homeEl);
  }

  state.tabs.forEach((tab) => {
    const el = document.createElement('div');
    el.className = `tab ${tab.id === state.activeTabId ? 'active' : ''}`;
    el.draggable = true;
    el.dataset.tabId = tab.id;
    if (tab.sessionConfig?.useTabColor && tab.sessionConfig?.tabColor) {
      el.style.borderTop = `2px solid ${tab.sessionConfig.tabColor}`;
    }
    const iconHtml = renderSessionIconHtml(tab.sessionConfig || { type: tab.type }, tab.type);
    el.innerHTML = `
      ${iconHtml}
      <span class="tab-title"></span>
      <button class="tab-close" title="Close Tab">x</button>
    `;
    el.querySelector('.tab-title').textContent = `${tabNumber++}. ${tab.title}`;
    el.addEventListener('click', (e) => {
      if (e.target.classList.contains('tab-close')) {
        closeTab(tab.id);
      } else {
        activateTab(tab.id);
      }
    });
    el.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
    });
    el.addEventListener('auxclick', (e) => {
      if (e.button === 1) {
        e.preventDefault();
        closeTab(tab.id);
      }
    });
    el.addEventListener('dragstart', (e) => {
      if (e.target.classList?.contains('tab-close')) {
        e.preventDefault();
        return;
      }
      draggedTabId = tab.id;
      el.classList.add('dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('application/x-novax-tab', tab.id);
      }
    });
    el.addEventListener('dragend', () => {
      draggedTabId = null;
      els.tabList.querySelectorAll('.tab').forEach((tEl) => {
        tEl.classList.remove('dragging', 'drag-over-left', 'drag-over-right');
      });
    });
    el.addEventListener('dragover', (e) => {
      if (!draggedTabId || draggedTabId === tab.id) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      const rect = el.getBoundingClientRect();
      const isLeft = e.clientX < rect.left + rect.width / 2;
      el.classList.toggle('drag-over-left', isLeft);
      el.classList.toggle('drag-over-right', !isLeft);
    });
    el.addEventListener('dragleave', () => {
      el.classList.remove('drag-over-left', 'drag-over-right');
    });
    el.addEventListener('drop', (e) => {
      if (!draggedTabId || draggedTabId === tab.id) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const isLeft = e.clientX < rect.left + rect.width / 2;
      el.classList.remove('drag-over-left', 'drag-over-right');
      const fromIdx = state.tabs.findIndex((t) => t.id === draggedTabId);
      if (fromIdx < 0) return;
      const [moved] = state.tabs.splice(fromIdx, 1);
      const targetIdx = state.tabs.findIndex((t) => t.id === tab.id);
      if (targetIdx < 0) {
        state.tabs.push(moved);
      } else {
        state.tabs.splice(isLeft ? targetIdx : targetIdx + 1, 0, moved);
      }
      draggedTabId = null;
      persistLastOpenSessions();
      if (state.splitMode !== 'single') activateTab(state.activeTabId);
      else renderTabs();
    });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showContextMenu(e.clientX, e.clientY, [
        {
          icon: '<span style="color:#4ade80">&#8635;</span>',
          label: 'Reconnect session',
          onClick: () => tab.reconnect?.()
        },
        {
          icon: '<span style="color:#60a5fa">&#128203;</span>',
          label: 'Duplicate tab',
          onClick: () => {
            const cfg = tab.sessionConfig || { type: tab.type, name: tab.title };
            const savedMatch = cfg.id ? state.sessions.find((s) => s.id === cfg.id) : null;
            if (isVaultLocked() && (tab.needsUnlockForReconnect || savedMatch?.hasLockedSecret)) {
              openMasterPassModal('unlock', () => {
                const fresh = cfg.id ? state.sessions.find((s) => s.id === cfg.id) : null;
                createTerminalTab(fresh || cfg);
              });
              return;
            }
            createTerminalTab(savedMatch || cfg);
          }
        },
        {
          icon: '<span style="color:#93c5fd">&#9998;</span>',
          label: 'Rename tab...',
          onClick: async () => {
            const next = await askInputModal({
              title: 'Rename tab',
              label: 'New tab title:',
              defaultValue: tab.title
            });
            if (next) {
              tab.title = next;
              if (tab.sessionConfig) tab.sessionConfig.lockTitle = true;
              activateTab(state.activeTabId);
            }
          }
        },
        { sep: true },
        {
          icon: '<span style="color:#4ade80">&#9679;</span>',
          label: 'Toggle session logging (Start/Stop)',
          onClick: () => toggleTabLogging(tab.id)
        },
        {
          icon: '<span style="color:#7dd3fc">&#128190;</span>',
          label: 'Save terminal output...',
          onClick: () => saveTabOutputToFile(tab.id)
        },
        {
          icon: '<span style="color:#cbd5e1">&#128203;</span>',
          label: 'Copy all terminal output',
          onClick: () => copyTabAllOutput(tab.id)
        },
        {
          icon: '<span style="color:#facc15">&#128194;</span>',
          label: 'Open log file',
          onClick: () => openTabLogFile(tab.id)
        },
        { sep: true },
        {
          icon: CLOSE_OTHER_TABS_ICON,
          label: 'Close other tabs',
          onClick: async () => {
            state.homeTabOpen = false;
            for (const other of [...state.tabs]) {
              if (other.id !== tab.id) await closeTab(other.id);
            }
            activateTab(tab.id);
          }
        },
        {
          icon: CLOSE_ALL_TABS_ICON,
          label: 'Close all tabs',
          onClick: async () => {
            for (const t of [...state.tabs]) {
              await closeTab(t.id);
            }
          }
        },
        {
          icon: '<span style="color:#f87171">&#128465;</span>',
          label: 'Close this tab',
          onClick: () => closeTab(tab.id)
        }
      ]);
    });
    els.tabList.appendChild(el);
  });
}

// Item 3 (1): 4-Way Split Mode Layout Engine
function setSplitMode(mode) {
  if (state.multiExec) {
    state.multiExec = false;
    document.getElementById('btn-multi-exec')?.classList.remove('active');
  }
  state.splitMode = mode;
  els.splitPopover.classList.add('hidden');
  document.querySelectorAll('.split-opt').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.splitMode === mode);
  });
  document.getElementById('btn-toggle-split').classList.toggle('active', mode !== 'single');
  const labelMap = { single: 'Split', v2: '2-Vert', h2: '2-Horiz', quad: '4-Grid' };
  els.splitBtnLabel.textContent = labelMap[mode] || 'Split';

  const neededTabs = mode === 'quad' ? 4 : mode === 'single' ? 1 : 2;
  while (state.tabs.length < neededTabs) {
    const sh = state.settings?.defaultShell === 'cmd.exe' ? 'cmd.exe' : 'powershell.exe';
    const label = sh === 'cmd.exe' ? 'CMD' : 'PowerShell';
    createTerminalTab({ type: 'local', name: `${label} #${state.tabs.length + 1}`, shell: sh }, true);
  }
  activateTab(state.activeTabId === HOME_TAB_ID && state.tabs[0] ? state.tabs[0].id : state.activeTabId);
}

function shouldShowSftpTab(tab) {
  if (!tab) return false;
  if (tab.protocol === 'telnet' || tab.protocol === 'sftp' || tab.type === 'local') return false;
  return tab.browserType !== 'none';
}

function getMultiExecEligibleTabs() {
  return state.tabs.filter((t) => t.protocol !== 'sftp');
}

function getMultiExecIncludedTabs() {
  return getMultiExecEligibleTabs().filter((t) => !state.multiExecExcludedIds.has(t.id));
}

function updateMultiExecBannerLabel() {
  if (!els.multiExecBannerText) return;
  const w = window.innerWidth || 1200;
  if (w >= 1120) {
    els.multiExecBannerText.textContent = 'Multi-execution mode: commands are typed to all terminals (use Ctrl+Shift+Insert to paste)';
  } else if (w >= 860) {
    els.multiExecBannerText.textContent = 'Multi-execution mode: commands are typed to all terminals';
  } else {
    els.multiExecBannerText.textContent = 'Multi-execution mode';
  }
}

function showMultiExecContextMenu(clientX, clientY) {
  const eligible = getMultiExecEligibleTabs();
  showContextMenu(clientX, clientY, [
    {
      icon: '<span style="color:#4ade80">&#10004;</span>',
      label: 'Activate all',
      onClick: () => {
        state.multiExecExcludedIds.clear();
        renderMultiExecGrid();
      }
    },
    {
      icon: '<span style="color:#f87171">&#10006;</span>',
      label: 'Activate none',
      onClick: () => {
        eligible.forEach((t) => state.multiExecExcludedIds.add(t.id));
        renderMultiExecGrid();
      }
    },
    {
      icon: '<span style="color:#38bdf8">&#8644;</span>',
      label: 'Invert selection',
      onClick: () => {
        for (const t of eligible) {
          if (state.multiExecExcludedIds.has(t.id)) state.multiExecExcludedIds.delete(t.id);
          else state.multiExecExcludedIds.add(t.id);
        }
        renderMultiExecGrid();
      }
    },
    { sep: true },
    {
      icon: state.multiExecSyncScroll ? '<span style="color:#4ade80">&#10004;</span>' : '',
      label: 'Synchronize mouse wheel scrolling',
      onClick: () => {
        state.multiExecSyncScroll = !state.multiExecSyncScroll;
      }
    }
  ]);
}

async function pasteToMultiExec(sourceTabId = null) {
  try {
    const clipText = await navigator.clipboard.readText();
    if (!clipText) return;
    if (state.settings?.pasteWarnMultiline !== false && /\r|\n/.test(clipText)) {
      const lineCount = clipText.split(/\r?\n/).length;
      const ok = await showConfirmModal({
        title: 'Paste Multiple Lines',
        message: `Clipboard contains multiple lines (${lineCount} lines).\nAre you sure you want to paste into the terminal?`,
        confirmText: 'Paste',
        danger: false
      });
      if (!ok) return;
    }
    const targets = state.multiExec && (!sourceTabId || !state.multiExecExcludedIds.has(sourceTabId))
      ? getMultiExecIncludedTabs()
      : (sourceTabId ? [getTab(sourceTabId)].filter(Boolean) : []);
    for (const t of targets) {
      if (t.pendingPrompt) {
        for (const ch of clipText) {
          if (ch >= ' ') {
            t.pendingPrompt.buffer += ch;
            if (t.pendingPrompt.stage === 'username') t.term.write(ch);
          }
        }
      } else {
        window.mobaApi.term.write(t.id, clipText);
      }
    }
  } catch {}
}

function disposeTabWebgl(tab) {
  if (!tab || !tab.webglAddon) return;
  const addon = tab.webglAddon;
  tab.webglAddon = null;
  try { addon.dispose(); } catch {}
}

function disposeAllWebgl() {
  for (const tab of state.tabs) {
    disposeTabWebgl(tab);
  }
}

function syncWebglForTabs(visibleTabs = []) {
  const webglEnabled = state.settings?.terminalWebgl !== false && Boolean(WebglAddonCtor);
  const candidates = webglEnabled
    ? visibleTabs.filter((t) => t && !t.isSftpOnly && t.protocol !== 'sftp' && !t.webglFailed)
    : [];

  let allowedList = [];
  if (candidates.length > 0) {
    if (state.multiExec && candidates.length > MAX_WEBGL_CONTEXTS) {
      allowedList = [];
    } else {
      const sorted = [...candidates].sort((a, b) => (a.id === state.activeTabId ? -1 : b.id === state.activeTabId ? 1 : 0));
      allowedList = sorted.slice(0, MAX_WEBGL_CONTEXTS);
    }
  }
  const allowedSet = new Set(allowedList);

  for (const tab of state.tabs) {
    if (!allowedSet.has(tab) && tab.webglAddon) {
      disposeTabWebgl(tab);
    }
  }

  for (const tab of allowedList) {
    if (tab.webglAddon || !tab.hostEl?.isConnected || tab.hostEl.classList.contains('hidden')) continue;
    try {
      const addon = new WebglAddonCtor();
      addon.onContextLoss(() => {
        disposeTabWebgl(tab);
      });
      tab.term.loadAddon(addon);
      tab.webglAddon = addon;
    } catch {
      tab.webglFailed = true;
      disposeTabWebgl(tab);
    }
  }
}

function renderMultiExecGrid() {
  if (!els.multiExecGrid) return;
  const eligible = getMultiExecEligibleTabs();
  disposeAllWebgl();
  els.multiExecGrid.innerHTML = '';
  if (eligible.length === 0) return;

  const cols = eligible.length <= 2 ? eligible.length : Math.ceil(Math.sqrt(eligible.length));
  const rows = Math.ceil(eligible.length / cols);
  els.multiExecGrid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
  els.multiExecGrid.style.gridTemplateRows = `repeat(${rows}, minmax(0, 1fr))`;

  eligible.forEach((tab) => {
    const isExcluded = state.multiExecExcludedIds.has(tab.id);
    const cell = document.createElement('div');
    cell.className = `multiexec-cell ${tab.id === state.activeTabId ? 'active-cell' : ''} ${isExcluded ? 'excluded' : ''}`;
    cell.dataset.tabId = tab.id;

    const body = document.createElement('div');
    body.className = 'multiexec-cell-body';
    const bg = tab.term?.options?.theme?.background || '#0c0c0c';
    body.style.backgroundColor = bg;
    cell.style.backgroundColor = bg;
    body.appendChild(tab.hostEl);
    tab.hostEl.classList.remove('hidden');

    body.addEventListener('mousedown', () => {
      if (state.activeTabId !== tab.id) {
        state.activeTabId = tab.id;
        els.multiExecGrid.querySelectorAll('.multiexec-cell').forEach((c) => {
          c.classList.toggle('active-cell', c.dataset.tabId === tab.id);
        });
        renderTabs();
        updateStatusBar();
        pollRemoteMonitor();
      }
    });

    body.addEventListener('wheel', (e) => {
      if (e.ctrlKey) return;
      if (!state.multiExec || !state.multiExecSyncScroll) return;
      if (state.multiExecExcludedIds.has(tab.id)) return;
      const lines = Math.sign(e.deltaY) * 3;
      if (!lines) return;
      for (const other of getMultiExecIncludedTabs()) {
        if (other.id !== tab.id) {
          try { other.term.scrollLines(lines); } catch {}
        }
      }
    }, { passive: true });

    const bar = document.createElement('div');
    bar.className = 'multiexec-exclude-bar';
    const label = document.createElement('label');
    label.className = 'multiexec-exclude-label';
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.className = 'multiexec-exclude-chk';
    chk.checked = isExcluded;
    const txt = document.createElement('span');
    txt.textContent = `Exclude "${tab.title}" from MultiExec mode`;
    txt.title = `Exclude "${tab.title}" from MultiExec mode`;
    chk.addEventListener('change', () => {
      if (chk.checked) state.multiExecExcludedIds.add(tab.id);
      else state.multiExecExcludedIds.delete(tab.id);
      cell.classList.toggle('excluded', chk.checked);
    });
    label.appendChild(chk);
    label.appendChild(txt);
    bar.appendChild(label);
    bar.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      showMultiExecContextMenu(e.clientX, e.clientY);
    });

    cell.appendChild(body);
    cell.appendChild(bar);
    els.multiExecGrid.appendChild(cell);
  });

  updateMultiExecBannerLabel();
}

function enterMultiExecMode() {
  const eligible = getMultiExecEligibleTabs();
  if (eligible.length < 2) {
    showToast('MultiExec requires at least 2 open terminal tabs.', 'warn', 5000);
    return;
  }
  state.multiExec = true;
  document.getElementById('btn-multi-exec')?.classList.add('active');
  const activeTab = getTab(state.activeTabId);
  const targetId = (activeTab && activeTab.protocol !== 'sftp') ? activeTab.id : eligible[0].id;
  activateTab(targetId);
}

function exitMultiExecMode() {
  state.multiExec = false;
  document.getElementById('btn-multi-exec')?.classList.remove('active');
  activateTab(state.activeTabId);
}

function activateTab(tabId) {
  if (state.tabs.length === 0) {
    state.homeTabOpen = true;
    state.activeTabId = HOME_TAB_ID;
  } else if (tabId === HOME_TAB_ID) {
    state.activeTabId = state.homeTabOpen ? HOME_TAB_ID : state.tabs[0].id;
  } else {
    state.activeTabId = getTab(tabId) ? tabId : (state.homeTabOpen ? HOME_TAB_ID : state.tabs[0].id);
  }
  const isHome = state.activeTabId === HOME_TAB_ID;
  const eligibleMulti = getMultiExecEligibleTabs();
  if (state.multiExec && eligibleMulti.length < 2) {
    state.multiExec = false;
    document.getElementById('btn-multi-exec')?.classList.remove('active');
  }
  const showMultiExec = state.multiExec && !isHome && getTab(state.activeTabId)?.protocol !== 'sftp';

  els.welcomeView.classList.toggle('hidden', !isHome);
  els.multiExecBanner?.classList.toggle('hidden', !showMultiExec);
  els.multiExecGrid?.classList.toggle('hidden', !showMultiExec);
  els.terminalStage.className = `terminal-stage mode-${state.splitMode} ${(isHome || showMultiExec) ? 'hidden' : ''}`;

  for (const tab of state.tabs) {
    tab.hostEl.classList.add('hidden');
  }
  for (const pane of els.panes) {
    pane.root.classList.add('hidden');
  }

  if (showMultiExec) {
    renderMultiExecGrid();
    syncWebglForTabs(getMultiExecEligibleTabs());
  } else if (!isHome) {
    disposeAllWebgl();
    if (els.multiExecGrid) els.multiExecGrid.innerHTML = '';
    const paneCount = state.splitMode === 'quad' ? 4 : state.splitMode === 'single' ? 1 : 2;
    const activeTabObj = getTab(state.activeTabId);
    const otherTabs = state.tabs.filter((t) => t.id !== state.activeTabId);
    const visibleTabs = [activeTabObj, ...otherTabs].filter(Boolean).slice(0, paneCount);

    visibleTabs.forEach((tab, idx) => {
      const pane = els.panes[idx];
      if (!pane) return;
      pane.root.classList.remove('hidden');
      pane.title.textContent = `${idx + 1}. ${tab.title}`;
      pane.body.appendChild(tab.hostEl);
      tab.hostEl.classList.remove('hidden');
      const bg = tab.term?.options?.theme?.background || '#0c0c0c';
      pane.body.style.backgroundColor = bg;
      pane.root.style.backgroundColor = bg;
    });
    syncWebglForTabs(visibleTabs);
  } else {
    disposeAllWebgl();
  }

  renderTabs();
  fitAllVisible();
  const active = getTab(state.activeTabId);
  const vtabSftp = document.getElementById('vtab-sftp');
  const showSftp = shouldShowSftpTab(active);
  if (vtabSftp) vtabSftp.classList.toggle('hidden', !showSftp);

  if (showSftp) {
    active.term.focus();
    const autoSwitch = active.protocol !== 'ssh' || state.settings?.sshAutoSwitchBrowser !== false;
    if (autoSwitch) {
      switchSidebarPanel('sftp');
    }
    refreshSftpPanel(active.sftpPath || '.');
  } else {
    if (active) active.term.focus();
    const sftpPanel = document.getElementById('panel-sftp');
    if (sftpPanel?.classList.contains('active')) {
      switchSidebarPanel('sessions');
    }
  }
  pollRemoteMonitor();
  updateHighlightQuickPill();
}

function persistLastOpenSessions() {
  if (state.tabs.length === 0) return;
  const snapshot = state.tabs.map((t) => ({ ...(t.sessionConfig || { type: t.type, name: t.title }) }));
  window.mobaApi.sessions.saveLast?.(snapshot);
}

async function closeTab(tabId) {
  if (tabId === HOME_TAB_ID) {
    if (state.tabs.length === 0) {
      state.homeTabOpen = true;
      activateTab(HOME_TAB_ID);
      return;
    }
    state.homeTabOpen = false;
    if (state.activeTabId === HOME_TAB_ID) {
      state.activeTabId = state.tabs[0].id;
    }
    activateTab(state.activeTabId);
    return;
  }
  const idx = state.tabs.findIndex((t) => t.id === tabId);
  if (idx < 0) return;
  const candidate = state.tabs[idx];
  if (state.settings?.closePrompt && candidate.status === 'connected') {
    const ok = await showConfirmModal({
      title: 'Close Active Session',
      message: `Are you sure you want to close active session "${candidate.title}"?`,
      confirmText: 'Close Session',
      danger: false
    });
    if (!ok) return;
  }
  const freshIdx = state.tabs.findIndex((t) => t.id === tabId);
  if (freshIdx < 0) return;
  const [removed] = state.tabs.splice(freshIdx, 1);
  state.multiExecExcludedIds.delete(tabId);
  window.mobaApi.term.close(tabId);
  disposeTabWebgl(removed);
  removed.term.dispose();
  removed.hostEl.remove();

  if (state.tabs.length > 0) {
    persistLastOpenSessions();
  } else {
    state.homeTabOpen = true;
    state.activeTabId = HOME_TAB_ID;
    if (state.splitMode !== 'single') {
      state.splitMode = 'single';
      document.querySelectorAll('.split-opt').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.splitMode === 'single');
      });
      document.getElementById('btn-toggle-split')?.classList.remove('active');
      if (els.splitBtnLabel) els.splitBtnLabel.textContent = 'Split';
    }
  }
  renderSessions();

  if (state.activeTabId === tabId) {
    const next = state.tabs[idx] || state.tabs[idx - 1] || null;
    state.activeTabId = next ? next.id : HOME_TAB_ID;
    if (!next) state.homeTabOpen = true;
  }
  activateTab(state.activeTabId);
}

const MXTCOLOR_KEYS = [
  'Black', 'BoldBlack', 'Red', 'BoldRed', 'Green', 'BoldGreen',
  'Yellow', 'BoldYellow', 'Blue', 'BoldBlue', 'Magenta', 'BoldMagenta',
  'Cyan', 'BoldCyan', 'White', 'BoldWhite',
  'ForegroundColour', 'BackgroundColour', 'CursorColour'
];

const BUILTIN_COLOR_SCHEMES = {
  'Dark background / Light text': {
    Black: '#1e1e1e', BoldBlack: '#808080', Red: '#ff6060', BoldRed: '#ff8080',
    Green: '#0eb16c', BoldGreen: '#18ed93', Yellow: '#bebe12', BoldYellow: '#dedc12',
    Blue: '#1296be', BoldBlue: '#1bbae9', Magenta: '#ff4dff', BoldMagenta: '#ff7dff',
    Cyan: '#54ccef', BoldCyan: '#8eddf4', White: '#cccccc', BoldWhite: '#cccccc',
    ForegroundColour: '#ececec', BackgroundColour: '#1e1e1e', CursorColour: '#b4b4c0'
  },
  'Light background / Dark text': {
    Black: '#000000', BoldBlack: '#444444', Red: '#800000', BoldRed: '#aa0000',
    Green: '#008000', BoldGreen: '#00aa00', Yellow: '#808000', BoldYellow: '#aaaa00',
    Blue: '#000080', BoldBlue: '#0000aa', Magenta: '#800080', BoldMagenta: '#aa00aa',
    Cyan: '#008080', BoldCyan: '#00aaaa', White: '#808080', BoldWhite: '#aaaaaa',
    ForegroundColour: '#444444', BackgroundColour: '#ffffff', CursorColour: '#aaaaaa'
  },
  'Solarized dark': {
    Black: '#073642', BoldBlack: '#808080', Red: '#dc322f', BoldRed: '#cb4b16',
    Green: '#859900', BoldGreen: '#586e75', Yellow: '#b58900', BoldYellow: '#657b83',
    Blue: '#268bd2', BoldBlue: '#839496', Magenta: '#d33682', BoldMagenta: '#6c71c4',
    Cyan: '#2aa198', BoldCyan: '#93a1a1', White: '#eee8d5', BoldWhite: '#fdf6e3',
    ForegroundColour: '#eee8d5', BackgroundColour: '#002b36', CursorColour: '#859900'
  },
  'Solarized light': {
    Black: '#073642', BoldBlack: '#002b36', Red: '#dc322f', BoldRed: '#cb4b16',
    Green: '#859900', BoldGreen: '#586e75', Yellow: '#b58900', BoldYellow: '#657b83',
    Blue: '#268bd2', BoldBlue: '#839496', Magenta: '#d33682', BoldMagenta: '#6c71c4',
    Cyan: '#2aa198', BoldCyan: '#93a1a1', White: '#eee8d5', BoldWhite: '#fdf6e3',
    ForegroundColour: '#586e75', BackgroundColour: '#fdf6e3', CursorColour: '#eee8d5'
  },
  'Soft pastel': {
    Black: '#0c0c0c', BoldBlack: '#808080', Red: '#d78787', BoldRed: '#df8787',
    Green: '#afd787', BoldGreen: '#afdf87', Yellow: '#f7f7af', BoldYellow: '#ffffaf',
    Blue: '#87afd7', BoldBlue: '#87afdf', Magenta: '#d7afd7', BoldMagenta: '#dfafdf',
    Cyan: '#afd7d7', BoldCyan: '#afdfdf', White: '#e6e6e6', BoldWhite: '#eeeeee',
    ForegroundColour: '#d0d0d0', BackgroundColour: '#1c1c1c', CursorColour: '#ffaf00'
  },
  'Bright': {
    Black: '#000000', BoldBlack: '#808080', Red: '#ff6060', BoldRed: '#ff8080',
    Green: '#60ff60', BoldGreen: '#80ff80', Yellow: '#ffff36', BoldYellow: '#ffff80',
    Blue: '#3b78ff', BoldBlue: '#72a1ff', Magenta: '#ff36ff', BoldMagenta: '#ff82ff',
    Cyan: '#36ffff', BoldCyan: '#82ffff', White: '#ececec', BoldWhite: '#ffffff',
    ForegroundColour: '#edecec', BackgroundColour: '#010000', CursorColour: '#b6b4c0'
  },
  'Monokai': {
    Black: '#000000', BoldBlack: '#808080', Red: '#f92672', BoldRed: '#dd4278',
    Green: '#a6e22e', BoldGreen: '#9dc54b', Yellow: '#e6db74', BoldYellow: '#d1ca89',
    Blue: '#66d9ef', BoldBlue: '#7accda', Magenta: '#ae81ff', BoldMagenta: '#b392ef',
    Cyan: '#00d9d9', BoldCyan: '#c8f0f0', White: '#f5deb3', BoldWhite: '#ffffff',
    ForegroundColour: '#f8f8f2', BackgroundColour: '#272822', CursorColour: '#ff8000'
  },
  'AfterGlow': {
    Black: '#000000', BoldBlack: '#808080', Red: '#aa4244', BoldRed: '#cc7b7d',
    Green: '#7e8d53', BoldGreen: '#a5b17c', Yellow: '#e4b46d', BoldYellow: '#ecc995',
    Blue: '#6e9aba', BoldBlue: '#96b6cd', Magenta: '#9e5085', BoldMagenta: '#c083ac',
    Cyan: '#80d5cf', BoldCyan: '#a9e2de', White: '#cccccc', BoldWhite: '#cccccc',
    ForegroundColour: '#ececec', BackgroundColour: '#242424', CursorColour: '#b4b4c0'
  },
  'Monochrome': {
    Black: '#000000', BoldBlack: '#808080', Red: '#ffffff', BoldRed: '#ffffff',
    Green: '#ffffff', BoldGreen: '#ffffff', Yellow: '#ffffff', BoldYellow: '#ffffff',
    Blue: '#ffffff', BoldBlue: '#ffffff', Magenta: '#ffffff', BoldMagenta: '#ffffff',
    Cyan: '#ffffff', BoldCyan: '#ffffff', White: '#ffffff', BoldWhite: '#ffffff',
    ForegroundColour: '#ffffff', BackgroundColour: '#000000', CursorColour: '#b4b4c0'
  },
  'Dracula': {
    Black: '#21222c', BoldBlack: '#6272a4', Red: '#ff5555', BoldRed: '#ff6e6e',
    Green: '#50fa7b', BoldGreen: '#69ff94', Yellow: '#f1fa8c', BoldYellow: '#ffffa5',
    Blue: '#bd93f9', BoldBlue: '#d6acff', Magenta: '#ff79c6', BoldMagenta: '#ff92df',
    Cyan: '#8be9fd', BoldCyan: '#a4ffff', White: '#f8f8f2', BoldWhite: '#ffffff',
    ForegroundColour: '#f8f8f2', BackgroundColour: '#282a36', CursorColour: '#ff79c6'
  },
  'Tokyo Night': {
    Black: '#15161e', BoldBlack: '#414868', Red: '#f7768e', BoldRed: '#f7768e',
    Green: '#9ece6a', BoldGreen: '#9ece6a', Yellow: '#e0af68', BoldYellow: '#e0af68',
    Blue: '#7aa2f7', BoldBlue: '#7aa2f7', Magenta: '#bb9af7', BoldMagenta: '#bb9af7',
    Cyan: '#7dcfff', BoldCyan: '#7dcfff', White: '#a9b1d6', BoldWhite: '#c0caf5',
    ForegroundColour: '#c0caf5', BackgroundColour: '#1a1b26', CursorColour: '#7aa2f7'
  },
  'One Dark Pro': {
    Black: '#282c34', BoldBlack: '#5c6370', Red: '#e06c75', BoldRed: '#e06c75',
    Green: '#98c379', BoldGreen: '#98c379', Yellow: '#e5c07b', BoldYellow: '#e5c07b',
    Blue: '#61afef', BoldBlue: '#61afef', Magenta: '#c678dd', BoldMagenta: '#c678dd',
    Cyan: '#56b6c2', BoldCyan: '#56b6c2', White: '#abb2bf', BoldWhite: '#ffffff',
    ForegroundColour: '#abb2bf', BackgroundColour: '#282c34', CursorColour: '#528bff'
  },
  'Nord': {
    Black: '#3b4252', BoldBlack: '#4c566a', Red: '#bf616a', BoldRed: '#bf616a',
    Green: '#a3be8c', BoldGreen: '#a3be8c', Yellow: '#ebcb8b', BoldYellow: '#ebcb8b',
    Blue: '#81a1c1', BoldBlue: '#81a1c1', Magenta: '#b48ead', BoldMagenta: '#b48ead',
    Cyan: '#88c0d0', BoldCyan: '#8fbcbb', White: '#e5e9f0', BoldWhite: '#eceff4',
    ForegroundColour: '#d8dee9', BackgroundColour: '#2e3440', CursorColour: '#88c0d0'
  },
  'Catppuccin Mocha': {
    Black: '#45475a', BoldBlack: '#585b70', Red: '#f38ba8', BoldRed: '#f38ba8',
    Green: '#a6e3a1', BoldGreen: '#a6e3a1', Yellow: '#f9e2af', BoldYellow: '#f9e2af',
    Blue: '#89b4fa', BoldBlue: '#89b4fa', Magenta: '#f5c2e7', BoldMagenta: '#f5c2e7',
    Cyan: '#94e2d5', BoldCyan: '#94e2d5', White: '#bac2de', BoldWhite: '#a6adc8',
    ForegroundColour: '#cdd6f4', BackgroundColour: '#1e1e2e', CursorColour: '#f5e0dc'
  }
};

const MODERN_SCHEME_NAMES = ['Dracula', 'Tokyo Night', 'One Dark Pro', 'Nord', 'Catppuccin Mocha'];

const DEFAULT_TERMINAL_COLORS = { ...BUILTIN_COLOR_SCHEMES['Dark background / Light text'] };

function normalizeHexColor(c, fallback = '#000000') {
  const s = String(c || '').trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(s) ? s : fallback;
}

function normalizePaletteObj(raw) {
  const out = { ...DEFAULT_TERMINAL_COLORS };
  if (raw && typeof raw === 'object') {
    for (const k of MXTCOLOR_KEYS) {
      if (raw[k]) out[k] = normalizeHexColor(raw[k], out[k]);
    }
  }
  return out;
}

function palettesEqual(a, b) {
  if (!a || !b) return false;
  for (const k of MXTCOLOR_KEYS) {
    if (normalizeHexColor(a[k]) !== normalizeHexColor(b[k])) return false;
  }
  return true;
}

function getGlobalPalette() {
  return normalizePaletteObj(state.settings?.terminalColors || DEFAULT_TERMINAL_COLORS);
}

const {
  initSettingsEvents,
  populateSessionSchemeSelect,
  openTermColorsModal,
  closeTermColorsModal,
  handleHostKeyKeydown,
  openSettingsModal,
  closeSettingsModal,
  hideMobaHintPopup
} = window.NovaXSettingsUi.create({
  state,
  els,
  getTab,
  escapeHtmlSafe,
  showConfirmModal,
  showToast,
  askInputModal,
  MXTCOLOR_KEYS,
  BUILTIN_COLOR_SCHEMES,
  MODERN_SCHEME_NAMES,
  DEFAULT_TERMINAL_COLORS,
  normalizeHexColor,
  normalizePaletteObj,
  palettesEqual,
  getGlobalPalette,
  applyGlobalUiSettings: () => applyGlobalUiSettings(),
  populateSettingsHighlightSelect: (...args) => populateSettingsHighlightSelect(...args),
  updateHighlightQuickPill: () => updateHighlightQuickPill(),
  updateMasterStatusText: () => updateMasterStatusText(),
  openCredentialsModal: (...args) => openCredentialsModal(...args)
});

function resolvePaletteForSession(session) {
  if (session?.customColors && typeof session.customColors === 'object') {
    return normalizePaletteObj(session.customColors);
  }
  const scheme = session?.colorScheme || '';
  if (!scheme || scheme === 'dark' || scheme === 'Current global color theme') {
    return getGlobalPalette();
  }
  if (BUILTIN_COLOR_SCHEMES[scheme]) {
    return normalizePaletteObj(BUILTIN_COLOR_SCHEMES[scheme]);
  }
  if (state.settings?.customColorThemes?.[scheme]) {
    return normalizePaletteObj(state.settings.customColorThemes[scheme]);
  }
  if (scheme === 'matrix') {
    return normalizePaletteObj({
      ...BUILTIN_COLOR_SCHEMES.Bright,
      ForegroundColour: '#4ade80',
      BackgroundColour: '#07130a',
      CursorColour: '#22c55e'
    });
  }
  if (scheme === 'ocean') {
    return normalizePaletteObj({
      ...BUILTIN_COLOR_SCHEMES.Bright,
      ForegroundColour: '#e2e8f0',
      BackgroundColour: '#0b1526',
      CursorColour: '#38bdf8'
    });
  }
  return getGlobalPalette();
}

function paletteToXtermTheme(pal) {
  const bg = normalizeHexColor(pal.BackgroundColour, '#010000');
  const r = parseInt(bg.slice(1, 3), 16);
  const g = parseInt(bg.slice(3, 5), 16);
  const b = parseInt(bg.slice(5, 7), 16);
  const isLight = (r * 299 + g * 587 + b * 114) / 1000 > 140;
  return {
    background: bg,
    foreground: normalizeHexColor(pal.ForegroundColour, '#edecec'),
    cursor: normalizeHexColor(pal.CursorColour, '#b6b4c0'),
    cursorAccent: bg,
    selectionBackground: isLight ? 'rgba(37, 99, 235, 0.25)' : 'rgba(148, 163, 184, 0.32)',
    black: pal.Black,
    brightBlack: pal.BoldBlack,
    red: pal.Red,
    brightRed: pal.BoldRed,
    green: pal.Green,
    brightGreen: pal.BoldGreen,
    yellow: pal.Yellow,
    brightYellow: pal.BoldYellow,
    blue: pal.Blue,
    brightBlue: pal.BoldBlue,
    magenta: pal.Magenta,
    brightMagenta: pal.BoldMagenta,
    cyan: pal.Cyan,
    brightCyan: pal.BoldCyan,
    white: pal.White,
    brightWhite: pal.BoldWhite
  };
}

function resolveCursorConfig(cursorType, explicitBlink) {
  const t = String(cursorType || 'block').toLowerCase();
  const isUnderline = t.includes('underline');
  const isBar = t.includes('line') && !isUnderline;
  const cursorStyle = isUnderline ? 'underline' : isBar ? 'bar' : 'block';
  const cursorBlink = t.startsWith('blinking_')
    ? true
    : (explicitBlink !== undefined ? Boolean(explicitBlink) : false);
  return { cursorStyle, cursorBlink };
}

function applyTerminalVisualOptions(tab) {
  if (!tab || !tab.term) return;
  const sess = tab.sessionConfig || {};
  const g = state.settings || {};
  const pal = resolvePaletteForSession(sess);
  const theme = paletteToXtermTheme(pal);
  const effectiveCursorType = sess.cursorType || g.cursorType || 'block';
  const explicitBlink = sess.cursorType ? undefined : sess.cursorBlink;
  const cur = resolveCursorConfig(effectiveCursorType, explicitBlink);
  const boldAsBright = sess.boldAsBright !== undefined
    ? Boolean(sess.boldAsBright)
    : (g.boldAsBright !== false);

  tab.term.options.theme = theme;
  tab.term.options.cursorStyle = cur.cursorStyle;
  tab.term.options.cursorBlink = cur.cursorBlink;
  tab.term.options.drawBoldTextInBrightColors = boldAsBright;
  if (tab.hostEl) {
    tab.hostEl.style.backgroundColor = theme.background;
    if (tab.hostEl.parentElement?.classList.contains('pane-body')) {
      tab.hostEl.parentElement.style.backgroundColor = theme.background;
      if (tab.hostEl.parentElement.parentElement?.classList.contains('terminal-pane')) {
        tab.hostEl.parentElement.parentElement.style.backgroundColor = theme.background;
      }
    }
  }
}

function getTerminalTheme(schemeOrSession) {
  if (schemeOrSession && typeof schemeOrSession === 'object') {
    return paletteToXtermTheme(resolvePaletteForSession(schemeOrSession));
  }
  return paletteToXtermTheme(resolvePaletteForSession({ colorScheme: schemeOrSession }));
}

function createTerminalTab(session, skipActivate = false) {
  if (isVaultLocked() && session?.hasLockedSecret) {
    openMasterPassModal('unlock', () => {
      const fresh = session.id ? (state.sessions.find((s) => s.id === session.id) || session) : session;
      createTerminalTab(fresh, skipActivate);
    });
    return;
  }
  const tabId = `tab-${++state.tabCounter}`;
  const hostEl = document.createElement('div');
  hostEl.className = 'terminal-host hidden';

  const g = state.settings || {};
  const fontName = session.fontFamily || g.fontFamily || 'Consolas';
  const fontSize = Number(session.fontSize || g.fontSize || 14);
  const scrollback = Number(session.scrollback || g.scrollback || 5000);
  const effectiveCursorType = session.cursorType || g.cursorType || 'block';
  const explicitBlink = session.cursorType ? undefined : session.cursorBlink;
  const cur = resolveCursorConfig(effectiveCursorType, explicitBlink);
  const boldAsBright = session.boldAsBright !== undefined
    ? Boolean(session.boldAsBright)
    : (g.boldAsBright !== false);
  const initialTheme = getTerminalTheme(session);
  hostEl.style.backgroundColor = initialTheme.background;

  const term = new Terminal({
    allowProposedApi: true,
    cursorBlink: cur.cursorBlink,
    cursorStyle: cur.cursorStyle,
    drawBoldTextInBrightColors: boldAsBright,
    fontFamily: `${fontName}, "Cascadia Mono", monospace`,
    fontSize,
    scrollback,
    theme: initialTheme
  });
  const fitAddon = new FitAddon();
  const searchAddon = new SearchAddon();
  const webLinksAddon = new WebLinksAddon((_event, uri) => {
    window.mobaApi.app.openExternal(uri);
  });
  term.loadAddon(fitAddon);
  term.loadAddon(searchAddon);
  term.loadAddon(webLinksAddon);
  if (Unicode11AddonCtor) {
    try {
      const unicode11Addon = new Unicode11AddonCtor();
      term.loadAddon(unicode11Addon);
      term.unicode.activeVersion = '11';
    } catch {}
  }
  term.open(hostEl);

  // Let app-level tab & UI shortcuts bypass xterm.js
  term.attachCustomKeyEventHandler((e) => {
    if (e.ctrlKey && !e.altKey) {
      const k = e.key.toLowerCase();
      if (
        e.key === 'Tab'
        || (e.shiftKey && e.key === 'Insert')
        || (!e.shiftKey && (k === 'w' || k === 't' || k === 'f' || k === 'b' || e.key === '/' || e.code === 'Slash'))
        || e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_' || e.key === '0'
        || e.code === 'NumpadAdd' || e.code === 'NumpadSubtract' || e.code === 'Numpad0'
      ) {
        return false;
      }
    }
    return true;
  });

  // Copy on Select (terminal selection copy)
  term.onSelectionChange(() => {
    const sel = term.getSelection();
    if (sel) {
      navigator.clipboard.writeText(sel).catch(() => {});
    }
  });

  const isSshLike = session.type && session.type !== 'local' && session.type !== 'serial' && session.type !== 'file';
  const normalizedType = isSshLike ? 'ssh' : 'local';

  let resolvedSession = { ...session };
  if (isSshLike && resolvedSession.credentialId) {
    const cred = (state.credentials || []).find((c) => c.id === resolvedSession.credentialId);
    if (cred) {
      if (!resolvedSession.username && cred.username) resolvedSession.username = cred.username;
      if (cred.password) resolvedSession.password = cred.password;
    }
  }
  if (isSshLike && !resolvedSession.password && !resolvedSession.credentialId && resolvedSession.host) {
    const proto = resolvedSession.type || 'ssh';
    const user = resolvedSession.username || 'root';
    const match = (state.credentials || []).find((c) =>
      c.kind === 'password'
      && (c.protocol || 'ssh') === proto
      && c.username === user
      && c.servername === resolvedSession.host
      && c.password
    );
    if (match) resolvedSession.password = match.password;
  }

  const tab = {
    id: tabId,
    type: normalizedType,
    protocol: resolvedSession.type || 'ssh',
    browserType: resolvedSession.browserType || (state.settings?.sshEnableBrowser ? 'sftp' : 'none'),
    followFolder: resolvedSession.followFolder !== undefined ? Boolean(resolvedSession.followFolder) : (state.settings?.followFolder !== false),
    highlightSetId: resolvedSession.highlightSetId || '',
    hlState: window.NovaXHighlight?.createStreamState ? window.NovaXHighlight.createStreamState() : null,
    sessionConfig: resolvedSession,
    title: session.name || (normalizedType === 'ssh' ? (resolvedSession.username ? `${resolvedSession.username}@${resolvedSession.host}` : resolvedSession.host || 'SSH') : session.shell || 'PowerShell'),
    status: 'connecting',
    statusLabel: 'Connecting...',
    sftpPath: session.cwd || '.',
    term,
    fitAddon,
    searchAddon,
    webglAddon: null,
    webglFailed: false,
    needsUnlockForReconnect: false,
    hostEl,
    baseFontSize: fontSize,
    pendingPrompt: null
  };

  // Per-tab terminal zoom via Ctrl + Mouse Wheel
  hostEl.addEventListener('wheel', (e) => {
    if (!e.ctrlKey || e.altKey) return;
    if (tab.isSftpOnly) return;
    e.preventDefault();
    e.stopPropagation();
    const delta = e.deltaY < 0 ? 1 : (e.deltaY > 0 ? -1 : 0);
    if (delta) adjustTabFontSize(tab, delta);
  }, { passive: false });

  const launchConnection = () => {
    const cols = term.cols || 100;
    const rows = term.rows || 30;
    if (tab.protocol === 'telnet') {
      window.mobaApi.term.openTelnet({ tabId, config: resolvedSession, cols, rows });
    } else if (tab.protocol === 'sftp') {
      term.write(`\x1b[36mConnecting via SFTP to ${resolvedSession.username || 'root'}@${resolvedSession.host}:${resolvedSession.port || 22}...\x1b[0m\r\n`);
      window.mobaApi.term.openSsh({ tabId, config: resolvedSession, cols, rows }).then((res) => {
        if (res?.ok) {
          tab.sftpPath = resolvedSession.cwd || '.';
          showFullSftpPane(tab);
          tab.refreshFullSftp?.(tab.sftpPath);
        }
      });
    } else if (normalizedType === 'ssh') {
      const browserAllowed = tab.browserType !== 'none';
      if (!skipActivate && browserAllowed && state.settings?.sshAutoSwitchBrowser !== false) {
        switchSidebarPanel('sftp');
      }
      window.mobaApi.term.openSsh({ tabId, config: resolvedSession, cols, rows }).then((res) => {
        if (res?.ok && browserAllowed) {
          tab.sftpPath = '.';
          refreshSftpPanel('.');
        }
      });
    } else {
      window.mobaApi.term.openLocal({
        tabId,
        shell: resolvedSession.shell || 'powershell.exe',
        cwd: resolvedSession.cwd,
        cols,
        rows,
        startupCmd: resolvedSession.startupCmd || ''
      }).then((res) => {
        if (res?.cwd) {
          tab.sftpPath = res.cwd;
          refreshSftpPanel(res.cwd);
        }
      });
    }
  };

  if (tab.protocol === 'sftp') {
    mountFullSftpPane(tab);
  }

  const startConnectOrPrompt = async () => {
    const needsUserPrompt = isSshLike && tab.protocol !== 'telnet' && !resolvedSession.credentialId && !resolvedSession.username;
    const needsPassPrompt = isSshLike && tab.protocol !== 'telnet' && !resolvedSession.credentialId && resolvedSession.username && !resolvedSession.password && !resolvedSession.privateKeyPath;

    if (needsUserPrompt || needsPassPrompt) {
      const hasGateway = (Array.isArray(resolvedSession.jumpHosts) && resolvedSession.jumpHosts.some((h) => h?.host))
        || (resolvedSession.proxy && resolvedSession.proxy.type && resolvedSession.proxy.type !== 'none' && resolvedSession.proxy.host);

      if (!hasGateway && resolvedSession.host && window.mobaApi.term.probeSsh) {
        tab.status = 'connecting';
        tab.statusLabel = `Connecting to ${resolvedSession.host}:${resolvedSession.port || 22}...`;
        updateStatusBar();
        const probe = await window.mobaApi.term.probeSsh({
          host: resolvedSession.host,
          port: resolvedSession.port || 22,
          timeoutMs: 6000
        });
        if (!getTab(tabId)) return; // Tab was closed while probing
        if (!probe?.ok) {
          const msg = probe?.error || 'Connection failed';
          tab.status = 'error';
          tab.statusLabel = msg;
          term.write(`\r\n\x1b[31mSSH connection error: ${msg}\x1b[0m\r\n\x1b[33mPress R to reconnect session\x1b[0m\r\n`);
          updateStatusBar();
          renderSessions();
          return;
        }
      }

      if (needsUserPrompt) {
        tab.pendingPrompt = { stage: 'username', buffer: '' };
        tab.statusLabel = 'Waiting for username...';
        updateStatusBar();
        term.write('login as: ');
        return;
      }
      if (needsPassPrompt) {
        tab.pendingPrompt = { stage: 'password', buffer: '' };
        tab.statusLabel = 'Waiting for password...';
        updateStatusBar();
        term.write(`${resolvedSession.username}@${resolvedSession.host}'s password: `);
        return;
      }
    }
    launchConnection();
  };

  tab.reconnect = () => {
    const savedMatch = tab.sessionConfig?.id
      ? state.sessions.find((s) => s.id === tab.sessionConfig.id)
      : null;
    if (isVaultLocked() && (tab.needsUnlockForReconnect || savedMatch?.hasLockedSecret)) {
      openMasterPassModal('unlock', () => {
        const fresh = tab.sessionConfig?.id
          ? state.sessions.find((s) => s.id === tab.sessionConfig.id)
          : null;
        if (fresh) {
          Object.assign(resolvedSession, fresh);
          Object.assign(tab.sessionConfig, fresh);
        }
        if (isSshLike && !resolvedSession.password && !resolvedSession.credentialId && resolvedSession.host) {
          const proto = resolvedSession.type || 'ssh';
          const user = resolvedSession.username || 'root';
          const match = (state.credentials || []).find((c) =>
            c.kind === 'password'
            && (c.protocol || 'ssh') === proto
            && c.username === user
            && c.servername === resolvedSession.host
            && c.password
          );
          if (match) {
            resolvedSession.password = match.password;
            tab.sessionConfig.password = match.password;
          }
        }
        tab.needsUnlockForReconnect = false;
        tab.reconnect();
      });
      return;
    }
    const hadAuthError = tab.status === 'error' && /auth/i.test(tab.statusLabel || '');
    if (hadAuthError && !session.password && !resolvedSession.credentialId) {
      resolvedSession.password = '';
      tab.sessionConfig.password = '';
    }
    if (tab.protocol === 'sftp') {
      hideFullSftpPane(tab);
    }
    tab.pendingPrompt = null;
    tab.status = 'connecting';
    tab.statusLabel = 'Reconnecting...';
    term.write('\r\n\x1b[36m[Reconnecting session...]\x1b[0m\r\n');
    updateStatusBar();
    renderSessions();
    startConnectOrPrompt();
  };

  tab.submitVaultCredentials = (username, password) => {
    if (!tab.pendingPrompt) return false;
    const stage = tab.pendingPrompt.stage;
    if (stage === 'username') {
      const userVal = String(username || '').trim();
      if (userVal) {
        resolvedSession.username = userVal;
        tab.sessionConfig.username = userVal;
        term.write(`${userVal}\r\n`);
        if (!session.name) {
          tab.title = `${userVal}@${resolvedSession.host}`;
          renderTabs();
        }
      }
      if (password) {
        resolvedSession.password = password;
        tab.sessionConfig.password = password;
      }
      if (!resolvedSession.username) {
        return false;
      }
      if (!resolvedSession.password && !resolvedSession.privateKeyPath) {
        tab.pendingPrompt = { stage: 'password', buffer: '' };
        term.write(`${resolvedSession.username}@${resolvedSession.host}'s password: `);
        return true;
      }
      tab.pendingPrompt = null;
      launchConnection();
      return true;
    }
    if (stage === 'password') {
      if (!password) return false;
      resolvedSession.password = password;
      tab.sessionConfig.password = password;
      term.write('\r\n');
      tab.pendingPrompt = null;
      launchConnection();
      return true;
    }
    return false;
  };

  const formatOscTabTitle = (rawTitle, tabType) => {
    const clean = String(rawTitle || '').trim();
    if (!clean) return '';
    if (tabType === 'local') {
      const normalized = clean.replace(/^"+|"+$/g, '');
      if (/(?:^|[\\/])powershell\.exe$/i.test(normalized)) return 'PowerShell';
      if (/(?:^|[\\/])pwsh\.exe$/i.test(normalized)) return 'PowerShell 7';
      if (/(?:^|[\\/])cmd\.exe$/i.test(normalized)) return 'Command Prompt';
      if (/(?:^|[\\/])bash\.exe$/i.test(normalized) || /^MINGW(?:32|64):/i.test(normalized)) return 'Git Bash';
      if (/(?:^|[\\/])wsl\.exe$/i.test(normalized)) return 'WSL';
    }
    return clean;
  };

  // Honor Lock terminal title setting on OSC title changes
  term.onTitleChange((oscTitle) => {
    const clean = formatOscTabTitle(oscTitle, tab.type);
    if (!clean || tab.sessionConfig?.lockTitle) return;
    tab.title = clean;
    renderTabs();
    els.panes.forEach((pane, idx) => {
      if (pane?.body && pane.body.contains(tab.hostEl) && pane.title) {
        pane.title.textContent = `${idx + 1}. ${tab.title}`;
      }
    });
  });

  term.onData((data) => {
    recordUserActivity();
    if ((tab.status === 'idle' || tab.status === 'error') && !tab.pendingPrompt) {
      if (data === 'r' || data === 'R') {
        tab.reconnect();
      }
      return;
    }
    if (tab.pendingPrompt) {
      for (const ch of data) {
        if (ch === '\r' || ch === '\n') {
          term.write('\r\n');
          const val = tab.pendingPrompt.buffer;
          if (tab.pendingPrompt.stage === 'username') {
            const enteredUser = val.trim();
            if (!enteredUser) {
              tab.pendingPrompt.buffer = '';
              term.write('login as: ');
              return;
            }
            resolvedSession.username = enteredUser;
            tab.sessionConfig.username = enteredUser;
            if (!session.name) {
              tab.title = `${enteredUser}@${resolvedSession.host}`;
              renderTabs();
            }
            if (!resolvedSession.password) {
              const proto = resolvedSession.type || 'ssh';
              const match = (state.credentials || []).find((c) =>
                c.kind === 'password'
                && (c.protocol || 'ssh') === proto
                && c.username === enteredUser
                && c.servername === resolvedSession.host
                && c.password
              );
              if (match) resolvedSession.password = match.password;
            }
            if (!resolvedSession.password && !resolvedSession.privateKeyPath) {
              tab.pendingPrompt = { stage: 'password', buffer: '' };
              term.write(`${enteredUser}@${resolvedSession.host}'s password: `);
              return;
            }
            tab.pendingPrompt = null;
            launchConnection();
            return;
          }
          if (tab.pendingPrompt.stage === 'password') {
            resolvedSession.password = val;
            tab.sessionConfig.password = val;
            tab.pendingPrompt = null;
            launchConnection();
            return;
          }
        } else if (ch === '\x03') {
          term.write('^C\r\n\x1b[33mPress R to reconnect session\x1b[0m\r\n');
          tab.pendingPrompt = null;
          tab.status = 'idle';
          tab.statusLabel = 'Cancelled';
          updateStatusBar();
          return;
        } else if (ch === '\x7f' || ch === '\b') {
          if (tab.pendingPrompt.buffer.length > 0) {
            tab.pendingPrompt.buffer = tab.pendingPrompt.buffer.slice(0, -1);
            if (tab.pendingPrompt.stage === 'username') term.write('\b \b');
          }
        } else if (ch >= ' ') {
          tab.pendingPrompt.buffer += ch;
          if (tab.pendingPrompt.stage === 'username') term.write(ch);
        }
      }
      return;
    }

    const outData = (state.settings?.backspaceCtrlH && data === '\x7f') ? '\x08' : data;
    if (state.multiExec && !state.multiExecExcludedIds.has(tabId)) {
      for (const t of getMultiExecIncludedTabs()) {
        window.mobaApi.term.write(t.id, outData);
      }
    } else {
      window.mobaApi.term.write(tabId, outData);
    }
  });

  hostEl.addEventListener('contextmenu', async (e) => {
    if (state.settings?.pasteRightClick === false || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    await pasteToMultiExec(tabId);
  });

  state.tabs.push(tab);
  persistLastOpenSessions();
  if (!skipActivate) activateTab(tabId);

  startConnectOrPrompt();
  return tab;
}

function switchSidebarPanel(panelName) {
  if (panelName === 'sftp' && document.getElementById('vtab-sftp')?.classList.contains('hidden')) {
    panelName = 'sessions';
  }
  if (els.sidebar.classList.contains('collapsed')) {
    toggleSidebar(false);
  }
  document.querySelectorAll('.sidebar-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.panel === panelName);
  });
  document.querySelectorAll('.sidebar-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `panel-${panelName}`);
  });
  if (panelName === 'sftp') refreshSftpPanel();
  if (panelName === 'vault') renderSidebarVault();
}

function setSessionAuthMode(mode) {
  const isKey = mode === 'key';
  document.querySelectorAll('#auth-mode-pill .auth-mode-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.authMode === (isKey ? 'key' : 'password'));
  });
  document.getElementById('auth-pane-password')?.classList.toggle('hidden', isKey);
  document.getElementById('auth-pane-key')?.classList.toggle('hidden', !isKey);
}

function syncSftpModePills(val) {
  const normalized = val === 'none' ? 'none' : 'sftp';
  if (els.fieldBrowserType) els.fieldBrowserType.value = normalized;
  document.querySelectorAll('#sftp-mode-pills .sftp-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.browserVal === normalized);
  });
}

function selectWizardType(wizType) {
  const effectiveType = PROTOCOL_DEFAULTS[wizType] ? wizType : 'ssh';
  const info = PROTOCOL_DEFAULTS[effectiveType];
  els.fieldType.value = effectiveType;
  els.wizBasicLegend.textContent = info.legend;
  if (info.port > 0) els.fieldPort.value = info.port;

  document.querySelectorAll('.wiz-type-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.wizType === effectiveType);
  });

  const isLocalMode = info.mode === 'local';
  const isTelnet = effectiveType === 'telnet';
  const isSftp = effectiveType === 'sftp';
  els.groupSsh.classList.toggle('hidden', isLocalMode);
  els.groupLocal.classList.toggle('hidden', !isLocalMode);

  // Protocol-smart field visibility
  document.getElementById('auth-mode-pill')?.classList.toggle('hidden', isTelnet || isLocalMode);
  if (isTelnet) setSessionAuthMode('password');
  document.getElementById('row-browser-type')?.classList.toggle('hidden', isTelnet || isSftp || isLocalMode);
  document.getElementById('row-startup-cmd')?.classList.toggle('hidden', isSftp);
  document.getElementById('lbl-compression')?.classList.toggle('hidden', isTelnet || isLocalMode);
  document.getElementById('lbl-follow-folder')?.classList.toggle('hidden', isTelnet || isSftp || isLocalMode);
  document.getElementById('row-ssh-checks')?.classList.toggle('hidden', isTelnet || isLocalMode);
}

function selectWizardSubtab(subtabName) {
  document.querySelectorAll('#session-modal .wiz-subtab[data-subtab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.subtab === subtabName);
  });
  document.querySelectorAll('#session-modal .wiz-subpanel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `subpanel-${subtabName}`);
  });
}

function updateModalIconPreview() {
  const iconVal = els.fieldIcon.value;
  const type = els.fieldType.value || 'ssh';
  els.sessionIconPreview.innerHTML = renderSessionIconHtml(iconVal, type);
}

let iconPickerCallback = null;

let iconPickerFolderMode = false;

function renderIconPickerGrid(currentIcon) {
  els.builtinIconGrid.innerHTML = '';
  for (const ico of BUILTIN_ICONS) {
    if (!iconPickerFolderMode && FOLDER_PALETTES[ico.id] && ico.id !== 'folder') continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `icon-choice-btn ${currentIcon === ico.id ? 'selected' : ''}`;
    btn.title = iconPickerFolderMode && !FOLDER_PALETTES[ico.id] ? `Folder — ${ico.label}` : ico.label;
    btn.innerHTML = iconPickerFolderMode ? renderFolderIconHtml(ico.id, false, false) : ico.html;
    btn.addEventListener('click', () => {
      closeIconPickerModal();
      if (iconPickerCallback) iconPickerCallback(ico.id);
    });
    els.builtinIconGrid.appendChild(btn);
  }

  els.customIconGrid.innerHTML = '';
  for (const custom of state.customIcons) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `icon-choice-btn ${currentIcon === custom.dataUrl ? 'selected' : ''}`;
    btn.title = `${custom.name} (Right-click to remove)`;
    btn.innerHTML = iconPickerFolderMode
      ? renderFolderIconHtml(custom.dataUrl, false, false)
      : (isSafeImageDataUrl(custom.dataUrl)
        ? `<img src="${escapeHtmlSafe(custom.dataUrl.trim())}" alt="" />`
        : renderSessionIconHtml('', 'ssh'));
    btn.addEventListener('click', () => {
      closeIconPickerModal();
      if (iconPickerCallback) iconPickerCallback(custom.dataUrl);
    });
    btn.addEventListener('contextmenu', async (e) => {
      e.preventDefault();
      state.customIcons = await window.mobaApi.customIcons.delete(custom.id);
      renderIconPickerGrid(currentIcon);
    });
    els.customIconGrid.appendChild(btn);
  }

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'icon-add-custom-btn';
  addBtn.title = 'Add custom icon image (.png, .ico, .jpg, .svg)';
  addBtn.textContent = '+';
  addBtn.addEventListener('click', async () => {
    const res = await window.mobaApi.customIcons.addFromDialog();
    if (res?.ok && res.item) {
      state.customIcons = res.icons;
      closeIconPickerModal();
      if (iconPickerCallback) iconPickerCallback(res.item.dataUrl);
    }
  });
  els.customIconGrid.appendChild(addBtn);
}

function openIconPickerModal(currentIcon, onSelect, isFolderMode = false) {
  iconPickerCallback = onSelect;
  iconPickerFolderMode = Boolean(isFolderMode);
  renderIconPickerGrid(currentIcon);
  els.iconPickerModal.classList.remove('hidden');
}

function closeIconPickerModal() {
  els.iconPickerModal.classList.add('hidden');
}

function updateJumpHostBadge() {
  if (!els.jumphostCountBadge) return;
  const count = state.editingJumpHosts.filter((h) => h.host && h.host.trim()).length;
  els.jumphostCountBadge.textContent = count === 1
    ? `1 hop (${state.editingJumpHosts.find((h) => h.host)?.host})`
    : `${count} hops`;
}

function renderJumpHostRows() {
  els.jumphostList.innerHTML = '';
  if (state.editingJumpHosts.length === 0) {
    state.editingJumpHosts.push({ host: '', username: 'root', port: 22, privateKeyPath: '' });
  }
  state.editingJumpHosts.forEach((hop, idx) => {
    const row = document.createElement('div');
    row.className = 'jumphost-row';
    row.innerHTML = `
      <div class="form-row">
        <label>Gateway host</label>
        <input class="jh-host" type="text" placeholder="10.251.100.40" />
      </div>
      <div class="form-row">
        <label>Username</label>
        <input class="jh-user" type="text" placeholder="root" />
      </div>
      <div class="form-row small">
        <label>Port</label>
        <input class="jh-port" type="number" min="1" max="65535" />
      </div>
      <div class="form-row">
        <label>Use SSH key (optional)</label>
        <div class="inline-picker">
          <input class="jh-key" type="text" placeholder="id_ed25519" />
          <button type="button" class="mini-btn jh-browse">...</button>
        </div>
      </div>
      <button type="button" class="jh-del-btn" title="Remove jump host">-</button>
    `;
    const hostEl = row.querySelector('.jh-host');
    const userEl = row.querySelector('.jh-user');
    const portEl = row.querySelector('.jh-port');
    const keyEl = row.querySelector('.jh-key');

    hostEl.value = hop.host || '';
    userEl.value = hop.username || 'root';
    portEl.value = hop.port || 22;
    keyEl.value = hop.privateKeyPath || '';

    hostEl.addEventListener('input', () => { hop.host = hostEl.value.trim(); });
    userEl.addEventListener('input', () => { hop.username = userEl.value.trim(); });
    portEl.addEventListener('input', () => { hop.port = Number(portEl.value) || 22; });
    keyEl.addEventListener('input', () => { hop.privateKeyPath = keyEl.value.trim(); });

    row.querySelector('.jh-browse').addEventListener('click', async () => {
      const picked = await window.mobaApi.dialog.pickFile({ title: 'Select Jump Host Private Key' });
      if (picked) {
        hop.privateKeyPath = picked;
        keyEl.value = picked;
      }
    });
    row.querySelector('.jh-del-btn').addEventListener('click', () => {
      state.editingJumpHosts.splice(idx, 1);
      renderJumpHostRows();
    });
    els.jumphostList.appendChild(row);
  });
}

function openJumpHostsModal() {
  renderJumpHostRows();
  els.jumphostModal.classList.remove('hidden');
}

function closeJumpHostsModal() {
  state.editingJumpHosts = state.editingJumpHosts.filter((h) => h.host && h.host.trim());
  updateJumpHostBadge();
  els.jumphostModal.classList.add('hidden');
}

function resolveDefaultSshLogin() {
  const raw = (state.settings?.sshDefaultLogin || '').trim();
  if (raw === '<Same as Windows login>') {
    return state.settings?.osUsername || '';
  }
  return raw;
}

function applyGlobalUiSettings() {
  if (state.settings?.sshRemoteMonitoring !== false) {
    state.monitorDismissed = false;
  }
  const monBar = document.getElementById('remote-monitor-bar');
  if (monBar) monBar.classList.toggle('hidden', state.settings?.sshRemoteMonitoring === false || Boolean(state.monitorDismissed));
  state.followTerminalFolder = state.settings?.followFolder !== false;
  if (els.chkSftpFollow) els.chkSftpFollow.checked = state.followTerminalFolder;
  for (const tab of state.tabs) {
    applyTerminalVisualOptions(tab);
  }
  if (state.activeTabId && state.activeTabId !== HOME_TAB_ID) {
    activateTab(state.activeTabId);
  } else {
    disposeAllWebgl();
  }
  const active = getTab(state.activeTabId);
  const vtabSftp = document.getElementById('vtab-sftp');
  const showSftp = shouldShowSftpTab(active);
  if (vtabSftp) vtabSftp.classList.toggle('hidden', !showSftp);
  if (!showSftp && document.getElementById('panel-sftp')?.classList.contains('active')) {
    switchSidebarPanel('sessions');
  }
}

function renderPresetsList() {
  const container = document.getElementById('presets-list');
  if (!container) return;
  container.innerHTML = '';
  const protos = [
    { id: 'ssh', label: 'SSH session preset', ico: '&#128273;', color: '#facc15' },
    { id: 'telnet', label: 'Telnet session preset', ico: '&gt;_', color: '#38bdf8' },
    { id: 'sftp', label: 'SFTP session preset', ico: '&#128274;', color: '#4ade80' }
  ];
  for (const p of protos) {
    const hasCustom = Boolean(state.presets?.[p.id]);
    const row = document.createElement('div');
    row.className = 'preset-row';
    row.innerHTML = `
      <div class="preset-row-left">
        <span style="color:${p.color};width:18px;text-align:center">${p.ico}</span>
        <span>${p.label}</span>
        <span class="preset-badge ${hasCustom ? 'custom' : ''}">${hasCustom ? 'Custom' : 'Default'}</span>
      </div>
      <div style="display:flex;gap:6px">
        <button type="button" class="mini-btn btn-edit-preset">&#9998; Edit</button>
        <button type="button" class="mini-btn btn-reset-preset" ${hasCustom ? '' : 'disabled'}>Reset</button>
      </div>
    `;
    row.querySelector('.btn-edit-preset').addEventListener('click', () => {
      openSessionModal(null, p.id, true);
    });
    row.querySelector('.btn-reset-preset').addEventListener('click', async () => {
      state.presets = await window.mobaApi.presets.save(p.id, null);
      renderPresetsList();
    });
    container.appendChild(row);
  }
}

function openPresetsModal() {
  renderPresetsList();
  document.getElementById('presets-modal')?.classList.remove('hidden');
}

function closePresetsModal() {
  document.getElementById('presets-modal')?.classList.add('hidden');
}

function syncSaveBookmarkDrawer() {
  const card = document.getElementById('save-bookmark-card');
  const body = document.getElementById('save-bookmark-body');
  const sw = document.getElementById('save-bookmark-switch');
  const titleEl = document.getElementById('save-bookmark-title');
  const subEl = document.getElementById('save-bookmark-sub');
  const chev = document.getElementById('save-bookmark-chevron');
  const rowName = document.getElementById('bm-row-name');
  const rowComments = document.getElementById('bm-row-comments');

  if (state.editingPresetMode) {
    els.fieldSave.checked = true;
    els.fieldSave.disabled = true;
    sw?.classList.add('hidden');
    chev?.classList.add('hidden');
    rowName?.classList.add('hidden');
    rowComments?.classList.add('hidden');
    if (titleEl) titleEl.textContent = 'Default bookmark settings (Preset)';
    if (subEl) subEl.textContent = 'Default folder, icon, title lock & tab color for new sessions';
    card?.classList.add('saved', 'expanded');
    body?.classList.remove('hidden');
    return;
  }

  els.fieldSave.disabled = false;
  sw?.classList.remove('hidden');
  chev?.classList.remove('hidden');
  rowName?.classList.remove('hidden');
  rowComments?.classList.remove('hidden');
  if (titleEl) titleEl.textContent = 'Save session to User sessions tree';

  const isSaved = Boolean(els.fieldSave.checked);
  const expanded = Boolean(isSaved && state.bookmarkDrawerOpen);
  if (subEl) {
    if (isSaved && !expanded) {
      const bmName = (els.fieldName?.value || els.fieldHost?.value || '').trim();
      const bmFolder = (els.fieldFolder?.value || '').trim() || 'Root';
      subEl.textContent = bmName
        ? `${bmName} • ${bmFolder} (click to edit details)`
        : 'Click to edit bookmark name, folder, icon & tab color';
    } else {
      subEl.textContent = 'Set bookmark name, folder, icon, comments & tab color';
    }
  }
  card?.classList.toggle('saved', isSaved);
  card?.classList.toggle('expanded', expanded);
  body?.classList.toggle('hidden', !expanded);
}

function openSessionModal(existing = null, defaultType = 'ssh', isPresetMode = false) {
  if (isVaultLocked() && (existing?.hasLockedSecret || isPresetMode)) {
    openMasterPassModal('unlock', () => {
      const fresh = existing?.id ? (state.sessions.find((s) => s.id === existing.id) || existing) : existing;
      openSessionModal(fresh, defaultType, isPresetMode);
    });
    return;
  }
  state.editingPresetMode = Boolean(isPresetMode);
  els.modal.classList.remove('hidden');
  const type = existing?.type || defaultType;
  const preset = state.presets?.[type] || {};
  const isEditingSaved = Boolean(existing?.id) && !isPresetMode;
  const src = isPresetMode
    ? preset
    : isEditingSaved
      ? existing
      : { ...preset, ...(existing || {}) };

  const titleEl = document.getElementById('modal-title');
  if (titleEl) {
    titleEl.textContent = isPresetMode
      ? `Default preset — ${type.toUpperCase()} session settings`
      : 'Session settings';
  }
  els.fieldHost.disabled = isPresetMode;
  els.fieldHost.placeholder = isPresetMode ? '(Preset — set per session)' : '';

  const folderDatalist = document.getElementById('existing-folders-datalist');
  const folderPicker = document.getElementById('field-folder-picker');
  const uniqueFolders = [...new Set([...(state.folders || []), ...(state.sessions || []).map((s) => s.folder)].filter(Boolean))].sort();
  if (folderDatalist) {
    folderDatalist.innerHTML = '';
    for (const f of uniqueFolders) {
      const opt = document.createElement('option');
      opt.value = f;
      folderDatalist.appendChild(opt);
    }
  }
  if (folderPicker) {
    folderPicker.innerHTML = '<option value="">(Root — User sessions)</option>';
    for (const f of uniqueFolders) {
      const opt = document.createElement('option');
      opt.value = f;
      opt.textContent = f;
      folderPicker.appendChild(opt);
    }
    folderPicker.value = uniqueFolders.includes(src?.folder) ? src.folder : '';
  }

  // Always reset password visibility to masked when opening modal
  els.fieldPassword.type = 'password';
  document.getElementById('btn-toggle-session-pw')?.classList.remove('active');

  els.fieldId.value = isPresetMode ? '' : (existing?.id || '');
  els.fieldName.value = isPresetMode ? '' : (existing?.name || '');
  els.fieldFolder.value = src?.folder ?? '';
  els.fieldIcon.value = src?.icon || '';
  els.fieldHost.value = isPresetMode ? '' : (existing?.host || '');
  renderCredentialDropdown(src?.credentialId || '');
  const defLogin = type === 'ssh' ? resolveDefaultSshLogin() : '';
  els.fieldUsername.value = src?.username !== undefined ? src.username : defLogin;
  const linkedCred = src?.credentialId ? state.credentials.find((c) => c.id === src.credentialId) : null;
  if (linkedCred) {
    els.fieldPassword.value = '';
    els.fieldPassword.disabled = true;
    els.fieldPassword.placeholder = `Using Vault credential: ${linkedCred.name}`;
  } else {
    els.fieldPassword.disabled = false;
    els.fieldPassword.placeholder = 'Optional (saved in Vault)';
    els.fieldPassword.value = src?.password || '';
  }
  els.fieldKeypath.value = src?.privateKeyPath || '';
  setSessionAuthMode((src?.privateKeyPath && !src?.password) ? 'key' : 'password');
  if (els.fieldBrowserType) {
    const defBrowser = state.settings?.sshEnableBrowser ? 'sftp' : 'none';
    syncSftpModePills(src?.browserType || defBrowser);
  }
  document.getElementById('session-more-drawer')?.classList.add('hidden');
  document.getElementById('btn-session-more-opts')?.classList.remove('open');
  els.fieldStartupCmd.value = src?.startupCmd || '';
  state.editingJumpHosts = Array.isArray(src?.jumpHosts)
    ? src.jumpHosts.map((h) => ({ ...h }))
    : [];
  updateJumpHostBadge();
  if (els.fieldProxyType) els.fieldProxyType.value = src?.proxy?.type || 'none';
  if (els.fieldProxyHost) els.fieldProxyHost.value = src?.proxy?.host || '';
  if (els.fieldProxyLogin) els.fieldProxyLogin.value = src?.proxy?.login || '';
  if (els.fieldProxyPort) els.fieldProxyPort.value = src?.proxy?.port || 22;
  if (els.fieldProxyPass) els.fieldProxyPass.value = src?.proxy?.password || '';
  els.fieldShell.value = src?.shell || state.settings?.defaultShell || 'powershell.exe';
  els.fieldCwd.value = src?.cwd || '';
  if (els.fieldFont) els.fieldFont.value = src?.fontFamily || state.settings?.fontFamily || 'Consolas';
  if (els.fieldFontsize) els.fieldFontsize.value = src?.fontSize || state.settings?.fontSize || 14;
  populateSessionSchemeSelect(src?.colorScheme || 'Current global color theme');
  populateSessionHighlightSelect(src?.highlightSetId || '');
  state.editingSessionCustomColors = src?.customColors ? normalizePaletteObj(src.customColors) : null;
  state.editingSessionCursorType = src?.cursorType || '';
  state.editingSessionBoldAsBright = src?.boldAsBright;
  if (els.fieldScrollback) els.fieldScrollback.value = src?.scrollback || state.settings?.scrollback || 5000;
  if (els.fieldCursorBlink) {
    els.fieldCursorBlink.checked = src?.cursorBlink !== undefined ? Boolean(src.cursorBlink) : Boolean(state.settings?.cursorBlink);
  }
  if (els.fieldComments) els.fieldComments.value = isPresetMode ? '' : (existing?.comments || '');
  if (els.fieldLockTitle) els.fieldLockTitle.checked = Boolean(src?.lockTitle);
  if (els.fieldUseTabColor) els.fieldUseTabColor.checked = Boolean(src?.useTabColor);
  if (els.fieldTabColor) els.fieldTabColor.value = src?.tabColor || '#2563eb';
  if (els.chkSpecifyUser) els.chkSpecifyUser.checked = src?.specifyUser !== undefined ? Boolean(src.specifyUser) : true;
  if (els.chkCompression) els.chkCompression.checked = src?.compression !== undefined ? Boolean(src.compression) : Boolean(state.settings?.sshCompression);
  if (els.chkFollowFolder) els.chkFollowFolder.checked = src?.followFolder !== undefined ? Boolean(src.followFolder) : (state.settings?.followFolder !== false);
  if (els.chkSshKeepalive) els.chkSshKeepalive.checked = src?.sshKeepalive !== undefined ? Boolean(src.sshKeepalive) : (state.settings?.sshKeepalive !== false);

  const shouldCheckSave = isPresetMode || isEditingSaved || Boolean(existing?.folder) || Boolean(existing?._keepSaveChecked);
  els.fieldSave.checked = shouldCheckSave;
  state.bookmarkDrawerOpen = isPresetMode || (!isEditingSaved && shouldCheckSave);
  syncSaveBookmarkDrawer();

  selectWizardType(type);
  if (src?.port) els.fieldPort.value = src.port;
  updateModalIconPreview();
  selectWizardSubtab('advanced');
}

function closeSessionModal() {
  state.editingPresetMode = false;
  els.modal.classList.add('hidden');
}

const DISTRO_SVGS = {
  ubuntu: '<svg viewBox="0 0 16 16" width="12" height="12"><circle cx="8" cy="8" r="6.5" fill="#ea580c"/><circle cx="8" cy="8" r="2.8" fill="none" stroke="#fff" stroke-width="1.4"/><circle cx="8" cy="3.2" r="1.1" fill="#fff"/><circle cx="3.9" cy="10.4" r="1.1" fill="#fff"/><circle cx="12.1" cy="10.4" r="1.1" fill="#fff"/></svg>',
  debian: '<svg viewBox="0 0 16 16" width="12" height="12"><circle cx="8" cy="8" r="6.5" fill="#be123c"/><path d="M8 4.2a3.6 3.6 0 1 1-2.8 5.8" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>',
  redhat: '<svg viewBox="0 0 16 16" width="12" height="12"><ellipse cx="8" cy="10.5" rx="6.2" ry="2.4" fill="#dc2626"/><path d="M4.5 9.8c.8-3.6 6.2-3.6 7 0" fill="#ef4444"/></svg>',
  suse: '<svg viewBox="0 0 16 16" width="12" height="12"><circle cx="8" cy="8" r="6.5" fill="#16a34a"/><path d="M4.5 9.5c1.5-3 5-3 7-.5" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>',
  raspberry: '<svg viewBox="0 0 16 16" width="12" height="12"><circle cx="8" cy="9.2" r="4.6" fill="#e11d48"/><path d="M6 4.2c1-1.5 3-1.5 4 0" stroke="#22c55e" stroke-width="1.6" fill="none"/></svg>',
  alpine: '<svg viewBox="0 0 16 16" width="12" height="12"><polygon points="8,2.5 14,12.5 2,12.5" fill="#0284c7"/><polygon points="8,5.5 11.2,11 4.8,11" fill="#e0f2fe"/></svg>',
  windows: '<svg viewBox="0 0 16 16" width="12" height="12"><rect x="2" y="2" width="5.4" height="5.4" fill="#38bdf8"/><rect x="8.6" y="2" width="5.4" height="5.4" fill="#38bdf8"/><rect x="2" y="8.6" width="5.4" height="5.4" fill="#38bdf8"/><rect x="8.6" y="8.6" width="5.4" height="5.4" fill="#38bdf8"/></svg>',
  linux: '<svg viewBox="0 0 16 16" width="12" height="12"><ellipse cx="8" cy="8.5" rx="4.8" ry="5.6" fill="#18181b" stroke="#e4e4e7" stroke-width="1"/><ellipse cx="8" cy="9.4" rx="2.7" ry="3.6" fill="#fafafa"/><polygon points="6.7,6 9.3,6 8,7.8" fill="#f59e0b"/></svg>'
};

const HDD_PLATTER_SVG = `<svg class="mon-ico" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
  <rect x="2" y="1.5" width="12" height="13" rx="1.6" fill="#94a3b8" stroke="#cbd5e1" stroke-width="0.8"/>
  <circle cx="8" cy="7" r="3.8" fill="#334155"/>
  <circle cx="8" cy="7" r="1.2" fill="#cbd5e1"/>
  <rect x="4" y="12" width="8" height="1.2" rx="0.5" fill="#1e293b"/>
</svg>`;

function getActiveCpuHistory() {
  const active = getTab(state.activeTabId);
  if (active) {
    if (!Array.isArray(active.cpuHistory)) {
      active.cpuHistory = new Array(22).fill(0);
    }
    return active.cpuHistory;
  }
  if (!Array.isArray(state.localCpuHistory)) {
    state.localCpuHistory = new Array(22).fill(0);
  }
  return state.localCpuHistory;
}

function drawCpuSparkline() {
  const canvas = els.monCpuSpark;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  const hist = getActiveCpuHistory();
  if (!hist.length) return;

  // Fill subtle area under green curve (CPU sparkline)
  ctx.beginPath();
  hist.forEach((val, idx) => {
    const x = (idx / Math.max(1, hist.length - 1)) * (w - 1);
    const y = h - 1.5 - (Math.min(100, Math.max(0, val)) / 100) * (h - 4);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.lineTo(w - 1, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fillStyle = 'rgba(34, 197, 94, 0.22)';
  ctx.fill();

  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  hist.forEach((val, idx) => {
    const x = (idx / Math.max(1, hist.length - 1)) * (w - 1);
    const y = h - 1.5 - (Math.min(100, Math.max(0, val)) / 100) * (h - 4);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

let latestMonitorSnapshot = null;

async function pollRemoteMonitor() {
  if (state.settings?.sshRemoteMonitoring === false || state.monitorDismissed) return;
  const reqTabId = state.activeTabId;
  try {
    const stats = await window.mobaApi.monitor.poll(reqTabId);
    if (!stats || reqTabId !== state.activeTabId) return;
    latestMonitorSnapshot = stats;

    if (els.monDistroIco) {
      const svg = DISTRO_SVGS[stats.distro] || DISTRO_SVGS.linux;
      els.monDistroIco.innerHTML = `<span class="mon-distro-box">${svg}</span>`;
    }
    if (els.monSource) els.monSource.textContent = stats.hostname || 'Host';
    if (els.monCellHost) els.monCellHost.dataset.novaxHint = stats.hostTooltip || '';

    const cpuPct = Math.min(100, Math.max(0, Number(stats.cpuPct) || 0));
    if (els.monCpuVal) els.monCpuVal.textContent = `${cpuPct}%`;
    if (els.monCellCpu) els.monCellCpu.dataset.novaxHint = stats.cpuTooltip || '';

    const hist = getActiveCpuHistory();
    hist.push(cpuPct);
    while (hist.length > 22) hist.shift();
    drawCpuSparkline();

    if (els.monRamBar) els.monRamBar.style.width = `${stats.ramPct || 0}%`;
    if (els.monRamDetail) els.monRamDetail.textContent = stats.ramLabel || '-- GB / -- GB';
    if (els.monCellRam) els.monCellRam.dataset.novaxHint = stats.ramTooltip || '';

    if (els.monNetUpVal) els.monNetUpVal.textContent = stats.netUpLabel || '0.00 Mb/s';
    if (els.monCellNetUp) els.monCellNetUp.dataset.novaxHint = stats.netTooltip || '';
    if (els.monNetDownVal) els.monNetDownVal.textContent = stats.netDownLabel || '0.00 Mb/s';
    if (els.monCellNetDown) els.monCellNetDown.dataset.novaxHint = stats.netTooltip || '';

    if (els.monUptimeVal) els.monUptimeVal.textContent = stats.uptimeLabel || '--';
    if (els.monCellUptime) els.monCellUptime.dataset.novaxHint = stats.uptimeTooltip || '';

    if (els.monUsersVal) els.monUsersVal.textContent = stats.usersLabel || '--';
    if (els.monCellUsers) els.monCellUsers.dataset.novaxHint = stats.usersTooltip || '';

    const showProcs = Boolean(state.monShowProcs && stats.procLabel);
    const showFd = Boolean(state.monShowFd && stats.fdLabel);
    if (els.monCellProcs) {
      els.monCellProcs.classList.toggle('hidden', !showProcs);
      els.monCellProcs.dataset.novaxHint = stats.procTooltip || '';
      if (els.monProcsVal) els.monProcsVal.textContent = stats.procLabel || '';
    }
    if (els.monCellFd) {
      els.monCellFd.classList.toggle('hidden', !showFd);
      els.monCellFd.dataset.novaxHint = stats.fdTooltip || '';
      if (els.monFdVal) els.monFdVal.textContent = stats.fdLabel || '';
    }

    if (els.monDisksContainer) {
      els.monDisksContainer.innerHTML = '';
      const disks = Array.isArray(stats.disks) ? stats.disks : [];
      disks.forEach((d, idx) => {
        const cell = document.createElement('div');
        cell.className = 'mon-cell mon-cell-bar';
        cell.dataset.novaxHint = stats.disksTooltip || '';
        const fillCls = d.pct >= 90 ? 'disk-crit' : d.pct >= 75 ? 'disk-warn' : 'disk-ok';
        const labelSpan = document.createElement('span');
        labelSpan.className = 'mon-text';
        labelSpan.textContent = `${d.mount}: ${d.pct}%`;
        cell.innerHTML = `<div class="mon-bg-fill ${fillCls}" style="width:${d.pct}%"></div>${idx === 0 ? HDD_PLATTER_SVG : ''}`;
        cell.appendChild(labelSpan);
        els.monDisksContainer.appendChild(cell);
      });
    }
  } catch {}
}

function toggleSidebar(forceCollapsed) {
  const collapsed = typeof forceCollapsed === 'boolean'
    ? (els.sidebar.classList.toggle('collapsed', forceCollapsed), forceCollapsed)
    : els.sidebar.classList.toggle('collapsed');
  els.sidebarResizer.classList.toggle('hidden', collapsed);
  const collapseBtn = document.getElementById('btn-collapse-sidebar');
  if (collapseBtn) {
    collapseBtn.innerHTML = collapsed ? '&raquo;' : '&laquo;';
    collapseBtn.title = collapsed ? 'Expand Sidebar' : 'Collapse Sidebar';
  }
  document.getElementById('btn-toggle-sidebar').classList.toggle('active', !collapsed);
  fitAllVisible();
}

function getDetectedLocalShells() {
  if (Array.isArray(state.localShells) && state.localShells.length > 0) {
    return state.localShells;
  }
  return [
    { id: 'powershell', name: 'Windows PowerShell', shortName: 'PowerShell', shell: 'powershell.exe', icon: 'powershell' },
    { id: 'cmd', name: 'Command Prompt', shortName: 'Command Prompt', shell: 'cmd.exe', icon: 'cmd' }
  ];
}

function populateLocalShellSelects() {
  const shells = getDetectedLocalShells();
  for (const id of ['set-default-shell', 'field-shell']) {
    const sel = document.getElementById(id);
    if (!sel) continue;
    const prevVal = sel.value;
    sel.innerHTML = '';
    for (const s of shells) {
      const opt = document.createElement('option');
      opt.value = s.shell;
      opt.textContent = s.name;
      sel.appendChild(opt);
    }
    if (prevVal && shells.some((s) => String(s.shell).toLowerCase() === String(prevVal).toLowerCase())) {
      sel.value = prevVal;
    }
  }
}

function openLocalShellTab(shellEntry) {
  const entry = shellEntry || getDetectedLocalShells()[0];
  return createTerminalTab({
    type: 'local',
    name: entry.shortName || entry.name || 'Local Shell',
    shell: entry.shell || 'powershell.exe',
    icon: entry.icon || 'terminal'
  });
}

function openQuickLocal() {
  const shells = getDetectedLocalShells();
  const configured = String(state.settings?.defaultShell || 'powershell.exe').trim().toLowerCase();
  const match = shells.find((s) =>
    String(s.shell || '').toLowerCase() === configured || String(s.id || '').toLowerCase() === configured
  ) || shells[0];
  return openLocalShellTab(match);
}

function closeLocalShellPopover() {
  const pop = document.getElementById('local-shell-popover');
  const caret = document.getElementById('btn-tab-add-menu');
  pop?.classList.add('hidden');
  caret?.classList.remove('open');
  caret?.setAttribute('aria-expanded', 'false');
}

function renderLocalShellPopover() {
  const pop = document.getElementById('local-shell-popover');
  if (!pop) return;
  const shells = getDetectedLocalShells();
  const defShell = String(state.settings?.defaultShell || 'powershell.exe').trim().toLowerCase();
  pop.innerHTML = '';
  for (const entry of shells) {
    const isDef = String(entry.shell || '').toLowerCase() === defShell || String(entry.id || '').toLowerCase() === defShell;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'split-opt local-shell-opt';
    btn.setAttribute('role', 'menuitem');
    btn.dataset.shellId = entry.id;
    btn.innerHTML = `
      <span class="local-shell-opt-left">
        ${renderSessionIconHtml(entry.icon || 'terminal', 'local')}
        <span>${escapeHtmlSafe(entry.name)}</span>
      </span>
      ${isDef ? '<span class="local-shell-def-badge">Default</span>' : ''}
    `;
    btn.addEventListener('click', () => {
      closeLocalShellPopover();
      openLocalShellTab(entry);
    });
    pop.appendChild(btn);
  }
}

function toggleLocalShellPopover() {
  const pop = document.getElementById('local-shell-popover');
  const caret = document.getElementById('btn-tab-add-menu');
  if (!pop || !caret) return;
  const willOpen = pop.classList.contains('hidden');
  if (willOpen) {
    renderLocalShellPopover();
    pop.classList.remove('hidden');
    caret.classList.add('open');
    caret.setAttribute('aria-expanded', 'true');
  } else {
    closeLocalShellPopover();
  }
}

function setupEvents() {
  const openNewSsh = () => openSessionModal(null, 'ssh');

  window.addEventListener('click', (e) => {
    if (!els.contextMenu.contains(e.target)) hideContextMenu();
    if (!els.splitPopover.contains(e.target) && !document.getElementById('btn-toggle-split').contains(e.target)) {
      els.splitPopover.classList.add('hidden');
    }
    const shellPop = document.getElementById('local-shell-popover');
    const shellCaret = document.getElementById('btn-tab-add-menu');
    if (shellPop && !shellPop.contains(e.target) && shellCaret && !shellCaret.contains(e.target)) {
      closeLocalShellPopover();
    }
  });

  initSessionTreeEvents();
  initSettingsEvents();
  initVaultEvents();
  initSshKeysEvents();
  initSnippetsEvents();
  initSftpEvents();
  initShortcutsEvents();

  registerModalDismissHandlers([
    { id: 'icon-picker-modal', close: closeIconPickerModal },
    { id: 'jumphost-modal', close: closeJumpHostsModal },
    { id: 'term-colors-modal', close: closeTermColorsModal },
    { id: 'tunnel-editor-modal', close: closeTunnelEditorModal },
    { id: 'snippet-vars-modal', close: () => resolveSnippetVarsPrompt(null) },
    { id: 'master-pass-modal', close: closeMasterPassModal },
    { id: 'folder-modal', close: closeFolderModal },
    { id: 'presets-modal', close: closePresetsModal },
    { id: 'editor-modal', close: closeEditorModal },
    { id: 'snippet-modal', close: closeSnippetModal },
    { id: 'shortcuts-modal', close: closeShortcutsModal },
    { id: 'bulk-edit-modal', close: closeBulkEditModal },
    { id: 'ssh-keys-modal', close: closeSshKeysModal },
    { id: 'net-tools-modal', close: closeNetToolsModal },
    { id: 'tunnels-modal', close: closeTunnelsModal },
    { id: 'highlight-modal', close: closeHighlightModal },
    { id: 'credentials-modal', close: closeCredentialsModal },
    { id: 'settings-modal', close: closeSettingsModal },
    { id: 'session-modal', close: closeSessionModal }
  ]);

  document.getElementById('btn-new-session').addEventListener('click', openNewSsh);
  document.getElementById('btn-sftp-connect-ssh').addEventListener('click', openNewSsh);
  document.getElementById('btn-sftp-open-local').addEventListener('click', openQuickLocal);
  document.getElementById('btn-toggle-session-pw')?.addEventListener('click', (e) => {
    const isHidden = els.fieldPassword.type === 'password';
    els.fieldPassword.type = isHidden ? 'text' : 'password';
    e.currentTarget.classList.toggle('active', isHidden);
  });
  document.getElementById('field-folder-picker')?.addEventListener('change', (e) => {
    els.fieldFolder.value = e.target.value;
  });
  document.querySelectorAll('#auth-mode-pill .auth-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => setSessionAuthMode(btn.dataset.authMode));
  });
  document.querySelectorAll('#sftp-mode-pills .sftp-pill').forEach((btn) => {
    btn.addEventListener('click', () => syncSftpModePills(btn.dataset.browserVal));
  });
  document.getElementById('btn-session-more-opts')?.addEventListener('click', (e) => {
    const drawer = document.getElementById('session-more-drawer');
    if (!drawer) return;
    const willOpen = drawer.classList.toggle('hidden') === false;
    e.currentTarget.classList.toggle('open', willOpen);
  });

  document.getElementById('btn-presets-close')?.addEventListener('click', closePresetsModal);
  document.getElementById('btn-presets-ok')?.addEventListener('click', closePresetsModal);
  document.getElementById('btn-tab-add').addEventListener('click', openQuickLocal);
  document.getElementById('btn-tab-add-menu')?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleLocalShellPopover();
  });
  document.getElementById('btn-welcome-new-session')?.addEventListener('click', openNewSsh);
  document.getElementById('btn-welcome-recover').addEventListener('click', async () => {
    const lastList = await window.mobaApi.sessions.getLast?.();
    if (Array.isArray(lastList) && lastList.length > 0) {
      lastList.forEach((savedSess, idx) => {
        const latest = (savedSess.id && state.sessions.find((s) => s.id === savedSess.id)) || savedSess;
        createTerminalTab(latest, idx < lastList.length - 1);
      });
      return;
    }
    if (state.sessions.length > 0) {
      createTerminalTab(state.sessions[0]);
    } else {
      openQuickLocal();
    }
  });
  window.addEventListener('beforeunload', () => {
    persistLastOpenSessions();
  });

  els.fieldSave?.addEventListener('change', () => {
    state.bookmarkDrawerOpen = Boolean(els.fieldSave.checked);
    syncSaveBookmarkDrawer();
  });
  document.getElementById('save-bookmark-header')?.addEventListener('click', (e) => {
    if (e.target.closest('.save-bookmark-switch-wrap')) return;
    if (state.editingPresetMode) return;
    if (!els.fieldSave.checked) {
      els.fieldSave.checked = true;
      state.bookmarkDrawerOpen = true;
    } else {
      state.bookmarkDrawerOpen = !state.bookmarkDrawerOpen;
    }
    syncSaveBookmarkDrawer();
  });

  // Session Wizard buttons & subtabs
  document.querySelectorAll('.wiz-type-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextType = btn.dataset.wizType;
      if (state.editingPresetMode) {
        openSessionModal(null, nextType, true);
      } else if (!els.fieldId.value) {
        openSessionModal({
          host: els.fieldHost.value,
          name: els.fieldName.value,
          folder: els.fieldFolder.value,
          _keepSaveChecked: Boolean(els.fieldSave?.checked)
        }, nextType, false);
      } else {
        selectWizardType(nextType);
      }
    });
  });
  document.querySelectorAll('#session-modal .wiz-subtab[data-subtab]').forEach((btn) => {
    btn.addEventListener('click', () => selectWizardSubtab(btn.dataset.subtab));
  });

  // Remote Monitoring Bar scroll, close, & right-click PopupRemoteMonitoring menu
  let monScrollTimer = null;
  const startMonScroll = (delta) => {
    if (!els.monScrollTrack) return;
    els.monScrollTrack.scrollLeft += delta;
    clearInterval(monScrollTimer);
    monScrollTimer = setInterval(() => {
      els.monScrollTrack.scrollLeft += delta;
    }, 80);
  };
  const stopMonScroll = () => {
    if (monScrollTimer) {
      clearInterval(monScrollTimer);
      monScrollTimer = null;
    }
  };
  const btnMonLeft = document.getElementById('btn-mon-scroll-left');
  const btnMonRight = document.getElementById('btn-mon-scroll-right');
  btnMonLeft?.addEventListener('mousedown', () => startMonScroll(-90));
  btnMonRight?.addEventListener('mousedown', () => startMonScroll(90));
  window.addEventListener('mouseup', stopMonScroll);
  els.monScrollTrack?.addEventListener('wheel', (e) => {
    if (e.deltaY !== 0) {
      els.monScrollTrack.scrollLeft += e.deltaY;
    }
  }, { passive: true });
  document.getElementById('btn-mon-close')?.addEventListener('click', () => {
    state.monitorDismissed = true;
    hideMobaHintPopup();
    els.monBar?.classList.add('hidden');
    fitAllVisible();
  });
  els.monBar?.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    showContextMenu(e.clientX, e.clientY, [
      {
        icon: state.monShowProcs ? '<span style="color:#4ade80">&#10004;</span>' : '',
        label: 'Processes (active/total)',
        onClick: () => {
          state.monShowProcs = !state.monShowProcs;
          pollRemoteMonitor();
        }
      },
      {
        icon: state.monShowFd ? '<span style="color:#4ade80">&#10004;</span>' : '',
        label: 'File descriptors',
        onClick: () => {
          state.monShowFd = !state.monShowFd;
          pollRemoteMonitor();
        }
      },
      { sep: true },
      {
        icon: '<span style="color:#60a5fa">&#128203;</span>',
        label: 'Copy monitoring information',
        onClick: () => {
          if (!latestMonitorSnapshot) return;
          const s = latestMonitorSnapshot;
          const diskTxt = (s.disks || []).map((d) => `${d.mount}: ${d.pct}%`).join(', ');
          const summary = [
            `Host: ${s.hostname}`,
            `CPU: ${s.cpuPct}%`,
            `RAM: ${s.ramLabel}`,
            `Net (upload): ${s.netUpLabel}`,
            `Net (download): ${s.netDownLabel}`,
            `UpTime: ${s.uptimeLabel}`,
            `Users: ${s.usersLabel}`,
            `Partitions: ${diskTxt}`
          ].join('\r\n');
          navigator.clipboard.writeText(summary).catch(() => {});
        }
      },
      {
        icon: '<span style="color:#f87171">&#10006;</span>',
        label: 'Hide remote monitoring bar',
        onClick: () => {
          state.monitorDismissed = true;
          els.monBar?.classList.add('hidden');
          fitAllVisible();
        }
      }
    ]);
  });

  // Toolbar buttons
  document.getElementById('btn-toggle-sidebar').addEventListener('click', toggleSidebar);
  document.getElementById('btn-collapse-sidebar').addEventListener('click', toggleSidebar);

  // Split 4-Mode Popover events
  document.getElementById('btn-toggle-split').addEventListener('click', () => {
    els.splitPopover.classList.toggle('hidden');
  });
  document.querySelectorAll('.split-opt[data-split-mode]').forEach((btn) => {
    btn.addEventListener('click', () => setSplitMode(btn.dataset.splitMode));
  });

  document.getElementById('btn-multi-exec').addEventListener('click', () => {
    if (state.multiExec) exitMultiExecMode();
    else enterMultiExecMode();
  });
  document.getElementById('btn-tunnels-close')?.addEventListener('click', closeTunnelsModal);
  document.getElementById('btn-tunnels-close-footer')?.addEventListener('click', closeTunnelsModal);
  document.getElementById('btn-new-tunnel')?.addEventListener('click', () => openTunnelEditorModal(null));
  document.getElementById('btn-tun-editor-close')?.addEventListener('click', closeTunnelEditorModal);
  document.getElementById('btn-tun-cancel')?.addEventListener('click', closeTunnelEditorModal);

  document.querySelectorAll('.tun-mode-tab').forEach((btn) => {
    btn.addEventListener('click', () => setTunnelWizardMode(btn.dataset.tunMode));
  });

  document.getElementById('tun-local-port')?.addEventListener('input', (e) => {
    const prev = document.getElementById('tun-socks-port-preview');
    if (prev) prev.textContent = e.target.value || '1080';
  });

  document.getElementById('tun-session-pick')?.addEventListener('change', (e) => {
    const sessId = e.target.value;
    if (!sessId) return;
    const sess = state.sessions.find((s) => s.id === sessId);
    if (!sess) return;
    const hostEl = document.getElementById('tun-ssh-host');
    const portEl = document.getElementById('tun-ssh-port');
    const userEl = document.getElementById('tun-ssh-user');
    const keyEl = document.getElementById('tun-ssh-key');
    const nameEl = document.getElementById('tun-name');
    if (hostEl) hostEl.value = sess.host || '';
    if (portEl) portEl.value = sess.port || 22;
    if (userEl) userEl.value = sess.username || 'root';
    if (keyEl && sess.privateKeyPath) keyEl.value = sess.privateKeyPath;
    if (nameEl && !nameEl.value.trim()) nameEl.value = `${sess.name || sess.host} Tunnel`;
  });

  document.getElementById('btn-tun-browse-key')?.addEventListener('click', async () => {
    const picked = await window.mobaApi.dialog.pickFile({
      title: 'Select SSH Private Key',
      filters: [{ name: 'SSH Keys', extensions: ['pem', 'ppk', 'key', 'rsa', 'ed25519', '*'] }]
    });
    if (picked) {
      const keyEl = document.getElementById('tun-ssh-key');
      if (keyEl) keyEl.value = picked;
    }
  });

  document.getElementById('tunnel-editor-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await saveTunnelFromWizard(false);
  });

  document.getElementById('btn-tun-save-start')?.addEventListener('click', async () => {
    const form = document.getElementById('tunnel-editor-form');
    if (form && !form.reportValidity()) return;
    await saveTunnelFromWizard(true);
  });

  window.mobaApi.tunnels.onStatus(({ id, status, activeConns, error, reconnectAttempt, nextRetrySec }) => {
    const item = state.tunnels.find((t) => t.id === id);
    if (item) {
      item.status = status;
      item.activeConns = activeConns;
      item.error = error;
      item.reconnectAttempt = reconnectAttempt || 0;
      item.nextRetrySec = nextRetrySec || 0;
      updateTunnelToolbarBadge();
      const modal = document.getElementById('tunnels-modal');
      if (modal && !modal.classList.contains('hidden')) {
        renderTunnelsList();
      }
    }
  });
  document.getElementById('btn-multiexec-exit')?.addEventListener('click', exitMultiExecMode);
  document.getElementById('btn-multiexec-paste')?.addEventListener('click', () => pasteToMultiExec(null));
  els.multiExecBanner?.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    showMultiExecContextMenu(e.clientX, e.clientY);
  });

  document.getElementById('btn-cmd-palette')?.addEventListener('click', () => openCommandPalette());
  const cpModal = document.getElementById('cmd-palette-modal');
  const cpInput = document.getElementById('cmd-palette-input');
  cpModal?.addEventListener('click', (e) => {
    if (e.target === cpModal) closeCommandPalette();
  });
  cpInput?.addEventListener('input', () => {
    cmdPaletteSelectedIdx = 0;
    renderCommandPalette();
  });
  cpInput?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (cmdPaletteFiltered.length > 0) {
        cmdPaletteSelectedIdx = (cmdPaletteSelectedIdx + 1) % cmdPaletteFiltered.length;
        renderCommandPalette();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdPaletteFiltered.length > 0) {
        cmdPaletteSelectedIdx = (cmdPaletteSelectedIdx - 1 + cmdPaletteFiltered.length) % cmdPaletteFiltered.length;
        renderCommandPalette();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeCommandPaletteItem(cmdPaletteFiltered[cmdPaletteSelectedIdx]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeCommandPalette();
    }
  });

  const btnFind = document.getElementById('btn-find');
  const setFindBarVisible = (show) => {
    els.findBar.classList.toggle('hidden', !show);
    btnFind?.classList.toggle('active', show);
    if (show) {
      els.findInput.focus();
      els.findInput.select();
    }
  };
  btnFind?.addEventListener('click', () => {
    setFindBarVisible(els.findBar.classList.contains('hidden'));
  });
  document.getElementById('btn-find-close').addEventListener('click', () => setFindBarVisible(false));
  document.getElementById('btn-find-next').addEventListener('click', () => {
    const active = getTab(state.activeTabId);
    if (active) active.searchAddon.findNext(els.findInput.value);
  });
  document.getElementById('btn-find-prev').addEventListener('click', () => {
    const active = getTab(state.activeTabId);
    if (active) active.searchAddon.findPrevious(els.findInput.value);
  });
  els.findInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const active = getTab(state.activeTabId);
      if (!active) return;
      if (e.shiftKey) active.searchAddon.findPrevious(els.findInput.value);
      else active.searchAddon.findNext(els.findInput.value);
    } else if (e.key === 'Escape') {
      setFindBarVisible(false);
    }
  });

  document.querySelectorAll('.sidebar-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchSidebarPanel(btn.dataset.panel));
  });

  document.getElementById('btn-modal-close').addEventListener('click', closeSessionModal);
  document.getElementById('btn-modal-cancel').addEventListener('click', closeSessionModal);
  document.getElementById('btn-open-jumphosts').addEventListener('click', openJumpHostsModal);
  document.getElementById('btn-jh-close').addEventListener('click', closeJumpHostsModal);
  document.getElementById('btn-jh-ok').addEventListener('click', closeJumpHostsModal);
  document.getElementById('btn-jh-add').addEventListener('click', () => {
    state.editingJumpHosts.push({ host: '', username: 'root', port: 22, privateKeyPath: '' });
    renderJumpHostRows();
  });
  document.getElementById('btn-pick-session-icon').addEventListener('click', () => {
    openIconPickerModal(els.fieldIcon.value, (chosen) => {
      els.fieldIcon.value = chosen;
      updateModalIconPreview();
    });
  });
  document.getElementById('btn-icon-picker-close').addEventListener('click', closeIconPickerModal);
  document.getElementById('btn-icon-picker-cancel').addEventListener('click', closeIconPickerModal);
  document.getElementById('btn-pick-key').addEventListener('click', async () => {
    const picked = await window.mobaApi.dialog.pickFile({ title: 'Select SSH Private Key' });
    if (picked) els.fieldKeypath.value = picked;
  });

  els.sessionForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const wizType = els.fieldType.value || 'ssh';
    const hostVal = els.fieldHost.value.trim();
    const userVal = els.fieldUsername.value.trim();
    const defaultName = wizType === 'local'
      ? (els.fieldShell.value || 'Local Shell')
      : (userVal ? `${hostVal || 'Server'} (${userVal})` : (hostVal || 'Server'));

    const authIsKey = wizType !== 'local' && document.querySelector('#auth-mode-pill .auth-mode-btn.active')?.dataset.authMode === 'key';
    const session = {
      id: els.fieldId.value || `sess-${Date.now()}`,
      type: wizType,
      name: els.fieldName.value.trim() || defaultName,
      folder: els.fieldFolder.value.trim(),
      icon: els.fieldIcon.value || '',
      host: hostVal,
      port: Number(els.fieldPort.value) || 22,
      username: userVal,
      credentialId: els.fieldCredential?.value || '',
      password: authIsKey ? '' : els.fieldPassword.value,
      privateKeyPath: authIsKey ? els.fieldKeypath.value.trim() : '',
      browserType: els.fieldBrowserType?.value || 'sftp',
      startupCmd: els.fieldStartupCmd.value.trim(),
      jumpHosts: state.editingJumpHosts.filter((h) => h.host && h.host.trim()),
      proxy: {
        type: els.fieldProxyType?.value || 'none',
        host: els.fieldProxyHost?.value.trim() || '',
        login: els.fieldProxyLogin?.value.trim() || '',
        port: Number(els.fieldProxyPort?.value) || 22,
        password: els.fieldProxyPass?.value || ''
      },
      shell: els.fieldShell.value,
      cwd: els.fieldCwd.value.trim(),
      fontFamily: els.fieldFont?.value || 'Consolas',
      fontSize: Number(els.fieldFontsize?.value) || 14,
      colorScheme: els.fieldScheme?.value || 'Current global color theme',
      highlightSetId: els.fieldHighlightSet?.value || '',
      customColors: els.fieldScheme?.value === 'Custom color theme' && state.editingSessionCustomColors
        ? { ...state.editingSessionCustomColors }
        : undefined,
      cursorType: state.editingSessionCursorType || undefined,
      boldAsBright: state.editingSessionBoldAsBright !== undefined ? Boolean(state.editingSessionBoldAsBright) : undefined,
      scrollback: Number(els.fieldScrollback?.value) || 5000,
      cursorBlink: els.fieldCursorBlink ? Boolean(els.fieldCursorBlink.checked) : false,
      comments: els.fieldComments?.value.trim() || '',
      lockTitle: Boolean(els.fieldLockTitle?.checked),
      useTabColor: Boolean(els.fieldUseTabColor?.checked),
      tabColor: els.fieldTabColor?.value || '#2563eb',
      specifyUser: els.chkSpecifyUser ? Boolean(els.chkSpecifyUser.checked) : true,
      compression: els.chkCompression ? Boolean(els.chkCompression.checked) : false,
      followFolder: els.chkFollowFolder ? Boolean(els.chkFollowFolder.checked) : true,
      sshKeepalive: els.chkSshKeepalive ? Boolean(els.chkSshKeepalive.checked) : true
    };

    const isEditing = Boolean(els.fieldId.value);
    const performSaveAndClose = async () => {
      if (state.editingPresetMode) {
        const { id, name, host, comments, ...presetFields } = session;
        state.presets = await window.mobaApi.presets.save(wizType, presetFields);
        closeSessionModal();
        renderPresetsList();
        els.statusText.textContent = `Saved default preset for ${wizType.toUpperCase()} sessions.`;
        return;
      }
      if (els.fieldSave.checked || isEditing) {
        state.sessions = await window.mobaApi.sessions.save(session);
        renderSessions();
      }
      closeSessionModal();
      if (!isEditing) {
        createTerminalTab(session);
      }
    };
    if (isVaultLocked() && (state.editingPresetMode || ((els.fieldSave.checked || isEditing) && hasPlainSecrets(session)))) {
      openMasterPassModal('unlock', () => { performSaveAndClose(); });
      return;
    }
    await performSaveAndClose();
    return;
  });

  let resizing = false;
  els.sidebarResizer.addEventListener('mousedown', () => { resizing = true; });
  window.addEventListener('mousemove', (e) => {
    if (!resizing) return;
    const width = Math.min(500, Math.max(190, e.clientX));
    els.sidebar.style.width = `${width}px`;
    els.quickConnectPane.style.width = `${width}px`;
    fitAllVisible();
  });
  window.addEventListener('mouseup', () => { resizing = false; });
  window.addEventListener('resize', () => {
    updateMultiExecBannerLabel();
    fitAllVisible();
  });

  window.addEventListener('keydown', (e) => {
    if (handleHostKeyKeydown(e)) return;
    if (!e.ctrlKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (e.shiftKey && e.key === 'Insert' && state.multiExec) {
      e.preventDefault();
      e.stopPropagation();
      pasteToMultiExec(state.activeTabId);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      cycleActiveTab(e.shiftKey ? -1 : 1);
    } else if (!e.shiftKey && key === 'w') {
      e.preventDefault();
      e.stopPropagation();
      const hasOpenModal = Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));
      if (!hasOpenModal && state.activeTabId) {
        closeTab(state.activeTabId);
      }
    } else if (!e.shiftKey && key === 'k') {
      e.preventDefault();
      e.stopPropagation();
      toggleCommandPalette();
    } else if (!e.shiftKey && (e.key === '/' || e.code === 'Slash')) {
      e.preventDefault();
      e.stopPropagation();
      toggleShortcutsModal();
    } else if (!e.shiftKey && key === 's' && !els.editorModal.classList.contains('hidden')) {
      e.preventDefault();
      saveEditorFile();
    } else if (!e.shiftKey && key === 't') {
      e.preventDefault();
      openQuickLocal();
    } else if (!e.shiftKey && key === 'f') {
      e.preventDefault();
      setFindBarVisible(true);
    } else if (!e.shiftKey && key === 'b') {
      e.preventDefault();
      toggleSidebar();
    } else if (
      e.key === '+' || e.key === '=' || e.code === 'NumpadAdd'
      || e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract'
      || e.key === '0' || e.code === 'Numpad0'
    ) {
      const hasOpenModal = Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));
      const activeEl = document.activeElement;
      const isFormField = activeEl && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName) && !activeEl.classList.contains('xterm-helper-textarea');
      const activeTab = getTab(state.activeTabId);
      if (!hasOpenModal && !isFormField && activeTab && !activeTab.isSftpOnly) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === '0' || e.code === 'Numpad0') resetTabFontSize(activeTab);
        else if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') adjustTabFontSize(activeTab, -1);
        else adjustTabFontSize(activeTab, 1);
      }
    }
  }, true);

  document.getElementById('btn-status-zoom')?.addEventListener('click', () => {
    const activeTab = getTab(state.activeTabId);
    if (activeTab) {
      resetTabFontSize(activeTab);
      try { activeTab.term?.focus(); } catch {}
    }
  });

  window.mobaApi.term.onData(({ tabId, data }) => {
    const tab = getTab(tabId);
    if (!tab) return;
    let out = data;
    if (typeof out === 'string' && out.length > 0 && window.NovaXHighlight) {
      const activeSetId = resolveHighlightSetIdForTab(tab);
      const compiled = activeSetId ? getCompiledHighlightSet(activeSetId) : null;
      if (compiled || (tab.hlState && (tab.hlState.escCarry || out.includes('\x1b')))) {
        if (!tab.hlState) tab.hlState = window.NovaXHighlight.createStreamState();
        out = window.NovaXHighlight.highlightChunk(out, compiled, tab.hlState);
      }
    }
    tab.term.write(out);

    if (tab.pendingAutoPassword) {
      if (Date.now() > tab.pendingAutoPassword.expiresAt) {
        tab.pendingAutoPassword = null;
      } else if (typeof data === 'string' && data.length > 0) {
        const plain = data.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
        tab.pendingAutoPassword.tail = (tab.pendingAutoPassword.tail + plain).slice(-240);
        if (/(?:password|passphrase|secret)\s*:/i.test(tab.pendingAutoPassword.tail)) {
          const { password: pw, appendEnter } = tab.pendingAutoPassword;
          tab.pendingAutoPassword = null;
          setTimeout(() => {
            window.mobaApi.term.write(tabId, appendEnter ? `${pw}\r` : pw);
            if (els.statusText) els.statusText.textContent = `Auto-filled password into "${tab.title}".`;
          }, 80);
        }
      }
    }
  });

  window.mobaApi.term.onStatus(({ tabId, status, label, cwd }) => {
    const tab = getTab(tabId);
    if (!tab) return;
    const prevStatus = tab.status;
    tab.status = status;
    tab.statusLabel = label;
    if (cwd) tab.sftpPath = cwd;
    if (status === 'connected' && prevStatus !== 'connected' && tab.type === 'ssh') {
      maybeSaveSessionPassword(tab.sessionConfig);
    }
    if (status === 'error' && prevStatus !== 'error') {
      tab.term.write('\x1b[33mPress R to reconnect session\x1b[0m\r\n');
    }
    if (status !== prevStatus) {
      renderSessions();
    }
    if (tabId === state.activeTabId) {
      updateStatusBar();
      refreshSftpPanel(tab.sftpPath);
    }
  });

  window.mobaApi.term.onCwd(({ tabId, cwd }) => {
    const tab = getTab(tabId);
    if (!tab || !cwd) return;
    tab.sftpPath = cwd;
    if (tabId === state.activeTabId && state.followTerminalFolder && tab.followFolder !== false) {
      refreshSftpPanel(cwd);
    }
  });

  window.mobaApi.term.onExit(({ tabId, exitCode }) => {
    const tab = getTab(tabId);
    if (!tab) return;
    tab.status = 'idle';
    tab.statusLabel = `Exited (${exitCode})`;
    tab.term.write(`\r\n\x1b[90m[Session ended (code ${exitCode})]\x1b[0m\r\n\x1b[33mPress R to reconnect session\x1b[0m\r\n`);
    renderSessions();
    if (tabId === state.activeTabId) updateStatusBar();
  });
}

function escapeHtmlSafe(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let cmdPaletteFiltered = [];
let cmdPaletteSelectedIdx = 0;

function buildCommandPaletteItems() {
  const items = [];

  // 1. Open Tabs
  for (const t of state.tabs) {
    const isActive = t.id === state.activeTabId;
    items.push({
      kind: 'tab',
      badge: 'Tab',
      icon: '&#128194;',
      title: t.title || 'Terminal',
      sub: isActive ? 'Currently active tab' : `Switch to open ${t.type || 'terminal'} tab`,
      keywords: `${t.title || ''} ${t.type || ''} tab switch`,
      run: () => activateTab(t.id)
    });
  }

  // 2. Saved Sessions
  for (const s of state.sessions) {
    const proto = String(s.type || 'ssh').toUpperCase();
    const endpoint = s.host ? `${s.username ? `${s.username}@` : ''}${s.host}:${s.port || 22}` : proto;
    items.push({
      kind: 'session',
      badge: 'Session',
      icon: '&#128187;',
      title: s.name || s.host || 'Session',
      sub: `${proto} • ${endpoint}${s.folder ? ` • [${s.folder}]` : ''}`,
      keywords: `${s.name || ''} ${s.host || ''} ${s.username || ''} ${s.folder || ''} ${proto} session connect`,
      run: () => createTerminalTab(s)
    });
  }

  // 3. Macros
  for (const m of state.snippets) {
    const firstLine = String(m.command || '').split(/\r?\n/)[0] || '';
    items.push({
      kind: 'macro',
      badge: 'Macro',
      icon: '&#9889;',
      title: m.name || 'Macro',
      sub: `[${m.category || 'General'}] ${firstLine}`,
      keywords: `${m.name || ''} ${m.category || ''} ${m.command || ''} ${m.description || ''} macro snippet`,
      run: () => runSnippet(m)
    });
  }

  // 4. SSH Tunnels
  for (const tun of state.tunnels) {
    const isRunning = tun.status === 'running' || tun.status === 'connecting';
    const mode = String(tun.mode || 'L').toUpperCase();
    const detail = mode === 'D'
      ? `SOCKS5 :${tun.localPort} via ${tun.sshHost}`
      : `${tun.bindAddress || '127.0.0.1'}:${tun.localPort} ↔ ${tun.remoteHost || '127.0.0.1'}:${tun.remotePort} via ${tun.sshHost}`;
    items.push({
      kind: 'tunnel',
      badge: 'Tunnel',
      icon: '&#128279;',
      title: `${tun.name || 'SSH Tunnel'} (${isRunning ? 'Stop' : 'Start'})`,
      sub: `${isRunning ? 'Running' : 'Stopped'} • -${mode} • ${detail}`,
      keywords: `${tun.name || ''} ${tun.sshHost || ''} ${tun.localPort || ''} ${tun.remoteHost || ''} tunnel port forward`,
      run: async () => {
        if (isRunning) await window.mobaApi.tunnels.stop(tun.id);
        else await window.mobaApi.tunnels.start(tun.id);
      }
    });
  }

  // 4b. Password Vault quick-copy (only when Master Password is set and unlocked)
  if (state.credStatus?.hasMasterPassword && state.credStatus?.unlocked && Array.isArray(state.credentials)) {
    for (const c of state.credentials) {
      if ((c.kind || 'credential') !== 'credential' || !c.password) continue;
      items.push({
        type: 'action',
        badge: 'Vault',
        icon: c.favorite ? '&#9733;' : '&#128274;',
        title: `Copy Password: ${c.name || 'Untitled'}`,
        sub: `${c.username || '(no user)'} • ${c.group || 'General'}${c.url ? ` • ${c.url}` : ''} (auto-clears in 60s)`,
        keywords: `${c.name || ''} ${c.username || ''} ${c.group || ''} ${c.url || ''} ${c.notes || ''} vault password copy keepass`,
        run: () => copySecretWithAutoClear(c.password, c.name || 'Password')
      });
    }
  }

  // 5. Built-in Actions
  const detectedShellActions = getDetectedLocalShells().map((s) => ({
    icon: '&#128421;',
    title: `New Local Terminal: ${s.name}`,
    sub: `Open local ${s.name} tab`,
    keywords: `local terminal shell ${s.id} ${s.name} ${s.shortName || ''}`,
    run: () => openLocalShellTab(s)
  }));
  const actions = [
    { icon: '&#10133;', title: 'New Session...', sub: 'Open Session Settings wizard (SSH / Telnet / SFTP)', keywords: 'new session ssh telnet sftp', run: () => openSessionModal(null, 'ssh') },
    { icon: '&#128421;', title: 'New Local Terminal', sub: 'Ctrl+T • Open default local shell tab', keywords: 'local terminal shell powershell cmd', run: () => openQuickLocal() },
    ...detectedShellActions,
    { icon: '&#9000;', title: 'Keyboard Shortcuts Cheatsheet', sub: 'Ctrl+/ • View all NovaX keyboard shortcuts', keywords: 'shortcuts hotkeys cheatsheet help keybindings', run: () => openShortcutsModal() },
    { icon: '&#128279;', title: 'Open SSH Tunneling Manager', sub: 'Manage Local (-L), Remote (-R), and SOCKS5 (-D) tunnels', keywords: 'tunnel tunneling port forward socks5', run: () => openTunnelsModal() },
    { icon: '&#128273;', title: 'Tools: SSH Keys (Generate & Deploy)', sub: 'Generate Ed25519/RSA/ECDSA keys and deploy to servers in 1 click', keywords: 'ssh key keygen ssh-copy-id deploy ed25519 rsa public key', run: () => openSshKeysModal('keys') },
    { icon: '&#128279;', title: 'New SSH Tunnel...', sub: 'Create a new SSH port forwarding tunnel', keywords: 'new tunnel create port forward', run: () => openTunnelEditorModal(null) },
    { icon: '&#9889;', title: 'New Macro...', sub: 'Save a reusable command macro', keywords: 'new macro snippet command', run: () => openSnippetModal(null) },
    {
      icon: '&#9881;',
      title: state.multiExec ? 'Exit MultiExec Mode' : 'Enter MultiExec Mode',
      sub: 'Broadcast commands to multiple open terminals simultaneously',
      keywords: 'multiexec multi exec broadcast',
      run: () => (state.multiExec ? exitMultiExecMode() : enterMultiExecMode())
    },
    { icon: '&#9633;', title: 'Split: Single View (1 Terminal)', sub: 'Switch layout to single pane', keywords: 'split single 1 view layout', run: () => setSplitMode('single') },
    { icon: '&#9703;', title: 'Split: 2 Terminals (Vertical)', sub: 'Side-by-side vertical split layout', keywords: 'split vertical 2 layout', run: () => setSplitMode('v2') },
    { icon: '&#9705;', title: 'Split: 2 Terminals (Horizontal)', sub: 'Top-and-bottom horizontal split layout', keywords: 'split horizontal 2 layout', run: () => setSplitMode('h2') },
    { icon: '&#8862;', title: 'Split: 4 Terminals (2x2 Quad Grid)', sub: 'Four-pane quad grid layout', keywords: 'split quad 4 grid layout', run: () => setSplitMode('quad') },
    { icon: '&#9776;', title: 'Toggle Left Sidebar', sub: 'Ctrl+B • Show or hide Sessions / SFTP / Macros sidebar', keywords: 'sidebar toggle hide show', run: () => toggleSidebar() },
    { icon: '&#128269;', title: 'Find in Terminal', sub: 'Ctrl+F • Search text inside active terminal', keywords: 'find search terminal', run: () => document.getElementById('btn-find')?.click() },
    { icon: '&#128269;', title: 'Terminal: Zoom In (Ctrl++)', sub: 'Increase font size of active terminal tab', keywords: 'zoom in font size bigger larger terminal', run: () => adjustTabFontSize(getTab(state.activeTabId), 1) },
    { icon: '&#128269;', title: 'Terminal: Zoom Out (Ctrl+-)', sub: 'Decrease font size of active terminal tab', keywords: 'zoom out font size smaller terminal', run: () => adjustTabFontSize(getTab(state.activeTabId), -1) },
    { icon: '&#8634;', title: 'Terminal: Reset Zoom (Ctrl+0)', sub: 'Reset active terminal tab font size to default', keywords: 'zoom reset default font size terminal', run: () => resetTabFontSize(getTab(state.activeTabId)) },
    { icon: '&#127912;', title: 'Customize Terminal Colors', sub: 'Open Visual Theme Gallery and live SSH preview', keywords: 'colors theme dracula tokyo nord catppuccin', run: () => openTermColorsModal('global') },
    {
      icon: '&#10024;',
      title: state.settings?.highlightEnabled !== false ? 'Disable Keyword Highlighting (Global)' : 'Enable Keyword Highlighting (Global)',
      sub: 'Toggle ANSI-safe keyword highlighting on or off',
      keywords: 'highlight keyword syntax toggle on off colorize',
      run: () => toggleGlobalHighlight()
    },
    { icon: '&#9998;', title: 'Manage Keyword Highlighting Rules...', sub: 'Edit custom regex rules, import SecureCRT .ini, and preview colors', keywords: 'highlight keyword rules regex cisco linux securecrt ini import', run: () => openHighlightModal() },
    { icon: '&#9881;', title: 'Bulk Edit Sessions...', sub: 'Change compression, colors, keepalive, scrollback and more on many sessions', keywords: 'bulk edit sessions apply all compression keepalive scrollback colors', run: () => openBulkEditModal() },
    { icon: '&#128273;', title: 'Manage Credentials & Passwords', sub: 'Open NovaX Credential Vault', keywords: 'credentials passwords vault master', run: () => openCredentialsModal() },
    ...(state.credStatus?.hasMasterPassword ? [{
      icon: '&#128274;',
      title: state.credStatus.unlocked ? 'Lock Master Password Vault' : 'Unlock Master Password Vault',
      sub: state.credStatus.unlocked ? 'Clear decrypted passwords from memory (active SSH tabs stay connected)' : 'Enter Master Password to unlock saved credentials',
      keywords: 'lock unlock master password vault security credentials',
      run: () => (state.credStatus.unlocked ? lockMasterVaultNow() : openMasterPassModal('unlock'))
    }] : []),
    { icon: '&#127760;', title: 'Tools: Ping Monitor', sub: 'Live latency chart and packet loss for any host', keywords: 'network ping monitor latency packet loss', run: () => openNetToolsModal('ping') },
    { icon: '&#128225;', title: 'Tools: Multi-Host Ping Monitor', sub: 'Monitor UP/DOWN status, RTT, and packet loss for many hosts at once', keywords: 'network multi ping monitor dashboard batch hosts status up down', run: () => openNetToolsModal('multiping') },
    { icon: '&#127760;', title: 'Tools: DNS Lookup', sub: 'Resolve A / AAAA / CNAME / MX / NS / TXT records', keywords: 'network dns lookup resolve nslookup', run: () => openNetToolsModal('dns') },
    { icon: '&#128739;', title: 'Tools: Traceroute', sub: 'Real-time hop-by-hop route tracing with RTT and timeouts', keywords: 'network traceroute tracert hop route latency', run: () => openNetToolsModal('traceroute') },
    { icon: '&#129518;', title: 'Tools: Subnet / CIDR Calculator', sub: 'Offline IPv4 subnetting, Cisco wildcard mask, ACL/OSPF snippets, and subnet splitter', keywords: 'network subnet cidr wildcard cisco acl ospf mask ip calculator', run: () => openNetToolsModal('subnet') },
    { icon: '&#128190;', title: 'Save Terminal Output...', sub: 'Export current terminal buffer to .log or .txt file', keywords: 'save output export log terminal buffer', run: () => saveTabOutputToFile(state.activeTabId) },
    { icon: '&#9679;', title: 'Toggle Session Logging (Current Tab)', sub: 'Start or stop automatic logging for the active terminal tab', keywords: 'log logging record start stop session', run: () => toggleTabLogging(state.activeTabId) },
    { icon: '&#128203;', title: 'Copy All Terminal Output', sub: 'Copy entire terminal scrollback buffer to clipboard', keywords: 'copy all output buffer terminal', run: () => copyTabAllOutput(state.activeTabId) },
    { icon: '&#128194;', title: 'Open Logs Folder', sub: 'Open NovaX_Logs directory in File Explorer', keywords: 'open logs folder directory', run: () => openLogsFolder() },
    { icon: '&#11015;', title: 'Check for Updates', sub: 'Check GitHub Releases for a newer version of NovaX', keywords: 'update check version github release', run: () => checkAppUpdates(false) },
    { icon: '&#9881;', title: 'Open Settings', sub: 'NovaX Configuration (General, Terminal, SSH, Security)', keywords: 'settings config preferences known hosts', run: () => openSettingsModal() }
  ];

  if (state.activeTabId && state.activeTabId !== HOME_TAB_ID) {
    actions.push({
      icon: '&#10006;',
      title: 'Close Active Tab',
      sub: 'Ctrl+W • Close the currently selected tab',
      keywords: 'close tab',
      run: () => closeTab(state.activeTabId)
    });
  }

  for (const a of actions) {
    items.push({ kind: 'action', badge: 'Action', ...a });
  }

  // 6. Highlighting Presets
  for (const set of (state.highlightRuleSets || [])) {
    const isGlobal = state.settings?.activeHighlightSetId === set.id && state.settings?.highlightEnabled !== false;
    items.push({
      kind: 'action',
      badge: 'Highlight',
      icon: '&#10024;',
      title: `Highlight Preset: ${set.name}`,
      sub: isGlobal ? 'Currently active global rule set' : `Switch global keyword highlighting to ${set.name}`,
      keywords: `highlight preset rule set ${set.name} cisco linux colorize`,
      run: () => setGlobalHighlightSet(set.id)
    });
  }

  return items;
}

function scoreCommandPaletteItem(item, rawQuery) {
  let q = rawQuery.trim().toLowerCase();
  let kindFilter = null;
  if (q.startsWith('>')) { kindFilter = 'action'; q = q.slice(1).trim(); }
  else if (q.startsWith('@')) { kindFilter = 'session'; q = q.slice(1).trim(); }
  else if (q.startsWith('!')) { kindFilter = 'macro'; q = q.slice(1).trim(); }
  else if (q.startsWith('#')) { kindFilter = 'tunnel'; q = q.slice(1).trim(); }

  if (kindFilter && item.kind !== kindFilter) return -1;
  if (!q) {
    const order = { session: 50, macro: 40, tunnel: 30, tab: 20, action: 10 };
    return order[item.kind] || 1;
  }

  const title = String(item.title || '').toLowerCase();
  const sub = String(item.sub || '').toLowerCase();
  const kw = String(item.keywords || '').toLowerCase();

  if (title === q) return 1000;
  if (title.startsWith(q)) return 600;
  if (title.includes(q)) return 400;
  if (sub.includes(q)) return 250;
  if (kw.includes(q)) return 150;

  // Multi-word AND match
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    const hay = `${title} ${sub} ${kw}`;
    if (tokens.every((tok) => hay.includes(tok))) return 180;
  }
  return -1;
}

function renderCommandPalette() {
  const listEl = document.getElementById('cmd-palette-list');
  const inputEl = document.getElementById('cmd-palette-input');
  if (!listEl || !inputEl) return;

  const q = inputEl.value || '';
  const all = buildCommandPaletteItems();
  const scored = [];
  for (const item of all) {
    const score = scoreCommandPaletteItem(item, q);
    if (score >= 0) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score);
  cmdPaletteFiltered = scored.slice(0, 40).map((x) => x.item);

  if (cmdPaletteSelectedIdx >= cmdPaletteFiltered.length) cmdPaletteSelectedIdx = 0;
  if (cmdPaletteSelectedIdx < 0) cmdPaletteSelectedIdx = 0;

  listEl.innerHTML = '';
  if (!cmdPaletteFiltered.length) {
    listEl.innerHTML = '<div class="cp-empty">No matching sessions, macros, tunnels, or actions.</div>';
    return;
  }

  cmdPaletteFiltered.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = `cp-item${idx === cmdPaletteSelectedIdx ? ' active' : ''}`;
    row.innerHTML = `
      <div class="cp-item-left">
        <span class="cp-item-ico">${item.icon}</span>
        <div class="cp-item-text">
          <div class="cp-item-title">${escapeHtmlSafe(item.title)}</div>
          <div class="cp-item-sub">${escapeHtmlSafe(item.sub || '')}</div>
        </div>
      </div>
      <span class="cp-badge cp-badge-${item.kind}">${escapeHtmlSafe(item.badge)}</span>
    `;
    row.addEventListener('mouseenter', () => {
      if (cmdPaletteSelectedIdx !== idx) {
        cmdPaletteSelectedIdx = idx;
        listEl.querySelectorAll('.cp-item').forEach((el, i) => el.classList.toggle('active', i === idx));
      }
    });
    row.addEventListener('click', () => executeCommandPaletteItem(item));
    listEl.appendChild(row);
  });

  const activeRow = listEl.querySelector('.cp-item.active');
  activeRow?.scrollIntoView({ block: 'nearest' });
}

function executeCommandPaletteItem(item) {
  if (!item) return;
  closeCommandPalette(false);
  try {
    item.run?.();
  } catch (err) {
    els.statusText.textContent = `Command failed: ${err.message}`;
  }
}

function openCommandPalette() {
  const modal = document.getElementById('cmd-palette-modal');
  const input = document.getElementById('cmd-palette-input');
  if (!modal || !input) return;
  cmdPaletteSelectedIdx = 0;
  input.value = '';
  modal.classList.remove('hidden');
  renderCommandPalette();
  setTimeout(() => input.focus(), 10);
}

function closeCommandPalette(refocusTerm = true) {
  const modal = document.getElementById('cmd-palette-modal');
  if (!modal || modal.classList.contains('hidden')) return;
  modal.classList.add('hidden');
  if (refocusTerm) {
    const active = getTab(state.activeTabId);
    active?.term?.focus();
  }
}

function toggleCommandPalette() {
  const modal = document.getElementById('cmd-palette-modal');
  if (!modal) return;
  if (modal.classList.contains('hidden')) openCommandPalette();
  else closeCommandPalette();
}

function initMiscUiHelpers() {
  document.getElementById('btn-status-log')?.addEventListener('click', () => {
    toggleTabLogging(state.activeTabId);
  });
  document.getElementById('btn-status-log')?.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    showContextMenu(e.clientX, e.clientY, [
      { icon: '<span style="color:#4ade80">&#9679;</span>', label: 'Toggle session logging', onClick: () => toggleTabLogging(state.activeTabId) },
      { icon: '<span style="color:#7dd3fc">&#128190;</span>', label: 'Save terminal output...', onClick: () => saveTabOutputToFile(state.activeTabId) },
      { icon: '<span style="color:#cbd5e1">&#128203;</span>', label: 'Copy all output', onClick: () => copyTabAllOutput(state.activeTabId) },
      { sep: true },
      { icon: '<span style="color:#facc15">&#128196;</span>', label: 'Open current log file', onClick: () => openTabLogFile(state.activeTabId) },
      { icon: '<span style="color:#93c5fd">&#128194;</span>', label: 'Open logs folder', onClick: () => openLogsFolder() }
    ]);
  });
  document.getElementById('btn-status-save-output')?.addEventListener('click', () => {
    saveTabOutputToFile(state.activeTabId);
  });
  document.getElementById('btn-set-check-update')?.addEventListener('click', () => {
    checkAppUpdates(false);
  });
  document.getElementById('btn-update-dismiss')?.addEventListener('click', () => {
    document.getElementById('update-banner')?.classList.add('hidden');
  });
  document.getElementById('btn-update-download')?.addEventListener('click', () => {
    const url = document.getElementById('btn-update-download')?.dataset.url;
    if (url) window.mobaApi.app.openExternal(url);
  });
  initNetToolsHelpers();
}

async function checkAppUpdates(silent = false) {
  const statusEl = document.getElementById('set-update-status');
  const btn = document.getElementById('btn-set-check-update');
  if (!silent && statusEl) statusEl.textContent = 'Checking GitHub Releases...';
  if (!silent && btn) btn.disabled = true;
  try {
    const res = await window.mobaApi.app.checkUpdate();
    if (!res?.ok) {
      if (!silent) {
        const msg = res?.error || 'Could not check for updates.';
        if (statusEl) statusEl.textContent = msg;
        els.statusText.textContent = `Update check: ${msg}`;
      }
      return;
    }
    if (res.hasUpdate) {
      const banner = document.getElementById('update-banner');
      const txt = document.getElementById('update-banner-text');
      const dlBtn = document.getElementById('btn-update-download');
      if (txt) txt.textContent = `NovaX v${res.latestVersion} is available (current: v${res.currentVersion}).`;
      if (dlBtn) dlBtn.dataset.url = res.downloadUrl || res.releaseUrl || '';
      banner?.classList.remove('hidden');
      if (statusEl) statusEl.textContent = `Update available: v${res.latestVersion} (current: v${res.currentVersion})`;
      els.statusText.textContent = `NovaX v${res.latestVersion} is available.`;
    } else if (!silent) {
      const msg = `You are using the latest version (v${res.currentVersion}).`;
      if (statusEl) statusEl.textContent = msg;
      els.statusText.textContent = msg;
    }
  } finally {
    if (!silent && btn) btn.disabled = false;
  }
}

async function init() {
  setupEvents();
  initMiscUiHelpers();
  state.settings = await window.mobaApi.settings.get();
  state.expandedFolders = new Set(Array.isArray(state.settings?.expandedFolders) ? state.settings.expandedFolders : []);
  state.presets = await window.mobaApi.presets.get();
  applyGlobalUiSettings();
  state.credStatus = await window.mobaApi.credentials.status();
  state.sessions = await window.mobaApi.sessions.list();
  state.folders = await window.mobaApi.folders.list();
  state.folderIcons = await window.mobaApi.folders.icons();
  state.customIcons = await window.mobaApi.customIcons.list();
  state.credentials = state.credStatus.unlocked ? await window.mobaApi.credentials.list() : [];
  state.tunnels = await window.mobaApi.tunnels.list();
  state.snippets = await window.mobaApi.snippets.list();
  state.localShells = (await window.mobaApi.shells?.list?.()) || getDetectedLocalShells();
  populateLocalShellSelects();
  state.highlightRuleSets = await window.mobaApi.highlights.list();
  invalidateHighlightCache();
  populateHighlightDropdowns();
  updateHighlightQuickPill();
  initHighlightUiEvents();
  updateTunnelToolbarBadge();
  renderSnippetsList();
  renderSidebarVault();

  window.mobaApi.credentials.onLocked?.((payload) => {
    applyLockedVaultState(payload);
  });
  for (const evt of ['keydown', 'mousedown', 'wheel', 'touchstart']) {
    window.addEventListener(evt, recordUserActivity, { passive: true });
  }
  setInterval(() => {
    if (!state.credStatus?.hasMasterPassword || !state.credStatus?.unlocked) return;
    const mins = Number(state.settings?.masterAutoLockMinutes ?? 15);
    if (!mins || mins <= 0) return;
    if (Date.now() - getLastUserActivityTs() >= mins * 60000) {
      lockMasterVaultNow();
    }
  }, 15000);

  updateMasterStatusText();
  renderSessions();
  renderTabs();
  updateStatusBar();
  drawCpuSparkline();
  pollRemoteMonitor();
  setInterval(pollRemoteMonitor, 3000);
  setTimeout(() => checkAppUpdates(true), 2500);

  if (state.credStatus?.hasMasterPassword && !state.credStatus?.unlocked) {
    openMasterPassModal('unlock');
  }
}

init();
