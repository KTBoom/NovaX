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

function renderSessionIconHtml(sessionOrIcon, fallbackType = 'ssh') {
  const iconVal = typeof sessionOrIcon === 'string'
    ? sessionOrIcon
    : (sessionOrIcon?.icon || '');

  if (iconVal && iconVal.startsWith('data:image/')) {
    return `<span class="session-icon-slot"><img class="session-custom-img" src="${iconVal}" alt="" /></span>`;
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

  if (iconVal.startsWith('data:image/')) {
    return `<span class="folder-composite-slot">${buildFolderSvgHtml('folder-blue', isOpen)}<span class="folder-badge-overlay"><img src="${iconVal}" alt="" /></span></span>`;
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

let confirmModalQueue = Promise.resolve();

function showConfirmModal({
  title = 'Confirm',
  message = '',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  danger = false
} = {}) {
  const run = () => new Promise((resolve) => {
    const modal = document.getElementById('confirm-modal');
    const titleEl = document.getElementById('confirm-modal-title');
    const msgEl = document.getElementById('confirm-modal-message');
    const okBtn = document.getElementById('btn-confirm-ok');
    const cancelBtn = document.getElementById('btn-confirm-cancel');
    const closeBtn = document.getElementById('btn-confirm-close');

    if (!modal || !titleEl || !msgEl || !okBtn || !cancelBtn || !closeBtn) {
      resolve(false);
      return;
    }

    const prevFocused = document.activeElement;
    titleEl.textContent = title;
    msgEl.textContent = String(message ?? '');
    okBtn.textContent = confirmText;
    cancelBtn.textContent = cancelText;
    modal.classList.toggle('is-danger', Boolean(danger));
    okBtn.classList.toggle('danger', Boolean(danger));
    okBtn.classList.toggle('primary', !danger);
    modal.classList.remove('hidden');

    let settled = false;
    const finish = (accepted) => {
      if (settled) return;
      settled = true;
      modal.classList.add('hidden');
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      closeBtn.removeEventListener('click', onCancel);
      modal.removeEventListener('click', onBackdrop);
      window.removeEventListener('keydown', onKeyDown, true);

      if (prevFocused && typeof prevFocused.focus === 'function' && document.contains(prevFocused)) {
        try { prevFocused.focus(); } catch {}
      } else {
        const hasOpenModal = Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));
        if (!hasOpenModal) {
          getTab(state.activeTabId)?.term?.focus();
        }
      }
      resolve(Boolean(accepted));
    };

    const onOk = () => finish(true);
    const onCancel = () => finish(false);
    const onBackdrop = (e) => {
      if (e.target === modal) finish(false);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish(false);
      } else if (e.key === 'Enter') {
        if (document.activeElement === cancelBtn || document.activeElement === closeBtn) {
          e.preventDefault();
          e.stopImmediatePropagation();
          finish(false);
        } else {
          e.preventDefault();
          e.stopImmediatePropagation();
          finish(true);
        }
      }
    };

    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    closeBtn.addEventListener('click', onCancel);
    modal.addEventListener('click', onBackdrop);
    window.addEventListener('keydown', onKeyDown, true);

    if (danger) cancelBtn.focus();
    else okBtn.focus();
  });

  const next = confirmModalQueue.then(run, run);
  confirmModalQueue = next.catch(() => {});
  return next;
}

function showToast(message, type = 'info', durationMs = 4500) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const safeType = type === 'error' || type === 'warn' ? type : 'info';
  while (container.children.length >= 4) {
    container.firstElementChild?.remove();
  }

  const toast = document.createElement('div');
  toast.className = `novax-toast toast-${safeType}`;
  toast.setAttribute('role', safeType === 'error' ? 'alert' : 'status');

  const ico = document.createElement('span');
  ico.className = 'novax-toast-ico';
  ico.textContent = safeType === 'error' ? '✕' : safeType === 'warn' ? '⚠' : 'ℹ';

  const msg = document.createElement('span');
  msg.className = 'novax-toast-msg';
  msg.textContent = String(message ?? '');

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'novax-toast-close';
  closeBtn.setAttribute('aria-label', 'Dismiss notification');
  closeBtn.textContent = '✕';

  toast.appendChild(ico);
  toast.appendChild(msg);
  toast.appendChild(closeBtn);
  container.appendChild(toast);

  let dismissed = false;
  let timer = null;
  let remaining = Math.max(1500, Number(durationMs) || 4500);
  let startedAt = Date.now();

  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    clearTimeout(timer);
    toast.classList.add('is-leaving');
    setTimeout(() => { toast.remove(); }, 160);
  };

  const startTimer = (ms) => {
    clearTimeout(timer);
    startedAt = Date.now();
    timer = setTimeout(dismiss, Math.max(1500, ms));
  };

  closeBtn.addEventListener('click', dismiss);
  toast.addEventListener('mouseenter', () => {
    clearTimeout(timer);
    remaining = Math.max(1500, remaining - (Date.now() - startedAt));
  });
  toast.addEventListener('mouseleave', () => {
    if (!dismissed) startTimer(remaining);
  });

  startTimer(remaining);
}

function askInputModal({ title = 'Input', label = 'Value', defaultValue = '', placeholder = '' }) {
  return new Promise((resolve) => {
    const prevFocused = document.activeElement;
    const closeBtn = document.getElementById('btn-input-close');
    const cancelBtn = document.getElementById('btn-input-cancel');

    els.inputModalTitle.textContent = title;
    els.inputModalLabel.textContent = label;
    els.inputModalField.value = defaultValue;
    els.inputModalField.placeholder = placeholder;
    els.inputModal.classList.remove('hidden');
    els.inputModalField.focus();
    els.inputModalField.select();

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      els.inputModal.classList.add('hidden');
      els.inputModalForm.removeEventListener('submit', onSubmit);
      closeBtn?.removeEventListener('click', onCancel);
      cancelBtn?.removeEventListener('click', onCancel);
      els.inputModal.removeEventListener('click', onBackdrop);
      window.removeEventListener('keydown', onKeyDown, true);

      if (prevFocused && typeof prevFocused.focus === 'function' && document.contains(prevFocused)) {
        try { prevFocused.focus(); } catch {}
      } else {
        const hasOpenModal = Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));
        if (!hasOpenModal) {
          getTab(state.activeTabId)?.term?.focus();
        }
      }
      resolve(result);
    };

    const onSubmit = (e) => {
      e.preventDefault();
      const val = els.inputModalField.value.trim();
      finish(val || null);
    };
    const onCancel = () => finish(null);
    const onBackdrop = (e) => {
      if (e.target === els.inputModal) finish(null);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish(null);
      }
    };

    els.inputModalForm.addEventListener('submit', onSubmit);
    closeBtn?.addEventListener('click', onCancel);
    cancelBtn?.addEventListener('click', onCancel);
    els.inputModal.addEventListener('click', onBackdrop);
    window.addEventListener('keydown', onKeyDown, true);
  });
}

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
        || (!e.shiftKey && (k === 'w' || k === 't' || k === 'f' || k === 'b'))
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

  // Honor Lock terminal title setting on OSC title changes
  term.onTitleChange((oscTitle) => {
    const clean = (oscTitle || '').trim();
    if (!clean || tab.sessionConfig?.lockTitle) return;
    tab.title = clean;
    renderTabs();
    if (tab.id === state.activeTabId && els.panes[0]?.title) {
      els.panes[0].title.textContent = `1. ${tab.title}`;
    }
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

// Export & Import Sessions (.json)
async function handleExportSessions() {
  const res = await window.mobaApi.sessions.exportFile();
  if (res?.ok) {
    els.statusText.textContent = `Exported ${res.count} sessions to ${res.filePath}`;
  }
}

async function handleImportSessions() {
  if (isVaultLocked()) {
    openMasterPassModal('unlock', () => handleImportSessions());
    return;
  }
  const res = await window.mobaApi.sessions.importFile();
  if (res?.ok && res.sessions) {
    state.sessions = res.sessions;
    renderSessions();
    els.statusText.textContent = `Imported ${res.importedCount} sessions successfully`;
  }
}

async function duplicateSession(session) {
  const copy = {
    ...session,
    id: `sess-${Date.now()}`,
    name: `${session.name} (Copy)`
  };
  state.sessions = await window.mobaApi.sessions.save(copy);
  renderSessions();
}

function updateFolderModalIconPreview() {
  const iconInput = document.getElementById('folder-modal-icon');
  const preview = document.getElementById('folder-icon-preview');
  if (preview && iconInput) {
    preview.innerHTML = renderFolderIconHtml(iconInput.value, false);
  }
}

function normalizeFolderPathClient(raw) {
  return String(raw || '')
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => seg.trim())
    .filter(Boolean)
    .join('/');
}

function openFolderModal(oldName = '', parentFolder = '') {
  const modal = document.getElementById('folder-modal');
  const titleEl = document.getElementById('folder-modal-title');
  const oldInput = document.getElementById('folder-modal-oldname');
  const parentInput = document.getElementById('folder-modal-parent');
  const parentHint = document.getElementById('folder-modal-parent-hint');
  const nameInput = document.getElementById('folder-modal-name');
  const iconInput = document.getElementById('folder-modal-icon');
  if (!modal) return;

  const cleanOld = normalizeFolderPathClient(oldName);
  const derivedParent = cleanOld
    ? (cleanOld.includes('/') ? cleanOld.slice(0, cleanOld.lastIndexOf('/')) : '')
    : normalizeFolderPathClient(parentFolder);
  const leafName = cleanOld
    ? (cleanOld.includes('/') ? cleanOld.slice(cleanOld.lastIndexOf('/') + 1) : cleanOld)
    : '';

  if (titleEl) {
    titleEl.textContent = cleanOld
      ? 'Edit folder'
      : (derivedParent ? `New subfolder` : 'New folder');
  }
  if (oldInput) oldInput.value = cleanOld;
  if (parentInput) parentInput.value = derivedParent;
  if (parentHint) {
    parentHint.textContent = derivedParent ? `Inside folder: ${derivedParent}` : '';
    parentHint.classList.toggle('hidden', !derivedParent);
  }
  if (nameInput) nameInput.value = leafName;
  if (iconInput) iconInput.value = cleanOld ? (state.folderIcons?.[cleanOld] || 'folder') : 'folder';
  updateFolderModalIconPreview();
  modal.classList.remove('hidden');
  nameInput?.focus();
  nameInput?.select();
}

function closeFolderModal() {
  document.getElementById('folder-modal')?.classList.add('hidden');
}

function createNewFolderFlow(parentFolder = '') {
  openFolderModal('', parentFolder);
}

function renameFolderFlow(oldName) {
  openFolderModal(oldName);
}

async function deleteFolderFlow(folderName, deleteSessions = false) {
  const msg = deleteSessions
    ? `Delete folder "${folderName}" and all sessions inside it?`
    : `Delete folder "${folderName}"?`;
  const ok = await showConfirmModal({
    title: 'Delete Folder',
    message: msg,
    confirmText: 'Delete',
    danger: true
  });
  if (!ok) return;
  const res = await window.mobaApi.folders.delete(folderName, deleteSessions);
  state.sessions = res.sessions;
  state.folders = res.folders;
  if (res.folderIcons) state.folderIcons = res.folderIcons;
  renderSessions();
}

async function moveSessionToFolderFlow(session, targetFolder) {
  const folder = targetFolder || await askInputModal({
    title: 'Move Session to Folder',
    label: `Destination folder for "${session.name}"`,
    defaultValue: session.folder || 'General'
  });
  if (!folder) return;
  const res = await window.mobaApi.sessions.moveToFolder(session.id, folder);
  state.sessions = res.sessions;
  state.folders = res.folders;
  state.expandedFolders.add(folder);
  persistExpandedFolders();
  renderSessions();
}

function renderSessions() {
  const sidebarQuery = els.sessionFilter.value.trim().toLowerCase();
  const homeQuery = (els.homeSessionSearch?.value || '').trim().toLowerCase();

  const filteredTree = state.sessions.filter((s) =>
    `${s.name} ${s.folder || ''} ${s.host || ''}`.toLowerCase().includes(sidebarQuery)
  );

  const rootFoldersMap = new Map();
  const rootItems = [];

  const ensureFolderNode = (rawPath) => {
    const clean = normalizeFolderPathClient(rawPath);
    if (!clean) return null;
    const parts = clean.split('/');
    let curMap = rootFoldersMap;
    let acc = '';
    let node = null;
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      if (!curMap.has(part)) {
        curMap.set(part, {
          fullPath: acc,
          leafName: part,
          subfolders: new Map(),
          sessions: []
        });
      }
      node = curMap.get(part);
      curMap = node.subfolders;
    }
    return node;
  };

  // Seed all persisted folders (including empty & nested ones) when not filtering
  if (!sidebarQuery) {
    for (const f of state.folders) {
      if (f) ensureFolderNode(f);
    }
  }
  for (const s of filteredTree) {
    const folder = normalizeFolderPathClient(s.folder || '');
    if (!folder) {
      rootItems.push(s);
    } else {
      const fNode = ensureFolderNode(folder);
      if (fNode) fNode.sessions.push(s);
    }
  }

  const naturalCmp = (a, b) =>
    String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' });

  const sortFolderMapRecursively = (folderMap) => {
    const sortedEntries = [...folderMap.entries()].sort((a, b) => naturalCmp(a[1].leafName, b[1].leafName));
    folderMap.clear();
    for (const [k, node] of sortedEntries) {
      node.sessions.sort((a, b) => naturalCmp(a.name, b.name));
      sortFolderMapRecursively(node.subfolders);
      folderMap.set(k, node);
    }
  };
  sortFolderMapRecursively(rootFoldersMap);
  rootItems.sort((a, b) => naturalCmp(a.name, b.name));

  const existingIdSet = new Set(state.sessions.map((s) => s.id));
  for (const id of [...state.selectedSessionIds]) {
    if (!existingIdSet.has(id)) state.selectedSessionIds.delete(id);
  }
  if (state.selectedSessionId && !existingIdSet.has(state.selectedSessionId)) {
    state.selectedSessionId = [...state.selectedSessionIds][0] || null;
  }
  if (state.selectedSessionIds.size === 0 && !state.selectedSessionId && state.sessions.length > 0 && state._didInitSelection !== true) {
    const defaultSel = state.sessions[0];
    state.selectedSessionId = defaultSel.id;
    state.selectedSessionIds = new Set([defaultSel.id]);
    state._didInitSelection = true;
  }

  const visibleSessionIds = [];
  const collectVisibleFromNode = (node) => {
    if (!state.expandedFolders.has(node.fullPath)) return;
    for (const childNode of node.subfolders.values()) {
      collectVisibleFromNode(childNode);
    }
    for (const s of node.sessions) {
      visibleSessionIds.push(s.id);
    }
  };
  for (const topNode of rootFoldersMap.values()) {
    collectVisibleFromNode(topNode);
  }
  for (const s of rootItems) {
    visibleSessionIds.push(s.id);
  }

  const escapeHtml = (str) => String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  const buildSessionItemEl = (s) => {
    const isSelected = state.selectedSessionIds.has(s.id);
    const isConnected = state.tabs.some((t) =>
      t.status === 'connected' && (
        (s.id && t.sessionConfig?.id === s.id)
        || (s.host && t.sessionConfig?.host === s.host && (t.sessionConfig?.username || '') === (s.username || '') && (t.protocol || 'ssh') === (s.type || 'ssh'))
      )
    );
    const itemEl = document.createElement('div');
    itemEl.className = `session-item ${isSelected ? 'selected' : ''}`;
    itemEl.draggable = true;
    if (s.comments && s.comments.trim()) {
      itemEl.dataset.novaxHint = `<b>${escapeHtml(s.name)}</b><br>${escapeHtml(s.comments.trim()).replace(/\r?\n/g, '<br>')}`;
    }
    const badgeHtml = renderSessionIconHtml(s);
    itemEl.innerHTML = `
      <div class="session-meta">
        ${badgeHtml}
        <span class="session-name"></span>
        ${isConnected ? '<span class="session-active-dot" title="Active session"></span>' : ''}
      </div>
    `;
    itemEl.querySelector('.session-name').textContent = s.name;

    itemEl.addEventListener('dragstart', (e) => {
      if (!state.selectedSessionIds.has(s.id)) {
        state.selectedSessionIds = new Set([s.id]);
        state.selectedSessionId = s.id;
      }
      const dragIds = [...state.selectedSessionIds];
      e.dataTransfer?.setData('application/x-moba-sessions', JSON.stringify(dragIds));
      e.dataTransfer?.setData('text/plain', s.id);
      e.dataTransfer.effectAllowed = 'move';
    });

    itemEl.addEventListener('click', (e) => {
      if (e.shiftKey && state.selectedSessionId) {
        const anchorIdx = visibleSessionIds.indexOf(state.selectedSessionId);
        const targetIdx = visibleSessionIds.indexOf(s.id);
        if (anchorIdx >= 0 && targetIdx >= 0) {
          const [lo, hi] = anchorIdx < targetIdx ? [anchorIdx, targetIdx] : [targetIdx, anchorIdx];
          const rangeIds = visibleSessionIds.slice(lo, hi + 1);
          if (e.ctrlKey || e.metaKey) {
            for (const rid of rangeIds) state.selectedSessionIds.add(rid);
          } else {
            state.selectedSessionIds = new Set(rangeIds);
          }
        } else {
          state.selectedSessionIds = new Set([s.id]);
          state.selectedSessionId = s.id;
        }
      } else if (e.ctrlKey || e.metaKey) {
        if (state.selectedSessionIds.has(s.id)) {
          state.selectedSessionIds.delete(s.id);
          if (state.selectedSessionId === s.id) {
            state.selectedSessionId = [...state.selectedSessionIds].pop() || null;
          }
        } else {
          state.selectedSessionIds.add(s.id);
          state.selectedSessionId = s.id;
        }
      } else {
        state.selectedSessionIds = new Set([s.id]);
        state.selectedSessionId = s.id;
      }
      renderSessions();
    });
    itemEl.addEventListener('dblclick', () => createTerminalTab(s));

    itemEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!state.selectedSessionIds.has(s.id)) {
        state.selectedSessionIds = new Set([s.id]);
        state.selectedSessionId = s.id;
        renderSessions();
      }

      const selectedList = state.sessions.filter((x) => state.selectedSessionIds.has(x.id));
      const targets = selectedList.length > 0 ? selectedList : [s];
      const count = targets.length;
      const isMulti = count > 1;

      const pasteItem = {
        icon: '<span style="color:#cbd5e1">&#128203;</span>',
        label: state.copiedSessionName
          ? `Paste settings from "${state.copiedSessionName}" session`
          : 'Paste session settings',
        disabled: !state.copiedSessionSettings,
        onClick: async () => {
          if (!state.copiedSessionSettings) return;
          const template = JSON.parse(JSON.stringify(state.copiedSessionSettings));
          const updatedBatch = targets.map((sess) => ({
            ...sess,
            ...template,
            id: sess.id,
            name: sess.name,
            folder: sess.folder,
            host: sess.host,
            icon: sess.icon,
            comments: sess.comments
          }));
          state.sessions = await window.mobaApi.sessions.saveMany(updatedBatch);
          renderSessions();
          els.statusText.textContent = isMulti
            ? `Pasted session settings into ${updatedBatch.length} selected sessions.`
            : `Pasted session settings into "${s.name}".`;
        }
      };

      if (isMulti) {
        showContextMenu(e.clientX, e.clientY, [
          {
            icon: '<span style="color:#facc15">&#9733;</span>',
            label: `Execute these ${count} sessions`,
            onClick: () => {
              targets.forEach((sess, idx) => createTerminalTab(sess, idx < targets.length - 1));
            }
          },
          {
            icon: '<span style="color:#4ade80">&#9881;</span>',
            label: `Bulk edit these ${count} sessions...`,
            onClick: () => openBulkEditModal({ sessionIds: targets.map((x) => x.id) })
          },
          { sep: true },
          {
            icon: '<span style="color:#f87171">&#128465;</span>',
            label: 'Delete sessions',
            onClick: async () => {
              const ok = await showConfirmModal({
                title: 'Delete Sessions',
                message: `Delete ${targets.length} selected session(s)?`,
                confirmText: 'Delete',
                danger: true
              });
              if (!ok) return;
              state.sessions = await window.mobaApi.sessions.deleteMany(targets.map((x) => x.id));
              state.selectedSessionIds.clear();
              renderSessions();
            }
          },
          { sep: true },
          pasteItem
        ]);
        return;
      }

      showContextMenu(e.clientX, e.clientY, [
        {
          icon: '<span style="color:#facc15">&#9733;</span>',
          label: 'Execute',
          onClick: () => createTerminalTab(s)
        },
        {
          icon: '<span style="color:#cbd5e1">&#128100;</span>',
          label: 'Connect as...',
          onClick: async () => {
            const user = await askInputModal({
              title: 'Connect as...',
              label: `Username for ${s.host || s.name}:`,
              defaultValue: s.username || 'root'
            });
            if (!user) return;
            createTerminalTab({ ...s, username: user.trim() });
          }
        },
        {
          icon: '<span style="color:#f59e0b">&#128193;</span>',
          label: 'SFTP session',
          onClick: () => createTerminalTab({ ...s, type: 'sftp', browserType: 'sftp', name: `${s.name} (SFTP)` })
        },
        {
          icon: '<span style="color:#38bdf8">&#128225;</span>',
          label: 'Ping host',
          onClick: () => {
            const target = s.host || '127.0.0.1';
            createTerminalTab({
              type: 'local',
              name: `Ping ${target}`,
              shell: 'cmd.exe',
              startupCmd: `ping ${target}`
            });
          }
        },
        { sep: true },
        {
          icon: '<span style="color:#93c5fd">&#9998;</span>',
          label: 'Rename session',
          onClick: async () => {
            const newName = await askInputModal({
              title: 'Rename session',
              label: 'New session name:',
              defaultValue: s.name
            });
            if (!newName || !newName.trim()) return;
            state.sessions = await window.mobaApi.sessions.save({ ...s, name: newName.trim() });
            renderSessions();
          }
        },
        {
          icon: '<span style="color:#60a5fa">&#9881;</span>',
          label: 'Edit session',
          onClick: () => openSessionModal(s)
        },
        {
          icon: '<span style="color:#f87171">&#128465;</span>',
          label: 'Delete session',
          onClick: async () => {
            const ok = await showConfirmModal({
              title: 'Delete Session',
              message: `Delete session "${s.name || s.host || 'Untitled'}"?`,
              confirmText: 'Delete',
              danger: true
            });
            if (!ok) return;
            state.sessions = await window.mobaApi.sessions.delete(s.id);
            state.selectedSessionIds.delete(s.id);
            renderSessions();
          }
        },
        {
          icon: '<span style="color:#fbbf24">&#128273;</span>',
          label: 'Duplicate session',
          onClick: () => duplicateSession(s)
        },
        { sep: true },
        {
          icon: '<span style="color:#60a5fa">&#128203;</span>',
          label: 'Copy session settings',
          onClick: async () => {
            const { id, name, folder, host, icon, comments, ...settingsOnly } = s;
            state.copiedSessionSettings = JSON.parse(JSON.stringify(settingsOnly));
            state.copiedSessionName = s.name;
            try {
              await navigator.clipboard.writeText(JSON.stringify(settingsOnly, null, 2));
            } catch {}
            els.statusText.textContent = `Copied "${s.name}" settings.`;
          }
        },
        pasteItem
      ]);
    });

    return itemEl;
  };

  const collectSubtreeSessions = (node, out = []) => {
    for (const sub of node.subfolders.values()) {
      collectSubtreeSessions(sub, out);
    }
    for (const s of node.sessions) {
      out.push(s);
    }
    return out;
  };

  const buildFolderGroupEl = (node) => {
    const folder = node.fullPath;
    const allItems = collectSubtreeSessions(node, []);
    const isCollapsed = !state.expandedFolders.has(folder);
    const groupEl = document.createElement('div');
    groupEl.className = `folder-group ${isCollapsed ? 'collapsed' : ''}`;
    const chevronSvg = isCollapsed
      ? '<svg viewBox="0 0 12 12" width="11" height="11"><path d="M4 2.2L8.2 6 4 9.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      : '<svg viewBox="0 0 12 12" width="11" height="11"><path d="M2.2 4.2L6 8.2 9.8 4.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    groupEl.innerHTML = `
      <div class="folder-header" draggable="true">
        <span class="folder-chevron">${chevronSvg}</span>
        <span class="folder-icon">${renderFolderIconHtml(folder, true, isCollapsed)}</span>
        <span class="folder-name"></span>
      </div>
      <div class="folder-children"></div>
    `;
    const headerEl = groupEl.querySelector('.folder-header');
    headerEl.querySelector('.folder-name').textContent = node.leafName;

    headerEl.addEventListener('dragstart', (e) => {
      e.stopPropagation();
      e.dataTransfer?.setData('application/x-moba-folder', folder);
      e.dataTransfer.effectAllowed = 'move';
    });

    headerEl.addEventListener('click', () => {
      if (state.expandedFolders.has(folder)) state.expandedFolders.delete(folder);
      else state.expandedFolders.add(folder);
      persistExpandedFolders();
      renderSessions();
    });

    // Right-click Context Menu on Folder
    headerEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const pasteLabel = state.copiedSessionName
        ? `Paste settings from "${state.copiedSessionName}" session`
        : 'Paste session settings';

      showContextMenu(e.clientX, e.clientY, [
        {
          icon: '<span style="color:#38bdf8">&#128421;</span>',
          label: 'New session',
          onClick: () => openSessionModal({ folder }, 'ssh')
        },
        {
          icon: '<span style="color:#93c5fd">&#128193;</span>',
          label: 'New folder',
          onClick: () => createNewFolderFlow(folder)
        },
        {
          icon: '<span style="color:#60a5fa">&#9881;</span>',
          label: 'Edit folder',
          onClick: () => renameFolderFlow(folder)
        },
        {
          icon: '<span style="color:#f87171">&#128465;</span>',
          label: 'Delete folder',
          onClick: () => deleteFolderFlow(folder, true)
        },
        { sep: true },
        {
          icon: '<span style="color:#facc15">&#128194;</span>',
          label: 'Import sessions into this folder',
          onClick: async () => {
            if (isVaultLocked()) {
              openMasterPassModal('unlock', async () => {
                const res = await window.mobaApi.sessions.importFile({ targetFolder: folder });
                if (res?.ok) {
                  state.sessions = res.sessions;
                  if (res.folders) state.folders = res.folders;
                  renderSessions();
                }
              });
              return;
            }
            const res = await window.mobaApi.sessions.importFile({ targetFolder: folder });
            if (res?.ok) {
              state.sessions = res.sessions;
              if (res.folders) state.folders = res.folders;
              state.expandedFolders.add(folder);
              persistExpandedFolders();
              renderSessions();
              els.statusText.textContent = `Imported ${res.importedCount} session(s) into "${folder}".`;
            }
          }
        },
        {
          icon: '<span style="color:#fb923c">&#128190;</span>',
          label: 'Export sessions from this folder',
          disabled: allItems.length === 0,
          onClick: async () => {
            const res = await window.mobaApi.sessions.exportFile({ folder });
            if (res?.ok) {
              els.statusText.textContent = `Exported ${res.count} session(s) from "${folder}" to ${res.filePath}`;
            }
          }
        },
        { sep: true },
        {
          icon: '<span style="color:#818cf8">&#10145;</span>',
          label: 'Execute all sessions from this folder',
          disabled: allItems.length === 0,
          onClick: () => {
            allItems.forEach((sess, idx) => {
              createTerminalTab(sess, idx < allItems.length - 1);
            });
          }
        },
        {
          icon: '<span style="color:#4ade80">&#9881;</span>',
          label: 'Bulk edit sessions in this folder...',
          disabled: allItems.length === 0,
          onClick: () => openBulkEditModal({ folder })
        },
        { sep: true },
        {
          icon: '<span style="color:#cbd5e1">&#128203;</span>',
          label: pasteLabel,
          disabled: !state.copiedSessionSettings || allItems.length === 0,
          onClick: async () => {
            if (!state.copiedSessionSettings || allItems.length === 0) return;
            const template = JSON.parse(JSON.stringify(state.copiedSessionSettings));
            const updatedBatch = allItems.map((sess) => ({
              ...sess,
              ...template,
              id: sess.id,
              name: sess.name,
              folder: sess.folder,
              host: sess.host,
              icon: sess.icon,
              comments: sess.comments
            }));
            state.sessions = await window.mobaApi.sessions.saveMany(updatedBatch);
            renderSessions();
            els.statusText.textContent = `Pasted settings from "${state.copiedSessionName || 'copied session'}" into ${updatedBatch.length} session(s) in "${folder}".`;
          }
        }
      ]);
    });

    // Drag & Drop target on Folder Header / Group (supports both sessions and folders!)
    groupEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      groupEl.classList.add('drop-target');
    });
    groupEl.addEventListener('dragleave', (e) => {
      e.stopPropagation();
      if (!groupEl.contains(e.relatedTarget)) {
        groupEl.classList.remove('drop-target');
      }
    });
    groupEl.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      groupEl.classList.remove('drop-target');

      const draggedFolder = e.dataTransfer?.getData('application/x-moba-folder');
      if (draggedFolder) {
        if (draggedFolder === folder || folder.startsWith(`${draggedFolder}/`)) return;
        const leaf = draggedFolder.includes('/')
          ? draggedFolder.slice(draggedFolder.lastIndexOf('/') + 1)
          : draggedFolder;
        const destPath = `${folder}/${leaf}`;
        if (destPath === draggedFolder) return;
        const res = await window.mobaApi.folders.rename(draggedFolder, destPath);
        if (res) {
          state.sessions = res.sessions;
          state.folders = res.folders;
          if (res.folderIcons) state.folderIcons = res.folderIcons;
          state.expandedFolders.add(folder);
          persistExpandedFolders();
          renderSessions();
        }
        return;
      }

      let ids = [];
      const multiRaw = e.dataTransfer?.getData('application/x-moba-sessions');
      if (multiRaw) {
        try { ids = JSON.parse(multiRaw); } catch {}
      }
      if (!ids.length) {
        const singleId = e.dataTransfer?.getData('text/plain');
        if (singleId) ids = [singleId];
      }
      if (!ids.length) return;
      const res = await window.mobaApi.sessions.moveManyToFolder(ids, folder);
      state.sessions = res.sessions;
      state.folders = res.folders;
      state.expandedFolders.add(folder);
      persistExpandedFolders();
      renderSessions();
    });

    const childrenEl = groupEl.querySelector('.folder-children');
    for (const subNode of node.subfolders.values()) {
      childrenEl.appendChild(buildFolderGroupEl(subNode));
    }
    for (const s of node.sessions) {
      childrenEl.appendChild(buildSessionItemEl(s));
    }
    if (node.subfolders.size === 0 && node.sessions.length === 0) {
      const emptyHint = document.createElement('div');
      emptyHint.className = 'folder-empty-hint';
      emptyHint.textContent = '(empty — drag session here)';
      childrenEl.appendChild(emptyHint);
    }
    return groupEl;
  };

  els.sessionTree.innerHTML = '';
  for (const topNode of rootFoldersMap.values()) {
    els.sessionTree.appendChild(buildFolderGroupEl(topNode));
  }

  for (const s of rootItems) {
    els.sessionTree.appendChild(buildSessionItemEl(s));
  }

  const filteredHome = state.sessions.filter((s) =>
    `${s.name} ${s.folder || ''} ${s.host || ''}`.toLowerCase().includes(homeQuery)
  );

  els.welcomeSessionList.innerHTML = '';
  const emptyHintEl = document.getElementById('welcome-empty-hint');
  if (emptyHintEl) {
    emptyHintEl.classList.toggle('hidden', filteredHome.length > 0);
  }
  for (const s of filteredHome.slice(0, 9)) {
    const chip = document.createElement('button');
    chip.className = `welcome-session-chip ${s.id === state.selectedSessionId ? 'selected' : ''}`;
    const badgeHtml = renderSessionIconHtml(s);
    chip.innerHTML = `${badgeHtml}<span class="chip-title"></span>`;
    chip.querySelector('.chip-title').textContent = s.name;
    chip.addEventListener('click', () => createTerminalTab(s));
    chip.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showContextMenu(e.clientX, e.clientY, [
        {
          icon: '<span style="color:#facc15">&#9733;</span>',
          label: 'Connect session',
          onClick: () => createTerminalTab(s)
        },
        {
          icon: '<span style="color:#60a5fa">&#9881;</span>',
          label: 'Edit session...',
          onClick: () => openSessionModal(s)
        },
        {
          icon: '<span style="color:#fbbf24">&#128273;</span>',
          label: 'Duplicate session',
          onClick: () => duplicateSession(s)
        }
      ]);
    });
    els.welcomeSessionList.appendChild(chip);
  }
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
      : `<img src="${custom.dataUrl}" alt="" />`;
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

// Passwords & Credentials Manager
function renderCredentialDropdown(selectedId = '') {
  if (!els.fieldCredential) return;
  els.fieldCredential.innerHTML = '<option value=""></option>';
  const V = window.NovaXVaultUtils;
  for (const c of state.credentials) {
    if ((c.kind || 'credential') !== 'credential') continue;
    const opt = document.createElement('option');
    opt.value = c.id;
    const grp = V ? V.normalizeGroupPath(c.group, 'General') : (c.group || 'General');
    opt.textContent = grp && grp !== 'General' ? `[${grp}] ${c.name}` : `[${c.name}]`;
    if (c.id === selectedId) opt.selected = true;
    els.fieldCredential.appendChild(opt);
  }
}

let pendingMasterCallback = null;
let masterModalMode = 'unlock';
let lastUserActivityTs = Date.now();

function recordUserActivity() {
  lastUserActivityTs = Date.now();
}

function isVaultLocked() {
  return Boolean(state.credStatus?.hasMasterPassword && !state.credStatus?.unlocked);
}

function hasPlainSecrets(obj) {
  if (!obj || typeof obj !== 'object') return false;
  if (obj.password || obj.passphrase) return true;
  if (obj.proxy && obj.proxy.password) return true;
  if (Array.isArray(obj.jumpHosts) && obj.jumpHosts.some((j) => j && (j.password || j.passphrase))) return true;
  return false;
}

function scrubClientSessionSecrets(obj) {
  if (!obj || typeof obj !== 'object') return;
  delete obj.password;
  delete obj.passphrase;
  if (obj.proxy && typeof obj.proxy === 'object') {
    delete obj.proxy.password;
  }
  if (Array.isArray(obj.jumpHosts)) {
    for (const jh of obj.jumpHosts) {
      if (jh && typeof jh === 'object') {
        delete jh.password;
        delete jh.passphrase;
      }
    }
  }
}

function updateMasterStatusText() {
  const el = document.getElementById('set-master-status');
  const unlockedWithMp = Boolean(state.credStatus?.hasMasterPassword && state.credStatus?.unlocked);
  document.getElementById('btn-lock-master-pw')?.classList.toggle('hidden', !unlockedWithMp);
  document.getElementById('btn-cred-lock-now')?.classList.toggle('hidden', !unlockedWithMp);
  const hasAnyVaultEntry = Array.isArray(state.credentials) && state.credentials.length > 0;
  const showMpWarn = !state.credStatus?.hasMasterPassword && hasAnyVaultEntry;
  document.getElementById('vault-mp-warn')?.classList.toggle('hidden', !showMpWarn);
  document.getElementById('sb-vault-mp-warn')?.classList.toggle('hidden', !showMpWarn);
  if (!el) return;
  if (state.credStatus?.hasMasterPassword) {
    el.textContent = state.credStatus.unlocked
      ? 'Master Password: Enabled (all session & vault passwords encrypted with your Master Password, unlocked).'
      : 'Master Password: Enabled (all session & vault passwords encrypted with your Master Password, LOCKED).';
  } else {
    el.textContent = 'Master Password: Not set (passwords encrypted with portable AES-256-GCM; set Master Password for maximum security).';
  }
}

async function applyLockedVaultState(payload = null) {
  state.credStatus = { hasMasterPassword: true, unlocked: false };
  state.credentials = [];
  state.copiedSessionSettings = null;
  state.credShowPasswords = false;

  if (Array.isArray(payload?.sessions)) state.sessions = payload.sessions;
  else state.sessions = await window.mobaApi.sessions.list();

  if (payload?.presets) state.presets = payload.presets;
  else state.presets = await window.mobaApi.presets.get();

  if (Array.isArray(payload?.tunnels)) state.tunnels = payload.tunnels;
  else state.tunnels = await window.mobaApi.tunnels.list();

  for (const tab of state.tabs) {
    if (!tab.sessionConfig) continue;
    const saved = tab.sessionConfig.id ? state.sessions.find((s) => s.id === tab.sessionConfig.id) : null;
    if (hasPlainSecrets(tab.sessionConfig) || saved?.hasLockedSecret) {
      if (tab.sessionConfig.id || saved?.hasLockedSecret) {
        tab.needsUnlockForReconnect = true;
      }
      scrubClientSessionSecrets(tab.sessionConfig);
    }
  }

  document.getElementById('credentials-modal')?.classList.add('hidden');
  if (els.modal && !els.modal.classList.contains('hidden')) {
    closeSessionModal();
  }
  renderSessions();
  renderSidebarVault();
  updateMasterStatusText();
  if (els.statusText) {
    els.statusText.textContent = 'Master Password vault locked (active terminal tabs remain connected).';
  }
}

async function lockMasterVaultNow() {
  if (!state.credStatus?.hasMasterPassword || !state.credStatus?.unlocked) return;
  const res = await window.mobaApi.credentials.lock();
  if (res?.ok && res.hasMasterPassword && !res.unlocked) {
    await applyLockedVaultState(res);
  }
}

function resetSettingsSearch() {
  const q = document.getElementById('cfg-search');
  if (q) q.value = '';
  document.querySelectorAll('#settings-modal .cfg-hide').forEach((el) => el.classList.remove('cfg-hide'));
  document.querySelectorAll('#settings-modal .cfg-panel').forEach((p) => p.classList.remove('cfg-show'));
  document.getElementById('cfg-noresult')?.classList.add('hidden');
}

function filterSettings(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) {
    resetSettingsSearch();
    selectSettingsTab(state.settingsTab || 'general');
    return;
  }
  let hits = 0;
  document.querySelectorAll('#settings-modal .cfg-panel').forEach((panel) => {
    panel.classList.add('cfg-show');
    panel.querySelectorAll('.cfg-row').forEach((row) => {
      const hit = `${row.dataset.k || ''} ${row.textContent}`.toLowerCase().includes(q);
      row.classList.toggle('cfg-hide', !hit);
      if (hit) hits += 1;
    });
    panel.querySelectorAll('.cfg-card').forEach((card) => {
      card.classList.toggle('cfg-hide', !card.querySelector('.cfg-row:not(.cfg-hide)'));
    });
    panel.querySelectorAll('.cfg-linkcards, .cfg-secbar').forEach((el) => el.classList.add('cfg-hide'));
  });
  document.querySelectorAll('#settings-modal [data-settings-tab]').forEach((b) => b.classList.remove('active'));
  document.getElementById('cfg-noresult')?.classList.toggle('hidden', hits > 0);
}

function selectSettingsTab(target = 'general') {
  resetSettingsSearch();
  state.settingsTab = target;
  document.querySelectorAll('#settings-modal [data-settings-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.settingsTab === target);
  });
  document.querySelectorAll('#settings-modal .wiz-subpanel').forEach((p) => {
    p.classList.toggle('active', p.id === `settings-panel-${target}`);
  });
}

function populateSchemeDropdownElement(selectEl, selectedValue = 'Current global color theme') {
  if (!selectEl) return;
  const fixedNames = [
    'Current global color theme',
    ...Object.keys(BUILTIN_COLOR_SCHEMES),
    'Custom color theme'
  ];
  const customNames = Object.keys(state.settings?.customColorThemes || {})
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  const all = [...fixedNames, ...customNames];
  selectEl.innerHTML = '';
  for (const name of all) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    selectEl.appendChild(opt);
  }
  const normalizedSelected = (!selectedValue || selectedValue === 'dark')
    ? 'Current global color theme'
    : selectedValue;
  if (all.includes(normalizedSelected)) {
    selectEl.value = normalizedSelected;
  } else {
    selectEl.value = 'Current global color theme';
  }
}

function populateSessionSchemeSelect(selectedValue = 'Current global color theme') {
  populateSchemeDropdownElement(els.fieldScheme, selectedValue);
}

// Terminal Colors Selection Modal state & controller (TFormColorsSelector)
const termColorsUiState = {
  mode: 'global', // 'global' | 'session'
  baselineGlobalColors: null,
  workingColors: null,
  ansiSwatches: {}
};

function ensureAnsiSwatchesRendered() {
  const strip = document.getElementById('tc-ansi-strip');
  if (!strip || strip.children.length === 16) return;
  strip.innerHTML = '';
  const ansiKeys = MXTCOLOR_KEYS.slice(0, 16);
  for (const key of ansiKeys) {
    const label = document.createElement('label');
    label.className = 'tc-ansi-item';
    label.dataset.novaxHint = key;

    const inp = document.createElement('input');
    inp.type = 'color';
    inp.className = 'tc-native-color';
    inp.dataset.colorKey = key;

    const sw = document.createElement('span');
    sw.className = 'tc-swatch';

    inp.addEventListener('input', () => {
      handleIndividualColorPick(key, inp.value);
    });

    label.appendChild(inp);
    label.appendChild(sw);
    strip.appendChild(label);
    termColorsUiState.ansiSwatches[key] = { inp, sw };
  }
}

function renderTermColorsPreview() {
  const prev = document.getElementById('tc-live-preview');
  const nameEl = document.getElementById('tc-preview-name');
  if (!prev) return;
  const c = termColorsUiState.workingColors || DEFAULT_TERMINAL_COLORS;
  const sel = document.getElementById('tc-scheme-select');
  const curType = document.getElementById('tc-cursor-type')?.value || 'block';
  const boldAsBright = document.getElementById('tc-bold-bright')?.checked !== false;

  if (nameEl && sel) {
    nameEl.textContent = `Preview — ${sel.value || 'Custom color theme'}`;
  }
  prev.style.backgroundColor = c.BackgroundColour;
  prev.style.color = c.ForegroundColour;

  const isBlink = curType.startsWith('blinking_');
  const shapeCls = curType.includes('underline')
    ? 'tc-cur-underline'
    : curType.includes('line')
      ? 'tc-cur-line'
      : 'tc-cur-block';
  const curSpan = `<span class="${shapeCls} ${isBlink ? 'tc-cur-blink' : ''}" style="background:${c.CursorColour}"></span>`;
  const gCol = boldAsBright ? c.BoldGreen : c.Green;
  const bCol = boldAsBright ? c.BoldBlue : c.Blue;
  const yCol = boldAsBright ? c.BoldYellow : c.Yellow;
  const rCol = boldAsBright ? c.BoldRed : c.Red;
  const cCol = boldAsBright ? c.BoldCyan : c.Cyan;
  const fw = boldAsBright ? '700' : '600';

  prev.innerHTML = [
    `<span style="color:${gCol};font-weight:${fw}">root@prod-zbx01</span>:<span style="color:${bCol};font-weight:${fw}">/var/log</span># ls -la`,
    `drwxr-xr-x  4 root root  4096 Nov 28 13:45 <span style="color:${bCol};font-weight:${fw}">zabbix/</span>`,
    `-rw-r--r--  1 root root 18420 Nov 28 13:42 <span style="color:${cCol}">nginx.conf</span>`,
    `-rwxr-xr-x  1 root root  2048 Nov 28 12:10 <span style="color:${gCol}">deploy.sh*</span>`,
    `[<span style="color:${gCol};font-weight:${fw}">OK</span>] Service zabbix-agent2 active (10.251.63.115)`,
    `[<span style="color:${yCol};font-weight:${fw}">WARN</span>] Disk /var/log usage at 78%   [<span style="color:${rCol};font-weight:${fw}">ERROR</span>] 1 failed unit`,
    `<span style="color:${gCol};font-weight:${fw}">root@prod-zbx01</span>:<span style="color:${bCol};font-weight:${fw}">/var/log</span># systemctl status zabbix ${curSpan}`
  ].join('\n');
}

function renderTermColorsGallery() {
  const gallery = document.getElementById('tc-theme-gallery');
  const sel = document.getElementById('tc-scheme-select');
  if (!gallery || !sel) return;
  const activeVal = sel.value;
  gallery.innerHTML = '';

  const addGroup = (title, items) => {
    if (!items.length) return;
    const hdr = document.createElement('div');
    hdr.className = 'tc-gal-group';
    hdr.textContent = title;
    gallery.appendChild(hdr);

    for (const { name, pal } of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tc-gal-item ${name === activeVal ? 'active' : ''}`;
      btn.innerHTML = `
        <span class="tc-gal-name"></span>
        <span class="tc-gal-dots" style="background:${pal.BackgroundColour}">
          <span class="tc-gal-dot" style="background:${pal.BoldRed || pal.Red}"></span>
          <span class="tc-gal-dot" style="background:${pal.BoldGreen || pal.Green}"></span>
          <span class="tc-gal-dot" style="background:${pal.BoldBlue || pal.Blue}"></span>
        </span>
      `;
      btn.querySelector('.tc-gal-name').textContent = name;
      btn.addEventListener('click', () => {
        sel.value = name;
        sel.dispatchEvent(new Event('change'));
      });
      gallery.appendChild(btn);
    }
  };

  if (termColorsUiState.mode === 'session') {
    addGroup('Global', [{ name: 'Current global color theme', pal: termColorsUiState.baselineGlobalColors || getGlobalPalette() }]);
  }

  const modernSet = new Set(MODERN_SCHEME_NAMES);
  const classicItems = Object.entries(BUILTIN_COLOR_SCHEMES)
    .filter(([k]) => !modernSet.has(k))
    .map(([name, pal]) => ({ name, pal }));
  const modernItems = MODERN_SCHEME_NAMES
    .filter((k) => BUILTIN_COLOR_SCHEMES[k])
    .map((name) => ({ name, pal: BUILTIN_COLOR_SCHEMES[name] }));
  const customItems = Object.entries(state.settings?.customColorThemes || {})
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    .map(([name, pal]) => ({ name, pal: normalizePaletteObj(pal) }));

  addGroup('Built-in (9 themes)', classicItems);
  addGroup('Modern Dev (5 themes)', modernItems);
  if (customItems.length) {
    addGroup('Custom themes', customItems);
  }
  if (activeVal === 'Custom color theme') {
    addGroup('Unsaved', [{ name: 'Custom color theme', pal: termColorsUiState.workingColors || getGlobalPalette() }]);
  }
}

function syncTermColorsSwatches() {
  const c = termColorsUiState.workingColors || DEFAULT_TERMINAL_COLORS;
  const bgInp = document.getElementById('tc-col-bg');
  const bgSw = document.getElementById('tc-swatch-bg');
  const fgInp = document.getElementById('tc-col-fg');
  const fgSw = document.getElementById('tc-swatch-fg');
  const curInp = document.getElementById('tc-col-cursor');
  const curSw = document.getElementById('tc-swatch-cursor');

  if (bgInp) bgInp.value = c.BackgroundColour;
  if (bgSw) bgSw.style.backgroundColor = c.BackgroundColour;
  if (fgInp) fgInp.value = c.ForegroundColour;
  if (fgSw) fgSw.style.backgroundColor = c.ForegroundColour;
  if (curInp) curInp.value = c.CursorColour;
  if (curSw) curSw.style.backgroundColor = c.CursorColour;

  for (const key of MXTCOLOR_KEYS.slice(0, 16)) {
    const ref = termColorsUiState.ansiSwatches[key];
    if (ref) {
      ref.inp.value = c[key];
      ref.sw.style.backgroundColor = c[key];
    }
  }
  renderTermColorsPreview();
}

function findMatchingNamedScheme(pal) {
  for (const [name, schemePal] of Object.entries(BUILTIN_COLOR_SCHEMES)) {
    if (palettesEqual(pal, schemePal)) return name;
  }
  const customs = state.settings?.customColorThemes || {};
  for (const [name, schemePal] of Object.entries(customs)) {
    if (palettesEqual(pal, schemePal)) return name;
  }
  return null;
}

function updateTermColorsThemeButtons() {
  const sel = document.getElementById('tc-scheme-select');
  const btnRename = document.getElementById('btn-tc-rename-theme');
  const btnDel = document.getElementById('btn-tc-del-theme');
  if (!sel || !btnRename || !btnDel) return;

  const val = sel.value;
  const customs = state.settings?.customColorThemes || {};
  const isSavedCustom = Boolean(customs[val]);

  if (val === 'Custom color theme') {
    btnRename.disabled = false;
    btnDel.disabled = true;
  } else if (val === 'Current global color theme') {
    const matchesKnown = Boolean(findMatchingNamedScheme(termColorsUiState.workingColors));
    btnRename.disabled = matchesKnown;
    btnDel.disabled = true;
  } else if (isSavedCustom) {
    btnRename.disabled = false;
    btnDel.disabled = false;
  } else {
    btnRename.disabled = true;
    btnDel.disabled = true;
  }
  renderTermColorsGallery();
  renderTermColorsPreview();
}

function handleIndividualColorPick(key, hexVal) {
  if (!termColorsUiState.workingColors) return;
  termColorsUiState.workingColors[key] = normalizeHexColor(hexVal, termColorsUiState.workingColors[key]);
  syncTermColorsSwatches();

  const sel = document.getElementById('tc-scheme-select');
  if (sel) {
    const match = findMatchingNamedScheme(termColorsUiState.workingColors);
    sel.value = match || 'Custom color theme';
  }
  updateTermColorsThemeButtons();
}

function openTermColorsModal(mode = 'global') {
  ensureAnsiSwatchesRendered();
  termColorsUiState.mode = mode;

  const globalSnap = normalizePaletteObj(state.stagedTerminalColors || state.settings?.terminalColors || DEFAULT_TERMINAL_COLORS);
  termColorsUiState.baselineGlobalColors = { ...globalSnap };

  const savedGlobalScheme = state.stagedColorScheme || state.settings?.colorScheme || '';
  let initialScheme = (savedGlobalScheme && savedGlobalScheme !== 'dark')
    ? savedGlobalScheme
    : (findMatchingNamedScheme(globalSnap) || 'Dark background / Light text');
  let startColors = { ...globalSnap };
  let startCursorType = state.stagedCursorType || state.settings?.cursorType || 'block';
  let startBold = state.stagedBoldAsBright !== undefined
    ? Boolean(state.stagedBoldAsBright)
    : (state.settings?.boldAsBright !== false);

  if (mode === 'session') {
    const sessScheme = els.fieldScheme?.value || 'Current global color theme';
    initialScheme = sessScheme;
    if (state.editingSessionCustomColors) {
      startColors = { ...state.editingSessionCustomColors };
    } else if (BUILTIN_COLOR_SCHEMES[sessScheme]) {
      startColors = normalizePaletteObj(BUILTIN_COLOR_SCHEMES[sessScheme]);
    } else if (state.settings?.customColorThemes?.[sessScheme]) {
      startColors = normalizePaletteObj(state.settings.customColorThemes[sessScheme]);
    }
    if (state.editingSessionCursorType) {
      startCursorType = state.editingSessionCursorType;
    } else if (els.fieldCursorBlink) {
      startCursorType = els.fieldCursorBlink.checked ? 'blinking_block' : 'block';
    }
    if (state.editingSessionBoldAsBright !== undefined) {
      startBold = Boolean(state.editingSessionBoldAsBright);
    }
  }

  termColorsUiState.workingColors = { ...startColors };
  const sel = document.getElementById('tc-scheme-select');
  populateSchemeDropdownElement(sel, initialScheme);

  const curSel = document.getElementById('tc-cursor-type');
  if (curSel) curSel.value = startCursorType;

  const boldChk = document.getElementById('tc-bold-bright');
  if (boldChk) boldChk.checked = startBold;

  syncTermColorsSwatches();
  updateTermColorsThemeButtons();
  hideMobaHintPopup();
  document.getElementById('term-colors-modal')?.classList.remove('hidden');
}

function closeTermColorsModal() {
  hideMobaHintPopup();
  document.getElementById('term-colors-modal')?.classList.add('hidden');
}

let lastSyncedHomeForLog = '';

function maybeSyncLogDirWithHome(nextHomeDir) {
  const cleanHome = String(nextHomeDir || '').trim().replace(/[\\/]+$/, '');
  const logInp = document.getElementById('set-log-dir');
  if (!cleanHome || !logInp) return;
  const curLog = logInp.value.trim();
  const prevDefault = lastSyncedHomeForLog ? `${lastSyncedHomeForLog}\\NovaX_Logs` : '';
  if (!curLog || (prevDefault && curLog.toLowerCase() === prevDefault.toLowerCase())) {
    logInp.value = `${cleanHome}\\NovaX_Logs`;
  }
  lastSyncedHomeForLog = cleanHome;
}

async function renderKnownHostsTable() {
  const tbody = document.getElementById('kh-tbody');
  const countLbl = document.getElementById('kh-count-label');
  const clearBtn = document.getElementById('btn-kh-clear-all');
  if (!tbody) return;
  try {
    const list = await window.mobaApi.knownHosts.list();
    if (countLbl) {
      countLbl.textContent = `${list.length} trusted host${list.length === 1 ? '' : 's'} saved in NovaX.ini`;
    }
    if (clearBtn) clearBtn.disabled = list.length === 0;
    tbody.innerHTML = '';
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#71717a;padding:12px">No trusted SSH host keys saved yet.</td></tr>';
      return;
    }
    for (const item of list) {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td></td>
        <td></td>
        <td class="kh-fp-cell"></td>
        <td style="text-align:right"><button type="button" class="icon-action btn-kh-del" title="Remove host key">x</button></td>
      `;
      tr.children[0].textContent = `${item.host}:${item.port || 22}`;
      tr.children[1].textContent = item.keyType || 'ssh';
      tr.children[2].textContent = item.fingerprint || '';
      tr.children[2].title = item.fingerprint || '';
      tr.querySelector('.btn-kh-del').addEventListener('click', async () => {
        await window.mobaApi.knownHosts.delete(item.id);
        renderKnownHostsTable();
      });
      tbody.appendChild(tr);
    }
  } catch {}
}

const hostKeyPromptQueue = [];
let activeHostKeyPrompt = null;

function processNextHostKeyPrompt() {
  if (activeHostKeyPrompt || hostKeyPromptQueue.length === 0) return;
  const req = hostKeyPromptQueue.shift();
  activeHostKeyPrompt = req;

  const modal = document.getElementById('hostkey-modal');
  const dialogEl = document.getElementById('hostkey-dialog');
  const icoEl = document.getElementById('hk-header-ico');
  const titleEl = document.getElementById('hk-title');
  const bannerEl = document.getElementById('hk-banner');
  const hostEl = document.getElementById('hk-host');
  const typeEl = document.getElementById('hk-keytype');
  const shaEl = document.getElementById('hk-sha256');
  const md5El = document.getElementById('hk-md5');
  const prevRow = document.getElementById('hk-prev-row');
  const prevShaEl = document.getElementById('hk-prev-sha256');
  const btnSave = document.getElementById('btn-hk-save');
  const btnReject = document.getElementById('btn-hk-reject');
  if (!modal || !dialogEl) {
    window.mobaApi.knownHosts.respondHostKey(req.requestId, 'reject');
    activeHostKeyPrompt = null;
    processNextHostKeyPrompt();
    return;
  }

  const isChanged = req.status === 'changed';
  dialogEl.classList.toggle('changed-warning', isChanged);
  if (icoEl) {
    icoEl.innerHTML = isChanged
      ? '<span style="color:#ef4444">&#9888;</span>'
      : '<span style="color:#38bdf8">&#128737;</span>';
  }
  if (titleEl) {
    titleEl.textContent = isChanged
      ? 'WARNING: SSH Host Key Has Changed!'
      : 'Verify Unknown SSH Host Key';
  }
  if (bannerEl) {
    bannerEl.innerHTML = isChanged
      ? `<b>REMOTE HOST IDENTIFICATION HAS CHANGED!</b><br>The host key for <b>${req.host}:${req.port}</b> does not match the saved key. This could indicate a Man-in-the-Middle attack, or the server was rebuilt/reinstalled.`
      : `The authenticity of host <b>${req.host}:${req.port}</b> cannot be established yet.<br>Verify the fingerprint below before trusting this server.`;
  }
  if (hostEl) hostEl.textContent = `${req.host}:${req.port}`;
  if (typeEl) typeEl.textContent = req.keyType || 'unknown';
  if (shaEl) shaEl.textContent = req.fingerprint || '';
  if (md5El) md5El.textContent = req.md5 || '';
  if (prevRow) prevRow.classList.toggle('hidden', !isChanged);
  if (prevShaEl) prevShaEl.textContent = req.previousFingerprint || '';
  if (btnSave) {
    btnSave.textContent = isChanged ? 'Update & Connect' : '✔ Accept & Save';
    btnSave.classList.toggle('primary', !isChanged);
  }
  if (btnReject) {
    btnReject.classList.toggle('primary', isChanged);
  }
  modal.classList.remove('hidden');
  setTimeout(() => {
    if (isChanged) btnReject?.focus();
    else btnSave?.focus();
  }, 0);
}

function resolveActiveHostKeyPrompt(decision) {
  if (!activeHostKeyPrompt) return;
  const req = activeHostKeyPrompt;
  activeHostKeyPrompt = null;
  document.getElementById('hostkey-modal')?.classList.add('hidden');
  window.mobaApi.knownHosts.respondHostKey(req.requestId, decision);
  if (hostKeyPromptQueue.length > 0) {
    processNextHostKeyPrompt();
  } else {
    getTab(state.activeTabId)?.term?.focus();
  }
}

function openSettingsModal() {
  const s = state.settings || {};
  state.stagedTerminalColors = normalizePaletteObj(s.terminalColors || DEFAULT_TERMINAL_COLORS);
  state.stagedCursorType = s.cursorType || 'block';
  state.stagedBoldAsBright = s.boldAsBright !== false;
  state.stagedColorScheme = s.colorScheme || 'Dark background / Light text';
  lastSyncedHomeForLog = String(s.terminalHomeDir || '').trim().replace(/[\\/]+$/, '');
  const setHomeDir = document.getElementById('set-home-dir');
  const setTextEditor = document.getElementById('set-text-editor');
  const setShell = document.getElementById('set-default-shell');
  const setHlEnabled = document.getElementById('set-highlight-enabled');
  const setHlSet = document.getElementById('set-highlight-set');
  const setScrollback = document.getElementById('set-scrollback');
  if (setScrollback) setScrollback.value = Math.min(200000, Math.max(100, Number(s.scrollback) || 5000));
  const setWebgl = document.getElementById('set-terminal-webgl');
  if (setWebgl) setWebgl.checked = s.terminalWebgl !== false;
  const setAutoLock = document.getElementById('set-master-autolock');
  if (setAutoLock) {
    const mins = s.masterAutoLockMinutes !== undefined ? Number(s.masterAutoLockMinutes) : 15;
    setAutoLock.value = String([0, 5, 15, 30, 60].includes(mins) ? mins : 15);
  }
  const setPasteRight = document.getElementById('set-paste-rightclick');
  const setPasteWarn = document.getElementById('set-paste-warn-multiline');
  const setClosePrompt = document.getElementById('set-close-prompt');
  const setLogEnabled = document.getElementById('set-log-enabled');
  const setLogDir = document.getElementById('set-log-dir');
  const setLogFile = document.getElementById('set-log-filename');
  const setLogType = document.getElementById('set-log-type');
  const setBksp = document.getElementById('set-backspace-ctrlh');
  const setWinPath = document.getElementById('set-use-win-path');
  const setPromptType = document.getElementById('set-prompt-type');
  const setSshBrowser = document.getElementById('set-ssh-enable-browser');
  const setSshAutoSwitch = document.getElementById('set-ssh-auto-switch-browser');
  const setSshMon = document.getElementById('set-ssh-remote-monitoring');
  const setSshDates = document.getElementById('set-ssh-preserve-dates');
  const setFollow = document.getElementById('set-follow-folder');
  const setSshLogin = document.getElementById('set-ssh-default-login');
  const setSshComp = document.getElementById('set-ssh-compression');
  const setSshKeepalive = document.getElementById('set-ssh-keepalive');
  const setSshBanner = document.getElementById('set-ssh-banner');
  if (setHomeDir) setHomeDir.value = s.terminalHomeDir || '';
  if (setTextEditor) setTextEditor.value = s.defaultTextEditor || '<NovaX Text Editor>';
  if (setShell) setShell.value = s.defaultShell || 'powershell.exe';
  if (setHlEnabled) setHlEnabled.checked = s.highlightEnabled !== false;
  populateSettingsHighlightSelect(s.activeHighlightSetId || '');
  if (setHlSet && s.activeHighlightSetId) setHlSet.value = s.activeHighlightSetId;
  if (setPasteRight) setPasteRight.checked = s.pasteRightClick !== false;
  if (setPasteWarn) setPasteWarn.checked = s.pasteWarnMultiline !== false;
  if (setClosePrompt) setClosePrompt.checked = Boolean(s.closePrompt);
  if (setLogEnabled) setLogEnabled.checked = s.logTerminalOutput !== false;
  if (setLogDir) setLogDir.value = s.logDirectory || (s.terminalHomeDir ? `${String(s.terminalHomeDir).replace(/[\\/]+$/, '')}\\NovaX_Logs` : '');
  if (setLogFile) setLogFile.value = s.logFilename || '<default>';
  if (setLogType) setLogType.value = s.logType || 'printable';
  if (setBksp) setBksp.checked = Boolean(s.backspaceCtrlH);
  if (setWinPath) setWinPath.checked = s.useWindowsPath !== false;
  if (setPromptType) {
    setPromptType.value = s.promptType === 'classic' ? 'standard' : (s.promptType || 'standard');
  }
  if (setSshBrowser) setSshBrowser.checked = Boolean(s.sshEnableBrowser);
  if (setSshAutoSwitch) setSshAutoSwitch.checked = s.sshAutoSwitchBrowser !== false;
  if (setSshMon) setSshMon.checked = s.sshRemoteMonitoring !== false;
  if (setSshDates) setSshDates.checked = s.sshPreserveDates !== false;
  if (setFollow) setFollow.checked = s.followFolder !== false;
  if (setSshLogin) setSshLogin.value = s.sshDefaultLogin || '';
  if (setSshComp) setSshComp.checked = Boolean(s.sshCompression);
  if (setSshKeepalive) setSshKeepalive.checked = s.sshKeepalive !== false;
  if (setSshBanner) setSshBanner.checked = s.sshDisplayBanner !== false;
  document.getElementById('term-drawer-pastewarn')?.classList.add('hidden');
  document.getElementById('btn-term-paste-warn')?.classList.remove('active');
  updateMasterStatusText();
  renderKnownHostsTable();
  selectSettingsTab('general');
  els.settingsModal?.classList.remove('hidden');
}

function hideMobaHintPopup() {
  document.getElementById('moba-hint-popup')?.classList.add('hidden');
}

function closeSettingsModal() {
  document.getElementById('log-filename-tooltip')?.classList.add('hidden');
  hideMobaHintPopup();
  els.settingsModal?.classList.add('hidden');
}

function openMasterPassModal(mode = 'unlock', onSuccess = null) {
  masterModalMode = mode;
  pendingMasterCallback = onSuccess;
  const titleEl = document.getElementById('master-pass-title');
  const descEl = document.getElementById('master-pass-desc');
  const curRow = document.getElementById('master-current-row');
  const curInput = document.getElementById('master-current-input');
  const newLabel = document.getElementById('master-new-label');
  const newInput = document.getElementById('master-new-input');
  const confRow = document.getElementById('master-confirm-row');
  const confInput = document.getElementById('master-confirm-input');
  const errEl = document.getElementById('master-pass-error');
  const remBtn = document.getElementById('btn-master-remove');

  if (curInput) curInput.value = '';
  if (newInput) newInput.value = '';
  if (confInput) confInput.value = '';
  if (errEl) errEl.textContent = '';

  const hasMp = Boolean(state.credStatus?.hasMasterPassword);
  if (mode === 'unlock') {
    if (titleEl) titleEl.textContent = 'Unlock Credentials';
    if (descEl) descEl.textContent = 'Enter your Master Password to decrypt saved passwords and credentials.';
    curRow?.classList.add('hidden');
    if (newLabel) newLabel.textContent = 'Master Password';
    confRow?.classList.add('hidden');
    remBtn?.classList.add('hidden');
  } else {
    if (titleEl) titleEl.textContent = hasMp ? 'Change / Remove Master Password' : 'Set Master Password';
    if (descEl) descEl.textContent = hasMp
      ? 'Credentials are encrypted with AES-256-GCM. Enter current password to change or remove it.'
      : 'Set a Master Password to encrypt saved passwords & credentials with AES-256-GCM.';
    curRow?.classList.toggle('hidden', !hasMp);
    if (newLabel) newLabel.textContent = hasMp ? 'New Master Password' : 'Master Password';
    confRow?.classList.remove('hidden');
    remBtn?.classList.toggle('hidden', !hasMp);
  }
  els.masterPassModal?.classList.remove('hidden');
  (mode === 'configure' && hasMp ? curInput : newInput)?.focus();
}

function closeMasterPassModal() {
  els.masterPassModal?.classList.add('hidden');
  pendingMasterCallback = null;
}

let vaultState = {
  scope: 'all', // 'all' | 'favorites' | 'session_passwords' | 'group'
  group: '',
  query: '',
  selectedId: null,
  revealPass: false,
  editMode: false,
  explicitGroups: [],
  sidebarQuery: '',
  collapsedSidebarGroups: new Set()
};

let vaultClipTimer = null;
let vaultClipCountdown = null;
let vaultClipSecret = '';

function clearVaultClipTimers() {
  if (vaultClipTimer) { clearTimeout(vaultClipTimer); vaultClipTimer = null; }
  if (vaultClipCountdown) { clearInterval(vaultClipCountdown); vaultClipCountdown = null; }
}

function updateVaultClipPill(text) {
  const pill = document.getElementById('vault-clip-pill');
  if (!pill) return;
  if (!text) {
    pill.textContent = '';
    pill.classList.add('hidden');
  } else {
    pill.textContent = text;
    pill.classList.remove('hidden');
  }
}

async function writeTextToClipboard(text, opts = {}) {
  const val = String(text ?? '');
  if (window.mobaApi?.app?.clipboardWrite) {
    const res = await window.mobaApi.app.clipboardWrite(val, opts);
    if (res?.ok) return true;
  }
  try {
    await navigator.clipboard.writeText(val);
    return true;
  } catch {
    return false;
  }
}

function flashActionButton(btn, successText = '✓ Copied', durationMs = 1300) {
  if (!btn) return;
  if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
  clearTimeout(btn._flashTimer);
  btn.classList.add('is-copied');
  btn.textContent = successText;
  btn._flashTimer = setTimeout(() => {
    btn.classList.remove('is-copied');
    if (btn.dataset.origHtml) btn.innerHTML = btn.dataset.origHtml;
  }, durationMs);
}

async function copySecretWithAutoClear(secret, label = 'Password', seconds = 60, triggerBtn = null) {
  if (!secret) return false;
  const ok = await writeTextToClipboard(secret, { isSecret: true });
  if (!ok) {
    if (els.statusText) els.statusText.textContent = 'Failed to copy to clipboard.';
    return false;
  }
  if (triggerBtn) flashActionButton(triggerBtn, '✓ Copied');
  clearVaultClipTimers();
  vaultClipSecret = secret;
  let remaining = seconds;
  const renderMsg = () => {
    const msg = `Copied ${label} • clearing clipboard in ${remaining}s`;
    updateVaultClipPill(msg);
    if (els.statusText) els.statusText.textContent = msg;
  };
  renderMsg();

  vaultClipCountdown = setInterval(() => {
    remaining -= 1;
    if (remaining > 0) {
      renderMsg();
    } else {
      clearVaultClipTimers();
    }
  }, 1000);

  vaultClipTimer = setTimeout(async () => {
    clearVaultClipTimers();
    if (window.mobaApi?.app?.clipboardClearIfMatch) {
      await window.mobaApi.app.clipboardClearIfMatch(vaultClipSecret);
    } else {
      try {
        const currentClip = await navigator.clipboard.readText();
        if (currentClip === vaultClipSecret) {
          await navigator.clipboard.writeText('');
        }
      } catch {}
    }
    vaultClipSecret = '';
    updateVaultClipPill('');
    if (els.statusText) els.statusText.textContent = 'Clipboard cleared.';
  }, seconds * 1000);
  return true;
}

function getLastTerminalLine(term) {
  try {
    const buf = term?.buffer?.active;
    if (!buf) return '';
    const cursorRow = buf.baseY + buf.cursorY;
    for (let y = cursorRow; y >= Math.max(0, cursorRow - 3); y--) {
      const line = buf.getLine(y)?.translateToString(true)?.trim();
      if (line) return line;
    }
  } catch {}
  return '';
}

function typeEntryToActiveTerminal(entry, appendEnter = true, triggerBtn = null) {
  if (!entry) return false;
  const active = getTab(state.activeTabId);
  if (!active || active.isSftpOnly) {
    showToast('No active terminal tab is open. Open an SSH, Telnet, or Local terminal tab first.', 'warn');
    return false;
  }

  const user = String(entry.username || '').trim();
  const pass = String(entry.password || '');

  // 1. NovaX interactive SSH login/password prompt before ssh2 connects
  if (active.pendingPrompt && typeof active.submitVaultCredentials === 'function') {
    const handled = active.submitVaultCredentials(user, pass);
    if (handled) {
      if (triggerBtn) flashActionButton(triggerBtn, '✓ Login');
      if (!els.credentialsModal?.classList.contains('hidden')) closeCredentialsModal();
      active.term?.focus();
      if (els.statusText) els.statusText.textContent = `Auto-filled credentials into "${active.title}".`;
      return true;
    }
  }

  // 2. Live terminal (SSH / Telnet / Local shell): detect if prompting for Username vs Password
  const lastLine = getLastTerminalLine(active.term);
  const isUserPrompt = /(?:login(?:\s+as)?|username|user)\s*:\s*$/i.test(lastLine);

  if (isUserPrompt && user) {
    window.mobaApi.term.write(active.id, `${user}\r`);
    if (pass) {
      active.pendingAutoPassword = {
        password: pass,
        appendEnter: Boolean(appendEnter),
        expiresAt: Date.now() + 8000,
        tail: ''
      };
    }
    if (triggerBtn) flashActionButton(triggerBtn, '✓ Login');
    if (!els.credentialsModal?.classList.contains('hidden')) closeCredentialsModal();
    active.term?.focus();
    if (els.statusText) {
      els.statusText.textContent = pass
        ? `Sent username to "${active.title}" — waiting for Password prompt...`
        : `Sent username to "${active.title}".`;
    }
    return true;
  }

  if (!pass) {
    if (user) {
      window.mobaApi.term.write(active.id, appendEnter ? `${user}\r` : user);
      if (triggerBtn) flashActionButton(triggerBtn, '✓ Sent');
      if (!els.credentialsModal?.classList.contains('hidden')) closeCredentialsModal();
      active.term?.focus();
      return true;
    }
    return false;
  }

  window.mobaApi.term.write(active.id, appendEnter ? `${pass}\r` : pass);
  if (triggerBtn) flashActionButton(triggerBtn, '✓ Sent');
  if (!els.credentialsModal?.classList.contains('hidden')) {
    closeCredentialsModal();
  }
  active.term?.focus();
  if (els.statusText) {
    els.statusText.textContent = `Typed password directly into "${active.title}" (bypassed clipboard).`;
  }
  return true;
}

async function openCredentialsModal(kind = 'credential') {
  state.credStatus = await window.mobaApi.credentials.status();
  if (!state.credStatus.hasMasterPassword) {
    openMasterPassModal('configure', () => openCredentialsModal(kind));
    return;
  }
  if (!state.credStatus.unlocked) {
    openMasterPassModal('unlock', () => openCredentialsModal(kind));
    return;
  }
  state.credActiveKind = kind;
  state.credentials = await window.mobaApi.credentials.list();
  vaultState.scope = kind === 'password' ? 'session_passwords' : 'all';
  vaultState.group = '';
  vaultState.query = '';
  vaultState.revealPass = false;
  vaultState.editMode = false;

  const searchEl = document.getElementById('vault-search');
  if (searchEl) searchEl.value = '';
  const modeSel = document.getElementById('vault-save-pw-mode');
  if (modeSel) modeSel.value = state.settings?.savePasswordsMode || 'ask';
  const chkPass = document.getElementById('chk-save-passphrases');
  if (chkPass) chkPass.checked = Boolean(state.settings?.savePassphrases);

  updateMasterStatusText();
  renderVaultUi();
  els.credentialsModal?.classList.remove('hidden');
  setTimeout(() => searchEl?.focus(), 20);
}

function closeCredentialsModal() {
  vaultState.revealPass = false;
  vaultState.editMode = false;
  els.credentialsModal?.classList.add('hidden');
  renderCredentialDropdown(els.fieldCredential?.value || '');
}

function renderCredentialsTable() {
  renderVaultUi();
}

function renderVaultUi() {
  const V = window.NovaXVaultUtils;
  if (!V) return;
  const allEntries = Array.isArray(state.credentials) ? state.credentials : [];
  const allCreds = allEntries.filter((c) => (c.kind || 'credential') === 'credential');
  const allFavs = allCreds.filter((c) => Boolean(c.favorite));
  const allSessPws = allEntries.filter((c) => c.kind === 'password');

  const cntAll = document.getElementById('vault-cnt-all');
  const cntFav = document.getElementById('vault-cnt-fav');
  const cntSess = document.getElementById('vault-cnt-sess');
  if (cntAll) cntAll.textContent = String(allCreds.length);
  if (cntFav) cntFav.textContent = String(allFavs.length);
  if (cntSess) cntSess.textContent = String(allSessPws.length);

  document.querySelectorAll('.vault-smart-list .vault-group-item').forEach((btn) => {
    btn.classList.toggle('active', vaultState.scope === btn.dataset.vaultScope);
  });

  // Render custom groups tree
  const groups = V.collectVaultGroups(allEntries, vaultState.explicitGroups);
  const treeEl = document.getElementById('vault-groups-tree');
  const datalistEl = document.getElementById('vault-group-datalist');
  if (datalistEl) {
    datalistEl.innerHTML = groups.map((g) => `<option value="${escapeHtmlSafe(g.path)}"></option>`).join('');
  }
  if (treeEl) {
    treeEl.innerHTML = '';
    for (const g of groups) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `vault-group-item ${vaultState.scope === 'group' && vaultState.group === g.path ? 'active' : ''}`;
      btn.style.paddingLeft = `${8 + (g.depth * 14)}px`;
      btn.innerHTML = `
        <span class="vg-ico">&#128194;</span>
        <span class="vg-name" title="${escapeHtmlSafe(g.path)}">${escapeHtmlSafe(g.label)}</span>
        <span class="vg-cnt">${g.count}</span>
      `;
      btn.addEventListener('click', () => {
        vaultState.scope = 'group';
        vaultState.group = g.path;
        vaultState.editMode = false;
        renderVaultUi();
      });
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        showContextMenu(e.clientX, e.clientY, [
          {
            label: 'New entry in this group',
            onClick: () => openVaultEditForm(null, g.path)
          },
          {
            label: 'Rename group...',
            onClick: async () => {
              const nextName = await askInputModal({
                title: 'Rename Vault Group',
                label: `Rename "${g.path}" to:`,
                defaultValue: g.path
              });
              if (!nextName || !nextName.trim()) return;
              const cleanNext = V.normalizeGroupPath(nextName, 'General');
              vaultState.explicitGroups = vaultState.explicitGroups.map((eg) => (eg === g.path ? cleanNext : eg));
              state.credentials = await window.mobaApi.credentials.renameGroup(g.path, cleanNext);
              if (vaultState.scope === 'group' && vaultState.group === g.path) vaultState.group = cleanNext;
              renderVaultUi();
              renderCredentialDropdown(els.fieldCredential?.value || '');
            }
          },
          {
            label: 'Delete group (move entries to General)',
            onClick: async () => {
              vaultState.explicitGroups = vaultState.explicitGroups.filter((eg) => eg !== g.path && !eg.startsWith(`${g.path}/`));
              state.credentials = await window.mobaApi.credentials.deleteGroup(g.path, false);
              if (vaultState.scope === 'group' && vaultState.group === g.path) {
                vaultState.scope = 'all';
                vaultState.group = '';
              }
              renderVaultUi();
              renderCredentialDropdown(els.fieldCredential?.value || '');
            }
          }
        ]);
      });
      treeEl.appendChild(btn);
    }
  }

  // Filter & render center entry list
  const visible = V.filterVaultEntries(allEntries, {
    scope: vaultState.scope,
    group: vaultState.group,
    query: vaultState.query
  });

  const listTitleEl = document.getElementById('vault-list-title');
  const titleBase = vaultState.scope === 'favorites'
    ? 'Favorites'
    : vaultState.scope === 'session_passwords'
      ? 'Session Passwords'
      : vaultState.scope === 'group'
        ? vaultState.group
        : 'All Entries';
  if (listTitleEl) listTitleEl.textContent = `${titleBase} (${visible.length})`;

  const delAllBtn = document.getElementById('btn-cred-del-all');
  if (delAllBtn) delAllBtn.classList.toggle('hidden', vaultState.scope !== 'session_passwords' || visible.length === 0);

  if (vaultState.selectedId && !visible.some((e) => e.id === vaultState.selectedId)) {
    vaultState.selectedId = visible[0]?.id || null;
    vaultState.revealPass = false;
  } else if (!vaultState.selectedId && visible.length > 0 && !vaultState.editMode) {
    vaultState.selectedId = visible[0].id;
  }
  state.selectedCredId = vaultState.selectedId;

  const listEl = document.getElementById('vault-entry-list');
  if (listEl) {
    listEl.innerHTML = '';
    if (visible.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'vault-detail-empty';
      empty.style.padding = '28px 10px';
      empty.innerHTML = '<div class="vault-empty-sub">No matching entries</div>';
      listEl.appendChild(empty);
    } else {
      for (const entry of visible) {
        const card = document.createElement('div');
        card.className = `vault-entry-card ${entry.id === vaultState.selectedId ? 'selected' : ''}`;
        const isPw = entry.kind === 'password';
        const subText = isPw
          ? `${(entry.protocol || 'ssh').toUpperCase()} • ${entry.username || ''}@${entry.servername || ''}`
          : [entry.username, entry.group || 'General'].filter(Boolean).join(' • ');
        card.innerHTML = `
          <div class="vault-entry-main">
            <div class="vault-entry-title">${entry.favorite ? '<span style="color:#facc15;margin-right:4px">&#9733;</span>' : ''}${escapeHtmlSafe(entry.name || entry.servername || 'Untitled')}</div>
            <div class="vault-entry-sub">${escapeHtmlSafe(subText)}</div>
          </div>
          ${entry.password ? '<button type="button" class="mini-btn vault-entry-quickcopy" title="Copy password (60s auto-clear)">Copy</button>' : ''}
        `;
        card.addEventListener('click', () => {
          vaultState.selectedId = entry.id;
          vaultState.revealPass = false;
          vaultState.editMode = false;
          renderVaultUi();
        });
        card.addEventListener('dblclick', () => {
          if (!isPw) openVaultEditForm(entry);
        });
        card.querySelector('.vault-entry-quickcopy')?.addEventListener('click', (e) => {
          e.stopPropagation();
          copySecretWithAutoClear(entry.password, entry.name || 'Password');
        });
        listEl.appendChild(card);
      }
    }
  }

  renderVaultDetailPane(visible.find((e) => e.id === vaultState.selectedId) || null);
  updateMasterStatusText();
  renderSidebarVault();
}

function renderSidebarVault() {
  const lockedEl = document.getElementById('sb-vault-locked');
  const listEl = document.getElementById('sb-vault-list');
  const V = window.NovaXVaultUtils;
  if (!lockedEl || !listEl || !V) return;

  const lockTitle = lockedEl.querySelector('.sb-vault-lock-title');
  const lockSub = lockedEl.querySelector('.sb-vault-lock-sub');
  const lockBtn = document.getElementById('btn-sb-vault-unlock');

  if (!state.credStatus?.hasMasterPassword) {
    if (lockTitle) lockTitle.textContent = 'Set Master Password';
    if (lockSub) lockSub.textContent = 'Protect your Password Vault with a Master Password (AES-256-GCM) before viewing or saving passwords.';
    if (lockBtn) lockBtn.textContent = 'Set Master Password';
    lockedEl.classList.remove('hidden');
    listEl.classList.add('hidden');
    listEl.innerHTML = '';
    return;
  }

  if (isVaultLocked()) {
    if (lockTitle) lockTitle.textContent = 'Password Vault Locked';
    if (lockSub) lockSub.textContent = 'Unlock with your Master Password to view and copy saved credentials.';
    if (lockBtn) lockBtn.textContent = 'Unlock Vault';
    lockedEl.classList.remove('hidden');
    listEl.classList.add('hidden');
    listEl.innerHTML = '';
    return;
  }

  lockedEl.classList.add('hidden');
  listEl.classList.remove('hidden');

  const allEntries = Array.isArray(state.credentials) ? state.credentials : [];
  const q = vaultState.sidebarQuery || '';
  const creds = V.filterVaultEntries(allEntries, { scope: 'all', query: q });

  listEl.innerHTML = '';
  if (creds.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'sb-vault-locked';
    empty.innerHTML = `
      <div class="sb-vault-lock-sub">${q ? 'No matching vault entries.' : 'Your Password Vault is empty.'}</div>
      ${!q ? '<button type="button" class="moba-btn primary btn-sb-empty-add">+ Add First Entry</button>' : ''}
    `;
    empty.querySelector('.btn-sb-empty-add')?.addEventListener('click', async () => {
      await openCredentialsModal('credential');
      openVaultEditForm(null);
    });
    listEl.appendChild(empty);
    return;
  }

  const sections = [];
  const favs = creds.filter((c) => Boolean(c.favorite));
  if (favs.length > 0 && !q) {
    sections.push({ key: '__fav__', label: '★ Favorites', entries: favs });
  }

  const byGroup = new Map();
  for (const c of creds) {
    const g = V.normalizeGroupPath(c.group, 'General');
    if (!byGroup.has(g)) byGroup.set(g, []);
    byGroup.get(g).push(c);
  }
  for (const gName of [...byGroup.keys()].sort((a, b) => a.localeCompare(b))) {
    sections.push({ key: `grp:${gName}`, label: `📂 ${gName}`, entries: byGroup.get(gName) });
  }

  for (const sec of sections) {
    const isCollapsed = !q && vaultState.collapsedSidebarGroups.has(sec.key);
    const wrap = document.createElement('div');
    wrap.className = 'sb-vault-group';

    const hdr = document.createElement('button');
    hdr.type = 'button';
    hdr.className = 'sb-vault-group-hdr';
    hdr.innerHTML = `<span>${isCollapsed ? '▸' : '▾'}</span><span>${escapeHtmlSafe(sec.label)}</span><span class="sb-vault-group-cnt">${sec.entries.length}</span>`;
    hdr.addEventListener('click', () => {
      if (vaultState.collapsedSidebarGroups.has(sec.key)) vaultState.collapsedSidebarGroups.delete(sec.key);
      else vaultState.collapsedSidebarGroups.add(sec.key);
      renderSidebarVault();
    });
    wrap.appendChild(hdr);

    if (!isCollapsed) {
      for (const entry of sec.entries) {
        const isPw = entry.kind === 'password';
        const card = document.createElement('div');
        card.className = 'sb-vault-card';
        card.title = 'Double-click to copy password (60s auto-clear)';
        const titleText = entry.name || entry.servername || 'Untitled';
        const userText = isPw
          ? `${(entry.protocol || 'ssh').toUpperCase()} • ${entry.username || ''}@${entry.servername || ''}`
          : (entry.username || '(no username)');
        card.innerHTML = `
          <div class="sb-vault-card-top">
            <span class="sb-vault-card-title">${entry.favorite ? '<span style="color:#facc15;margin-right:3px">&#9733;</span>' : ''}${escapeHtmlSafe(titleText)}</span>
          </div>
          <div class="sb-vault-card-user">${escapeHtmlSafe(userText)}</div>
          <div class="sb-vault-card-actions">
            ${entry.username ? `<button type="button" class="sb-vault-act-btn user btn-sb-copy-user" title="Copy username">
              <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="5.2" r="2.4"/><path d="M3.2 13.4c.7-2.2 2.5-3.4 4.8-3.4s4.1 1.2 4.8 3.4"/></svg>
              <span>User</span>
            </button>` : ''}
            ${entry.password ? `<button type="button" class="sb-vault-act-btn pw btn-sb-copy-pw" title="Copy password (auto-clears in 60s)">
              <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="8" r="2.7"/><path d="M8.2 8H14M11.5 8v2.2M13.5 8v1.6"/></svg>
              <span>Password</span>
            </button>` : ''}
            ${entry.password || entry.username ? `<button type="button" class="sb-vault-act-btn type btn-sb-type-pw" title="Auto-login (User + Password + Enter) or type password into active terminal">
              <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5L6.5 8l-4 3.5M8.5 11.5h5"/></svg>
              <span>Type</span>
            </button>` : ''}
          </div>
        `;
        card.addEventListener('dblclick', () => {
          if (entry.password) copySecretWithAutoClear(entry.password, titleText, 60, card.querySelector('.btn-sb-copy-pw'));
        });
        card.querySelector('.btn-sb-copy-pw')?.addEventListener('click', (e) => {
          e.stopPropagation();
          copySecretWithAutoClear(entry.password, titleText, 60, e.currentTarget);
        });
        card.querySelector('.btn-sb-copy-user')?.addEventListener('click', async (e) => {
          e.stopPropagation();
          const btn = e.currentTarget;
          const ok = await writeTextToClipboard(entry.username);
          if (ok) {
            flashActionButton(btn, '✓ Copied');
            if (els.statusText) els.statusText.textContent = `Copied username for "${titleText}".`;
          }
        });
        card.querySelector('.btn-sb-type-pw')?.addEventListener('click', (e) => {
          e.stopPropagation();
          typeEntryToActiveTerminal(entry, true, e.currentTarget);
        });
        card.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          const menuItems = [];
          if (entry.password) {
            menuItems.push({
              label: 'Copy password (60s auto-clear)',
              onClick: () => copySecretWithAutoClear(entry.password, titleText)
            });
          }
          if (entry.password || entry.username) {
            menuItems.push({
              label: 'Auto-login / Type into active terminal',
              onClick: () => typeEntryToActiveTerminal(entry, true)
            });
          }
          if (entry.username) {
            menuItems.push({
              label: 'Copy username',
              onClick: () => {
                navigator.clipboard.writeText(entry.username).catch(() => {});
                if (els.statusText) els.statusText.textContent = `Copied username for "${titleText}".`;
              }
            });
          }
          if (!isPw && entry.url) {
            menuItems.push({
              label: 'Open URL in browser',
              onClick: () => window.mobaApi.app.openExternal(entry.url)
            });
          }
          menuItems.push({ sep: true });
          if (!isPw) {
            menuItems.push({
              label: 'Edit in Password Vault...',
              onClick: async () => {
                await openCredentialsModal('credential');
                vaultState.selectedId = entry.id;
                openVaultEditForm(entry);
              }
            });
          }
          menuItems.push({
            label: 'Delete entry',
            onClick: async () => {
              const ok = await showConfirmModal({
                title: 'Delete Vault Entry',
                message: `Delete "${titleText}" from the Vault?`,
                confirmText: 'Delete',
                danger: true
              });
              if (!ok) return;
              state.credentials = await window.mobaApi.credentials.delete(entry.id);
              renderSidebarVault();
              renderCredentialDropdown(els.fieldCredential?.value || '');
            }
          });
          showContextMenu(e.clientX, e.clientY, menuItems);
        });
        wrap.appendChild(card);
      }
    }
    listEl.appendChild(wrap);
  }
}

function renderVaultDetailPane(entry) {
  const emptyEl = document.getElementById('vault-detail-empty');
  const viewEl = document.getElementById('vault-detail-view');
  const formEl = document.getElementById('vault-edit-form');

  if (vaultState.editMode) {
    emptyEl?.classList.add('hidden');
    viewEl?.classList.add('hidden');
    formEl?.classList.remove('hidden');
    return;
  }

  formEl?.classList.add('hidden');
  if (!entry) {
    emptyEl?.classList.remove('hidden');
    viewEl?.classList.add('hidden');
    return;
  }

  emptyEl?.classList.add('hidden');
  viewEl?.classList.remove('hidden');

  const isPw = entry.kind === 'password';
  const starBtn = document.getElementById('btn-vault-fav-toggle');
  if (starBtn) {
    starBtn.classList.toggle('hidden', isPw);
    starBtn.classList.toggle('active', Boolean(entry.favorite));
  }
  document.getElementById('btn-cred-edit')?.classList.toggle('hidden', isPw);

  const titleEl = document.getElementById('vault-view-title');
  const grpEl = document.getElementById('vault-view-group');
  const userEl = document.getElementById('vault-view-user');
  const passEl = document.getElementById('vault-view-pass');
  const urlRow = document.getElementById('vault-view-url-row');
  const urlLink = document.getElementById('vault-view-url');
  const notesRow = document.getElementById('vault-view-notes-row');
  const notesEl = document.getElementById('vault-view-notes');
  const metaEl = document.getElementById('vault-view-meta');

  if (titleEl) titleEl.textContent = entry.name || entry.servername || 'Untitled';
  if (grpEl) grpEl.textContent = isPw ? `Session Password (${(entry.protocol || 'ssh').toUpperCase()})` : (entry.group || 'General');
  if (userEl) userEl.textContent = entry.username || '(none)';
  if (passEl) {
    passEl.textContent = entry.password
      ? (vaultState.revealPass ? entry.password : '••••••••••••••••')
      : '(empty)';
  }

  const hasUrl = Boolean(!isPw && entry.url);
  urlRow?.classList.toggle('hidden', !hasUrl);
  if (urlLink && hasUrl) {
    urlLink.textContent = entry.url;
    urlLink.href = entry.url;
  }

  const hasNotes = Boolean(!isPw && entry.notes && entry.notes.trim());
  notesRow?.classList.toggle('hidden', !hasNotes);
  if (notesEl && hasNotes) {
    notesEl.textContent = entry.notes;
  }

  if (metaEl) {
    const dt = entry.updatedAt ? new Date(entry.updatedAt).toLocaleString() : '';
    metaEl.textContent = dt ? `Last updated: ${dt}` : '';
  }
}

function openVaultEditForm(existing = null, defaultGroup = '') {
  vaultState.editMode = true;
  const formTitle = document.getElementById('vault-form-title');
  if (formTitle) formTitle.textContent = existing ? 'Edit Vault Entry' : 'New Vault Entry';

  document.getElementById('vault-edit-id').value = existing?.id || '';
  document.getElementById('vault-edit-name').value = existing?.name || '';
  const initialGroup = existing?.group || defaultGroup || (vaultState.scope === 'group' ? vaultState.group : 'General');
  document.getElementById('vault-edit-group').value = initialGroup;
  document.getElementById('vault-edit-user').value = existing?.username || '';
  const passInput = document.getElementById('vault-edit-pass');
  if (passInput) {
    passInput.value = existing?.password || '';
    passInput.type = 'password';
  }
  document.getElementById('vault-edit-url').value = existing?.url || '';
  document.getElementById('vault-edit-notes').value = existing?.notes || '';
  document.getElementById('vault-edit-fav').checked = Boolean(existing?.favorite);
  document.getElementById('vault-pwgen-drawer')?.classList.add('hidden');

  renderVaultDetailPane(existing);
  setTimeout(() => document.getElementById('vault-edit-name')?.focus(), 20);
}

function askSavePasswordDialog(protocol, username, servername) {
  return new Promise((resolve) => {
    const modal = document.getElementById('ask-save-pw-modal');
    const msg = document.getElementById('ask-pw-message');
    const btnYes = document.getElementById('btn-ask-pw-yes');
    const btnNo = document.getElementById('btn-ask-pw-no');
    const btnNever = document.getElementById('btn-ask-pw-never');
    const btnClose = document.getElementById('btn-ask-pw-close');
    if (!modal) return resolve('no');

    msg.textContent = `Do you want to save the password for ${username}@${servername} (${protocol})?`;
    modal.classList.remove('hidden');

    const cleanup = (choice) => {
      modal.classList.add('hidden');
      btnYes.removeEventListener('click', onYes);
      btnNo.removeEventListener('click', onNo);
      btnNever.removeEventListener('click', onNever);
      btnClose.removeEventListener('click', onNo);
      resolve(choice);
    };
    const onYes = () => cleanup('yes');
    const onNo = () => cleanup('no');
    const onNever = () => cleanup('never');

    btnYes.addEventListener('click', onYes);
    btnNo.addEventListener('click', onNo);
    btnNever.addEventListener('click', onNever);
    btnClose.addEventListener('click', onNo);
  });
}

async function maybeSaveSessionPassword(cfg) {
  if (!cfg || !cfg.password || cfg.credentialId || !cfg.host) return;
  const mode = state.settings?.savePasswordsMode || 'ask';
  if (mode === 'never') return;
  if (state.credStatus?.hasMasterPassword && !state.credStatus?.unlocked) return;

  const proto = cfg.type || 'ssh';
  const user = cfg.username || 'root';
  const host = cfg.host;
  const existing = (state.credentials || []).find((c) =>
    c.kind === 'password'
    && (c.protocol || 'ssh') === proto
    && c.username === user
    && c.servername === host
  );
  if (existing && existing.password === cfg.password) return;

  if (mode === 'ask') {
    const choice = await askSavePasswordDialog(proto, user, host);
    if (choice === 'never') {
      state.settings = await window.mobaApi.settings.save({ ...state.settings, savePasswordsMode: 'never' });
      return;
    }
    if (choice !== 'yes') return;
  }

  state.credentials = await window.mobaApi.credentials.save({
    id: existing?.id || `pw-${Date.now()}`,
    kind: 'password',
    protocol: proto,
    name: `${user}@${host}`,
    username: user,
    servername: host,
    password: cfg.password
  });
}

function showCredInlineForm(existing = null) {
  openVaultEditForm(existing);
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function permsStringToOctal(perms) {
  const s = String(perms || '').trim();
  if (s.length < 10) return '644';
  const bit = (ch, expected) => (ch === expected ? 1 : 0);
  const triplet = (r, w, x) => (bit(r, 'r') * 4) + (bit(w, 'w') * 2) + ((x === 'x' || x === 's' || x === 't') ? 1 : 0);
  const u = triplet(s[1], s[2], s[3]);
  const g = triplet(s[4], s[5], s[6]);
  const o = triplet(s[7], s[8], s[9]);
  return `${u}${g}${o}`;
}

function formatMtime(ms) {
  if (!ms) return '—';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function showFullSftpPane(tab) {
  if (!tab?.sftpFullEl) return;
  const xtermEl = tab.hostEl.querySelector('.xterm');
  if (xtermEl) xtermEl.classList.add('hidden');
  tab.sftpFullEl.classList.remove('hidden');
}

function hideFullSftpPane(tab) {
  if (!tab?.sftpFullEl) return;
  tab.sftpFullEl.classList.add('hidden');
  const xtermEl = tab.hostEl.querySelector('.xterm');
  if (xtermEl) xtermEl.classList.remove('hidden');
}

function mountFullSftpPane(tab) {
  const root = document.createElement('div');
  root.className = 'sftp-full-pane hidden';
  root.innerHTML = `
    <div class="sftp-full-toolbar">
      <div class="sftp-full-nav">
        <button type="button" class="sftp-icon-btn sf-up" title="Parent Directory">&#11014;</button>
        <button type="button" class="sftp-icon-btn sf-refresh" title="Refresh">&#10227;</button>
        <button type="button" class="sftp-icon-btn sf-home" title="Home Directory">&#127968;</button>
        <div class="sftp-toolbar-sep"></div>
        <button type="button" class="sftp-icon-btn sf-upload" title="Upload File(s)">&#128228; Upload</button>
        <button type="button" class="sftp-icon-btn sf-mkdir" title="Create New Folder">&#128193;+ Folder</button>
        <button type="button" class="sftp-icon-btn sf-newfile" title="Create &amp; Edit New File">&#128196;+ File</button>
      </div>
      <div class="sftp-full-pathwrap">
        <span class="sftp-full-badge">SFTP</span>
        <input type="text" class="sf-path-input" value="/" title="Remote path (press Enter to navigate)" />
      </div>
      <div class="sftp-full-right">
        <input type="text" class="sf-filter-input" placeholder="Filter files..." />
        <button type="button" class="sftp-icon-btn sf-reconnect" title="Reconnect SFTP">&#8635;</button>
      </div>
    </div>
    <div class="sftp-full-progress hidden">
      <div class="sftp-progress-meta">
        <span class="sftp-progress-label sf-prog-lbl">Transferring...</span>
        <span class="sftp-progress-pct sf-prog-pct">0%</span>
      </div>
      <div class="sftp-progress-track">
        <div class="sftp-progress-fill sf-prog-fill"></div>
      </div>
    </div>
    <div class="sftp-full-header">
      <span class="sf-col-name">Name</span>
      <span class="sf-col-size">Size</span>
      <span class="sf-col-perms">Permissions</span>
      <span class="sf-col-mtime">Modified</span>
      <span class="sf-col-actions">Actions</span>
    </div>
    <div class="sftp-full-dropzone">
      <div class="sftp-full-list"></div>
      <div class="sftp-drop-overlay sf-drop-overlay hidden">
        <span>&#128228; Drop files here to upload to current remote folder</span>
      </div>
    </div>
    <div class="sftp-full-footer">
      <span class="sf-status">Connecting...</span>
      <span class="sf-host-meta"></span>
    </div>
  `;

  const pathInput = root.querySelector('.sf-path-input');
  const filterInput = root.querySelector('.sf-filter-input');
  const listEl = root.querySelector('.sftp-full-list');
  const statusEl = root.querySelector('.sf-status');
  const hostMetaEl = root.querySelector('.sf-host-meta');
  const dropzoneEl = root.querySelector('.sftp-full-dropzone');
  const dropOverlayEl = root.querySelector('.sf-drop-overlay');
  const progWrap = root.querySelector('.sftp-full-progress');
  const progLbl = root.querySelector('.sf-prog-lbl');
  const progPct = root.querySelector('.sf-prog-pct');
  const progFill = root.querySelector('.sf-prog-fill');

  hostMetaEl.textContent = `${tab.sessionConfig?.username || 'root'}@${tab.sessionConfig?.host || ''}:${tab.sessionConfig?.port || 22}`;
  tab.sftpFullEntries = [];

  let progHideTimer = null;
  tab.updateFullSftpProgress = ({ direction, fileName, pct, done }) => {
    if (progHideTimer) {
      clearTimeout(progHideTimer);
      progHideTimer = null;
    }
    const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
    progWrap.classList.remove('hidden');
    progLbl.textContent = `${direction === 'upload' ? '↑' : '↓'} ${fileName || 'Transferring...'}`;
    progPct.textContent = `${safePct}%`;
    progFill.style.width = `${safePct}%`;
    progFill.classList.toggle('done', Boolean(done));
    if (done) {
      progHideTimer = setTimeout(() => {
        progWrap.classList.add('hidden');
        progFill.style.width = '0%';
        progFill.classList.remove('done');
      }, 1800);
    }
  };

  const renderRows = () => {
    const q = (filterInput.value || '').trim().toLowerCase();
    const entries = (tab.sftpFullEntries || []).filter((item) => item.name.toLowerCase().includes(q));
    statusEl.textContent = `${entries.length} item${entries.length === 1 ? '' : 's'} — ${tab.sftpPath || '/'}`;
    listEl.innerHTML = '';

    if (!entries.length) {
      const empty = document.createElement('div');
      empty.className = 'sftp-full-empty';
      empty.textContent = q ? 'No matching files in this folder.' : 'This folder is empty. Drag & drop files here to upload.';
      listEl.appendChild(empty);
      return;
    }

    for (const item of entries) {
      const row = document.createElement('div');
      row.className = 'sftp-full-row';
      const fullPath = joinTargetPath(tab.sftpPath || '/', item.name);
      const icon = item.isDir ? '&#128193;' : '&#128196;';
      row.innerHTML = `
        <span class="sf-col-name ${item.isDir ? 'dir' : ''}"></span>
        <span class="sf-col-size">${item.isDir ? 'DIR' : formatSize(item.size)}</span>
        <span class="sf-col-perms">${item.perms || '—'}</span>
        <span class="sf-col-mtime">${formatMtime(item.mtime)}</span>
        <span class="sf-col-actions">
          ${!item.isDir ? '<button type="button" class="icon-action sf-btn-edit" title="Edit file">Edit</button>' : ''}
          <button type="button" class="icon-action sf-btn-dl" title="${item.isDir ? 'Download folder' : 'Download file'}">DL</button>
          <button type="button" class="icon-action sf-btn-chmod" title="Change permissions (chmod)">chmod</button>
          <button type="button" class="icon-action sf-btn-ren" title="Rename">Ren</button>
          <button type="button" class="icon-action sf-btn-rm" title="Delete">x</button>
        </span>
      `;
      const nameCell = row.querySelector('.sf-col-name');
      nameCell.innerHTML = `${icon} `;
      nameCell.appendChild(document.createTextNode(item.name));

      const doRename = async () => {
        const nextName = await askInputModal({
          title: `Rename ${item.isDir ? 'folder' : 'file'}`,
          label: 'New name:',
          defaultValue: item.name
        });
        if (!nextName || nextName === item.name) return;
        try {
          await window.mobaApi.sftp.rename(tab.id, fullPath, joinTargetPath(tab.sftpPath || '/', nextName));
          tab.refreshFullSftp(tab.sftpPath);
        } catch (err) {
          statusEl.textContent = `Rename failed: ${err.message}`;
        }
      };

      const doChmod = async () => {
        const curOctal = permsStringToOctal(item.perms) || (item.isDir ? '755' : '644');
        const nextMode = await askInputModal({
          title: `Change permissions — ${item.name}`,
          label: `Octal mode (current: ${item.perms || curOctal}):`,
          defaultValue: curOctal,
          placeholder: 'e.g. 755 or 644'
        });
        if (!nextMode) return;
        try {
          const res = await window.mobaApi.sftp.chmod(tab.id, fullPath, nextMode.trim());
          if (res?.ok) {
            await tab.refreshFullSftp(tab.sftpPath);
            statusEl.textContent = `chmod ${res.mode} applied to ${item.name}`;
          }
        } catch (err) {
          statusEl.textContent = `chmod failed: ${err.message}`;
        }
      };

      const doDownload = async () => {
        try {
          if (item.isDir) {
            const res = await window.mobaApi.sftp.downloadFolder(tab.id, fullPath, item.name);
            if (res?.ok) statusEl.textContent = `Downloaded ${item.name}/ (${res.fileCount} files)`;
          } else {
            await window.mobaApi.sftp.download(tab.id, fullPath, item.name);
          }
        } catch (err) {
          statusEl.textContent = `Download failed: ${err.message}`;
        }
      };

      const doDelete = async () => {
        try {
          await window.mobaApi.sftp.delete(tab.id, fullPath, item.isDir);
          tab.refreshFullSftp(tab.sftpPath);
        } catch (err) {
          statusEl.textContent = `Delete failed: ${err.message}`;
        }
      };

      row.addEventListener('dblclick', () => {
        if (item.isDir) tab.refreshFullSftp(fullPath);
        else openFileInEditor(fullPath);
      });
      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const items = [];
        if (item.isDir) {
          items.push({ icon: '<span style="color:#facc15">&#128193;</span>', label: 'Open folder', onClick: () => tab.refreshFullSftp(fullPath) });
          items.push({ icon: '<span style="color:#4ade80">&#128229;</span>', label: 'Download folder...', onClick: doDownload });
        } else {
          items.push({ icon: '<span style="color:#60a5fa">&#128221;</span>', label: 'Edit file', onClick: () => openFileInEditor(fullPath) });
          items.push({ icon: '<span style="color:#4ade80">&#128229;</span>', label: 'Download file...', onClick: doDownload });
        }
        items.push({ sep: true });
        items.push({ icon: '<span style="color:#fbbf24">&#128274;</span>', label: 'Change permissions (chmod)...', onClick: doChmod });
        items.push({ icon: '<span style="color:#93c5fd">&#9998;</span>', label: 'Rename...', onClick: doRename });
        items.push({ icon: '<span style="color:#f87171">&#128465;</span>', label: 'Delete', onClick: doDelete });
        showContextMenu(e.clientX, e.clientY, items);
      });

      row.querySelector('.sf-btn-edit')?.addEventListener('click', (e) => { e.stopPropagation(); openFileInEditor(fullPath); });
      row.querySelector('.sf-btn-dl')?.addEventListener('click', (e) => { e.stopPropagation(); doDownload(); });
      row.querySelector('.sf-btn-chmod')?.addEventListener('click', (e) => { e.stopPropagation(); doChmod(); });
      row.querySelector('.sf-btn-ren')?.addEventListener('click', (e) => { e.stopPropagation(); doRename(); });
      row.querySelector('.sf-btn-rm')?.addEventListener('click', (e) => { e.stopPropagation(); doDelete(); });
      listEl.appendChild(row);
    }
  };

  tab.refreshFullSftp = async (targetPath) => {
    statusEl.textContent = 'Loading directory...';
    try {
      const res = await window.mobaApi.sftp.list(tab.id, targetPath || tab.sftpPath || '.');
      tab.sftpPath = res.path;
      tab.sftpFullEntries = res.entries || [];
      pathInput.value = res.path;
      renderRows();
    } catch (err) {
      statusEl.textContent = `Error: ${err.message}`;
    }
  };

  root.querySelector('.sf-up').addEventListener('click', () => tab.refreshFullSftp(getParentPath(tab.sftpPath)));
  root.querySelector('.sf-refresh').addEventListener('click', () => tab.refreshFullSftp(pathInput.value));
  root.querySelector('.sf-home').addEventListener('click', () => tab.refreshFullSftp('.'));
  root.querySelector('.sf-reconnect').addEventListener('click', () => tab.reconnect?.());
  root.querySelector('.sf-upload').addEventListener('click', async () => {
    try {
      const res = await window.mobaApi.sftp.upload(tab.id, tab.sftpPath || '/');
      if (res?.ok) tab.refreshFullSftp(tab.sftpPath);
    } catch (err) {
      statusEl.textContent = `Upload failed: ${err.message}`;
    }
  });
  root.querySelector('.sf-mkdir').addEventListener('click', async () => {
    const name = await askInputModal({ title: 'Create New Folder', label: 'Folder name:', defaultValue: 'new_folder' });
    if (!name) return;
    try {
      await window.mobaApi.sftp.mkdir(tab.id, joinTargetPath(tab.sftpPath || '/', name));
      tab.refreshFullSftp(tab.sftpPath);
    } catch (err) {
      statusEl.textContent = `Create folder failed: ${err.message}`;
    }
  });
  root.querySelector('.sf-newfile').addEventListener('click', async () => {
    const name = await askInputModal({ title: 'Create New File', label: 'File name:', defaultValue: 'notes.txt' });
    if (!name) return;
    openFileInEditor(joinTargetPath(tab.sftpPath || '/', name), true);
  });

  pathInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') tab.refreshFullSftp(pathInput.value);
  });
  filterInput.addEventListener('input', renderRows);

  dropzoneEl.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropOverlayEl.classList.remove('hidden');
  });
  dropzoneEl.addEventListener('dragleave', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropOverlayEl.classList.add('hidden');
  });
  dropzoneEl.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropOverlayEl.classList.add('hidden');
    const files = [...(e.dataTransfer?.files || [])].map((f) => f.path).filter(Boolean);
    if (files.length > 0) {
      statusEl.textContent = `Uploading ${files.length} file(s)...`;
      try {
        await window.mobaApi.sftp.uploadPaths(tab.id, tab.sftpPath || '/', files);
        tab.refreshFullSftp(tab.sftpPath);
      } catch (err) {
        statusEl.textContent = `Upload failed: ${err.message}`;
      }
    }
  });

  tab.sftpFullEl = root;
  tab.hostEl.appendChild(root);
}

function joinTargetPath(basePath, childName) {
  if (basePath.includes('\\') || /^[A-Za-z]:/.test(basePath)) {
    return basePath.endsWith('\\') ? `${basePath}${childName}` : `${basePath}\\${childName}`;
  }
  return basePath === '/' ? `/${childName}` : `${basePath}/${childName}`;
}

function getParentPath(currentPath) {
  if (!currentPath) return '/';
  if (currentPath.includes('\\') || /^[A-Za-z]:/.test(currentPath)) {
    const clean = currentPath.replace(/\\+$/, '');
    const parts = clean.split('\\');
    if (parts.length <= 1) return `${parts[0]}\\`;
    parts.pop();
    return parts.length === 1 ? `${parts[0]}\\` : parts.join('\\');
  }
  const parent = currentPath.split('/').slice(0, -1).join('/');
  return parent || '/';
}

function renderSftpEntries() {
  const filter = (els.sftpFilterInput?.value || '').trim().toLowerCase();
  const active = getTab(state.activeTabId);
  if (!active) return;

  const filtered = state.sftpEntries.filter((item) =>
    item.name.toLowerCase().includes(filter)
  );

  els.sftpStatus.textContent = `${filtered.length} items (${state.sftpMode === 'sftp' ? 'SSH SFTP' : 'Local Disk'})`;
  els.sftpList.innerHTML = '';

  for (const item of filtered) {
    const row = document.createElement('div');
    row.className = 'sftp-row';
    if (item.perms) row.title = `${item.name} (${item.perms})`;
    const icon = item.isDir ? '&#128193;' : '&#128196;';
    row.innerHTML = `
      <span class="sftp-name ${item.isDir ? 'dir' : ''}"></span>
      <span class="sftp-size">${item.isDir ? 'DIR' : formatSize(item.size)}</span>
      ${!item.isDir ? '<button class="icon-action btn-edit-file" title="Edit file">Edit</button>' : ''}
      <button class="icon-action btn-ren" title="Rename">Ren</button>
      <button class="icon-action btn-dl" title="${item.isDir ? 'Open Folder' : 'Download / Save As'}">${item.isDir ? '&gt;' : 'DL'}</button>
      <button class="icon-action btn-rm" title="Delete">x</button>
    `;
    row.querySelector('.sftp-name').innerHTML = `${icon} `;
    row.querySelector('.sftp-name').appendChild(document.createTextNode(item.name));

    const fullPath = joinTargetPath(state.sftpPath, item.name);

    const handleRenameItem = async () => {
      const nextName = await askInputModal({
        title: `Rename ${item.isDir ? 'folder' : 'file'}`,
        label: 'New name:',
        defaultValue: item.name
      });
      if (!nextName || nextName === item.name) return;
      try {
        const destPath = joinTargetPath(state.sftpPath, nextName);
        await window.mobaApi.sftp.rename(active.id, fullPath, destPath);
        refreshSftpPanel(state.sftpPath);
      } catch (err) {
        els.sftpStatus.textContent = `Rename failed: ${err.message}`;
      }
    };

    row.addEventListener('dblclick', () => {
      if (item.isDir) refreshSftpPanel(fullPath);
      else openFileInEditor(fullPath);
    });

    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const menuItems = [];
      if (item.isDir) {
        menuItems.push({
          icon: '<span style="color:#facc15">&#128193;</span>',
          label: 'Open folder',
          onClick: () => refreshSftpPanel(fullPath)
        });
        menuItems.push({
          icon: '<span style="color:#4ade80">&#128229;</span>',
          label: 'Download folder...',
          onClick: async () => {
            try {
              const res = await window.mobaApi.sftp.downloadFolder(active.id, fullPath, item.name);
              if (res?.ok) {
                els.sftpStatus.textContent = `Downloaded ${item.name}/ (${res.fileCount} file${res.fileCount === 1 ? '' : 's'})`;
              }
            } catch (err) {
              els.sftpStatus.textContent = `Folder download failed: ${err.message}`;
            }
          }
        });
      } else {
        menuItems.push({
          icon: '<span style="color:#60a5fa">&#128221;</span>',
          label: 'Edit file',
          onClick: () => openFileInEditor(fullPath)
        });
        menuItems.push({
          icon: '<span style="color:#4ade80">&#128229;</span>',
          label: 'Download file...',
          onClick: async () => {
            try {
              await window.mobaApi.sftp.download(active.id, fullPath, item.name);
            } catch (err) {
              els.sftpStatus.textContent = `Download failed: ${err.message}`;
            }
          }
        });
      }
      menuItems.push({ sep: true });
      if (state.sftpMode === 'sftp') {
        menuItems.push({
          icon: '<span style="color:#fbbf24">&#128274;</span>',
          label: 'Change permissions (chmod)...',
          onClick: async () => {
            const curOctal = permsStringToOctal(item.perms) || (item.isDir ? '755' : '644');
            const nextMode = await askInputModal({
              title: `Change permissions — ${item.name}`,
              label: `Octal mode (current: ${item.perms || curOctal}):`,
              defaultValue: curOctal,
              placeholder: 'e.g. 755 or 644'
            });
            if (!nextMode) return;
            try {
              const res = await window.mobaApi.sftp.chmod(active.id, fullPath, nextMode.trim());
              if (res?.ok) {
                await refreshSftpPanel(state.sftpPath);
                els.sftpStatus.textContent = `chmod ${res.mode} applied to ${item.name}`;
              }
            } catch (err) {
              els.sftpStatus.textContent = `chmod failed: ${err.message}`;
            }
          }
        });
      }
      menuItems.push({
        icon: '<span style="color:#93c5fd">&#9998;</span>',
        label: 'Rename...',
        onClick: handleRenameItem
      });
      menuItems.push({
        icon: '<span style="color:#f87171">&#128465;</span>',
        label: 'Delete',
        onClick: async () => {
          await window.mobaApi.sftp.delete(active.id, fullPath, item.isDir);
          refreshSftpPanel(state.sftpPath);
        }
      });
      showContextMenu(e.clientX, e.clientY, menuItems);
    });

    const editBtn = row.querySelector('.btn-edit-file');
    if (editBtn) {
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openFileInEditor(fullPath);
      });
    }

    row.querySelector('.btn-ren').addEventListener('click', (e) => {
      e.stopPropagation();
      handleRenameItem();
    });

    row.querySelector('.btn-dl').addEventListener('click', (e) => {
      e.stopPropagation();
      if (item.isDir) refreshSftpPanel(fullPath);
      else window.mobaApi.sftp.download(active.id, fullPath, item.name);
    });

    row.querySelector('.btn-rm').addEventListener('click', async (e) => {
      e.stopPropagation();
      await window.mobaApi.sftp.delete(active.id, fullPath, item.isDir);
      refreshSftpPanel(state.sftpPath);
    });

    els.sftpList.appendChild(row);
  }
}

async function refreshSftpPanel(targetPath) {
  const active = getTab(state.activeTabId);
  if (!active) {
    els.sftpEmpty.classList.remove('hidden');
    els.sftpBrowser.classList.add('hidden');
    return;
  }

  if (active.browserType === 'none' || (active.type === 'ssh' && active.status !== 'connected')) {
    els.sftpEmpty.classList.remove('hidden');
    els.sftpBrowser.classList.add('hidden');
    return;
  }

  els.sftpEmpty.classList.add('hidden');
  els.sftpBrowser.classList.remove('hidden');
  els.sftpStatus.textContent = 'Loading directory...';

  const pathToLoad = targetPath || active.sftpPath || state.sftpPath || '.';
  try {
    const res = await window.mobaApi.sftp.list(active.id, pathToLoad);
    state.sftpPath = res.path;
    active.sftpPath = res.path;
    state.sftpEntries = res.entries || [];
    state.sftpMode = res.mode || (active.type === 'ssh' ? 'sftp' : 'local');

    els.sftpPathInput.value = res.path;
    els.sftpModeBadge.textContent = state.sftpMode === 'sftp' ? 'SFTP' : 'LOCAL';
    els.sftpModeBadge.classList.toggle('local', state.sftpMode !== 'sftp');
    renderSftpEntries();
  } catch (err) {
    els.sftpStatus.textContent = err.message;
  }
}

async function openFileInEditor(remotePath, isNewFile = false) {
  const active = getTab(state.activeTabId);
  if (!active) return;

  const customEditor = (state.settings?.defaultTextEditor || '').trim();
  const useExternal = customEditor && customEditor !== '<NovaX Text Editor>' && customEditor !== '<MobaTextEditor>';
  if (useExternal) {
    try {
      els.sftpStatus.textContent = 'Opening in external text editor...';
      const res = await window.mobaApi.sftp.editExternal(active.id, remotePath, isNewFile, customEditor);
      if (res?.ok) {
        els.sftpStatus.textContent = res.mode === 'remote-sync'
          ? 'Opened in external editor (saving auto-uploads back to server)'
          : 'Opened in external editor';
        if (isNewFile) refreshSftpPanel(state.sftpPath);
        return;
      }
    } catch (err) {
      els.sftpStatus.textContent = `External editor failed (${err.message}); falling back to built-in editor.`;
    }
  }

  state.editorFilePath = remotePath;
  els.editorFilepath.textContent = remotePath;
  els.editorStatus.textContent = isNewFile ? 'New File (Unsaved)' : 'Loading...';
  els.editorTextarea.value = '';
  els.editorModal.classList.remove('hidden');

  if (isNewFile) {
    els.editorTextarea.focus();
    return;
  }

  try {
    const res = await window.mobaApi.sftp.readFile(active.id, remotePath);
    els.editorTextarea.value = res.content || '';
    els.editorStatus.textContent = `${(res.content || '').length} bytes • UTF-8`;
    els.editorTextarea.focus();
  } catch (err) {
    els.editorStatus.textContent = `Error: ${err.message}`;
  }
}

async function saveEditorFile() {
  const active = getTab(state.activeTabId);
  if (!active || !state.editorFilePath) return;
  els.editorStatus.textContent = 'Saving...';
  try {
    await window.mobaApi.sftp.writeFile(active.id, state.editorFilePath, els.editorTextarea.value);
    els.editorStatus.textContent = 'Saved successfully ✓';
    if (active.protocol === 'sftp' && active.refreshFullSftp) {
      active.refreshFullSftp(active.sftpPath);
    } else {
      refreshSftpPanel(state.sftpPath);
    }
  } catch (err) {
    els.editorStatus.textContent = `Save failed: ${err.message}`;
  }
}

function closeEditorModal() {
  els.editorModal.classList.add('hidden');
  state.editorFilePath = null;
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

function openQuickLocal() {
  const sh = state.settings?.defaultShell === 'cmd.exe' ? 'cmd.exe' : 'powershell.exe';
  const tabLabel = sh === 'cmd.exe' ? 'Command Prompt' : 'Windows PowerShell';
  return createTerminalTab({ type: 'local', name: tabLabel, shell: sh });
}

function setupEvents() {
  const openNewSsh = () => openSessionModal(null, 'ssh');

  window.addEventListener('click', (e) => {
    if (!els.contextMenu.contains(e.target)) hideContextMenu();
    if (!els.splitPopover.contains(e.target) && !document.getElementById('btn-toggle-split').contains(e.target)) {
      els.splitPopover.classList.add('hidden');
    }
  });

  const showRootSessionsMenu = (clientX, clientY) => {
    const pasteLabel = state.copiedSessionName
      ? `Paste settings from "${state.copiedSessionName}" session`
      : 'Paste session settings';
    showContextMenu(clientX, clientY, [
      {
        icon: '<span style="color:#38bdf8">&#128421;</span>',
        label: 'New session',
        onClick: () => openSessionModal({ folder: '' }, 'ssh')
      },
      {
        icon: '<span style="color:#93c5fd">&#128193;</span>',
        label: 'New folder',
        onClick: createNewFolderFlow
      },
      { sep: true },
      {
        icon: '<span style="color:#facc15">&#128194;</span>',
        label: 'Import sessions (.json / .xml)...',
        onClick: handleImportSessions
      },
      {
        icon: '<span style="color:#f87171">&#128190;</span>',
        label: 'Export all sessions (.json)...',
        onClick: handleExportSessions
      },
      {
        icon: '<span style="color:#4ade80">&#9881;</span>',
        label: 'Bulk edit sessions...',
        onClick: openBulkEditModal
      },
      { sep: true },
      {
        icon: '<span style="color:#cbd5e1">&#128203;</span>',
        label: pasteLabel,
        disabled: !state.copiedSessionSettings,
        onClick: async () => {
          if (!state.copiedSessionSettings) return;
          const rootTargets = state.sessions.filter((s) => !(s.folder || '').trim());
          if (!rootTargets.length) return;
          const template = JSON.parse(JSON.stringify(state.copiedSessionSettings));
          const updatedBatch = rootTargets.map((sess) => ({
            ...sess,
            ...template,
            id: sess.id,
            name: sess.name,
            folder: sess.folder,
            host: sess.host,
            icon: sess.icon,
            comments: sess.comments
          }));
          state.sessions = await window.mobaApi.sessions.saveMany(updatedBatch);
          renderSessions();
        }
      }
    ]);
  };

  const handleDropToRoot = async (e) => {
    e.preventDefault();
    const draggedFolder = e.dataTransfer?.getData('application/x-moba-folder');
    if (draggedFolder) {
      if (!draggedFolder.includes('/')) return;
      const leaf = draggedFolder.slice(draggedFolder.lastIndexOf('/') + 1);
      const res = await window.mobaApi.folders.rename(draggedFolder, leaf);
      if (res) {
        state.sessions = res.sessions;
        state.folders = res.folders;
        if (res.folderIcons) state.folderIcons = res.folderIcons;
        renderSessions();
      }
      return;
    }
    let ids = [];
    try {
      const multiRaw = e.dataTransfer?.getData('application/x-moba-sessions');
      if (multiRaw) ids = JSON.parse(multiRaw);
    } catch {}
    if (!ids.length) {
      const singleId = e.dataTransfer?.getData('text/plain');
      if (singleId) ids = [singleId];
    }
    if (!ids.length) return;
    const res = await window.mobaApi.sessions.moveManyToFolder(ids, '');
    state.sessions = res.sessions;
    state.folders = res.folders;
    renderSessions();
  };

  const rootHeaderEl = document.getElementById('user-sessions-root');
  rootHeaderEl?.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    showRootSessionsMenu(e.clientX, e.clientY);
  });
  rootHeaderEl?.addEventListener('dragover', (e) => {
    e.preventDefault();
    rootHeaderEl.classList.add('drag-over');
  });
  rootHeaderEl?.addEventListener('dragleave', () => {
    rootHeaderEl.classList.remove('drag-over');
  });
  rootHeaderEl?.addEventListener('drop', async (e) => {
    rootHeaderEl.classList.remove('drag-over');
    await handleDropToRoot(e);
  });

  document.getElementById('btn-new-session').addEventListener('click', openNewSsh);
  els.sessionTree.addEventListener('click', (e) => {
    if (e.target !== els.sessionTree) return;
    state.selectedSessionIds.clear();
    state.selectedSessionId = null;
    renderSessions();
  });
  els.sessionTree.addEventListener('dragover', (e) => {
    if (e.target.closest('.folder-group')) return;
    e.preventDefault();
    els.sessionTree.classList.add('drag-over-root');
  });
  els.sessionTree.addEventListener('dragleave', (e) => {
    if (e.target === els.sessionTree) {
      els.sessionTree.classList.remove('drag-over-root');
    }
  });
  els.sessionTree.addEventListener('drop', async (e) => {
    els.sessionTree.classList.remove('drag-over-root');
    if (e.target.closest('.folder-group')) return;
    await handleDropToRoot(e);
  });
  els.sessionTree.addEventListener('contextmenu', (e) => {
    if (e.target !== els.sessionTree) return;
    e.preventDefault();
    showRootSessionsMenu(e.clientX, e.clientY);
  });
  document.getElementById('btn-sftp-connect-ssh').addEventListener('click', openNewSsh);
  document.getElementById('btn-sftp-open-local').addEventListener('click', openQuickLocal);
  document.getElementById('btn-settings').addEventListener('click', openSettingsModal);
  document.getElementById('btn-manage-credentials').addEventListener('click', () => openCredentialsModal('credential'));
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

  // Global Settings & Master Password events
  document.getElementById('btn-settings-close')?.addEventListener('click', closeSettingsModal);
  document.getElementById('btn-settings-cancel')?.addEventListener('click', closeSettingsModal);
  document.querySelectorAll('#settings-modal [data-settings-tab]').forEach((btn) => {
    btn.addEventListener('click', () => selectSettingsTab(btn.dataset.settingsTab));
  });
  document.getElementById('btn-set-open-creds')?.addEventListener('click', () => {
    closeSettingsModal();
    openCredentialsModal('credential');
  });
  document.getElementById('btn-presets-close')?.addEventListener('click', closePresetsModal);
  document.getElementById('btn-presets-ok')?.addEventListener('click', closePresetsModal);
  document.getElementById('btn-set-win-login')?.addEventListener('click', () => {
    const inp = document.getElementById('set-ssh-default-login');
    if (inp) inp.value = '<Same as Windows login>';
  });
  document.getElementById('btn-set-open-creds-sec')?.addEventListener('click', () => {
    closeSettingsModal();
    openCredentialsModal('credential');
  });
  document.getElementById('btn-kh-clear-all')?.addEventListener('click', async () => {
    const ok = await showConfirmModal({
      title: 'Clear Trusted Host Keys',
      message: 'Remove all saved SSH host keys (known_hosts)?',
      confirmText: 'Remove All',
      danger: true
    });
    if (!ok) return;
    await window.mobaApi.knownHosts.deleteAll();
    renderKnownHostsTable();
  });
  document.getElementById('btn-hk-save')?.addEventListener('click', () => resolveActiveHostKeyPrompt('accept-save'));
  document.getElementById('btn-hk-once')?.addEventListener('click', () => resolveActiveHostKeyPrompt('accept-once'));
  document.getElementById('btn-hk-reject')?.addEventListener('click', () => resolveActiveHostKeyPrompt('reject'));
  document.getElementById('btn-hk-close')?.addEventListener('click', () => resolveActiveHostKeyPrompt('reject'));
  window.mobaApi.knownHosts?.onHostKeyPrompt((payload) => {
    hostKeyPromptQueue.push(payload);
    processNextHostKeyPrompt();
  });
  document.getElementById('btn-term-paste-warn')?.addEventListener('click', () => {
    const d = document.getElementById('term-drawer-pastewarn');
    const b = document.getElementById('btn-term-paste-warn');
    if (!d) return;
    const willOpen = d.classList.contains('hidden');
    d.classList.toggle('hidden', !willOpen);
    b?.classList.toggle('active', willOpen);
  });
  document.getElementById('set-home-dir')?.addEventListener('change', (e) => {
    maybeSyncLogDirWithHome(e.target.value);
  });
  document.getElementById('btn-set-browse-home')?.addEventListener('click', async () => {
    const picked = await window.mobaApi.dialog.pickFile({
      title: 'Select Terminal Home Directory',
      properties: ['openDirectory']
    });
    if (picked) {
      const inp = document.getElementById('set-home-dir');
      if (inp) inp.value = picked;
      maybeSyncLogDirWithHome(picked);
    }
  });
  document.getElementById('btn-set-browse-editor')?.addEventListener('click', async () => {
    const picked = await window.mobaApi.dialog.pickFile({
      title: 'Select Default Text Editor Program',
      properties: ['openFile'],
      filters: [
        { name: 'Executable Programs (*.exe, *.cmd, *.bat)', extensions: ['exe', 'cmd', 'bat'] },
        { name: 'All Files (*.*)', extensions: ['*'] }
      ]
    });
    if (picked) {
      const inp = document.getElementById('set-text-editor');
      if (inp) inp.value = picked;
    }
  });
  document.getElementById('btn-set-reset-editor')?.addEventListener('click', () => {
    const inp = document.getElementById('set-text-editor');
    if (inp) inp.value = '<NovaX Text Editor>';
  });
  document.getElementById('btn-set-browse-log')?.addEventListener('click', async () => {
    const picked = await window.mobaApi.dialog.pickFile({
      title: 'Select Terminal Log Directory',
      properties: ['openDirectory']
    });
    if (picked) {
      const inp = document.getElementById('set-log-dir');
      if (inp) inp.value = picked;
    }
  });
  const logNameInput = document.getElementById('set-log-filename');
  const logNameTooltip = document.getElementById('log-filename-tooltip');
  const showLogNameTooltip = () => {
    hideMobaHintPopup();
    logNameTooltip?.classList.remove('hidden');
  };
  logNameInput?.addEventListener('focus', () => {
    if (logNameInput.value.trim() === '<default>') {
      logNameInput.value = '';
    }
    showLogNameTooltip();
  });
  logNameInput?.addEventListener('input', showLogNameTooltip);
  logNameInput?.addEventListener('click', showLogNameTooltip);
  logNameInput?.addEventListener('blur', () => {
    if (!logNameInput.value.trim()) {
      logNameInput.value = '<default>';
    }
    logNameTooltip?.classList.add('hidden');
  });
  logNameTooltip?.addEventListener('mousedown', (e) => {
    e.preventDefault();
  });
  document.getElementById('btn-set-reset-logname')?.addEventListener('click', () => {
    if (logNameInput) {
      logNameInput.value = '<default>';
      logNameTooltip?.classList.add('hidden');
    }
  });

  // Global NovaX HTML Hint Tooltip ([data-novax-hint])
  const hintPopup = document.getElementById('moba-hint-popup');
  let activeHintEl = null;
  const positionHintPopup = (clientX, clientY) => {
    if (!hintPopup || hintPopup.classList.contains('hidden')) return;
    const pad = 8;
    const rect = hintPopup.getBoundingClientRect();
    let left = clientX + 2;
    let top = clientY + 22;
    if (left + rect.width + pad > window.innerWidth) {
      left = Math.max(pad, window.innerWidth - rect.width - pad);
    }
    if (top + rect.height + pad > window.innerHeight) {
      top = Math.max(pad, clientY - rect.height - 10);
    }
    hintPopup.style.left = `${left}px`;
    hintPopup.style.top = `${top}px`;
  };
  document.addEventListener('mouseover', (e) => {
    if (!hintPopup) return;
    const target = e.target.closest?.('[data-novax-hint]');
    if (!target || !target.dataset.novaxHint) {
      activeHintEl = null;
      hintPopup.classList.add('hidden');
      return;
    }
    if (target === logNameInput && !logNameTooltip?.classList.contains('hidden')) {
      activeHintEl = null;
      hintPopup.classList.add('hidden');
      return;
    }
    if (target !== activeHintEl) {
      activeHintEl = target;
      hintPopup.innerHTML = target.dataset.novaxHint || '';
      hintPopup.classList.remove('hidden');
      positionHintPopup(e.clientX, e.clientY);
    }
  });
  document.addEventListener('mousemove', (e) => {
    if (activeHintEl && hintPopup && !hintPopup.classList.contains('hidden')) {
      positionHintPopup(e.clientX, e.clientY);
    }
  });
  document.addEventListener('mouseout', (e) => {
    if (!activeHintEl || !hintPopup) return;
    const nextTarget = e.relatedTarget?.closest?.('[data-novax-hint]');
    if (!nextTarget) {
      activeHintEl = null;
      hintPopup.classList.add('hidden');
    }
  });
  document.addEventListener('mousedown', () => {
    activeHintEl = null;
    hintPopup?.classList.add('hidden');
  });
  document.getElementById('btn-default-color-settings')?.addEventListener('click', () => {
    openTermColorsModal('global');
  });
  document.getElementById('btn-session-customize-colors')?.addEventListener('click', () => {
    openTermColorsModal('session');
  });
  els.fieldScheme?.addEventListener('change', () => {
    if (els.fieldScheme.value !== 'Custom color theme') {
      state.editingSessionCustomColors = null;
    }
  });
  document.getElementById('btn-tc-close')?.addEventListener('click', closeTermColorsModal);
  document.getElementById('btn-tc-cancel')?.addEventListener('click', closeTermColorsModal);
  document.getElementById('tc-cursor-type')?.addEventListener('change', renderTermColorsPreview);
  document.getElementById('tc-bold-bright')?.addEventListener('change', renderTermColorsPreview);
  document.getElementById('tc-col-bg')?.addEventListener('input', (e) => handleIndividualColorPick('BackgroundColour', e.target.value));
  document.getElementById('tc-col-fg')?.addEventListener('input', (e) => handleIndividualColorPick('ForegroundColour', e.target.value));
  document.getElementById('tc-col-cursor')?.addEventListener('input', (e) => handleIndividualColorPick('CursorColour', e.target.value));
  document.getElementById('tc-scheme-select')?.addEventListener('change', (e) => {
    const val = e.target.value;
    if (val === 'Current global color theme') {
      termColorsUiState.workingColors = { ...(termColorsUiState.baselineGlobalColors || getGlobalPalette()) };
      syncTermColorsSwatches();
    } else if (BUILTIN_COLOR_SCHEMES[val]) {
      termColorsUiState.workingColors = normalizePaletteObj(BUILTIN_COLOR_SCHEMES[val]);
      syncTermColorsSwatches();
    } else if (state.settings?.customColorThemes?.[val]) {
      termColorsUiState.workingColors = normalizePaletteObj(state.settings.customColorThemes[val]);
      syncTermColorsSwatches();
    }
    updateTermColorsThemeButtons();
  });
  document.getElementById('btn-tc-rename-theme')?.addEventListener('click', async () => {
    const sel = document.getElementById('tc-scheme-select');
    if (!sel) return;
    const curVal = sel.value;
    const customs = { ...(state.settings?.customColorThemes || {}) };
    const isRenamingExisting = Boolean(customs[curVal]);
    const rawName = await askInputModal({
      title: 'NovaX',
      label: 'Please enter a name for this color theme',
      defaultValue: isRenamingExisting ? curVal : ''
    });
    if (!rawName) return;
    const trimmed = rawName.trim();
    if (!trimmed) return;
    const reserved = new Set([
      'Current global color theme',
      'Custom color theme',
      ...Object.keys(BUILTIN_COLOR_SCHEMES)
    ]);
    if (reserved.has(trimmed) || (customs[trimmed] && trimmed !== curVal)) {
      showToast('A color theme with this name already exists.', 'warn');
      return;
    }
    if (isRenamingExisting && trimmed !== curVal) {
      delete customs[curVal];
    }
    customs[trimmed] = { ...termColorsUiState.workingColors };
    state.settings = await window.mobaApi.settings.save({ ...state.settings, customColorThemes: customs });
    populateSchemeDropdownElement(sel, trimmed);
    populateSessionSchemeSelect(els.fieldScheme?.value || 'Current global color theme');
    updateTermColorsThemeButtons();
  });
  document.getElementById('btn-tc-del-theme')?.addEventListener('click', async () => {
    const sel = document.getElementById('tc-scheme-select');
    if (!sel) return;
    const curVal = sel.value;
    const customs = { ...(state.settings?.customColorThemes || {}) };
    if (!customs[curVal]) return;
    const ok = await showConfirmModal({
      title: 'Remove Color Theme',
      message: 'Are you sure you want to remove this custom color theme from the list?',
      confirmText: 'Remove',
      danger: true
    });
    if (!ok) return;
    delete customs[curVal];
    state.settings = await window.mobaApi.settings.save({ ...state.settings, customColorThemes: customs });
    populateSchemeDropdownElement(sel, 'Custom color theme');
    populateSessionSchemeSelect(els.fieldScheme?.value === curVal ? 'Current global color theme' : els.fieldScheme?.value);
    updateTermColorsThemeButtons();
  });
  document.getElementById('btn-tc-import-theme')?.addEventListener('click', async () => {
    const res = await window.mobaApi.colors.importFile();
    if (!res || res.canceled) return;
    if (!res.ok) {
      showToast(res.error || 'This color theme file format is not supported.', 'error', 5500);
      return;
    }
    const importedPal = normalizePaletteObj(res.colors);
    termColorsUiState.workingColors = { ...importedPal };
    syncTermColorsSwatches();

    const sel = document.getElementById('tc-scheme-select');
    const existingMatch = findMatchingNamedScheme(importedPal);
    if (existingMatch) {
      populateSchemeDropdownElement(sel, existingMatch);
    } else {
      const customs = { ...(state.settings?.customColorThemes || {}) };
      const reserved = new Set([
        'Current global color theme',
        'Custom color theme',
        ...Object.keys(BUILTIN_COLOR_SCHEMES)
      ]);
      let candidate = (res.name || 'Imported theme').trim();
      if (reserved.has(candidate)) candidate = `${candidate} (Imported)`;
      let suffix = 2;
      const base = candidate;
      while (customs[candidate] && !palettesEqual(customs[candidate], importedPal)) {
        candidate = `${base} (${suffix++})`;
      }
      customs[candidate] = { ...importedPal };
      state.settings = await window.mobaApi.settings.save({ ...state.settings, customColorThemes: customs });
      populateSchemeDropdownElement(sel, candidate);
      populateSessionSchemeSelect(els.fieldScheme?.value || 'Current global color theme');
    }
    updateTermColorsThemeButtons();
  });
  document.getElementById('btn-tc-export-theme')?.addEventListener('click', async () => {
    const sel = document.getElementById('tc-scheme-select');
    const name = sel?.value || 'Current_global_color_theme';
    await window.mobaApi.colors.exportFile({
      name,
      colors: termColorsUiState.workingColors || getGlobalPalette()
    });
  });
  document.getElementById('btn-tc-ok')?.addEventListener('click', () => {
    const sel = document.getElementById('tc-scheme-select');
    const curType = document.getElementById('tc-cursor-type')?.value || 'block';
    const boldAsBright = Boolean(document.getElementById('tc-bold-bright')?.checked);
    const chosenScheme = sel?.value || 'Current global color theme';
    const chosenColors = { ...(termColorsUiState.workingColors || getGlobalPalette()) };

    if (termColorsUiState.mode === 'session') {
      populateSessionSchemeSelect(chosenScheme);
      state.editingSessionCustomColors = chosenScheme === 'Custom color theme' ? chosenColors : null;
      state.editingSessionCursorType = curType;
      state.editingSessionBoldAsBright = boldAsBright;
      if (els.fieldCursorBlink) {
        els.fieldCursorBlink.checked = curType.startsWith('blinking_');
      }
    } else {
      state.stagedTerminalColors = chosenColors;
      state.stagedCursorType = curType;
      state.stagedBoldAsBright = boldAsBright;
      state.stagedColorScheme = chosenScheme;
    }
    closeTermColorsModal();
  });

  document.getElementById('btn-set-master-pw')?.addEventListener('click', () => openMasterPassModal('configure'));
  document.getElementById('btn-master-password-open')?.addEventListener('click', () => openMasterPassModal('configure'));
  document.getElementById('btn-lock-master-pw')?.addEventListener('click', () => lockMasterVaultNow());
  document.getElementById('btn-cred-lock-now')?.addEventListener('click', () => lockMasterVaultNow());
  document.getElementById('settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nextCursorType = state.stagedCursorType || state.settings?.cursorType || 'block';
    const next = {
      ...state.settings,
      terminalHomeDir: (document.getElementById('set-home-dir')?.value || '').trim(),
      defaultTextEditor: (document.getElementById('set-text-editor')?.value || '').trim() || '<NovaX Text Editor>',
      defaultShell: document.getElementById('set-default-shell')?.value || 'powershell.exe',
      colorScheme: state.stagedColorScheme || state.settings?.colorScheme || 'Current global color theme',
      terminalColors: normalizePaletteObj(state.stagedTerminalColors || state.settings?.terminalColors || DEFAULT_TERMINAL_COLORS),
      cursorType: nextCursorType,
      cursorBlink: nextCursorType.startsWith('blinking_'),
      boldAsBright: state.stagedBoldAsBright !== undefined ? Boolean(state.stagedBoldAsBright) : (state.settings?.boldAsBright !== false),
      highlightEnabled: Boolean(document.getElementById('set-highlight-enabled')?.checked),
      activeHighlightSetId: document.getElementById('set-highlight-set')?.value || state.settings?.activeHighlightSetId || 'builtin-linux-logs',
      scrollback: Math.min(200000, Math.max(100, Math.round(Number(document.getElementById('set-scrollback')?.value) || 5000))),
      terminalWebgl: Boolean(document.getElementById('set-terminal-webgl')?.checked),
      masterAutoLockMinutes: Number(document.getElementById('set-master-autolock')?.value ?? 15),
      pasteRightClick: Boolean(document.getElementById('set-paste-rightclick')?.checked),
      pasteWarnMultiline: Boolean(document.getElementById('set-paste-warn-multiline')?.checked),
      closePrompt: Boolean(document.getElementById('set-close-prompt')?.checked),
      logTerminalOutput: Boolean(document.getElementById('set-log-enabled')?.checked),
      logDirectory: (document.getElementById('set-log-dir')?.value || '').trim(),
      logFilename: (document.getElementById('set-log-filename')?.value || '').trim() || '<default>',
      logType: document.getElementById('set-log-type')?.value || 'printable',
      backspaceCtrlH: Boolean(document.getElementById('set-backspace-ctrlh')?.checked),
      useWindowsPath: Boolean(document.getElementById('set-use-win-path')?.checked),
      promptType: document.getElementById('set-prompt-type')?.value || 'standard',
      sshEnableBrowser: Boolean(document.getElementById('set-ssh-enable-browser')?.checked),
      sshAutoSwitchBrowser: Boolean(document.getElementById('set-ssh-auto-switch-browser')?.checked),
      sshRemoteMonitoring: Boolean(document.getElementById('set-ssh-remote-monitoring')?.checked),
      sshPreserveDates: Boolean(document.getElementById('set-ssh-preserve-dates')?.checked),
      followFolder: Boolean(document.getElementById('set-follow-folder')?.checked),
      sshDefaultLogin: (document.getElementById('set-ssh-default-login')?.value || '').trim(),
      sshCompression: Boolean(document.getElementById('set-ssh-compression')?.checked),
      sshKeepalive: Boolean(document.getElementById('set-ssh-keepalive')?.checked),
      sshDisplayBanner: Boolean(document.getElementById('set-ssh-banner')?.checked)
    };
    state.settings = await window.mobaApi.settings.save(next);
    applyGlobalUiSettings();
    updateHighlightQuickPill();
    closeSettingsModal();
  });

  document.getElementById('btn-master-pass-close')?.addEventListener('click', closeMasterPassModal);
  document.getElementById('btn-master-cancel')?.addEventListener('click', closeMasterPassModal);
  document.getElementById('btn-master-remove')?.addEventListener('click', async () => {
    const cur = document.getElementById('master-current-input')?.value || '';
    const res = await window.mobaApi.credentials.removeMasterPassword(cur);
    if (!res.ok) {
      document.getElementById('master-pass-error').textContent = res.error || 'Failed to remove Master Password.';
      return;
    }
    state.credStatus = await window.mobaApi.credentials.status();
    state.credentials = await window.mobaApi.credentials.list();
    document.getElementById('credentials-modal')?.classList.add('hidden');
    updateMasterStatusText();
    renderSidebarVault();
    closeMasterPassModal();
  });
  document.getElementById('master-pass-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('master-pass-error');
    const cur = document.getElementById('master-current-input')?.value || '';
    const pw = document.getElementById('master-new-input')?.value || '';
    const conf = document.getElementById('master-confirm-input')?.value || '';
    if (masterModalMode === 'unlock') {
      const res = await window.mobaApi.credentials.unlock(pw);
      if (!res.ok) {
        errEl.textContent = res.error || 'Incorrect Master Password.';
        return;
      }
      state.credStatus = await window.mobaApi.credentials.status();
      state.credentials = res.credentials || [];
      if (Array.isArray(res.sessions)) state.sessions = res.sessions;
      else state.sessions = await window.mobaApi.sessions.list();
      if (res.presets) state.presets = res.presets;
      if (Array.isArray(res.tunnels)) state.tunnels = res.tunnels;
      recordUserActivity();
      renderSessions();
      renderSidebarVault();
      updateMasterStatusText();
      const cb = pendingMasterCallback;
      closeMasterPassModal();
      if (cb) cb();
      return;
    }
    if (pw !== conf) {
      errEl.textContent = 'Passwords do not match.';
      return;
    }
    const res = await window.mobaApi.credentials.setMasterPassword({ currentPassword: cur, newPassword: pw });
    if (!res.ok) {
      errEl.textContent = res.error || 'Failed to set Master Password.';
      return;
    }
    state.credStatus = await window.mobaApi.credentials.status();
    state.credentials = await window.mobaApi.credentials.list();
    recordUserActivity();
    updateMasterStatusText();
    renderSidebarVault();
    const cb = pendingMasterCallback;
    closeMasterPassModal();
    if (cb) cb();
  });
  els.fieldCredential.addEventListener('change', () => {
    const chosen = state.credentials.find((c) => c.id === els.fieldCredential.value);
    if (chosen) {
      els.fieldUsername.value = chosen.username || '';
      els.fieldPassword.value = '';
      els.fieldPassword.disabled = true;
      els.fieldPassword.placeholder = `Using Vault credential: ${chosen.name}`;
    } else {
      els.fieldPassword.disabled = false;
      els.fieldPassword.placeholder = 'Optional (saved in Vault)';
    }
  });

  // Sidebar Password Vault events
  document.getElementById('sb-vault-filter')?.addEventListener('input', (e) => {
    vaultState.sidebarQuery = e.target.value || '';
    renderSidebarVault();
  });
  document.getElementById('btn-sb-vault-new')?.addEventListener('click', async () => {
    if (!state.credStatus?.hasMasterPassword) {
      openMasterPassModal('configure', async () => {
        await openCredentialsModal('credential');
        openVaultEditForm(null);
      });
      return;
    }
    if (isVaultLocked()) {
      openMasterPassModal('unlock', async () => {
        await openCredentialsModal('credential');
        openVaultEditForm(null);
      });
      return;
    }
    await openCredentialsModal('credential');
    openVaultEditForm(null);
  });
  document.getElementById('btn-sb-vault-open-full')?.addEventListener('click', () => {
    openCredentialsModal('credential');
  });
  document.getElementById('btn-sb-vault-unlock')?.addEventListener('click', () => {
    if (!state.credStatus?.hasMasterPassword) {
      openMasterPassModal('configure', () => renderSidebarVault());
      return;
    }
    openMasterPassModal('unlock', () => renderSidebarVault());
  });
  document.getElementById('btn-sb-vault-set-mp')?.addEventListener('click', () => {
    openMasterPassModal('configure');
  });
  document.getElementById('btn-vault-warn-set-mp')?.addEventListener('click', () => {
    openMasterPassModal('configure');
  });

  // Password Vault Modal events
  document.getElementById('btn-cred-close')?.addEventListener('click', closeCredentialsModal);
  document.getElementById('btn-cred-ok')?.addEventListener('click', closeCredentialsModal);
  document.getElementById('vault-save-pw-mode')?.addEventListener('change', async (e) => {
    state.settings = await window.mobaApi.settings.save({ ...state.settings, savePasswordsMode: e.target.value });
  });
  document.getElementById('chk-save-passphrases')?.addEventListener('change', async (e) => {
    state.settings = await window.mobaApi.settings.save({ ...state.settings, savePassphrases: e.target.checked });
  });
  document.getElementById('vault-search')?.addEventListener('input', (e) => {
    vaultState.query = e.target.value || '';
    renderVaultUi();
  });
  document.querySelectorAll('.vault-smart-list .vault-group-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      vaultState.scope = btn.dataset.vaultScope || 'all';
      vaultState.group = '';
      vaultState.editMode = false;
      renderVaultUi();
    });
  });
  document.getElementById('btn-vault-new-group')?.addEventListener('click', async () => {
    const V = window.NovaXVaultUtils;
    const name = await askInputModal({
      title: 'New Vault Group',
      label: 'Group path (use "/" for nested folders, e.g. Network/Core):',
      defaultValue: ''
    });
    if (!name || !name.trim()) return;
    const clean = V ? V.normalizeGroupPath(name, 'General') : name.trim();
    if (!vaultState.explicitGroups.includes(clean)) vaultState.explicitGroups.push(clean);
    vaultState.scope = 'group';
    vaultState.group = clean;
    vaultState.editMode = false;
    renderVaultUi();
  });
  document.getElementById('btn-cred-new')?.addEventListener('click', () => openVaultEditForm(null));
  document.getElementById('btn-cred-edit')?.addEventListener('click', () => {
    const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
    if (selected && (selected.kind || 'credential') === 'credential') openVaultEditForm(selected);
  });
  document.getElementById('btn-vault-edit-cancel')?.addEventListener('click', () => {
    vaultState.editMode = false;
    renderVaultUi();
  });
  document.getElementById('btn-vault-edit-eye')?.addEventListener('click', () => {
    const inp = document.getElementById('vault-edit-pass');
    if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
  });
  document.getElementById('btn-vault-pwgen-toggle')?.addEventListener('click', () => {
    document.getElementById('vault-pwgen-drawer')?.classList.toggle('hidden');
  });
  document.getElementById('vault-pwgen-len')?.addEventListener('input', (e) => {
    const lbl = document.getElementById('vault-pwgen-len-val');
    if (lbl) lbl.textContent = e.target.value;
  });
  document.getElementById('btn-vault-pwgen-run')?.addEventListener('click', () => {
    const V = window.NovaXVaultUtils;
    if (!V) return;
    const pw = V.generateSecurePassword({
      length: Number(document.getElementById('vault-pwgen-len')?.value) || 20,
      upper: Boolean(document.getElementById('pwgen-upper')?.checked),
      lower: Boolean(document.getElementById('pwgen-lower')?.checked),
      digits: Boolean(document.getElementById('pwgen-digits')?.checked),
      symbols: Boolean(document.getElementById('pwgen-symbols')?.checked),
      excludeAmbiguous: Boolean(document.getElementById('pwgen-noambig')?.checked)
    });
    const inp = document.getElementById('vault-edit-pass');
    if (inp) {
      inp.value = pw;
      inp.type = 'text';
    }
  });
  document.getElementById('vault-edit-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const V = window.NovaXVaultUtils;
    const grp = V
      ? V.normalizeGroupPath(document.getElementById('vault-edit-group')?.value, 'General')
      : (document.getElementById('vault-edit-group')?.value || 'General').trim() || 'General';
    const item = {
      id: document.getElementById('vault-edit-id')?.value || `cred-${Date.now()}`,
      kind: 'credential',
      name: (document.getElementById('vault-edit-name')?.value || '').trim() || 'Untitled',
      group: grp,
      username: (document.getElementById('vault-edit-user')?.value || '').trim(),
      password: document.getElementById('vault-edit-pass')?.value || '',
      url: (document.getElementById('vault-edit-url')?.value || '').trim(),
      notes: document.getElementById('vault-edit-notes')?.value || '',
      favorite: Boolean(document.getElementById('vault-edit-fav')?.checked),
      updatedAt: Date.now()
    };
    const saveItem = async () => {
      state.credentials = await window.mobaApi.credentials.save(item);
      vaultState.selectedId = item.id;
      vaultState.editMode = false;
      if (vaultState.scope === 'session_passwords') vaultState.scope = 'all';
      renderVaultUi();
      renderCredentialDropdown(els.fieldCredential?.value || '');
    };
    if (isVaultLocked()) {
      openMasterPassModal('unlock', () => { saveItem(); });
      return;
    }
    await saveItem();
  });
  document.getElementById('btn-vault-fav-toggle')?.addEventListener('click', async () => {
    const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
    if (!selected || selected.kind === 'password') return;
    state.credentials = await window.mobaApi.credentials.save({
      ...selected,
      favorite: !selected.favorite,
      updatedAt: Date.now()
    });
    renderVaultUi();
  });
  document.getElementById('btn-vault-copy-user')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
    if (selected?.username) {
      const ok = await writeTextToClipboard(selected.username);
      if (ok) {
        flashActionButton(btn, '✓ Copied');
        if (els.statusText) els.statusText.textContent = `Copied username for "${selected.name || selected.servername}".`;
      }
    }
  });
  document.getElementById('btn-vault-reveal-pass')?.addEventListener('click', () => {
    vaultState.revealPass = !vaultState.revealPass;
    renderVaultUi();
  });
  document.getElementById('btn-vault-copy-pass')?.addEventListener('click', (e) => {
    const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
    if (selected?.password) copySecretWithAutoClear(selected.password, selected.name || 'Password', 60, e.currentTarget);
  });
  document.getElementById('btn-vault-type-term')?.addEventListener('click', (e) => {
    const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
    if (!selected) return;
    const addEnter = Boolean(document.getElementById('chk-vault-type-enter')?.checked);
    typeEntryToActiveTerminal(selected, addEnter, e.currentTarget);
  });
  document.getElementById('vault-view-url')?.addEventListener('click', (e) => {
    e.preventDefault();
    const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
    if (selected?.url) window.mobaApi.app.openExternal(selected.url);
  });
  document.getElementById('btn-vault-copy-url')?.addEventListener('click', () => {
    const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
    if (selected?.url) {
      navigator.clipboard.writeText(selected.url).catch(() => {});
      if (els.statusText) els.statusText.textContent = 'Copied URL to clipboard.';
    }
  });
  document.getElementById('btn-cred-del-selected')?.addEventListener('click', async () => {
    if (!vaultState.selectedId) return;
    const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
    const ok = await showConfirmModal({
      title: 'Delete Vault Entry',
      message: `Delete "${selected?.name || selected?.servername || 'this entry'}" from the Vault?`,
      confirmText: 'Delete',
      danger: true
    });
    if (!ok) return;
    state.credentials = await window.mobaApi.credentials.delete(vaultState.selectedId);
    vaultState.selectedId = null;
    vaultState.editMode = false;
    renderVaultUi();
    renderCredentialDropdown(els.fieldCredential?.value || '');
  });
  document.getElementById('btn-cred-del-all')?.addEventListener('click', async () => {
    const ok = await showConfirmModal({
      title: 'Clear Saved Passwords',
      message: 'Clear all auto-saved Session Passwords?',
      confirmText: 'Clear All',
      danger: true
    });
    if (!ok) return;
    state.credentials = await window.mobaApi.credentials.deleteAll('password');
    vaultState.selectedId = null;
    renderVaultUi();
  });
  document.getElementById('btn-cred-export')?.addEventListener('click', async () => {
    const doExport = async () => {
      const res = await window.mobaApi.credentials.exportFile();
      if (res?.ok && els.statusText) {
        els.statusText.textContent = `Exported ${res.count} vault entries to ${res.filePath}.`;
      } else if (res?.locked) {
        openMasterPassModal('unlock', () => { doExport(); });
      } else if (res?.error) {
        showToast(res.error, 'error', 5500);
      }
    };
    if (isVaultLocked()) {
      openMasterPassModal('unlock', () => { doExport(); });
      return;
    }
    await doExport();
  });
  document.getElementById('btn-cred-import')?.addEventListener('click', async () => {
    const doImport = async () => {
      const res = await window.mobaApi.credentials.importFile();
      if (res?.ok && Array.isArray(res.credentials)) {
        state.credentials = res.credentials;
        renderVaultUi();
        renderCredentialDropdown(els.fieldCredential?.value || '');
        if (els.statusText) els.statusText.textContent = `Imported ${res.importedCount} entries into Password Vault.`;
      } else if (res?.error) {
        showToast(res.error, 'error', 5500);
      }
    };
    if (isVaultLocked()) {
      openMasterPassModal('unlock', () => { doImport(); });
      return;
    }
    await doImport();
  });
  document.getElementById('btn-tab-add').addEventListener('click', openQuickLocal);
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
  document.getElementById('btn-ssh-keys-close')?.addEventListener('click', closeSshKeysModal);
  document.querySelectorAll('.ssh-keys-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchSshKeysTab(btn.dataset.skTab));
  });
  document.getElementById('btn-sk-refresh')?.addEventListener('click', refreshSshKeysList);
  document.getElementById('btn-sk-goto-gen')?.addEventListener('click', () => switchSshKeysTab('generate'));
  document.getElementById('sk-gen-algo')?.addEventListener('change', (e) => {
    const nameInput = document.getElementById('sk-gen-name');
    if (!nameInput) return;
    const map = {
      ed25519: 'id_ed25519',
      'rsa-4096': 'id_rsa',
      'rsa-2048': 'id_rsa',
      'ecdsa-256': 'id_ecdsa'
    };
    const v = nameInput.value.trim();
    if (!v || Object.values(map).includes(v)) {
      nameInput.value = map[e.target.value] || 'id_ed25519';
    }
  });
  document.getElementById('btn-sk-gen-eye')?.addEventListener('click', () => {
    const inp = document.getElementById('sk-gen-passphrase');
    if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
  });
  document.getElementById('btn-sk-deploy-eye')?.addEventListener('click', () => {
    const inp = document.getElementById('sk-deploy-password');
    if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
  });
  document.getElementById('sk-gen-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await generateSshKeyFromModal();
  });
  document.getElementById('sk-deploy-key-select')?.addEventListener('change', onDeployKeySelectChange);
  document.getElementById('sk-deploy-session')?.addEventListener('change', onDeploySessionSelectChange);
  document.getElementById('sk-deploy-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await deploySshKeyFromModal();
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

  document.getElementById('snippets-filter')?.addEventListener('input', renderSnippetsList);
  document.getElementById('btn-new-snippet')?.addEventListener('click', () => openSnippetModal(null));
  document.getElementById('btn-snippet-close')?.addEventListener('click', closeSnippetModal);
  document.getElementById('btn-snippet-cancel')?.addEventListener('click', closeSnippetModal);
  document.getElementById('btn-snip-cat-toggle')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleSnippetCategoryDropdown();
  });
  document.getElementById('snip-category')?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeSnippetCategoryDropdown();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      openSnippetCategoryDropdown();
    }
  });
  document.addEventListener('click', (e) => {
    const combo = document.getElementById('snip-cat-combo');
    if (combo && !combo.contains(e.target)) {
      closeSnippetCategoryDropdown();
    }
  });
  document.getElementById('snippet-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await saveSnippetFromModal();
  });
  document.getElementById('btn-snip-vars-close')?.addEventListener('click', () => resolveSnippetVarsPrompt(null));
  document.getElementById('btn-snip-vars-cancel')?.addEventListener('click', () => resolveSnippetVarsPrompt(null));
  document.getElementById('snippet-vars-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    submitSnippetVarsPrompt();
  });

  const parseQuickSshTarget = (rawVal) => {
    const cleaned = String(rawVal || '').trim().replace(/^ssh\s+/i, '').trim();
    if (!cleaned || /\s/.test(cleaned)) return null;

    let user = '';
    let hostPort = cleaned;
    if (cleaned.includes('@')) {
      const atIdx = cleaned.lastIndexOf('@');
      user = cleaned.slice(0, atIdx).trim();
      hostPort = cleaned.slice(atIdx + 1).trim();
    }
    if (!hostPort) return null;

    let host = hostPort;
    let port = 22;
    const portMatch = hostPort.match(/^(.+):(\d{1,5})$/);
    if (portMatch && !hostPort.includes('::')) {
      host = portMatch[1].trim();
      const parsedPort = Number(portMatch[2]);
      if (parsedPort >= 1 && parsedPort <= 65535) port = parsedPort;
    }

    const isIpv4 = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host);
    const isHostname = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)+$/.test(host)
      || host.toLowerCase() === 'localhost';
    if (!isIpv4 && !isHostname && !cleaned.includes('@')) return null;

    return { host, port, username: user };
  };

  const handleQuickConnectEnter = (rawVal) => {
    const val = String(rawVal || '').trim();
    if (!val) return false;

    if (val.includes('@')) {
      const target = parseQuickSshTarget(val);
      if (target) {
        createTerminalTab({
          type: 'ssh',
          name: target.username ? `${target.username}@${target.host}` : target.host,
          host: target.host,
          port: target.port,
          username: target.username
        });
        return true;
      }
    }

    const lower = val.toLowerCase();
    const exactMatch = state.sessions.find((s) =>
      (s.name || '').toLowerCase() === lower || (s.host || '').toLowerCase() === lower
    );
    if (exactMatch) {
      createTerminalTab(exactMatch);
      return true;
    }

    const target = parseQuickSshTarget(val);
    if (target) {
      const defLogin = resolveDefaultSshLogin();
      createTerminalTab({
        type: 'ssh',
        name: defLogin ? `${defLogin}@${target.host}` : target.host,
        host: target.host,
        port: target.port,
        username: defLogin
      });
      return true;
    }

    const partialMatch = state.sessions.find((s) =>
      `${s.name} ${s.host || ''}`.toLowerCase().includes(lower)
    );
    if (partialMatch) {
      createTerminalTab(partialMatch);
      return true;
    }
    return false;
  };

  els.sessionFilter.addEventListener('input', renderSessions);
  els.sessionFilter.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    handleQuickConnectEnter(els.sessionFilter.value);
  });

  els.homeSessionSearch.addEventListener('input', renderSessions);
  els.homeSessionSearch.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    handleQuickConnectEnter(els.homeSessionSearch.value);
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
  document.getElementById('btn-pick-folder-icon')?.addEventListener('click', () => {
    const iconInput = document.getElementById('folder-modal-icon');
    openIconPickerModal(iconInput?.value || 'folder', (chosen) => {
      if (iconInput) iconInput.value = chosen;
      updateFolderModalIconPreview();
    }, true);
  });
  document.getElementById('btn-folder-modal-close')?.addEventListener('click', closeFolderModal);
  document.getElementById('btn-folder-modal-cancel')?.addEventListener('click', closeFolderModal);
  document.getElementById('folder-modal-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const oldName = normalizeFolderPathClient(document.getElementById('folder-modal-oldname')?.value || '');
    const parent = normalizeFolderPathClient(document.getElementById('folder-modal-parent')?.value || '');
    const rawLeaf = normalizeFolderPathClient(document.getElementById('folder-modal-name')?.value || '');
    const icon = document.getElementById('folder-modal-icon')?.value || '';
    if (!rawLeaf) return;
    const fullName = parent ? `${parent}/${rawLeaf}` : rawLeaf;
    const res = await window.mobaApi.folders.save({ oldName, name: fullName, icon });
    if (res) {
      state.sessions = res.sessions;
      state.folders = res.folders;
      state.folderIcons = res.folderIcons || {};
      if (oldName && oldName !== fullName) {
        if (state.expandedFolders.has(oldName)) {
          state.expandedFolders.delete(oldName);
          state.expandedFolders.add(fullName);
        }
      } else if (!oldName) {
        if (parent) state.expandedFolders.add(parent);
        state.expandedFolders.add(fullName);
      }
      persistExpandedFolders();
      renderSessions();
    }
    closeFolderModal();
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

  // SFTP Toolbar, Follow Terminal Folder, Drag-and-Drop, and MobaTextEditor events
  document.getElementById('btn-sftp-up').addEventListener('click', () => {
    refreshSftpPanel(getParentPath(state.sftpPath));
  });
  document.getElementById('btn-sftp-home').addEventListener('click', () => {
    refreshSftpPanel('.');
  });
  document.getElementById('btn-sftp-refresh').addEventListener('click', () => {
    refreshSftpPanel(els.sftpPathInput.value);
  });
  els.sftpPathInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') refreshSftpPanel(els.sftpPathInput.value);
  });
  els.sftpFilterInput.addEventListener('input', renderSftpEntries);
  els.chkSftpFollow.addEventListener('change', (e) => {
    state.followTerminalFolder = e.target.checked;
  });

  document.getElementById('btn-sftp-upload').addEventListener('click', async () => {
    if (!state.activeTabId || state.activeTabId === HOME_TAB_ID) return;
    await window.mobaApi.sftp.upload(state.activeTabId, state.sftpPath);
    refreshSftpPanel(state.sftpPath);
  });

  document.getElementById('btn-sftp-mkdir').addEventListener('click', async () => {
    if (!state.activeTabId || state.activeTabId === HOME_TAB_ID) return;
    const name = await askInputModal({
      title: 'Create New Folder',
      label: 'Folder name:',
      defaultValue: 'new_folder'
    });
    if (!name) return;
    try {
      const target = joinTargetPath(state.sftpPath, name);
      await window.mobaApi.sftp.mkdir(state.activeTabId, target);
      refreshSftpPanel(state.sftpPath);
    } catch (err) {
      els.sftpStatus.textContent = `Create folder failed: ${err.message}`;
    }
  });

  document.getElementById('btn-sftp-newfile').addEventListener('click', async () => {
    if (!state.activeTabId || state.activeTabId === HOME_TAB_ID) return;
    const name = await askInputModal({
      title: 'Create New File',
      label: 'File name:',
      defaultValue: 'notes.txt'
    });
    if (!name) return;
    const target = joinTargetPath(state.sftpPath, name);
    openFileInEditor(target, true);
  });

  els.sftpDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    els.sftpDropOverlay.classList.remove('hidden');
  });
  els.sftpDropzone.addEventListener('dragleave', (e) => {
    e.preventDefault();
    e.stopPropagation();
    els.sftpDropOverlay.classList.add('hidden');
  });
  els.sftpDropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    els.sftpDropOverlay.classList.add('hidden');
    if (!state.activeTabId || state.activeTabId === HOME_TAB_ID) return;
    const files = [...(e.dataTransfer?.files || [])].map((f) => f.path).filter(Boolean);
    if (files.length > 0) {
      els.sftpStatus.textContent = `Uploading ${files.length} file(s)...`;
      await window.mobaApi.sftp.uploadPaths(state.activeTabId, state.sftpPath, files);
      refreshSftpPanel(state.sftpPath);
    }
  });

  document.getElementById('btn-editor-close').addEventListener('click', closeEditorModal);
  document.getElementById('btn-editor-cancel').addEventListener('click', closeEditorModal);
  document.getElementById('btn-editor-save').addEventListener('click', saveEditorFile);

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
    if (activeHostKeyPrompt) {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        const focusedId = document.activeElement?.id || '';
        if (focusedId === 'btn-hk-once') resolveActiveHostKeyPrompt('accept-once');
        else if (focusedId === 'btn-hk-reject') resolveActiveHostKeyPrompt('reject');
        else if (focusedId === 'btn-hk-save') resolveActiveHostKeyPrompt('accept-save');
        else resolveActiveHostKeyPrompt(activeHostKeyPrompt.status === 'changed' ? 'reject' : 'accept-save');
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        resolveActiveHostKeyPrompt('reject');
        return;
      }
    }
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

  let sftpProgressHideTimer = null;
  window.mobaApi.sftp.onProgress?.((payload) => {
    const { tabId, direction, fileName, pct, done } = payload;
    const targetTab = getTab(tabId);
    if (targetTab?.updateFullSftpProgress) {
      targetTab.updateFullSftpProgress(payload);
    }
    if (tabId && tabId !== state.activeTabId) return;
    const wrap = document.getElementById('sftp-progress-wrap');
    const lbl = document.getElementById('sftp-progress-label');
    const pctEl = document.getElementById('sftp-progress-pct');
    const fill = document.getElementById('sftp-progress-fill');
    if (!wrap || !lbl || !pctEl || !fill) return;

    if (sftpProgressHideTimer) {
      clearTimeout(sftpProgressHideTimer);
      sftpProgressHideTimer = null;
    }
    const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
    const arrow = direction === 'upload' ? '↑' : '↓';
    wrap.classList.remove('hidden');
    lbl.textContent = `${arrow} ${fileName || 'Transferring...'}`;
    pctEl.textContent = `${safePct}%`;
    fill.style.width = `${safePct}%`;
    fill.classList.toggle('done', Boolean(done));

    if (done) {
      sftpProgressHideTimer = setTimeout(() => {
        wrap.classList.add('hidden');
        fill.style.width = '0%';
        fill.classList.remove('done');
      }, 1800);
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

let tunnelWizardMode = 'L';

function escapeHtmlSafe(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function updateTunnelToolbarBadge() {
  const badge = document.getElementById('tunnels-active-badge');
  const btn = document.getElementById('btn-tools');
  const toolsCount = document.getElementById('tools-tunnel-count');
  const pill = document.getElementById('tunnels-summary-pill');
  const runningCount = state.tunnels.filter((t) => t.status === 'running').length;
  if (badge) {
    badge.textContent = String(runningCount);
    badge.classList.toggle('hidden', runningCount === 0);
  }
  if (btn) {
    btn.classList.toggle('active', runningCount > 0);
  }
  if (toolsCount) {
    toolsCount.textContent = String(runningCount);
    toolsCount.classList.toggle('hidden', runningCount === 0);
  }
  if (pill) {
    pill.textContent = `${runningCount} Running • ${state.tunnels.length} Total`;
    pill.classList.toggle('has-running', runningCount > 0);
  }
}

function renderTunnelsList() {
  const listEl = document.getElementById('tunnels-list');
  if (!listEl) return;
  updateTunnelToolbarBadge();
  listEl.innerHTML = '';

  if (!state.tunnels.length) {
    listEl.innerHTML = `
      <div class="tunnels-empty">
        <div class="tunnels-empty-title">No SSH Tunnels Configured Yet</div>
        <div class="tunnels-empty-sub">
          Create a Local (-L) tunnel to reach remote databases or internal web apps, a Remote (-R) tunnel to expose your localhost, or a Dynamic (-D) SOCKS5 proxy.
        </div>
        <button type="button" id="btn-empty-new-tunnel" class="moba-btn primary">+ Create Your First SSH Tunnel</button>
      </div>
    `;
    listEl.querySelector('#btn-empty-new-tunnel')?.addEventListener('click', () => openTunnelEditorModal(null));
    return;
  }

  for (const t of state.tunnels) {
    const mode = String(t.mode || 'L').toUpperCase();
    const status = t.status || 'stopped';
    const isRunning = status === 'running';
    const isConnecting = status === 'connecting';
    const bindAddr = t.bindAddress || '127.0.0.1';
    const localEndpoint = `${bindAddr}:${t.localPort || '?'}`;
    const sshEndpoint = `${t.sshUsername || 'root'}@${t.sshHost || '?'}:${t.sshPort || 22}`;
    const remoteEndpoint = mode === 'D'
      ? 'Dynamic Proxy (SOCKS5)'
      : `${t.remoteHost || '127.0.0.1'}:${t.remotePort || '?'}`;
    const arrow = mode === 'R' ? '◄━━━━━' : '━━━━━►';
    const modeLabel = mode === 'L' ? 'Local -L' : mode === 'R' ? 'Remote -R' : 'Dynamic -D';
    const isReconnecting = status === 'reconnecting';
    const linkedSess = t.sessionId ? state.sessions.find((s) => s.id === t.sessionId) : null;
    const effProxy = t.proxy || linkedSess?.proxy || null;
    const effHops = (Array.isArray(t.jumpHosts) && t.jumpHosts.length ? t.jumpHosts : linkedSess?.jumpHosts || []).filter((h) => h && h.host);
    const routeBadges = [];
    if (effProxy && effProxy.type && effProxy.type !== 'none' && effProxy.host) {
      routeBadges.push(`<span class="t-auto-pill">via ${escapeHtmlSafe(effProxy.type.toUpperCase())} proxy</span>`);
    }
    if (effHops.length > 0) {
      routeBadges.push(`<span class="t-auto-pill">via ${effHops.length} jump hop${effHops.length > 1 ? 's' : ''}</span>`);
    }
    const statusText = isRunning
      ? `Running${t.activeConns ? ` • ${t.activeConns} conn${t.activeConns === 1 ? '' : 's'}` : ''}`
      : isReconnecting
        ? `Reconnecting (#${t.reconnectAttempt || 1}${t.nextRetrySec ? ` in ${t.nextRetrySec}s` : ''})...`
        : isConnecting
          ? 'Connecting...'
          : status === 'error'
            ? 'Error'
            : 'Stopped';
    const copyVal = mode === 'R' ? remoteEndpoint : localEndpoint;

    const card = document.createElement('div');
    card.className = `t-card ${isReconnecting ? 'connecting' : status}`;
    card.innerHTML = `
      <div class="t-card-head">
        <div class="t-card-title-wrap">
          <span class="t-status-dot"></span>
          <span class="t-card-name">${escapeHtmlSafe(t.name || 'Unnamed Tunnel')}</span>
          <span class="type-badge type-${mode}">${modeLabel}</span>
          ${t.autoStart ? '<span class="t-auto-pill">Auto-start</span>' : ''}
          ${t.autoReconnect !== false ? '<span class="t-auto-pill">Auto-reconnect</span>' : ''}
          ${routeBadges.join('')}
        </div>
        <div class="t-card-meta">
          <span class="t-status-text">${escapeHtmlSafe(statusText)}</span>
        </div>
      </div>
      <div class="t-flow">
        <div class="t-node local">
          <span class="t-node-lbl">${mode === 'R' ? 'Local Target' : 'Local Listen'}</span>
          <span class="t-node-val" title="${escapeHtmlSafe(localEndpoint)}">${escapeHtmlSafe(localEndpoint)}</span>
        </div>
        <div class="t-arrow">${arrow}</div>
        <div class="t-node ssh">
          <span class="t-node-lbl">SSH Gateway</span>
          <span class="t-node-val" title="${escapeHtmlSafe(sshEndpoint)}">${escapeHtmlSafe(sshEndpoint)}</span>
        </div>
        <div class="t-arrow">${arrow}</div>
        <div class="t-node remote">
          <span class="t-node-lbl">${mode === 'D' ? 'Proxy Mode' : mode === 'R' ? 'Remote Listen' : 'Remote Target'}</span>
          <span class="t-node-val" title="${escapeHtmlSafe(remoteEndpoint)}">${escapeHtmlSafe(remoteEndpoint)}</span>
        </div>
      </div>
      ${t.error ? `<div class="t-error-bar">${escapeHtmlSafe(t.error)}</div>` : ''}
      <div class="t-card-foot">
        <button type="button" class="mini-btn btn-tun-copy" title="Copy endpoint address">Copy ${escapeHtmlSafe(copyVal)}</button>
        <div class="t-card-actions">
          ${isRunning || isConnecting || isReconnecting
            ? '<button type="button" class="moba-btn t-btn-stop btn-tun-stop">&#9632; Stop</button>'
            : '<button type="button" class="moba-btn t-btn-start btn-tun-start">&#9654; Start</button>'}
          <button type="button" class="moba-btn btn-tun-edit">Edit</button>
          <button type="button" class="moba-btn btn-tun-del">Delete</button>
        </div>
      </div>
    `;

    card.querySelector('.btn-tun-copy')?.addEventListener('click', (e) => {
      navigator.clipboard.writeText(copyVal).catch(() => {});
      const btn = e.currentTarget;
      const orig = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => { btn.textContent = orig; }, 1200);
    });

    card.querySelector('.btn-tun-start')?.addEventListener('click', async () => {
      if (isVaultLocked() && (t.hasLockedSecret || linkedSess?.hasLockedSecret)) {
        openMasterPassModal('unlock', async () => {
          await window.mobaApi.tunnels.start(t.id);
        });
        return;
      }
      await window.mobaApi.tunnels.start(t.id);
    });

    card.querySelector('.btn-tun-stop')?.addEventListener('click', async () => {
      await window.mobaApi.tunnels.stop(t.id);
    });

    card.querySelector('.btn-tun-edit')?.addEventListener('click', () => {
      openTunnelEditorModal(t);
    });

    card.querySelector('.btn-tun-del')?.addEventListener('click', async () => {
      state.tunnels = await window.mobaApi.tunnels.delete(t.id);
      renderTunnelsList();
    });

    listEl.appendChild(card);
  }
}

async function openTunnelsModal() {
  state.tunnels = await window.mobaApi.tunnels.list();
  renderTunnelsList();
  document.getElementById('tunnels-modal')?.classList.remove('hidden');
}

function closeTunnelsModal() {
  document.getElementById('tunnels-modal')?.classList.add('hidden');
}

function setTunnelWizardMode(mode) {
  tunnelWizardMode = ['L', 'R', 'D'].includes(mode) ? mode : 'L';
  document.querySelectorAll('.tun-mode-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tunMode === tunnelWizardMode);
  });

  const desc = document.getElementById('tun-mode-desc');
  const arrow1 = document.getElementById('tun-arrow-1');
  const arrow2 = document.getElementById('tun-arrow-2');
  const localTitle = document.getElementById('tun-local-box-title');
  const bindLbl = document.getElementById('tun-bind-lbl');
  const localPortLbl = document.getElementById('tun-local-port-lbl');
  const remoteTitle = document.getElementById('tun-remote-box-title');
  const remoteHostLbl = document.getElementById('tun-remote-host-lbl');
  const remotePortLbl = document.getElementById('tun-remote-port-lbl');
  const remoteFields = document.getElementById('tun-remote-fields');
  const socksInfo = document.getElementById('tun-socks-info');
  const remoteHostInput = document.getElementById('tun-remote-host');
  const remotePortInput = document.getElementById('tun-remote-port');

  if (tunnelWizardMode === 'L') {
    if (desc) desc.textContent = 'Forward a local port on your PC through the SSH server to reach a remote service (e.g. Database, Redis, Internal Web UI).';
    if (arrow1) arrow1.textContent = '━━━►';
    if (arrow2) arrow2.textContent = '━━━►';
    if (localTitle) localTitle.textContent = 'My PC (Local Listen)';
    if (bindLbl) bindLbl.textContent = 'Bind Address';
    if (localPortLbl) localPortLbl.textContent = 'Local Port';
    if (remoteTitle) remoteTitle.textContent = 'Remote Target';
    if (remoteHostLbl) remoteHostLbl.textContent = 'Remote Host';
    if (remotePortLbl) remotePortLbl.textContent = 'Remote Port';
    remoteFields?.classList.remove('hidden');
    socksInfo?.classList.add('hidden');
    if (remoteHostInput) remoteHostInput.required = true;
    if (remotePortInput) remotePortInput.required = true;
  } else if (tunnelWizardMode === 'R') {
    if (desc) desc.textContent = 'Expose a service running on your local PC to the remote SSH server (e.g. share localhost:3000 for webhook testing).';
    if (arrow1) arrow1.textContent = '◄━━━';
    if (arrow2) arrow2.textContent = '◄━━━';
    if (localTitle) localTitle.textContent = 'My PC (Local Service)';
    if (bindLbl) bindLbl.textContent = 'Local Target Host';
    if (localPortLbl) localPortLbl.textContent = 'Local Service Port';
    if (remoteTitle) remoteTitle.textContent = 'Remote Listen';
    if (remoteHostLbl) remoteHostLbl.textContent = 'Remote Bind Host';
    if (remotePortLbl) remotePortLbl.textContent = 'Remote Listen Port';
    remoteFields?.classList.remove('hidden');
    socksInfo?.classList.add('hidden');
    if (remoteHostInput) remoteHostInput.required = true;
    if (remotePortInput) remotePortInput.required = true;
  } else {
    if (desc) desc.textContent = 'Start a local SOCKS5 proxy that dynamically tunnels browser or application traffic through the SSH server.';
    if (arrow1) arrow1.textContent = '━━━►';
    if (arrow2) arrow2.textContent = '━━━►';
    if (localTitle) localTitle.textContent = 'My PC (SOCKS5 Listen)';
    if (bindLbl) bindLbl.textContent = 'Bind Address';
    if (localPortLbl) localPortLbl.textContent = 'SOCKS5 Port';
    if (remoteTitle) remoteTitle.textContent = 'Dynamic Proxy';
    remoteFields?.classList.add('hidden');
    socksInfo?.classList.remove('hidden');
    if (remoteHostInput) remoteHostInput.required = false;
    if (remotePortInput) remotePortInput.required = false;
    const prev = document.getElementById('tun-socks-port-preview');
    const lp = document.getElementById('tun-local-port');
    if (prev && lp) prev.textContent = lp.value || '1080';
  }
}

function openTunnelEditorModal(existing = null) {
  const titleEl = document.getElementById('tun-editor-title');
  const pickEl = document.getElementById('tun-session-pick');
  if (titleEl) titleEl.textContent = existing ? 'Edit SSH Tunnel' : 'New SSH Tunnel';

  if (pickEl) {
    pickEl.innerHTML = '<option value="">— Manual SSH server —</option>';
    const sshSessions = state.sessions.filter((s) => !s.type || s.type === 'ssh');
    for (const s of sshSessions) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = `${s.name || s.host} (${s.username || 'root'}@${s.host}:${s.port || 22})`;
      pickEl.appendChild(opt);
    }
    pickEl.value = existing?.sessionId || '';
  }

  document.getElementById('tun-id').value = existing?.id || '';
  document.getElementById('tun-name').value = existing?.name || '';
  document.getElementById('tun-bind-addr').value = existing?.bindAddress || '127.0.0.1';
  document.getElementById('tun-local-port').value = existing?.localPort || '';
  document.getElementById('tun-ssh-host').value = existing?.sshHost || '';
  document.getElementById('tun-ssh-port').value = existing?.sshPort || 22;
  document.getElementById('tun-ssh-user').value = existing?.sshUsername || 'root';
  document.getElementById('tun-ssh-pass').value = existing?.password || existing?.sshPassword || '';
  document.getElementById('tun-ssh-key').value = existing?.privateKeyPath || existing?.sshPrivateKeyPath || '';
  document.getElementById('tun-remote-host').value = existing?.remoteHost || '127.0.0.1';
  document.getElementById('tun-remote-port').value = existing?.remotePort || '';
  document.getElementById('tun-autostart').checked = Boolean(existing?.autoStart);
  const autoReconnEl = document.getElementById('tun-autoreconnect');
  if (autoReconnEl) autoReconnEl.checked = existing ? existing.autoReconnect !== false : true;

  setTunnelWizardMode(existing?.mode || 'L');
  document.getElementById('tunnel-editor-modal')?.classList.remove('hidden');
  setTimeout(() => document.getElementById('tun-name')?.focus(), 20);
}

function closeTunnelEditorModal() {
  document.getElementById('tunnel-editor-modal')?.classList.add('hidden');
}

async function saveTunnelFromWizard(startAfterSave = false) {
  const existingId = document.getElementById('tun-id').value.trim();
  const payload = {
    id: existingId || `tun-${Date.now()}`,
    name: document.getElementById('tun-name').value.trim() || 'SSH Tunnel',
    mode: tunnelWizardMode,
    sessionId: document.getElementById('tun-session-pick').value || '',
    bindAddress: document.getElementById('tun-bind-addr').value.trim() || '127.0.0.1',
    localPort: Number(document.getElementById('tun-local-port').value) || 0,
    sshHost: document.getElementById('tun-ssh-host').value.trim(),
    sshPort: Number(document.getElementById('tun-ssh-port').value) || 22,
    sshUsername: document.getElementById('tun-ssh-user').value.trim() || 'root',
    password: document.getElementById('tun-ssh-pass').value,
    privateKeyPath: document.getElementById('tun-ssh-key').value.trim(),
    remoteHost: tunnelWizardMode === 'D' ? '' : (document.getElementById('tun-remote-host').value.trim() || '127.0.0.1'),
    remotePort: tunnelWizardMode === 'D' ? 0 : (Number(document.getElementById('tun-remote-port').value) || 0),
    autoStart: document.getElementById('tun-autostart').checked,
    autoReconnect: Boolean(document.getElementById('tun-autoreconnect')?.checked)
  };

  const saveTunnelPayload = async () => {
    state.tunnels = await window.mobaApi.tunnels.save(payload);
    closeTunnelEditorModal();
    renderTunnelsList();
  };
  if (isVaultLocked() && hasPlainSecrets(payload)) {
    openMasterPassModal('unlock', () => { saveTunnelPayload(); });
    return;
  }
  await saveTunnelPayload();

  if (startAfterSave) {
    await window.mobaApi.tunnels.start(payload.id);
  }
}

let pendingSnippetVarsPrompt = null;

function parseSnippetVars(commandText) {
  const vars = [];
  const seen = new Set();
  const re = /\{\{\s*([a-zA-Z0-9_.-]+)(?:=([^}]*))?\s*\}\}/g;
  let m;
  while ((m = re.exec(String(commandText || ''))) !== null) {
    const name = m[1];
    const defVal = m[2] !== undefined ? m[2] : '';
    if (!seen.has(name)) {
      seen.add(name);
      vars.push({ name, defaultValue: defVal });
    }
  }
  return vars;
}

function applySnippetVars(commandText, valuesMap) {
  return String(commandText || '').replace(/\{\{\s*([a-zA-Z0-9_.-]+)(?:=([^}]*))?\s*\}\}/g, (_all, name, defVal) => {
    if (valuesMap && Object.prototype.hasOwnProperty.call(valuesMap, name)) {
      return valuesMap[name];
    }
    return defVal !== undefined ? defVal : '';
  });
}

function resolveSnippetVarsPrompt(result) {
  const modal = document.getElementById('snippet-vars-modal');
  modal?.classList.add('hidden');
  const cb = pendingSnippetVarsPrompt?.resolve;
  pendingSnippetVarsPrompt = null;
  if (cb) cb(result);
}

function submitSnippetVarsPrompt() {
  if (!pendingSnippetVarsPrompt) return;
  const vals = {};
  for (const v of pendingSnippetVarsPrompt.vars) {
    const inp = document.getElementById(`snip-var-input-${v.name}`);
    vals[v.name] = inp ? inp.value : v.defaultValue;
  }
  resolveSnippetVarsPrompt(vals);
}

function promptSnippetVars(snippet, vars) {
  return new Promise((resolve) => {
    pendingSnippetVarsPrompt = { snippet, vars, resolve };
    const titleEl = document.getElementById('snip-vars-title');
    const fieldsEl = document.getElementById('snip-vars-fields');
    const previewEl = document.getElementById('snip-vars-preview');
    if (titleEl) titleEl.textContent = `Run: ${snippet.name}`;
    if (fieldsEl) fieldsEl.innerHTML = '';

    const updatePreview = () => {
      const vals = {};
      for (const v of vars) {
        const inp = document.getElementById(`snip-var-input-${v.name}`);
        vals[v.name] = inp ? inp.value : v.defaultValue;
      }
      if (previewEl) previewEl.textContent = applySnippetVars(snippet.command, vals);
    };

    for (const v of vars) {
      const row = document.createElement('div');
      row.className = 'form-row';
      row.innerHTML = `
        <label for="snip-var-input-${escapeHtmlSafe(v.name)}">${escapeHtmlSafe(v.name)}</label>
        <input id="snip-var-input-${escapeHtmlSafe(v.name)}" type="text" value="${escapeHtmlSafe(v.defaultValue)}" placeholder="Enter ${escapeHtmlSafe(v.name)}" required />
      `;
      row.querySelector('input')?.addEventListener('input', updatePreview);
      fieldsEl?.appendChild(row);
    }

    updatePreview();
    document.getElementById('snippet-vars-modal')?.classList.remove('hidden');
    setTimeout(() => {
      const firstInput = fieldsEl?.querySelector('input');
      firstInput?.focus();
      firstInput?.select();
    }, 20);
  });
}

function sendSnippetTextToTerminal(commandText, pressEnter = true) {
  const normalized = String(commandText || '').replace(/\r\n/g, '\r').replace(/\n/g, '\r');
  const payload = pressEnter && !normalized.endsWith('\r') ? `${normalized}\r` : normalized;

  if (state.multiExec) {
    const targets = state.tabs.filter((t) => t.term && !t.isSftpOnly && !state.multiExecExcludedIds.has(t.id));
    if (!targets.length) {
      els.statusText.textContent = 'No active MultiExec terminals to run macro.';
      return;
    }
    for (const t of targets) {
      window.mobaApi.term.write(t.id, payload);
    }
    els.statusText.textContent = `Ran macro across ${targets.length} MultiExec terminal${targets.length === 1 ? '' : 's'}.`;
    const active = getTab(state.activeTabId);
    active?.term?.focus();
    return;
  }

  const active = getTab(state.activeTabId);
  if (!active || !active.term || active.isSftpOnly) {
    els.statusText.textContent = 'Open a terminal tab first to run a macro.';
    return;
  }
  window.mobaApi.term.write(active.id, payload);
  active.term.focus();
}

async function runSnippet(snippet, forceAutoEnter = null) {
  if (!snippet) return;
  const vars = parseSnippetVars(snippet.command);
  let finalCmd = snippet.command;
  if (vars.length > 0) {
    const vals = await promptSnippetVars(snippet, vars);
    if (!vals) return;
    finalCmd = applySnippetVars(snippet.command, vals);
  }
  const autoEnter = forceAutoEnter !== null ? forceAutoEnter : snippet.autoEnter !== false;
  sendSnippetTextToTerminal(finalCmd, autoEnter);
}

function renderSnippetsList() {
  const listEl = document.getElementById('snippets-list');
  if (!listEl) return;
  const q = (document.getElementById('snippets-filter')?.value || '').trim().toLowerCase();
  listEl.innerHTML = '';

  const filtered = state.snippets.filter((s) => {
    if (!q) return true;
    return (
      String(s.name || '').toLowerCase().includes(q) ||
      String(s.category || '').toLowerCase().includes(q) ||
      String(s.command || '').toLowerCase().includes(q) ||
      String(s.description || '').toLowerCase().includes(q)
    );
  });

  if (!filtered.length) {
    listEl.innerHTML = `
      <div class="snippets-empty">
        <div>${q ? 'No matching macros found.' : 'No macros yet.<br>Save reusable commands with <code>{{var}}</code> placeholders and run them in 1 click.'}</div>
        ${!q ? '<button type="button" id="btn-empty-new-snippet" class="moba-btn primary">+ New Macro</button>' : ''}
      </div>
    `;
    listEl.querySelector('#btn-empty-new-snippet')?.addEventListener('click', () => openSnippetModal(null));
    return;
  }

  const byCat = new Map();
  for (const s of filtered) {
    const cat = (s.category || 'General').trim() || 'General';
    if (!byCat.has(cat)) byCat.set(cat, []);
    byCat.get(cat).push(s);
  }

  const sortedCats = [...byCat.keys()].sort((a, b) => a.localeCompare(b));
  for (const cat of sortedCats) {
    const items = byCat.get(cat);
    const isCollapsed = !q && state.collapsedSnippetCats.has(cat);

    const group = document.createElement('div');
    group.className = 'snip-cat-group';

    const head = document.createElement('div');
    head.className = 'snip-cat-head';
    head.innerHTML = `
      <span class="snip-cat-left">
        <span>${isCollapsed ? '&#9656;' : '&#9662;'}</span>
        <span>${escapeHtmlSafe(cat)}</span>
      </span>
      <span class="snip-cat-count">${items.length}</span>
    `;
    head.addEventListener('click', () => {
      if (state.collapsedSnippetCats.has(cat)) state.collapsedSnippetCats.delete(cat);
      else state.collapsedSnippetCats.add(cat);
      renderSnippetsList();
    });
    head.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      showContextMenu(e.clientX, e.clientY, [
        {
          icon: '<span style="color:#4ade80">&#43;</span>',
          label: 'New macro here',
          onClick: () => openSnippetModal(null, cat)
        },
        { sep: true },
        {
          icon: '<span style="color:#93c5fd">&#9998;</span>',
          label: 'Rename category...',
          onClick: async () => {
            const nextName = await askInputModal({
              title: 'Rename Macro Category',
              label: `New name for "${cat}"`,
              defaultValue: cat,
              placeholder: 'Category name'
            });
            if (!nextName || nextName === cat) return;
            state.snippets = await window.mobaApi.snippets.renameCategory(cat, nextName);
            if (state.collapsedSnippetCats.has(cat)) {
              state.collapsedSnippetCats.delete(cat);
              state.collapsedSnippetCats.add(nextName);
            }
            renderSnippetsList();
          }
        },
        {
          icon: '<span style="color:#f87171">&#128465;</span>',
          label: 'Delete category',
          onClick: async () => {
            const totalInCat = state.snippets.filter(
              (s) => (String(s.category || 'General').trim() || 'General') === cat
            ).length;
            const ok = await showConfirmModal({
              title: 'Delete Macro Category',
              message: `Delete category "${cat}" and all ${totalInCat} macro${totalInCat === 1 ? '' : 's'} inside it?`,
              confirmText: 'Delete',
              danger: true
            });
            if (!ok) return;
            state.snippets = await window.mobaApi.snippets.deleteCategory(cat);
            state.collapsedSnippetCats.delete(cat);
            renderSnippetsList();
          }
        }
      ]);
    });

    const body = document.createElement('div');
    body.className = `snip-cat-items${isCollapsed ? ' collapsed' : ''}`;

    for (const s of items) {
      const row = document.createElement('div');
      row.className = 'snip-item';
      const firstLine = String(s.command || '').split(/\r?\n/)[0] || '';
      row.title = s.description ? `${s.description}\n\n${s.command}` : s.command;
      row.innerHTML = `
        <div class="snip-item-info">
          <div class="snip-item-name">${escapeHtmlSafe(s.name)}</div>
          <div class="snip-item-cmd">${escapeHtmlSafe(firstLine)}</div>
        </div>
        <button type="button" class="snip-run-btn" title="${s.autoEnter !== false ? 'Run command in terminal' : 'Paste command in terminal'}">&#9654;</button>
      `;

      row.querySelector('.snip-run-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        runSnippet(s);
      });
      row.addEventListener('dblclick', () => runSnippet(s));
      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        showContextMenu(e.clientX, e.clientY, [
          { icon: '<span style="color:#4ade80">&#9654;</span>', label: 'Run in terminal', onClick: () => runSnippet(s, true) },
          { icon: '<span style="color:#7dd3fc">&#128203;</span>', label: 'Paste without Enter', onClick: () => runSnippet(s, false) },
          { sep: true },
          { icon: '<span style="color:#93c5fd">&#9998;</span>', label: 'Edit macro...', onClick: () => openSnippetModal(s) },
          {
            icon: '<span style="color:#cbd5e1">&#128196;</span>',
            label: 'Duplicate',
            onClick: async () => {
              state.snippets = await window.mobaApi.snippets.save({
                ...s,
                id: `snip-${Date.now()}`,
                name: `${s.name} (Copy)`
              });
              renderSnippetsList();
            }
          },
          { sep: true },
          {
            icon: '<span style="color:#f87171">&#128465;</span>',
            label: 'Delete',
            onClick: async () => {
              state.snippets = await window.mobaApi.snippets.delete(s.id);
              renderSnippetsList();
            }
          }
        ]);
      });

      body.appendChild(row);
    }

    group.appendChild(head);
    group.appendChild(body);
    listEl.appendChild(group);
  }
}

function getExistingSnippetCategories() {
  const counts = new Map();
  for (const s of state.snippets) {
    const cat = (String(s.category || 'General').trim() || 'General');
    counts.set(cat, (counts.get(cat) || 0) + 1);
  }
  if (counts.size === 0) {
    counts.set('General', 0);
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function renderSnippetCategoryDropdown() {
  const dropdown = document.getElementById('snip-cat-dropdown');
  const input = document.getElementById('snip-category');
  if (!dropdown) return;
  const currentVal = (input?.value || '').trim();
  const categories = getExistingSnippetCategories();
  dropdown.innerHTML = '';
  for (const [cat, count] of categories) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `snip-cat-option${currentVal === cat ? ' active' : ''}`;
    btn.innerHTML = `
      <span>${escapeHtmlSafe(cat)}</span>
      <span class="snip-cat-option-count">${count}</span>
    `;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (input) input.value = cat;
      closeSnippetCategoryDropdown();
      input?.focus();
    });
    dropdown.appendChild(btn);
  }
}

function openSnippetCategoryDropdown() {
  const dropdown = document.getElementById('snip-cat-dropdown');
  if (!dropdown) return;
  renderSnippetCategoryDropdown();
  dropdown.classList.remove('hidden');
}

function closeSnippetCategoryDropdown() {
  document.getElementById('snip-cat-dropdown')?.classList.add('hidden');
}

function toggleSnippetCategoryDropdown() {
  const dropdown = document.getElementById('snip-cat-dropdown');
  if (!dropdown) return;
  if (dropdown.classList.contains('hidden')) openSnippetCategoryDropdown();
  else closeSnippetCategoryDropdown();
}

function openSnippetModal(existing = null, defaultCategory = null) {
  const titleEl = document.getElementById('snippet-modal-title');
  if (titleEl) titleEl.textContent = existing ? 'Edit Macro' : 'New Macro';

  closeSnippetCategoryDropdown();

  document.getElementById('snip-id').value = existing?.id || '';
  document.getElementById('snip-name').value = existing?.name || '';
  document.getElementById('snip-category').value = existing?.category || defaultCategory || 'General';
  document.getElementById('snip-command').value = existing?.command || '';
  document.getElementById('snip-desc').value = existing?.description || '';
  document.getElementById('snip-auto-enter').checked = existing ? existing.autoEnter !== false : true;

  document.getElementById('snippet-modal')?.classList.remove('hidden');
  setTimeout(() => document.getElementById('snip-name')?.focus(), 20);
}

function closeSnippetModal() {
  closeSnippetCategoryDropdown();
  document.getElementById('snippet-modal')?.classList.add('hidden');
}

async function saveSnippetFromModal() {
  const id = document.getElementById('snip-id').value.trim();
  const payload = {
    id: id || `snip-${Date.now()}`,
    name: document.getElementById('snip-name').value.trim() || 'Untitled Macro',
    category: document.getElementById('snip-category').value.trim() || 'General',
    command: document.getElementById('snip-command').value,
    description: document.getElementById('snip-desc').value.trim(),
    autoEnter: document.getElementById('snip-auto-enter').checked
  };
  state.snippets = await window.mobaApi.snippets.save(payload);
  closeSnippetModal();
  renderSnippetsList();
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
  const actions = [
    { icon: '&#10133;', title: 'New Session...', sub: 'Open Session Settings wizard (SSH / Telnet / SFTP)', keywords: 'new session ssh telnet sftp', run: () => openSessionModal(null, 'ssh') },
    { icon: '&#128421;', title: 'New Local Terminal', sub: 'Ctrl+T • Open local PowerShell/CMD tab', keywords: 'local terminal shell powershell cmd', run: () => openQuickLocal() },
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

let cachedSshKeys = [];

function initSshKeysModalHelpers() {
  document.getElementById('ssh-keys-modal')?.addEventListener('click', (e) => {
    if (e.target?.id === 'ssh-keys-modal') closeSshKeysModal();
  });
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
  initBulkEditHelpers();
}

// Tools: Network Tools Suite (Ping Monitor, DNS Lookup, Traceroute, Subnet / CIDR)
const netPing = { timer: null, running: false, busy: false, sent: 0, lost: 0, samples: [], max: 60 };
const netMultiPing = { timer: null, running: false, busy: false, runSeq: 0, round: 0, filter: 'all', hosts: [], maxHosts: 64, concurrency: 8 };
const netTrace = { running: false, runId: null, hops: [], infoLines: [], target: '', unsub: null };
let netSubnetLastResult = null;

function getActiveTabHost() {
  const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
  return String(activeTab?.sessionConfig?.host || '').trim();
}

function populateNetTargetSelect(selectId) {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  sel.innerHTML = '<option value="">-- Custom host --</option>';

  const openTabsWithHost = state.tabs.filter((t) => t.sessionConfig?.host);
  if (openTabsWithHost.length) {
    const grp = document.createElement('optgroup');
    grp.label = 'Open Tabs';
    for (const t of openTabsWithHost) {
      const host = String(t.sessionConfig.host).trim();
      const opt = document.createElement('option');
      opt.value = host;
      opt.textContent = `${t.title || host} (${host})${t.id === state.activeTabId ? ' • Active' : ''}`;
      grp.appendChild(opt);
    }
    sel.appendChild(grp);
  }

  const savedWithHost = state.sessions.filter((s) => s.host);
  if (savedWithHost.length) {
    const grp = document.createElement('optgroup');
    grp.label = 'Saved Sessions';
    for (const s of savedWithHost) {
      const host = String(s.host).trim();
      const opt = document.createElement('option');
      opt.value = host;
      opt.textContent = `${s.name} (${host})`;
      grp.appendChild(opt);
    }
    sel.appendChild(grp);
  }
}

function getNetTabHostInput(tab) {
  if (tab === 'ping') return document.getElementById('net-ping-host');
  if (tab === 'dns') return document.getElementById('net-dns-host');
  if (tab === 'traceroute') return document.getElementById('net-trace-host');
  return null;
}

function pivotNetToolsHost(fromTab, toTab) {
  const fromInput = getNetTabHostInput(fromTab);
  const toInput = getNetTabHostInput(toTab);
  const host = fromInput?.value.trim();
  if (host && toInput) toInput.value = host;
  switchNetToolsTab(toTab);
  setTimeout(() => toInput?.focus(), 20);
}

function copyTextWithFeedback(text, btn, doneLabel = 'Copied!') {
  if (!text) return;
  navigator.clipboard?.writeText(text).then(() => {
    if (!btn) return;
    const prev = btn.textContent;
    btn.textContent = doneLabel;
    setTimeout(() => { btn.textContent = prev; }, 1200);
  }).catch(() => {});
}

function initNetToolsHelpers() {
  const toolsPop = document.getElementById('tools-popover');
  document.getElementById('btn-tools')?.addEventListener('click', (e) => {
    e.stopPropagation();
    toolsPop?.classList.toggle('hidden');
  });
  toolsPop?.querySelectorAll('.tools-opt').forEach((opt) => {
    opt.addEventListener('click', () => {
      toolsPop.classList.add('hidden');
      const tool = opt.dataset.tool;
      if (tool === 'vault') openCredentialsModal('credential');
      else if (tool === 'ssh-keys') openSshKeysModal('keys');
      else if (tool === 'tunnels') openTunnelsModal();
      else openNetToolsModal(tool);
    });
  });
  window.addEventListener('click', (e) => {
    if (toolsPop && !toolsPop.contains(e.target) && !document.getElementById('btn-tools')?.contains(e.target)) {
      toolsPop.classList.add('hidden');
    }
  });
  document.getElementById('btn-net-close')?.addEventListener('click', closeNetToolsModal);
  document.getElementById('net-tools-modal')?.addEventListener('click', (e) => {
    if (e.target?.id === 'net-tools-modal') closeNetToolsModal();
  });
  document.querySelectorAll('.net-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchNetToolsTab(btn.dataset.netTab));
  });
  document.querySelectorAll('.net-pivot-btn').forEach((btn) => {
    btn.addEventListener('click', () => pivotNetToolsHost(btn.dataset.pivotFrom, btn.dataset.pivotTo));
  });

  // Ping controls
  document.getElementById('btn-net-ping-toggle')?.addEventListener('click', () => {
    if (netPing.running) stopNetPing();
    else startNetPing();
  });
  document.getElementById('btn-net-ping-clear')?.addEventListener('click', resetNetPingStats);
  document.getElementById('net-ping-session')?.addEventListener('change', (e) => {
    if (e.target.value) document.getElementById('net-ping-host').value = e.target.value;
  });
  document.getElementById('net-ping-host')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); if (!netPing.running) startNetPing(); }
  });
  document.getElementById('net-ping-interval')?.addEventListener('change', () => {
    if (netPing.running) { stopNetPing(); startNetPing(); }
  });

  // DNS controls
  document.getElementById('net-dns-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await runNetDnsLookup();
  });

  // Multi-Host Ping controls
  document.getElementById('btn-net-mp-load')?.addEventListener('click', loadMultiPingFromSource);
  document.getElementById('btn-net-mp-add')?.addEventListener('click', () => addMultiPingFromInput());
  const mpAddInput = document.getElementById('net-mp-add-input');
  mpAddInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addMultiPingFromInput(); }
  });
  mpAddInput?.addEventListener('paste', (e) => {
    const pasted = e.clipboardData?.getData('text') || '';
    if (pasted.includes('\n')) {
      e.preventDefault();
      addMultiPingFromText(pasted);
      mpAddInput.value = '';
    }
  });
  document.getElementById('btn-net-mp-toggle')?.addEventListener('click', () => {
    if (netMultiPing.running) stopNetMultiPing();
    else startNetMultiPing();
  });
  document.getElementById('net-mp-interval')?.addEventListener('change', () => {
    if (netMultiPing.running) { stopNetMultiPing(); startNetMultiPing(); }
  });
  document.getElementById('btn-net-mp-reset')?.addEventListener('click', resetNetMultiPingStats);
  document.getElementById('btn-net-mp-clear')?.addEventListener('click', clearNetMultiPingList);
  document.getElementById('btn-net-mp-copy')?.addEventListener('click', (e) => {
    const mp = window.NovaXMultiPing;
    if (!mp || !netMultiPing.hosts.length) return;
    copyTextWithFeedback(mp.formatMultiPingCsv(netMultiPing.hosts), e.currentTarget);
  });
  document.querySelectorAll('.net-mp-filter').forEach((btn) => {
    btn.addEventListener('click', () => {
      netMultiPing.filter = btn.dataset.mpFilter || 'all';
      document.querySelectorAll('.net-mp-filter').forEach((b) => b.classList.toggle('active', b === btn));
      renderNetMultiPingTable();
    });
  });

  // Traceroute controls
  document.getElementById('net-trace-session')?.addEventListener('change', (e) => {
    if (e.target.value) document.getElementById('net-trace-host').value = e.target.value;
  });
  document.getElementById('net-trace-host')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); if (!netTrace.running) startNetTraceroute(); }
  });
  document.getElementById('btn-net-trace-toggle')?.addEventListener('click', () => {
    if (netTrace.running) stopNetTraceroute();
    else startNetTraceroute();
  });
  document.getElementById('btn-net-trace-clear')?.addEventListener('click', clearNetTraceroute);
  document.getElementById('btn-net-trace-copy')?.addEventListener('click', (e) => {
    copyNetTracerouteResult(e.currentTarget);
  });
  if (!netTrace.unsub && window.mobaApi?.netTools?.onTracerouteEvent) {
    netTrace.unsub = window.mobaApi.netTools.onTracerouteEvent(handleNetTracerouteEvent);
  }

  // Subnet / CIDR Calculator controls
  const cidrSel = document.getElementById('net-sub-cidr');
  if (cidrSel && !cidrSel.options.length) {
    for (let p = 32; p >= 0; p--) {
      const opt = document.createElement('option');
      opt.value = String(p);
      opt.textContent = `/${p}`;
      if (p === 24) opt.selected = true;
      cidrSel.appendChild(opt);
    }
  }
  document.getElementById('net-sub-input')?.addEventListener('input', () => updateNetSubnetCalc('input'));
  cidrSel?.addEventListener('change', () => updateNetSubnetCalc('cidr'));
  document.getElementById('net-sub-mask')?.addEventListener('input', () => updateNetSubnetCalc('mask'));
  document.querySelectorAll('.net-cidr-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (cidrSel) cidrSel.value = btn.dataset.cidr;
      updateNetSubnetCalc('cidr');
    });
  });
  document.getElementById('net-sub-split-prefix')?.addEventListener('change', renderNetSubnetSplit);
  updateNetSubnetCalc('input');
}

function switchNetToolsTab(name = 'ping') {
  document.querySelectorAll('.net-tab').forEach((b) => b.classList.toggle('active', b.dataset.netTab === name));
  document.querySelectorAll('.net-pane').forEach((p) => p.classList.toggle('active', p.id === `net-pane-${name}`));
  if (name === 'subnet') updateNetSubnetCalc('input');
}

function openNetToolsModal(tab = 'ping') {
  const targetTab = typeof tab === 'string' ? tab : 'ping';
  populateNetTargetSelect('net-ping-session');
  populateNetTargetSelect('net-trace-session');
  populateMultiPingSourceSelect();

  const activeHost = getActiveTabHost();
  if (activeHost) {
    const tabInput = getNetTabHostInput(targetTab);
    if (tabInput && !tabInput.value.trim()) tabInput.value = activeHost;
  }

  switchNetToolsTab(targetTab);
  document.getElementById('net-tools-modal')?.classList.remove('hidden');
  if (targetTab === 'ping') drawNetPingChart();
  if (targetTab === 'multiping') renderNetMultiPingTable();

  const focusMap = {
    ping: 'net-ping-host',
    multiping: 'net-mp-add-input',
    dns: 'net-dns-host',
    traceroute: 'net-trace-host',
    subnet: 'net-sub-input'
  };
  setTimeout(() => document.getElementById(focusMap[targetTab] || 'net-ping-host')?.focus(), 20);
}

function closeNetToolsModal() {
  stopNetPing();
  stopNetMultiPing();
  stopNetTraceroute();
  document.getElementById('net-tools-modal')?.classList.add('hidden');
}

// --- Multi-Host Ping Monitor ---
function populateMultiPingSourceSelect() {
  const sel = document.getElementById('net-mp-source');
  if (!sel) return;
  const prev = sel.value;
  sel.innerHTML = '';
  const addOpt = (val, text) => {
    const o = document.createElement('option');
    o.value = val;
    o.textContent = text;
    sel.appendChild(o);
  };
  const allWithHost = state.sessions.filter((s) => s.host);
  const openWithHost = state.tabs.filter((t) => t.sessionConfig?.host);
  addOpt('all-sessions', `All Saved Sessions (${allWithHost.length})`);
  addOpt('open-tabs', `Open Tabs (${openWithHost.length})`);

  const folders = [...new Set(allWithHost.map((s) => s.folder || 'Default'))].sort((a, b) => a.localeCompare(b));
  for (const f of folders) {
    const cnt = allWithHost.filter((s) => (s.folder || 'Default') === f).length;
    addOpt(`folder:${f}`, `Folder: ${f} (${cnt})`);
  }
  if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
}

function addMultiPingItems(items) {
  const mp = window.NovaXMultiPing;
  if (!mp || !Array.isArray(items)) return;
  const existing = new Set(netMultiPing.hosts.map((h) => h.host.toLowerCase()));
  for (const item of items) {
    if (netMultiPing.hosts.length >= netMultiPing.maxHosts) break;
    const host = String(item.host || '').trim();
    if (!host) continue;
    const key = host.toLowerCase();
    if (existing.has(key)) continue;
    existing.add(key);
    netMultiPing.hosts.push(mp.createHostState(item));
  }
  renderNetMultiPingTable();
}

function loadMultiPingFromSource() {
  const val = document.getElementById('net-mp-source')?.value || 'all-sessions';
  let items = [];
  if (val === 'all-sessions') {
    items = state.sessions.filter((s) => s.host).map((s) => ({ host: s.host, label: s.name, sessionId: s.id }));
  } else if (val === 'open-tabs') {
    items = state.tabs.filter((t) => t.sessionConfig?.host).map((t) => ({
      host: t.sessionConfig.host,
      label: t.title || t.sessionConfig.host,
      sessionId: t.sessionConfig?.id || ''
    }));
  } else if (val.startsWith('folder:')) {
    const folder = val.slice(7);
    items = state.sessions
      .filter((s) => s.host && (s.folder || 'Default') === folder)
      .map((s) => ({ host: s.host, label: s.name, sessionId: s.id }));
  }
  addMultiPingItems(items);
}

function addMultiPingFromText(text) {
  const mp = window.NovaXMultiPing;
  if (!mp) return;
  const remaining = Math.max(0, netMultiPing.maxHosts - netMultiPing.hosts.length);
  if (!remaining) return;
  const parsed = mp.parseHostList(text, remaining);
  addMultiPingItems(parsed);
}

function addMultiPingFromInput() {
  const inp = document.getElementById('net-mp-add-input');
  if (!inp) return;
  const text = inp.value.trim();
  if (!text) return;
  addMultiPingFromText(text);
  inp.value = '';
}

function setMultiPingAlert(text, kind = '') {
  const el = document.getElementById('net-mp-alert');
  if (!el) return;
  if (!text) {
    el.className = 'net-mp-alert hidden';
    el.textContent = '';
    return;
  }
  el.className = `net-mp-alert ${kind}`.trim();
  el.textContent = text;
}

function resetNetMultiPingStats() {
  const mp = window.NovaXMultiPing;
  netMultiPing.round = 0;
  netMultiPing.hosts = netMultiPing.hosts.map((h) => mp.createHostState({ host: h.host, label: h.label, sessionId: h.sessionId }));
  setMultiPingAlert('');
  renderNetMultiPingTable();
}

function clearNetMultiPingList() {
  stopNetMultiPing();
  netMultiPing.round = 0;
  netMultiPing.hosts = [];
  setMultiPingAlert('');
  renderNetMultiPingTable();
}

function renderNetMultiPingTable() {
  const tbody = document.getElementById('net-mp-tbody');
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
  const upCount = netMultiPing.hosts.filter((h) => h.status === 'up').length;
  const downCount = netMultiPing.hosts.filter((h) => h.status === 'down').length;
  set('net-mp-st-total', netMultiPing.hosts.length);
  set('net-mp-st-up', upCount);
  set('net-mp-st-down', downCount);
  set('net-mp-st-round', netMultiPing.round);

  if (!tbody) return;
  const visible = netMultiPing.hosts.filter((h) => {
    if (netMultiPing.filter === 'up') return h.status === 'up';
    if (netMultiPing.filter === 'down') return h.status === 'down';
    return true;
  });

  if (!visible.length) {
    const msg = netMultiPing.hosts.length
      ? `No hosts match filter "${netMultiPing.filter.toUpperCase()}".`
      : 'Load a folder/sessions or add hosts above, then click Start. (Double-click a saved session row to connect)';
    tbody.innerHTML = `<tr><td colspan="7" class="net-table-empty">${escapeHtmlSafe(msg)}</td></tr>`;
    return;
  }

  const now = Date.now();
  tbody.innerHTML = visible.map((h) => {
    const isFreshFlip = h.lastChangedAt && (now - h.lastChangedAt) < 5000;
    const rowCls = [
      h.sessionId ? 'net-mp-row-session' : '',
      isFreshFlip && h.lastTransition === 'up->down' ? 'net-mp-row-flash-down' : '',
      isFreshFlip && h.lastTransition === 'down->up' ? 'net-mp-row-flash-up' : ''
    ].filter(Boolean).join(' ');
    const badge = h.status === 'up'
      ? '<span class="net-badge net-badge-ok">UP</span>'
      : h.status === 'down'
        ? '<span class="net-badge net-badge-timeout">DOWN</span>'
        : '<span class="net-badge net-badge-wait">WAIT</span>';
    const lastTxt = h.lastMs !== null ? `${h.lastMs} ms` : (h.status === 'down' ? 'timeout' : '-');
    const avgTxt = h.avgMs !== null ? `${h.avgMs} ms` : '-';
    const minMaxTxt = h.minMs !== null ? `${h.minMs} / ${h.maxMs}` : '-';
    const lossTxt = h.sent ? `${h.lost}/${h.sent} (${h.lossPct}%)` : '-';
    const nameHtml = h.label && h.label !== h.host
      ? `<span>${escapeHtmlSafe(h.label)}</span><span class="net-hop-host">${escapeHtmlSafe(h.host)}</span>`
      : `<span>${escapeHtmlSafe(h.host)}</span>`;
    const connBtn = h.sessionId
      ? `<button type="button" class="mini-btn net-mp-connect" data-mp-sid="${escapeHtmlSafe(h.sessionId)}" title="Open session">SSH</button>`
      : '';
    return `<tr class="${rowCls}" data-mp-host="${escapeHtmlSafe(h.host)}" data-mp-sid="${escapeHtmlSafe(h.sessionId || '')}">
      <td>${nameHtml}</td>
      <td>${badge}</td>
      <td>${escapeHtmlSafe(lastTxt)}</td>
      <td>${escapeHtmlSafe(avgTxt)}</td>
      <td>${escapeHtmlSafe(minMaxTxt)}</td>
      <td>${escapeHtmlSafe(lossTxt)}</td>
      <td><div class="net-mp-actions">
        ${connBtn}
        <button type="button" class="mini-btn net-mp-trace" data-mp-host="${escapeHtmlSafe(h.host)}" title="Send to Traceroute">Trace</button>
        <button type="button" class="mini-btn net-mp-del" data-mp-host="${escapeHtmlSafe(h.host)}" title="Remove">x</button>
      </div></td>
    </tr>`;
  }).join('');

  tbody.querySelectorAll('.net-mp-row-session').forEach((tr) => {
    tr.addEventListener('dblclick', () => {
      const sid = tr.dataset.mpSid;
      const sess = state.sessions.find((s) => s.id === sid);
      if (sess) {
        closeNetToolsModal();
        createTerminalTab(sess);
      }
    });
  });
  tbody.querySelectorAll('.net-mp-connect').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const sess = state.sessions.find((s) => s.id === btn.dataset.mpSid);
      if (sess) {
        closeNetToolsModal();
        createTerminalTab(sess);
      }
    });
  });
  tbody.querySelectorAll('.net-mp-trace').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const host = btn.dataset.mpHost;
      const trInput = document.getElementById('net-trace-host');
      if (host && trInput) trInput.value = host;
      switchNetToolsTab('traceroute');
      setTimeout(() => trInput?.focus(), 20);
    });
  });
  tbody.querySelectorAll('.net-mp-del').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const host = btn.dataset.mpHost;
      netMultiPing.hosts = netMultiPing.hosts.filter((h) => h.host !== host);
      renderNetMultiPingTable();
    });
  });
}

async function runNetMultiPingRound() {
  if (!netMultiPing.running || netMultiPing.busy || !netMultiPing.hosts.length) return;
  const mp = window.NovaXMultiPing;
  if (!mp) return;
  netMultiPing.busy = true;
  const mySeq = netMultiPing.runSeq;
  netMultiPing.round += 1;
  const snapshot = [...netMultiPing.hosts];
  let idx = 0;

  const worker = async () => {
    while (idx < snapshot.length && netMultiPing.running && netMultiPing.runSeq === mySeq) {
      const row = snapshot[idx++];
      if (!row) continue;
      let res;
      try {
        res = await window.mobaApi.netTools.ping(row.host, 2000);
      } catch (err) {
        res = { ok: false, alive: false, error: err?.message || 'Ping failed' };
      }
      if (!netMultiPing.running || netMultiPing.runSeq !== mySeq) return;
      const { transition } = mp.applyPingSample(row, res?.ok ? res : { alive: false, error: res?.error || 'Error' });
      if (transition) {
        const t = new Date().toLocaleTimeString();
        const name = row.label || row.host;
        if (transition === 'up->down') {
          setMultiPingAlert(`[${t}] ${name} (${row.host}) UP -> DOWN`, 'down');
        } else {
          setMultiPingAlert(`[${t}] ${name} (${row.host}) DOWN -> UP`, 'up');
        }
      }
      renderNetMultiPingTable();
    }
  };

  const workers = [];
  const count = Math.min(netMultiPing.concurrency, snapshot.length);
  for (let i = 0; i < count; i++) workers.push(worker());
  await Promise.all(workers);
  if (netMultiPing.runSeq === mySeq) netMultiPing.busy = false;
}

function startNetMultiPing() {
  if (!netMultiPing.hosts.length) {
    loadMultiPingFromSource();
    if (!netMultiPing.hosts.length) {
      document.getElementById('net-mp-add-input')?.focus();
      return;
    }
  }
  netMultiPing.runSeq += 1;
  netMultiPing.running = true;
  netMultiPing.busy = false;
  const btn = document.getElementById('btn-net-mp-toggle');
  if (btn) btn.innerHTML = '&#9632; Stop';
  const every = Number(document.getElementById('net-mp-interval')?.value) || 2000;
  runNetMultiPingRound();
  netMultiPing.timer = setInterval(runNetMultiPingRound, every);
}

function stopNetMultiPing() {
  netMultiPing.running = false;
  netMultiPing.busy = false;
  netMultiPing.runSeq += 1;
  if (netMultiPing.timer) clearInterval(netMultiPing.timer);
  netMultiPing.timer = null;
  const btn = document.getElementById('btn-net-mp-toggle');
  if (btn) btn.innerHTML = '&#9654; Start';
}

// --- Traceroute ---
function setNetTraceStatus(text, kind = '') {
  const el = document.getElementById('net-trace-status');
  if (!el) return;
  el.className = `net-trace-status ${kind}`.trim();
  el.textContent = text;
}

function setNetTraceRunningUi(running) {
  netTrace.running = running;
  const btn = document.getElementById('btn-net-trace-toggle');
  if (btn) btn.innerHTML = running ? '&#9632; Stop' : '&#9654; Start';
}

function renderNetTraceRows() {
  const tbody = document.getElementById('net-trace-tbody');
  if (!tbody) return;
  if (!netTrace.hops.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="net-table-empty">No hops yet.</td></tr>';
    return;
  }
  tbody.innerHTML = netTrace.hops.map((h) => {
    const hostDisplay = h.timedOut
      ? '<span class="net-log-err">* (Request timed out)</span>'
      : h.hostname
        ? `<span>${escapeHtmlSafe(h.ip)}</span><span class="net-hop-host">${escapeHtmlSafe(h.hostname)}</span>`
        : `<span>${escapeHtmlSafe(h.ip)}</span>`;
    const badge = h.timedOut
      ? '<span class="net-badge net-badge-timeout">TIMEOUT *</span>'
      : h.partial
        ? '<span class="net-badge net-badge-partial">PARTIAL</span>'
        : '<span class="net-badge net-badge-ok">OK</span>';
    return `<tr>
      <td>${escapeHtmlSafe(String(h.hop))}</td>
      <td>${hostDisplay}</td>
      <td>${escapeHtmlSafe(h.rtt1)}</td>
      <td>${escapeHtmlSafe(h.rtt2)}</td>
      <td>${escapeHtmlSafe(h.rtt3)}</td>
      <td>${badge}</td>
    </tr>`;
  }).join('');
  const wrap = tbody.closest('.net-table-wrap');
  if (wrap) wrap.scrollTop = wrap.scrollHeight;
}

function clearNetTraceroute() {
  netTrace.hops = [];
  netTrace.infoLines = [];
  renderNetTraceRows();
  if (!netTrace.running) setNetTraceStatus('Ready. Enter a host or IP and click Start.');
}

async function startNetTraceroute() {
  const host = document.getElementById('net-trace-host')?.value.trim();
  if (!host) {
    document.getElementById('net-trace-host')?.focus();
    return;
  }
  const maxHops = Number(document.getElementById('net-trace-maxhops')?.value) || 30;
  const timeoutMs = Number(document.getElementById('net-trace-timeout')?.value) || 2000;
  const resolveHostnames = Boolean(document.getElementById('net-trace-resolve')?.checked);

  netTrace.hops = [];
  netTrace.infoLines = [];
  netTrace.target = host;
  renderNetTraceRows();
  setNetTraceRunningUi(true);
  setNetTraceStatus(`Tracing route to ${host} (max ${maxHops} hops, ${resolveHostnames ? 'DNS resolve on' : '-d fast mode'})...`, 'running');

  const res = await window.mobaApi.netTools.tracerouteStart({ host, maxHops, timeoutMs, resolveHostnames });
  if (!res?.ok) {
    setNetTraceRunningUi(false);
    setNetTraceStatus(res?.error || 'Failed to start traceroute.', 'err');
    return;
  }
  netTrace.runId = res.runId;
}

async function stopNetTraceroute() {
  if (!netTrace.running && !netTrace.runId) return;
  const runId = netTrace.runId;
  setNetTraceRunningUi(false);
  if (runId) {
    try { await window.mobaApi.netTools.tracerouteStop(runId); } catch {}
  }
  setNetTraceStatus(`Stopped after ${netTrace.hops.length} hop(s).`);
}

function handleNetTracerouteEvent(payload) {
  if (!payload || !netTrace.runId || payload.runId !== netTrace.runId) return;
  if (payload.type === 'hop' && payload.hop) {
    netTrace.hops.push(payload.hop);
    renderNetTraceRows();
    setNetTraceStatus(`Tracing ${netTrace.target} — ${netTrace.hops.length} hop(s) received...`, 'running');
  } else if (payload.type === 'info' && payload.text) {
    netTrace.infoLines.push(payload.text);
    if (netTrace.running && !netTrace.hops.length) {
      setNetTraceStatus(payload.text, 'running');
    }
  } else if (payload.type === 'error') {
    setNetTraceRunningUi(false);
    setNetTraceStatus(payload.error || 'Traceroute error.', 'err');
  } else if (payload.type === 'done') {
    setNetTraceRunningUi(false);
    if (payload.stopped) {
      setNetTraceStatus(`Stopped after ${netTrace.hops.length} hop(s).`);
    } else if (!netTrace.hops.length && netTrace.infoLines.length) {
      setNetTraceStatus(netTrace.infoLines[netTrace.infoLines.length - 1], payload.code ? 'err' : '');
    } else {
      setNetTraceStatus(`Trace complete to ${netTrace.target} (${netTrace.hops.length} hop(s)).`);
    }
  }
}

function copyNetTracerouteResult(btn) {
  if (!netTrace.hops.length && !netTrace.infoLines.length) return;
  const header = `Traceroute to ${netTrace.target || 'target'}\nHop\tIP / Host\tRTT 1\tRTT 2\tRTT 3\tStatus`;
  const rows = netTrace.hops.map((h) => {
    const dest = h.timedOut ? '*' : (h.hostname ? `${h.ip} (${h.hostname})` : h.ip);
    const st = h.timedOut ? 'TIMEOUT' : (h.partial ? 'PARTIAL' : 'OK');
    return `${h.hop}\t${dest}\t${h.rtt1}\t${h.rtt2}\t${h.rtt3}\t${st}`;
  });
  copyTextWithFeedback([header, ...rows].join('\n'), btn);
}

// --- Subnet / CIDR & Cisco Wildcard Calculator ---
function updateNetSubnetCalc(source = 'input') {
  const calc = window.NovaXSubnetCalc;
  if (!calc) return;
  const inputEl = document.getElementById('net-sub-input');
  const cidrEl = document.getElementById('net-sub-cidr');
  const maskEl = document.getElementById('net-sub-mask');
  const errEl = document.getElementById('net-sub-error');
  if (!inputEl || !cidrEl || !maskEl) return;

  let raw = inputEl.value.trim();
  let ipOnly = raw.includes('/') ? raw.slice(0, raw.indexOf('/')).trim() : raw;
  let res;

  if (source === 'cidr') {
    const p = Number(cidrEl.value);
    if (ipOnly) inputEl.value = `${ipOnly}/${p}`;
    res = calc.calculateSubnet(ipOnly || '192.168.10.25', p);
    if (res.ok) maskEl.value = res.mask;
  } else if (source === 'mask') {
    const p = calc.maskToCidr(maskEl.value.trim());
    if (p === null) {
      res = { ok: false, error: 'Invalid subnet mask (bits must be contiguous).' };
    } else {
      cidrEl.value = String(p);
      if (ipOnly) inputEl.value = `${ipOnly}/${p}`;
      res = calc.calculateSubnet(ipOnly || '192.168.10.25', p);
    }
  } else {
    res = calc.calculateSubnet(raw, cidrEl.value);
    if (res.ok) {
      cidrEl.value = String(res.prefix);
      maskEl.value = res.mask;
    }
  }

  if (!res?.ok) {
    netSubnetLastResult = null;
    if (errEl) {
      errEl.textContent = res?.error || 'Invalid input.';
      errEl.classList.remove('hidden');
    }
    return;
  }

  if (errEl) errEl.classList.add('hidden');
  netSubnetLastResult = res;

  const grid = document.getElementById('net-sub-grid');
  if (grid) {
    const cards = [
      { lbl: 'Network Address', val: `${res.network}/${res.prefix}` },
      { lbl: 'Broadcast Address', val: res.broadcast },
      { lbl: 'Usable Host Range', val: res.usableRange },
      { lbl: 'Usable Hosts', val: res.usableHosts.toLocaleString() },
      { lbl: 'Subnet Mask', val: res.mask },
      { lbl: 'Cisco Wildcard Mask', val: res.wildcard, highlight: true },
      { lbl: 'Total Addresses', val: res.totalAddresses.toLocaleString() },
      { lbl: 'IP Scope', val: res.scope }
    ];
    grid.innerHTML = cards.map((c) => `
      <div class="net-sub-card${c.highlight ? ' highlight' : ''}">
        <span class="net-sub-lbl">${escapeHtmlSafe(c.lbl)}</span>
        <span class="net-sub-val">${escapeHtmlSafe(c.val)}</span>
      </div>`).join('');
  }

  const snipWrap = document.getElementById('net-sub-snippets');
  if (snipWrap) {
    const items = [
      { tag: 'OSPF Network', code: res.snippets.ospf },
      { tag: 'Cisco ACL (Std)', code: res.snippets.aclStd },
      { tag: 'Cisco ACL (Ext)', code: res.snippets.aclExt },
      { tag: 'Static Route', code: res.snippets.staticRoute },
      { tag: 'Interface IP', code: res.snippets.iface }
    ];
    snipWrap.innerHTML = items.map((item, i) => `
      <div class="net-cisco-row">
        <span class="net-cisco-tag">${escapeHtmlSafe(item.tag)}</span>
        <code class="net-cisco-code">${escapeHtmlSafe(item.code)}</code>
        <button type="button" class="mini-btn net-cisco-copy" data-snip-idx="${i}">Copy</button>
      </div>`).join('');
    snipWrap.querySelectorAll('.net-cisco-copy').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.snipIdx);
        copyTextWithFeedback(items[idx]?.code || '', btn);
      });
    });
  }

  // Populate target split prefix options (n+1 .. 32)
  const splitSel = document.getElementById('net-sub-split-prefix');
  if (splitSel) {
    const prevVal = Number(splitSel.value);
    splitSel.innerHTML = '';
    if (res.prefix >= 32) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'Cannot split /32';
      splitSel.appendChild(opt);
      splitSel.disabled = true;
    } else {
      splitSel.disabled = false;
      const defaultTarget = Math.min(res.prefix + 2, 32);
      const chosen = (prevVal > res.prefix && prevVal <= 32) ? prevVal : defaultTarget;
      for (let t = res.prefix + 1; t <= 32; t++) {
        const count = Math.pow(2, t - res.prefix);
        const opt = document.createElement('option');
        opt.value = String(t);
        opt.textContent = `/${t} (${count.toLocaleString()} subnets)`;
        if (t === chosen) opt.selected = true;
        splitSel.appendChild(opt);
      }
    }
  }
  renderNetSubnetSplit();
}

function renderNetSubnetSplit() {
  const calc = window.NovaXSubnetCalc;
  const tbody = document.getElementById('net-sub-split-tbody');
  const summary = document.getElementById('net-sub-split-summary');
  const splitSel = document.getElementById('net-sub-split-prefix');
  if (!calc || !tbody || !splitSel) return;

  if (!netSubnetLastResult || netSubnetLastResult.prefix >= 32 || !splitSel.value) {
    if (summary) summary.textContent = '';
    tbody.innerHTML = '<tr><td colspan="5" class="net-table-empty">Prefix /32 cannot be subdivided.</td></tr>';
    return;
  }

  const targetPrefix = Number(splitSel.value);
  const split = calc.splitSubnets(netSubnetLastResult.networkInt, netSubnetLastResult.prefix, targetPrefix, 256);
  if (!split.ok) {
    if (summary) summary.textContent = split.error;
    tbody.innerHTML = '';
    return;
  }

  if (summary) {
    summary.textContent = split.truncated
      ? `Showing first ${split.rows.length} of ${split.totalSubnets.toLocaleString()} subnets`
      : `${split.totalSubnets.toLocaleString()} subnet(s)`;
  }

  tbody.innerHTML = split.rows.map((r) => `
    <tr>
      <td>${r.index}</td>
      <td>${escapeHtmlSafe(r.cidr)}</td>
      <td>${escapeHtmlSafe(r.usableRange)}</td>
      <td>${escapeHtmlSafe(r.broadcast)}</td>
      <td>${r.usableHosts.toLocaleString()}</td>
    </tr>`).join('');
}

function resetNetPingStats() {
  netPing.sent = 0;
  netPing.lost = 0;
  netPing.samples = [];
  const log = document.getElementById('net-ping-log');
  if (log) log.innerHTML = '';
  renderNetPingStats();
  drawNetPingChart();
}

function renderNetPingStats() {
  const rtts = netPing.samples.filter((v) => v !== null);
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  const fmt = (v) => `${Math.round(v * 10) / 10} ms`;
  set('net-st-sent', netPing.sent);
  set('net-st-lost', netPing.lost);
  set('net-st-loss', `${netPing.sent ? Math.round((netPing.lost / netPing.sent) * 100) : 0}%`);
  const last = netPing.samples[netPing.samples.length - 1];
  set('net-st-last', last === undefined ? '-' : last === null ? 'timeout' : fmt(last));
  set('net-st-min', rtts.length ? fmt(Math.min(...rtts)) : '-');
  set('net-st-max', rtts.length ? fmt(Math.max(...rtts)) : '-');
  set('net-st-avg', rtts.length ? fmt(rtts.reduce((a, b) => a + b, 0) / rtts.length) : '-');
}

function drawNetPingChart() {
  const c = document.getElementById('net-ping-chart');
  if (!c) return;
  const ctx = c.getContext('2d');
  const w = c.width;
  const h = c.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#12141a';
  ctx.fillRect(0, 0, w, h);
  const data = netPing.samples;
  const rtts = data.filter((v) => v !== null);
  const top = Math.max(10, ...(rtts.length ? rtts : [10])) * 1.2;
  ctx.strokeStyle = '#262a36';
  ctx.fillStyle = '#64748b';
  ctx.font = '10px Consolas, monospace';
  for (let i = 0; i <= 3; i++) {
    const y = 8 + ((h - 20) * i) / 3;
    ctx.beginPath(); ctx.moveTo(34, y); ctx.lineTo(w, y); ctx.stroke();
    ctx.fillText(`${Math.round(top * (1 - i / 3))}`, 2, y + 3);
  }
  const step = (w - 40) / (netPing.max - 1);
  const xOf = (i) => 38 + i * step;
  const yOf = (v) => 8 + (h - 20) * (1 - v / top);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  let pen = false;
  data.forEach((v, i) => {
    if (v === null) { pen = false; return; }
    if (!pen) { ctx.moveTo(xOf(i), yOf(v)); pen = true; } else ctx.lineTo(xOf(i), yOf(v));
  });
  ctx.stroke();
  ctx.fillStyle = '#ef4444';
  data.forEach((v, i) => { if (v === null) ctx.fillRect(xOf(i) - 2, h - 12, 4, 8); });
}

async function netPingTick() {
  if (!netPing.running || netPing.busy) return;
  const host = document.getElementById('net-ping-host')?.value.trim();
  netPing.busy = true;
  const res = await window.mobaApi.netTools.ping(host, 2000);
  netPing.busy = false;
  if (!netPing.running) return;
  if (!res?.ok) {
    stopNetPing();
    const log = document.getElementById('net-ping-log');
    if (log) log.insertAdjacentHTML('afterbegin', `<div class="net-log-err">${escapeHtmlSafe(res?.error || 'Ping failed')}</div>`);
    return;
  }
  netPing.sent += 1;
  const alive = Boolean(res.alive);
  if (!alive) netPing.lost += 1;
  netPing.samples.push(alive ? res.rtt : null);
  if (netPing.samples.length > netPing.max) netPing.samples.shift();
  const log = document.getElementById('net-ping-log');
  if (log) {
    const t = new Date().toLocaleTimeString();
    log.insertAdjacentHTML('afterbegin', alive
      ? `<div>[${t}] Reply from ${escapeHtmlSafe(host)}: time=${res.rtt} ms</div>`
      : `<div class="net-log-err">[${t}] ${escapeHtmlSafe(res.error || 'Request timed out')}</div>`);
    while (log.children.length > 200) log.lastElementChild.remove();
  }
  renderNetPingStats();
  drawNetPingChart();
}

function startNetPing() {
  const host = document.getElementById('net-ping-host')?.value.trim();
  if (!host) {
    document.getElementById('net-ping-host')?.focus();
    return;
  }
  resetNetPingStats();
  netPing.running = true;
  const btn = document.getElementById('btn-net-ping-toggle');
  if (btn) btn.innerHTML = '&#9632; Stop';
  const every = Number(document.getElementById('net-ping-interval')?.value) || 1000;
  netPingTick();
  netPing.timer = setInterval(netPingTick, every);
}

function stopNetPing() {
  netPing.running = false;
  if (netPing.timer) clearInterval(netPing.timer);
  netPing.timer = null;
  const btn = document.getElementById('btn-net-ping-toggle');
  if (btn) btn.innerHTML = '&#9654; Start';
}

async function runNetDnsLookup() {
  const host = document.getElementById('net-dns-host')?.value.trim();
  const out = document.getElementById('net-dns-result');
  if (!host || !out) return;
  out.innerHTML = '<div class="sk-empty">Looking up...</div>';
  const res = await window.mobaApi.netTools.dns(host);
  if (!res?.ok || !res.records?.length) {
    out.innerHTML = `<div class="sk-empty">${escapeHtmlSafe(res?.error || 'No records found.')}</div>`;
    return;
  }
  out.innerHTML = res.records.map((r) => `
    <div class="sk-card"><div class="sk-card-info"><div class="sk-card-title"><span class="sk-type-badge">${escapeHtmlSafe(r.type)}</span><span>${escapeHtmlSafe(r.value)}</span></div></div></div>`).join('');
}

function switchSshKeysTab(tabName = 'keys') {
  document.querySelectorAll('.ssh-keys-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.skTab === tabName);
  });
  document.querySelectorAll('.sk-pane').forEach((pane) => {
    pane.classList.toggle('active', pane.id === `sk-pane-${tabName}`);
  });
}

function setSshKeyStatusBox(id, kind, text) {
  const el = document.getElementById(id);
  if (!el) return;
  if (!text) {
    el.className = 'sk-status-box hidden';
    el.textContent = '';
    return;
  }
  el.className = `sk-status-box ${kind || ''}`.trim();
  el.textContent = text;
}

async function refreshSshKeysList() {
  const res = await window.mobaApi.sshKeys.list();
  cachedSshKeys = Array.isArray(res?.keys) ? res.keys : [];
  const dirEl = document.getElementById('sk-dir-path');
  if (dirEl && res?.sshDir) dirEl.textContent = res.sshDir;
  renderSshKeysList();
  populateDeployKeySelect();
}

function renderSshKeysList() {
  const listEl = document.getElementById('sk-list');
  if (!listEl) return;
  listEl.innerHTML = '';

  if (!cachedSshKeys.length) {
    listEl.innerHTML = '<div class="sk-empty">No SSH keys found in this directory.<br>Click <strong>+ Generate Key</strong> to create a new Ed25519 or RSA key pair.</div>';
    return;
  }

  for (const k of cachedSshKeys) {
    const card = document.createElement('div');
    card.className = 'sk-card';
    card.innerHTML = `
      <div class="sk-card-info">
        <div class="sk-card-title">
          <span>${escapeHtmlSafe(k.name)}</span>
          <span class="sk-type-badge">${escapeHtmlSafe(k.keyType)}</span>
          ${k.hasPrivate ? '<span class="sk-priv-badge">Private Key</span>' : ''}
        </div>
        <div class="sk-card-meta">${escapeHtmlSafe(k.fingerprint || k.pubFileName)}${k.comment ? ` • ${escapeHtmlSafe(k.comment)}` : ''}</div>
      </div>
      <div class="sk-card-actions">
        <button type="button" class="mini-btn sk-btn-copy" title="Copy public key to clipboard">Copy .pub</button>
        <button type="button" class="mini-btn primary sk-btn-deploy" title="Deploy public key to server (ssh-copy-id)">Deploy</button>
        <button type="button" class="mini-btn sk-btn-del" title="Delete key pair">&#128465;</button>
      </div>
    `;
    card.querySelector('.sk-btn-copy')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(k.publicKey || '');
        els.statusText.textContent = `Copied ${k.pubFileName} to clipboard.`;
      } catch {
        els.statusText.textContent = 'Clipboard copy failed.';
      }
    });
    card.querySelector('.sk-btn-deploy')?.addEventListener('click', () => {
      openDeployTabWithKey(k);
    });
    card.querySelector('.sk-btn-del')?.addEventListener('click', async () => {
      const ok = await showConfirmModal({
        title: 'Delete SSH Key',
        message: `Delete SSH key "${k.name}" (${k.pubFileName}${k.hasPrivate ? ' and private key' : ''})?`,
        confirmText: 'Delete',
        danger: true
      });
      if (!ok) return;
      const delRes = await window.mobaApi.sshKeys.delete(k.name);
      if (delRes?.ok) {
        cachedSshKeys = delRes.keys || [];
        renderSshKeysList();
        populateDeployKeySelect();
      }
    });
    listEl.appendChild(card);
  }
}

function populateDeployKeySelect(preferredName = '') {
  const sel = document.getElementById('sk-deploy-key-select');
  if (!sel) return;
  sel.innerHTML = '';
  if (!cachedSshKeys.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '-- Paste custom public key below --';
    sel.appendChild(opt);
    return;
  }
  for (const k of cachedSshKeys) {
    const opt = document.createElement('option');
    opt.value = k.name;
    opt.textContent = `${k.pubFileName} (${k.keyType}${k.comment ? ` - ${k.comment}` : ''})`;
    sel.appendChild(opt);
  }
  const customOpt = document.createElement('option');
  customOpt.value = '__custom__';
  customOpt.textContent = '-- Paste custom public key --';
  sel.appendChild(customOpt);

  const chosen = preferredName && cachedSshKeys.some((k) => k.name === preferredName)
    ? preferredName
    : cachedSshKeys[0].name;
  sel.value = chosen;
  onDeployKeySelectChange();
}

function onDeployKeySelectChange() {
  const sel = document.getElementById('sk-deploy-key-select');
  const pubArea = document.getElementById('sk-deploy-pubkey');
  if (!sel || !pubArea) return;
  const match = cachedSshKeys.find((k) => k.name === sel.value);
  if (match) {
    pubArea.value = match.publicKey || '';
  } else if (sel.value === '__custom__') {
    pubArea.value = '';
    pubArea.focus();
  }
}

function populateDeploySessionSelect() {
  const sel = document.getElementById('sk-deploy-session');
  if (!sel) return;
  sel.innerHTML = '<option value="">-- Custom SSH Target --</option>';
  const sshSessions = state.sessions.filter((s) => !s.type || String(s.type).toLowerCase() === 'ssh');
  for (const s of sshSessions) {
    const opt = document.createElement('option');
    opt.value = s.id;
    const prefix = s.folder ? `[${s.folder}] ` : '';
    opt.textContent = `${prefix}${s.name} (${s.username || 'root'}@${s.host}:${s.port || 22})`;
    sel.appendChild(opt);
  }
  onDeploySessionSelectChange();
}

function onDeploySessionSelectChange() {
  const sel = document.getElementById('sk-deploy-session');
  const hostEl = document.getElementById('sk-deploy-host');
  const portEl = document.getElementById('sk-deploy-port');
  const userEl = document.getElementById('sk-deploy-user');
  const bindWrap = document.getElementById('sk-bind-session-wrap');
  if (!sel) return;
  const s = state.sessions.find((item) => item.id === sel.value);
  if (s) {
    if (hostEl) hostEl.value = s.host || '';
    if (portEl) portEl.value = s.port || 22;
    if (userEl) userEl.value = s.username || 'root';
    bindWrap?.classList.remove('hidden');
  } else {
    bindWrap?.classList.add('hidden');
  }
}

function openDeployTabWithKey(keyObj) {
  setSshKeyStatusBox('sk-deploy-status', '', '');
  populateDeploySessionSelect();
  populateDeployKeySelect(keyObj?.name || '');
  switchSshKeysTab('deploy');
}

async function openSshKeysModal(initialTab = 'keys') {
  setSshKeyStatusBox('sk-gen-status', '', '');
  setSshKeyStatusBox('sk-deploy-status', '', '');
  await refreshSshKeysList();
  populateDeploySessionSelect();
  switchSshKeysTab(initialTab);
  document.getElementById('ssh-keys-modal')?.classList.remove('hidden');
}

function closeSshKeysModal() {
  document.getElementById('ssh-keys-modal')?.classList.add('hidden');
}

async function generateSshKeyFromModal() {
  setSshKeyStatusBox('sk-gen-status', '', '');
  const payload = {
    algorithm: document.getElementById('sk-gen-algo')?.value || 'ed25519',
    name: document.getElementById('sk-gen-name')?.value.trim() || 'id_ed25519',
    comment: document.getElementById('sk-gen-comment')?.value.trim() || '',
    passphrase: document.getElementById('sk-gen-passphrase')?.value || '',
    overwrite: Boolean(document.getElementById('sk-gen-overwrite')?.checked)
  };
  const res = await window.mobaApi.sshKeys.generate(payload);
  if (!res?.ok) {
    setSshKeyStatusBox('sk-gen-status', 'err', res?.error || 'Failed to generate SSH key.');
    return;
  }
  cachedSshKeys = res.keys || [];
  renderSshKeysList();
  populateDeployKeySelect(res.key?.name || '');
  const passEl = document.getElementById('sk-gen-passphrase');
  if (passEl) passEl.value = '';
  setSshKeyStatusBox(
    'sk-gen-status',
    'ok',
    `Generated ${res.key?.pubFileName || payload.name} (${res.key?.fingerprint || 'OK'}). You can now deploy it in the "Deploy (ssh-copy-id)" tab.`
  );
}

async function deploySshKeyFromModal() {
  const btn = document.getElementById('btn-sk-deploy-submit');
  const keyName = document.getElementById('sk-deploy-key-select')?.value || '';
  const selectedKey = cachedSshKeys.find((k) => k.name === keyName);
  const sessionId = document.getElementById('sk-deploy-session')?.value || '';
  const payload = {
    publicKey: document.getElementById('sk-deploy-pubkey')?.value.trim() || '',
    sessionId,
    host: document.getElementById('sk-deploy-host')?.value.trim() || '',
    port: Number(document.getElementById('sk-deploy-port')?.value) || 22,
    username: document.getElementById('sk-deploy-user')?.value.trim() || 'root',
    password: document.getElementById('sk-deploy-password')?.value || '',
    bindToSession: Boolean(sessionId && document.getElementById('sk-deploy-bind')?.checked && selectedKey?.privatePath),
    privateKeyToBind: selectedKey?.privatePath || ''
  };

  if (btn) btn.disabled = true;
  setSshKeyStatusBox('sk-deploy-status', '', 'Connecting and deploying public key to ~/.ssh/authorized_keys...');
  try {
    const res = await window.mobaApi.sshKeys.deploy(payload);
    if (!res?.ok) {
      setSshKeyStatusBox('sk-deploy-status', 'err', res?.error || 'Failed to deploy public key.');
      return;
    }
    if (Array.isArray(res.updatedSessions)) {
      state.sessions = res.updatedSessions;
      renderSessions();
    }
    const msg = res.status === 'exists'
      ? `Public key is already present in ~/.ssh/authorized_keys on ${res.target}.`
      : `Successfully deployed public key to ~/.ssh/authorized_keys on ${res.target}!`;
    const boundNote = payload.bindToSession ? ' (Saved session updated to use this private key.)' : '';
    setSshKeyStatusBox('sk-deploy-status', 'ok', `${msg}${boundNote}`);
  } finally {
    if (btn) btn.disabled = false;
  }
}

// Bulk edit sessions
const BULK_FIELDS = [
  { key: 'icon', label: 'Session icon', type: 'icon', def: '', note: 'Change icon for all target sessions' },
  { key: 'username', label: 'Username', type: 'text', def: '', placeholder: '(leave blank to clear)', note: 'SSH / Telnet / SFTP' },
  { key: 'compression', label: 'Compression', type: 'bool', def: false, note: 'SSH / Telnet / SFTP' },
  { key: 'sshKeepalive', label: 'SSH keepalive', type: 'bool', def: true, note: 'SSH / Telnet / SFTP' },
  { key: 'followFolder', label: 'Follow terminal folder', type: 'bool', def: true, note: 'SSH / Telnet / SFTP' },
  { key: 'browserType', label: 'SFTP sidebar mode', type: 'select', def: 'none', options: [['sftp', 'SFTP'], ['none', 'Off']], note: 'SSH only' },
  { key: 'colorScheme', label: 'Terminal colors', type: 'select', def: 'Current global color theme', options: [['Current global color theme', 'Current global color theme']], note: 'Clears per-session custom colors' },
  { key: 'scrollback', label: 'Scrollback lines', type: 'number', def: 5000, min: 100, max: 200000 },
  { key: 'fontSize', label: 'Font size', type: 'number', def: 14, min: 6, max: 48 },
  { key: 'cursorBlink', label: 'Cursor blink', type: 'bool', def: false }
];
let bulkPreviewTimer = null;
let bulkContextTarget = { sessionIds: null, folder: '' };

function initBulkEditHelpers() {
  document.getElementById('btn-bulk-close')?.addEventListener('click', closeBulkEditModal);
  document.getElementById('btn-bulk-cancel')?.addEventListener('click', closeBulkEditModal);
  document.getElementById('bulk-edit-modal')?.addEventListener('click', (e) => {
    if (e.target?.id === 'bulk-edit-modal') closeBulkEditModal();
  });
  document.getElementById('bulk-scope')?.addEventListener('change', refreshBulkPreview);
  document.getElementById('btn-bulk-apply')?.addEventListener('click', applyBulkEdit);
}

function getBulkScopeOpts(dryRun = false) {
  const scope = document.getElementById('bulk-scope')?.value || 'all';
  const opts = { scope, dryRun };
  if (scope === '__selection__' && Array.isArray(bulkContextTarget.sessionIds)) {
    opts.sessionIds = bulkContextTarget.sessionIds;
  } else if (scope === '__folder__' && bulkContextTarget.folder) {
    opts.folder = bulkContextTarget.folder;
  }
  return opts;
}

function collectBulkPatch() {
  const patch = {};
  for (const f of BULK_FIELDS) {
    if (!document.getElementById(`bulk-chk-${f.key}`)?.checked) continue;
    if (f.type === 'icon') {
      patch[f.key] = document.getElementById('bulk-val-icon')?.dataset.iconVal || '';
      continue;
    }
    const ctl = document.getElementById(`bulk-val-${f.key}`);
    if (!ctl) continue;
    if (f.type === 'bool') patch[f.key] = ctl.value === 'on';
    else if (f.type === 'number') patch[f.key] = Number(ctl.value);
    else patch[f.key] = ctl.value;
  }
  return patch;
}

function openBulkEditModal(target = {}) {
  const box = document.getElementById('bulk-fields');
  const scopeSel = document.getElementById('bulk-scope');
  if (!box || !scopeSel) return;

  bulkContextTarget = {
    sessionIds: Array.isArray(target?.sessionIds) && target.sessionIds.length ? target.sessionIds : null,
    folder: typeof target?.folder === 'string' ? target.folder.trim() : ''
  };

  scopeSel.querySelectorAll('option[data-dynamic="1"]').forEach((o) => o.remove());
  if (bulkContextTarget.sessionIds) {
    const opt = document.createElement('option');
    opt.value = '__selection__';
    opt.dataset.dynamic = '1';
    opt.textContent = `Selected sessions (${bulkContextTarget.sessionIds.length})`;
    scopeSel.prepend(opt);
    scopeSel.value = '__selection__';
  } else if (bulkContextTarget.folder) {
    const opt = document.createElement('option');
    opt.value = '__folder__';
    opt.dataset.dynamic = '1';
    opt.textContent = `Folder: "${bulkContextTarget.folder}" (including subfolders)`;
    scopeSel.prepend(opt);
    scopeSel.value = '__folder__';
  } else {
    scopeSel.value = 'all';
  }

  box.innerHTML = '';
  for (const f of BULK_FIELDS) {
    const row = document.createElement('div');
    row.className = 'cfg-row bulk-row';
    let ctl;
    if (f.type === 'icon') {
      ctl = `<div class="bulk-ctl bulk-icon-ctl"><button type="button" id="bulk-val-icon" class="moba-btn bulk-icon-btn" data-icon-val="" disabled><span class="bulk-icon-prev">${renderSessionIconHtml({ type: 'ssh', icon: '' })}</span><span>Choose icon...</span></button></div>`;
    } else if (f.type === 'text') {
      ctl = `<input id="bulk-val-${f.key}" class="bulk-ctl" type="text" value="${escapeHtmlSafe(f.def)}" placeholder="${escapeHtmlSafe(f.placeholder || '')}" disabled />`;
    } else if (f.type === 'number') {
      ctl = `<input id="bulk-val-${f.key}" class="bulk-ctl" type="number" min="${f.min}" max="${f.max}" value="${f.def}" disabled />`;
    } else {
      const opts = f.type === 'bool'
        ? [['on', 'On'], ['off', 'Off']]
        : f.options;
      const sel = f.type === 'bool' ? (f.def ? 'on' : 'off') : f.def;
      ctl = `<select id="bulk-val-${f.key}" class="bulk-ctl" disabled>${opts.map(([v, l]) => `<option value="${escapeHtmlSafe(v)}"${v === sel ? ' selected' : ''}>${escapeHtmlSafe(l)}</option>`).join('')}</select>`;
    }
    row.innerHTML = `
      <label class="cfg-sw"><input type="checkbox" id="bulk-chk-${f.key}" /><span class="cfg-sw-track"></span></label>
      <div class="cfg-t"><span>${escapeHtmlSafe(f.label)}</span>${f.note ? `<small>${escapeHtmlSafe(f.note)}</small>` : ''}</div>
      ${ctl}`;
    const chk = row.querySelector('input[type=checkbox]');
    row.querySelector('.cfg-t').addEventListener('click', () => chk.click());
    const val = row.querySelector(`#bulk-val-${f.key}`);
    chk.addEventListener('change', () => {
      if (val) val.disabled = !chk.checked;
      refreshBulkPreview();
    });
    if (f.type === 'icon') {
      val?.addEventListener('click', () => {
        const cur = val.dataset.iconVal || '';
        openIconPickerModal(cur, (picked) => {
          val.dataset.iconVal = picked || '';
          const prev = val.querySelector('.bulk-icon-prev');
          if (prev) prev.innerHTML = renderSessionIconHtml({ type: 'ssh', icon: picked || '' });
          refreshBulkPreview();
        }, false);
      });
    } else {
      val?.addEventListener('input', refreshBulkPreview);
      val?.addEventListener('change', refreshBulkPreview);
    }
    box.appendChild(row);
  }
  refreshBulkPreview();
  document.getElementById('bulk-edit-modal')?.classList.remove('hidden');
}

function closeBulkEditModal() {
  document.getElementById('bulk-edit-modal')?.classList.add('hidden');
}

function refreshBulkPreview() {
  clearTimeout(bulkPreviewTimer);
  bulkPreviewTimer = setTimeout(async () => {
    const summary = document.getElementById('bulk-summary');
    const applyBtn = document.getElementById('btn-bulk-apply');
    const patch = collectBulkPatch();
    if (!Object.keys(patch).length) {
      summary.className = 'sk-status-box';
      summary.textContent = 'Select at least one setting.';
      applyBtn.disabled = true;
      return;
    }
    const res = await window.mobaApi.sessions.bulkEdit(patch, getBulkScopeOpts(true));
    if (!res?.ok) return;
    summary.className = `sk-status-box ${res.changed ? 'ok' : ''}`;
    summary.textContent = `${res.changed} of ${res.matched} matching session${res.matched === 1 ? '' : 's'} will be changed (${res.total} saved in total).`;
    applyBtn.disabled = res.changed === 0;
  }, 120);
}

async function applyBulkEdit() {
  const patch = collectBulkPatch();
  if (!Object.keys(patch).length) return;
  const preview = await window.mobaApi.sessions.bulkEdit(patch, getBulkScopeOpts(true));
  if (!preview?.changed) return;
  const ok = await showConfirmModal({
    title: 'Apply Bulk Edit',
    message: `Change ${Object.keys(patch).length} setting(s) on ${preview.changed} session(s)?`,
    confirmText: 'Apply Changes',
    danger: false
  });
  if (!ok) return;
  const res = await window.mobaApi.sessions.bulkEdit(patch, getBulkScopeOpts(false));
  if (res?.ok) {
    if (res.sessions) state.sessions = res.sessions;
    renderSessions();
    closeBulkEditModal();
    els.statusText.textContent = `Bulk edit: updated ${res.changed} of ${res.matched} sessions.`;
  }
}
let expandedFoldersSaveTimer = null;
function persistExpandedFolders() {
  clearTimeout(expandedFoldersSaveTimer);
  expandedFoldersSaveTimer = setTimeout(async () => {
    try {
      const list = [...state.expandedFolders];
      const same = Array.isArray(state.settings?.expandedFolders)
        && state.settings.expandedFolders.length === list.length
        && state.settings.expandedFolders.every((f) => state.expandedFolders.has(f));
      if (same) return;
      state.settings = await window.mobaApi.settings.save({ ...state.settings, expandedFolders: list });
    } catch {}
  }, 250);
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

// ============================================================================
// Custom Keyword Highlighting (Engine Cache, Quick Pill/Popover, Manager Modal)
// ============================================================================
let highlightCacheRev = 1;
const compiledHighlightCache = new Map();

const hlModalState = {
  workingSets: [],
  selectedSetId: '',
  stagedGlobalSetId: '',
  filterText: '',
  previewSample: 'ciscoBrief',
  customPreviewText: 'Router01# show ip int brief\nGigabitEthernet0/1 10.0.0.1 YES manual up up\n2026-12-12 15:00:00 [ERROR] Connection refused from 192.168.1.50'
};

function invalidateHighlightCache() {
  highlightCacheRev++;
  compiledHighlightCache.clear();
}

function getHighlightRuleSetById(setId) {
  if (!setId || setId === 'none') return null;
  return (state.highlightRuleSets || []).find((s) => s.id === setId) || null;
}

function getCompiledHighlightSet(setId) {
  if (!setId || setId === 'none' || !window.NovaXHighlight) return null;
  const cached = compiledHighlightCache.get(setId);
  if (cached && cached.rev === highlightCacheRev) return cached.compiled;
  const set = getHighlightRuleSetById(setId);
  if (!set) return null;
  const compiled = window.NovaXHighlight.compileRuleSet(set);
  compiledHighlightCache.set(setId, { rev: highlightCacheRev, compiled });
  return compiled;
}

function resolveHighlightSetIdForTab(tab) {
  if (tab && tab.highlightSetId) {
    if (tab.highlightSetId === 'none') return '';
    if (getHighlightRuleSetById(tab.highlightSetId)) return tab.highlightSetId;
  }
  if (state.settings?.highlightEnabled === false) return '';
  const globalId = state.settings?.activeHighlightSetId || '';
  if (globalId && getHighlightRuleSetById(globalId)) return globalId;
  return state.highlightRuleSets?.[0]?.id || '';
}

function populateSettingsHighlightSelect(selectedId) {
  const sel = document.getElementById('set-highlight-set');
  if (!sel) return;
  const sets = state.highlightRuleSets || [];
  sel.innerHTML = '';
  for (const s of sets) {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = s.name;
    sel.appendChild(opt);
  }
  const target = selectedId || state.settings?.activeHighlightSetId || sets[0]?.id || '';
  if (target && sets.some((s) => s.id === target)) sel.value = target;
}

function populateSessionHighlightSelect(selectedId = '') {
  const sel = els.fieldHighlightSet;
  if (!sel) return;
  const sets = state.highlightRuleSets || [];
  sel.innerHTML = '';
  const defOpt = document.createElement('option');
  defOpt.value = '';
  defOpt.textContent = 'Default (Global)';
  sel.appendChild(defOpt);
  const noneOpt = document.createElement('option');
  noneOpt.value = 'none';
  noneOpt.textContent = 'None (Disabled)';
  sel.appendChild(noneOpt);
  for (const s of sets) {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = s.name;
    sel.appendChild(opt);
  }
  if (selectedId === 'none' || sets.some((s) => s.id === selectedId)) {
    sel.value = selectedId;
  } else {
    sel.value = '';
  }
}

function populateHighlightDropdowns() {
  populateSettingsHighlightSelect(state.settings?.activeHighlightSetId || '');
  populateSessionHighlightSelect(els.fieldHighlightSet?.value || '');
}

function updateHighlightQuickPill() {
  const btn = document.getElementById('btn-highlight-quick');
  const lbl = document.getElementById('hl-quick-label');
  if (!btn || !lbl) return;
  const activeTab = state.activeTabId && state.activeTabId !== HOME_TAB_ID ? getTab(state.activeTabId) : null;
  const resolvedId = resolveHighlightSetIdForTab(activeTab);
  const resolvedSet = resolvedId ? getHighlightRuleSetById(resolvedId) : null;
  const isTabOverride = Boolean(activeTab && activeTab.highlightSetId);

  if (!resolvedSet) {
    btn.classList.remove('active');
    lbl.textContent = 'HL: Off';
    btn.title = 'Keyword Highlighting: Off (click to configure)';
  } else {
    btn.classList.add('active');
    const shortName = resolvedSet.name.length > 16 ? `${resolvedSet.name.slice(0, 15)}…` : resolvedSet.name;
    lbl.textContent = `HL: ${shortName}`;
    btn.title = isTabOverride
      ? `Keyword Highlighting (Tab Override): ${resolvedSet.name}`
      : `Keyword Highlighting (Global): ${resolvedSet.name}`;
  }
}

async function toggleGlobalHighlight() {
  const nextEnabled = state.settings?.highlightEnabled === false;
  state.settings = await window.mobaApi.settings.save({
    ...state.settings,
    highlightEnabled: nextEnabled
  });
  updateHighlightQuickPill();
  if (els.statusText) {
    els.statusText.textContent = nextEnabled ? 'Keyword Highlighting enabled.' : 'Keyword Highlighting disabled.';
  }
}

async function setGlobalHighlightSet(setId) {
  if (!getHighlightRuleSetById(setId)) return;
  state.settings = await window.mobaApi.settings.save({
    ...state.settings,
    highlightEnabled: true,
    activeHighlightSetId: setId
  });
  populateSettingsHighlightSelect(setId);
  updateHighlightQuickPill();
  const set = getHighlightRuleSetById(setId);
  if (els.statusText && set) {
    els.statusText.textContent = `Global Keyword Highlighting set to "${set.name}".`;
  }
}

function setActiveTabHighlightSet(setId) {
  const tab = state.activeTabId && state.activeTabId !== HOME_TAB_ID ? getTab(state.activeTabId) : null;
  if (!tab) return;
  tab.highlightSetId = setId || '';
  updateHighlightQuickPill();
}

function closeHighlightPopover() {
  document.getElementById('highlight-popover')?.classList.add('hidden');
}

function openHighlightPopover() {
  const pop = document.getElementById('highlight-popover');
  const btn = document.getElementById('btn-highlight-quick');
  if (!pop || !btn) return;
  if (!pop.classList.contains('hidden')) {
    closeHighlightPopover();
    return;
  }

  const activeTab = state.activeTabId && state.activeTabId !== HOME_TAB_ID ? getTab(state.activeTabId) : null;
  const globalEnabled = state.settings?.highlightEnabled !== false;
  const globalSetId = state.settings?.activeHighlightSetId || state.highlightRuleSets?.[0]?.id || '';
  const sets = state.highlightRuleSets || [];

  pop.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'hl-pop-head';
  head.innerHTML = `
    <span>Keyword Highlighting</span>
    <label class="cfg-sw" title="Toggle Global Keyword Highlighting">
      <input type="checkbox" id="hl-pop-master-sw" ${globalEnabled ? 'checked' : ''} />
      <span class="cfg-sw-track"></span>
    </label>
  `;
  pop.appendChild(head);
  head.querySelector('#hl-pop-master-sw')?.addEventListener('change', async () => {
    await toggleGlobalHighlight();
    closeHighlightPopover();
  });

  const secGlobal = document.createElement('div');
  secGlobal.className = 'hl-pop-section-label';
  secGlobal.textContent = 'Global Rule Set';
  pop.appendChild(secGlobal);

  for (const s of sets) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `hl-pop-item${globalEnabled && globalSetId === s.id ? ' active' : ''}`;
    item.innerHTML = `<span class="hl-pop-check">${globalEnabled && globalSetId === s.id ? '&#10003;' : ''}</span><span class="hl-pop-name">${escapeHtmlSafe(s.name)}</span><span class="hl-pop-cnt">${(s.rules || []).filter((r) => !r.isSection && r.enabled).length}</span>`;
    item.addEventListener('click', async () => {
      await setGlobalHighlightSet(s.id);
      closeHighlightPopover();
    });
    pop.appendChild(item);
  }

  if (activeTab) {
    const sep = document.createElement('div');
    sep.className = 'hl-pop-sep';
    pop.appendChild(sep);

    const secTab = document.createElement('div');
    secTab.className = 'hl-pop-section-label';
    secTab.textContent = `Current Tab (${activeTab.title || 'Terminal'})`;
    pop.appendChild(secTab);

    const tabSelect = document.createElement('select');
    tabSelect.className = 'hl-pop-select';
    tabSelect.innerHTML = '<option value="">Use Global Default</option><option value="none">Disable for this tab</option>'
      + sets.map((s) => `<option value="${escapeHtmlSafe(s.id)}">${escapeHtmlSafe(s.name)}</option>`).join('');
    tabSelect.value = activeTab.highlightSetId || '';
    tabSelect.addEventListener('change', () => {
      setActiveTabHighlightSet(tabSelect.value);
      closeHighlightPopover();
    });
    pop.appendChild(tabSelect);
  }

  const sep2 = document.createElement('div');
  sep2.className = 'hl-pop-sep';
  pop.appendChild(sep2);

  const manageBtn = document.createElement('button');
  manageBtn.type = 'button';
  manageBtn.className = 'hl-pop-manage-btn';
  manageBtn.innerHTML = '&#9998; Manage Highlight Rules...';
  manageBtn.addEventListener('click', () => {
    closeHighlightPopover();
    openHighlightModal();
  });
  pop.appendChild(manageBtn);

  pop.classList.remove('hidden');
  const rect = btn.getBoundingClientRect();
  const popW = 248;
  const left = Math.max(8, Math.min(window.innerWidth - popW - 8, rect.right - popW));
  pop.style.left = `${left}px`;
  pop.style.top = `${rect.bottom + 4}px`;
}

function getWorkingHighlightSet() {
  return hlModalState.workingSets.find((s) => s.id === hlModalState.selectedSetId) || hlModalState.workingSets[0] || null;
}

function setHighlightModalStatus(msg, isError = false) {
  const el = document.getElementById('hl-modal-status');
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('is-error', Boolean(isError));
}

function renderHighlightPreview() {
  const box = document.getElementById('hl-preview-box');
  const customInput = document.getElementById('hl-preview-custom-input');
  if (!box || !window.NovaXHighlight) return;
  const set = getWorkingHighlightSet();
  const compiled = set ? window.NovaXHighlight.compileRuleSet(set) : null;

  let text = '';
  if (hlModalState.previewSample === 'custom') {
    text = customInput ? customInput.value : hlModalState.customPreviewText;
  } else {
    text = window.NovaXHighlight.PREVIEW_SAMPLES[hlModalState.previewSample] || window.NovaXHighlight.PREVIEW_SAMPLES.ciscoBrief;
  }
  box.innerHTML = window.NovaXHighlight.renderPreviewHtml(text, compiled);

  // Also show count of invalid regexes if any
  const errCount = compiled ? Object.keys(compiled.errorsByRuleId || {}).length : 0;
  if (errCount > 0) {
    setHighlightModalStatus(`${errCount} rule(s) have invalid regex syntax (highlighted in red) and will be skipped.`, true);
  }
}

function renderHighlightSetList() {
  const listEl = document.getElementById('hl-set-list');
  if (!listEl) return;
  listEl.innerHTML = '';

  for (const s of hlModalState.workingSets) {
    const isSelected = s.id === hlModalState.selectedSetId;
    const isGlobal = s.id === hlModalState.stagedGlobalSetId;
    const activeCount = (s.rules || []).filter((r) => !r.isSection && r.enabled).length;

    const item = document.createElement('button');
    item.type = 'button';
    item.className = `hl-set-item${isSelected ? ' active' : ''}`;
    item.innerHTML = `
      <div class="hl-set-item-top">
        <span class="hl-set-name">${escapeHtmlSafe(s.name)}</span>
        ${isGlobal ? '<span class="hl-badge-global" title="Global Default">Default</span>' : ''}
      </div>
      <div class="hl-set-item-sub">
        <span>${activeCount} active rule${activeCount === 1 ? '' : 's'}</span>
        ${s.builtin ? '<span class="hl-badge-builtin">Preset</span>' : ''}
      </div>
    `;
    item.addEventListener('click', () => {
      hlModalState.selectedSetId = s.id;
      renderHighlightManager();
    });
    listEl.appendChild(item);
  }
}

function renderHighlightRulesList() {
  const listEl = document.getElementById('hl-rules-list');
  const titleEl = document.getElementById('hl-current-set-name');
  const badgeEl = document.getElementById('hl-rule-count-badge');
  const setGlobalBtn = document.getElementById('btn-hl-set-global');
  if (!listEl) return;

  const set = getWorkingHighlightSet();
  if (!set) {
    listEl.innerHTML = '<div class="hl-empty">No rule set selected.</div>';
    return;
  }

  if (titleEl) titleEl.textContent = set.name;
  const activeCount = set.rules.filter((r) => !r.isSection && r.enabled).length;
  const totalRules = set.rules.filter((r) => !r.isSection).length;
  if (badgeEl) badgeEl.textContent = `${activeCount}/${totalRules} active`;
  if (setGlobalBtn) {
    const isGlobal = set.id === hlModalState.stagedGlobalSetId;
    setGlobalBtn.textContent = isGlobal ? '✓ Global Default' : 'Set as Global Default';
    setGlobalBtn.disabled = isGlobal;
  }

  const compiled = window.NovaXHighlight ? window.NovaXHighlight.compileRuleSet(set) : { errorsByRuleId: {} };
  const q = (hlModalState.filterText || '').trim().toLowerCase();
  listEl.innerHTML = '';

  const visibleIndices = [];
  set.rules.forEach((rule, idx) => {
    if (!q) {
      visibleIndices.push(idx);
    } else {
      const hay = `${rule.pattern || ''} ${rule.label || ''}`.toLowerCase();
      if (hay.includes(q)) visibleIndices.push(idx);
    }
  });

  if (!visibleIndices.length) {
    listEl.innerHTML = `<div class="hl-empty">${q ? 'No rules match your filter.' : 'No rules yet. Click "+ Add Rule" to create one.'}</div>`;
    return;
  }

  for (const idx of visibleIndices) {
    const rule = set.rules[idx];
    const row = document.createElement('div');
    row.className = `hl-rule-row${rule.isSection ? ' is-section' : ''}${!rule.enabled && !rule.isSection ? ' is-disabled' : ''}`;

    if (rule.isSection) {
      row.innerHTML = `
        <span class="hl-col-en hl-sec-ico" title="Section / Comment Divider">&#128193;</span>
        <div class="hl-col-ord hl-ord-btns">
          <button type="button" class="hl-ord-btn" data-dir="-1" title="Move up" ${idx === 0 ? 'disabled' : ''}>&#9650;</button>
          <button type="button" class="hl-ord-btn" data-dir="1" title="Move down" ${idx === set.rules.length - 1 ? 'disabled' : ''}>&#9660;</button>
        </div>
        <input type="text" class="hl-pat-input hl-sec-input" value="${escapeHtmlSafe(rule.label || rule.pattern.replace(/^\[\*\]/, '').replace(/_/g, ' '))}" placeholder="Section / Group Title" />
        <span class="hl-sec-hint">Section divider (ignored by matcher)</span>
        <button type="button" class="hl-del-btn" title="Delete section">&times;</button>
      `;
      row.querySelector('.hl-sec-input')?.addEventListener('input', (e) => {
        rule.label = e.target.value;
        rule.pattern = `[*]${e.target.value.trim().replace(/\s+/g, '_')}`;
      });
    } else {
      const errMsg = compiled.errorsByRuleId?.[rule.id] || '';
      row.innerHTML = `
        <label class="hl-col-en hl-chk-wrap"><input type="checkbox" class="hl-en-chk" ${rule.enabled ? 'checked' : ''} /></label>
        <div class="hl-col-ord hl-ord-btns">
          <button type="button" class="hl-ord-btn" data-dir="-1" title="Move up (higher priority)" ${idx === 0 ? 'disabled' : ''}>&#9650;</button>
          <button type="button" class="hl-ord-btn" data-dir="1" title="Move down (lower priority)" ${idx === set.rules.length - 1 ? 'disabled' : ''}>&#9660;</button>
        </div>
        <div class="hl-col-pat hl-pat-wrap">
          <input type="text" class="hl-pat-input${errMsg ? ' invalid-regex' : ''}" value="${escapeHtmlSafe(rule.pattern)}" placeholder="Keyword or Regex pattern..." spellcheck="false" title="${errMsg ? escapeHtmlSafe(`Regex error: ${errMsg}`) : 'Keyword or Regex pattern'}" />
        </div>
        <div class="hl-col-opt hl-opt-btns">
          <button type="button" class="hl-tog-btn${rule.isRegex ? ' active' : ''}" data-opt="isRegex" title="Regular Expression (Regex)">.*</button>
          <button type="button" class="hl-tog-btn${!rule.caseInsensitive ? ' active' : ''}" data-opt="caseSensitive" title="Match Case (Case-Sensitive when active)">Aa</button>
          <button type="button" class="hl-tog-btn${rule.bold ? ' active' : ''}" data-opt="bold" title="Bold text"><b>B</b></button>
        </div>
        <div class="hl-col-clr hl-clr-wrap">
          <input type="color" class="hl-color-inp hl-fg-inp" value="${escapeHtmlSafe(rule.fg || '#38bdf8')}" title="Foreground text color" />
          <div class="hl-bg-wrap">
            <input type="color" class="hl-color-inp hl-bg-inp${rule.bg ? '' : ' is-none'}" value="${escapeHtmlSafe(rule.bg || '#1e293b')}" title="${rule.bg ? `Background: ${rule.bg}` : 'No background color (click to set)'}" />
            <button type="button" class="hl-bg-clear${rule.bg ? '' : ' hidden'}" title="Clear background color">&times;</button>
          </div>
        </div>
        <button type="button" class="hl-del-btn hl-col-act" title="Delete rule">&times;</button>
      `;

      row.querySelector('.hl-en-chk')?.addEventListener('change', (e) => {
        rule.enabled = e.target.checked;
        row.classList.toggle('is-disabled', !rule.enabled);
        renderHighlightSetList();
        renderHighlightPreview();
      });

      const patInp = row.querySelector('.hl-pat-input');
      patInp?.addEventListener('input', (e) => {
        rule.pattern = e.target.value;
        // Validate live without full DOM rebuild so cursor stays intact
        if (window.NovaXHighlight) {
          const check = window.NovaXHighlight.compileRuleSet({ ...set, rules: [rule] });
          const err = check.errorsByRuleId?.[rule.id] || '';
          patInp.classList.toggle('invalid-regex', Boolean(err));
          patInp.title = err ? `Regex error: ${err}` : 'Keyword or Regex pattern';
        }
        renderHighlightPreview();
      });

      row.querySelectorAll('.hl-tog-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const opt = btn.dataset.opt;
          if (opt === 'isRegex') {
            rule.isRegex = !rule.isRegex;
            btn.classList.toggle('active', rule.isRegex);
          } else if (opt === 'caseSensitive') {
            rule.caseInsensitive = !rule.caseInsensitive;
            btn.classList.toggle('active', !rule.caseInsensitive);
          } else if (opt === 'bold') {
            rule.bold = !rule.bold;
            btn.classList.toggle('active', rule.bold);
          }
          renderHighlightPreview();
        });
      });

      row.querySelector('.hl-fg-inp')?.addEventListener('input', (e) => {
        rule.fg = e.target.value;
        renderHighlightPreview();
      });

      const bgInp = row.querySelector('.hl-bg-inp');
      const bgClr = row.querySelector('.hl-bg-clear');
      bgInp?.addEventListener('input', (e) => {
        rule.bg = e.target.value;
        bgInp.classList.remove('is-none');
        bgInp.title = `Background: ${rule.bg}`;
        bgClr?.classList.remove('hidden');
        renderHighlightPreview();
      });
      bgClr?.addEventListener('click', () => {
        rule.bg = '';
        bgInp?.classList.add('is-none');
        if (bgInp) bgInp.title = 'No background color (click to set)';
        bgClr.classList.add('hidden');
        renderHighlightPreview();
      });
    }

    row.querySelectorAll('.hl-ord-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dir = Number(btn.dataset.dir);
        const target = idx + dir;
        if (target < 0 || target >= set.rules.length) return;
        const [moved] = set.rules.splice(idx, 1);
        set.rules.splice(target, 0, moved);
        renderHighlightRulesList();
        renderHighlightPreview();
      });
    });

    row.querySelector('.hl-del-btn')?.addEventListener('click', () => {
      set.rules.splice(idx, 1);
      renderHighlightSetList();
      renderHighlightRulesList();
      renderHighlightPreview();
    });

    listEl.appendChild(row);
  }
}

function renderHighlightManager() {
  renderHighlightSetList();
  renderHighlightRulesList();
  renderHighlightPreview();
}

function openHighlightModal(initialSetId = '') {
  const modal = document.getElementById('highlight-modal');
  if (!modal) return;
  hlModalState.workingSets = JSON.parse(JSON.stringify(state.highlightRuleSets || []));
  if (!hlModalState.workingSets.length && window.NovaXHighlight) {
    hlModalState.workingSets = window.NovaXHighlight.getBuiltinRuleSets();
  }
  hlModalState.stagedGlobalSetId = state.settings?.activeHighlightSetId || hlModalState.workingSets[0]?.id || '';
  const activeTab = state.activeTabId && state.activeTabId !== HOME_TAB_ID ? getTab(state.activeTabId) : null;
  const preferredId = initialSetId || resolveHighlightSetIdForTab(activeTab) || hlModalState.stagedGlobalSetId || hlModalState.workingSets[0]?.id || '';
  hlModalState.selectedSetId = hlModalState.workingSets.some((s) => s.id === preferredId)
    ? preferredId
    : (hlModalState.workingSets[0]?.id || '');
  hlModalState.filterText = '';
  const filterInp = document.getElementById('hl-rule-filter');
  if (filterInp) filterInp.value = '';
  const customInp = document.getElementById('hl-preview-custom-input');
  if (customInp) customInp.value = hlModalState.customPreviewText;

  setHighlightModalStatus('Priority runs top-to-bottom (first match wins). Alternate screen apps (vim/htop) pause automatically.');
  renderHighlightManager();
  modal.classList.remove('hidden');
}

function closeHighlightModal() {
  document.getElementById('highlight-modal')?.classList.add('hidden');
}

let highlightEventsInitialized = false;
function initHighlightUiEvents() {
  if (highlightEventsInitialized) return;
  highlightEventsInitialized = true;

  document.getElementById('btn-highlight-quick')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openHighlightPopover();
  });

  document.addEventListener('click', (e) => {
    const pop = document.getElementById('highlight-popover');
    if (!pop || pop.classList.contains('hidden')) return;
    if (!pop.contains(e.target) && !document.getElementById('btn-highlight-quick')?.contains(e.target)) {
      closeHighlightPopover();
    }
  });

  document.getElementById('btn-open-highlight-manager')?.addEventListener('click', () => openHighlightModal());
  document.getElementById('btn-session-manage-highlights')?.addEventListener('click', () => {
    openHighlightModal(els.fieldHighlightSet?.value || '');
  });

  document.getElementById('btn-hl-close')?.addEventListener('click', closeHighlightModal);
  document.getElementById('btn-hl-cancel')?.addEventListener('click', closeHighlightModal);
  document.getElementById('highlight-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'highlight-modal') closeHighlightModal();
  });

  document.getElementById('hl-rule-filter')?.addEventListener('input', (e) => {
    hlModalState.filterText = e.target.value || '';
    renderHighlightRulesList();
  });

  document.getElementById('btn-hl-set-global')?.addEventListener('click', () => {
    const set = getWorkingHighlightSet();
    if (!set) return;
    hlModalState.stagedGlobalSetId = set.id;
    renderHighlightSetList();
    renderHighlightRulesList();
    setHighlightModalStatus(`"${set.name}" will be set as Global Default when you click Save & Apply.`);
  });

  document.getElementById('btn-hl-add-rule')?.addEventListener('click', () => {
    const set = getWorkingHighlightSet();
    if (!set || !window.NovaXHighlight) return;
    set.rules.push(window.NovaXHighlight.normalizeRule({
      enabled: true,
      isSection: false,
      pattern: '',
      isRegex: false,
      caseInsensitive: true,
      fg: '#38bdf8',
      bg: '',
      bold: false
    }, set.rules.length));
    hlModalState.filterText = '';
    const filterInp = document.getElementById('hl-rule-filter');
    if (filterInp) filterInp.value = '';
    renderHighlightSetList();
    renderHighlightRulesList();
    const listEl = document.getElementById('hl-rules-list');
    if (listEl) {
      listEl.scrollTop = listEl.scrollHeight;
      listEl.querySelector('.hl-rule-row:last-child .hl-pat-input')?.focus();
    }
  });

  document.getElementById('btn-hl-add-section')?.addEventListener('click', () => {
    const set = getWorkingHighlightSet();
    if (!set || !window.NovaXHighlight) return;
    set.rules.push(window.NovaXHighlight.normalizeRule({
      enabled: false,
      isSection: true,
      label: 'New Section',
      pattern: '[*]New_Section',
      isRegex: false,
      caseInsensitive: true,
      fg: '#94a3b8',
      bg: '',
      bold: false
    }, set.rules.length));
    renderHighlightRulesList();
    const listEl = document.getElementById('hl-rules-list');
    if (listEl) {
      listEl.scrollTop = listEl.scrollHeight;
      listEl.querySelector('.hl-rule-row:last-child .hl-sec-input')?.focus();
    }
  });

  document.getElementById('btn-hl-new-set')?.addEventListener('click', async () => {
    const name = await askInputModal({
      title: 'New Highlight Rule Set',
      label: 'Rule set name',
      defaultValue: 'Custom Rules',
      placeholder: 'e.g. Juniper / Firewall'
    });
    if (!name || !name.trim()) return;
    const newSet = window.NovaXHighlight.normalizeRuleSet({
      name: name.trim(),
      builtin: false,
      rules: []
    }, hlModalState.workingSets.length);
    hlModalState.workingSets.push(newSet);
    hlModalState.selectedSetId = newSet.id;
    renderHighlightManager();
  });

  document.getElementById('btn-hl-dup-set')?.addEventListener('click', () => {
    const set = getWorkingHighlightSet();
    if (!set) return;
    const copy = window.NovaXHighlight.normalizeRuleSet({
      ...JSON.parse(JSON.stringify(set)),
      id: '',
      name: `${set.name} (Copy)`,
      builtin: false
    }, hlModalState.workingSets.length);
    hlModalState.workingSets.push(copy);
    hlModalState.selectedSetId = copy.id;
    renderHighlightManager();
  });

  document.getElementById('btn-hl-ren-set')?.addEventListener('click', async () => {
    const set = getWorkingHighlightSet();
    if (!set) return;
    const nextName = await askInputModal({
      title: 'Rename Highlight Rule Set',
      label: 'New name',
      defaultValue: set.name,
      placeholder: 'Rule set name'
    });
    if (!nextName || !nextName.trim()) return;
    set.name = nextName.trim();
    renderHighlightSetList();
    renderHighlightRulesList();
  });

  document.getElementById('btn-hl-del-set')?.addEventListener('click', () => {
    if (hlModalState.workingSets.length <= 1) {
      setHighlightModalStatus('At least one rule set must remain.', true);
      return;
    }
    const idx = hlModalState.workingSets.findIndex((s) => s.id === hlModalState.selectedSetId);
    if (idx < 0) return;
    hlModalState.workingSets.splice(idx, 1);
    hlModalState.selectedSetId = hlModalState.workingSets[Math.max(0, idx - 1)].id;
    if (!hlModalState.workingSets.some((s) => s.id === hlModalState.stagedGlobalSetId)) {
      hlModalState.stagedGlobalSetId = hlModalState.selectedSetId;
    }
    renderHighlightManager();
  });

  document.getElementById('btn-hl-restore-defaults')?.addEventListener('click', () => {
    if (!window.NovaXHighlight) return;
    const builtins = window.NovaXHighlight.getBuiltinRuleSets();
    for (const b of builtins) {
      const existingIdx = hlModalState.workingSets.findIndex((s) => s.id === b.id);
      if (existingIdx >= 0) hlModalState.workingSets[existingIdx] = b;
      else hlModalState.workingSets.unshift(b);
    }
    hlModalState.selectedSetId = builtins[0].id;
    renderHighlightManager();
    setHighlightModalStatus('Restored built-in presets (Network / Cisco & Linux / Logs). Custom sets preserved.');
  });

  document.getElementById('btn-hl-import')?.addEventListener('click', async () => {
    const res = await window.mobaApi.highlights.importFile();
    if (!res || res.canceled) return;
    if (!res.ok) {
      setHighlightModalStatus(res.error || 'Import failed.', true);
      return;
    }
    const parsed = window.NovaXHighlight.parseHighlightImport(res.content, res.fileName);
    if (!parsed.ok || !parsed.ruleSets?.length) {
      setHighlightModalStatus(parsed.error || 'Unsupported file format.', true);
      return;
    }
    for (const imported of parsed.ruleSets) {
      hlModalState.workingSets.push(imported);
      hlModalState.selectedSetId = imported.id;
    }
    renderHighlightManager();
    setHighlightModalStatus(`Imported ${parsed.ruleSets.length} rule set(s) from ${res.fileName}. Click Save & Apply to persist.`);
  });

  document.getElementById('btn-hl-export-ini')?.addEventListener('click', async () => {
    const set = getWorkingHighlightSet();
    if (!set || !window.NovaXHighlight) return;
    const content = window.NovaXHighlight.serializeSecureCrtKeywordIni(set);
    const res = await window.mobaApi.highlights.exportFile({ defaultName: set.name, format: 'ini', content });
    if (res?.ok) setHighlightModalStatus(`Exported SecureCRT .ini to ${res.filePath}`);
    else if (res && !res.canceled) setHighlightModalStatus(res.error || 'Export failed.', true);
  });

  document.getElementById('btn-hl-export-json')?.addEventListener('click', async () => {
    const set = getWorkingHighlightSet();
    if (!set) return;
    const content = JSON.stringify({ format: 'novax-highlight-v1', ruleSets: [set] }, null, 2);
    const res = await window.mobaApi.highlights.exportFile({ defaultName: set.name, format: 'json', content });
    if (res?.ok) setHighlightModalStatus(`Exported NovaX .json to ${res.filePath}`);
    else if (res && !res.canceled) setHighlightModalStatus(res.error || 'Export failed.', true);
  });

  document.querySelectorAll('.hl-ptab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.hl-ptab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      hlModalState.previewSample = btn.dataset.sample || 'ciscoBrief';
      const customInp = document.getElementById('hl-preview-custom-input');
      customInp?.classList.toggle('hidden', hlModalState.previewSample !== 'custom');
      renderHighlightPreview();
    });
  });

  document.getElementById('hl-preview-custom-input')?.addEventListener('input', (e) => {
    hlModalState.customPreviewText = e.target.value;
    renderHighlightPreview();
  });

  document.getElementById('btn-hl-save')?.addEventListener('click', async () => {
    state.highlightRuleSets = await window.mobaApi.highlights.save(hlModalState.workingSets);
    invalidateHighlightCache();
    const nextGlobalId = state.highlightRuleSets.some((s) => s.id === hlModalState.stagedGlobalSetId)
      ? hlModalState.stagedGlobalSetId
      : (state.highlightRuleSets[0]?.id || '');
    if (nextGlobalId && nextGlobalId !== state.settings?.activeHighlightSetId) {
      state.settings = await window.mobaApi.settings.save({
        ...state.settings,
        activeHighlightSetId: nextGlobalId
      });
    }
    populateHighlightDropdowns();
    updateHighlightQuickPill();
    closeHighlightModal();
    if (els.statusText) {
      els.statusText.textContent = 'Saved Custom Keyword Highlighting rules to NovaX.ini.';
    }
  });
}

async function init() {
  setupEvents();
  initSshKeysModalHelpers();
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
    if (Date.now() - lastUserActivityTs >= mins * 60000) {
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
