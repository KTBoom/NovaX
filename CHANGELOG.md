# Changelog

All notable changes to **NovaX** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.4.3] - 2026-12-25

### Added
- **Auto-Detected Local Shell Picker (`[ + | ▾ ]` Split Button)**: Automatically detects installed Windows local shells (`Windows PowerShell`, `PowerShell 7`, `Command Prompt`, `Git Bash`, `WSL`) via fast zero-subprocess filesystem checks (`src/main/local-shells.js`, IPC `shells:list`). Added a Windows Terminal–style dropdown caret next to the `+` tab button, synced detected shells into Settings (`Default shell`), Session modal, and Command Palette (`Ctrl+K`), and added Git Bash launch arguments (`--login -i`).
- **Keyboard Shortcuts Cheatsheet (`Ctrl+/`)**: Added a searchable 2-column `#shortcuts-modal` (`src/renderer/modules/shortcuts-ui.js`) accessible via `Ctrl+/` (guarded from xterm.js), Command Palette (`Ctrl+K`), and a `?` button on the Status Bar.
- **Interactive E2E Smoke Test Suite**: Added `src/main/smoke-runner.js` executed during `npm run test:smoke` and packaged `SMOKE_EXE` CI verification, testing live interactions across Command Palette, Settings search, Terminal Colors, Input Modal, Toast stack, Highlight Manager, Vault/Master Password prompt, Session context menu + Confirm Modal, Tools modals, Bulk Edit, Snippets, Local Shell picker, and Shortcuts Cheatsheet.
- **Local Shells Unit Tests**: Added `scripts/test-local-shells.js` and integrated it into CI and Release workflows.

### Changed
- **Renderer Modularization Phase 2**: Extracted 6 additional UI modules (`vault-ui.js`, `session-tree.js`, `settings-ui.js`, `sftp-ui.js`, `snippets-ui.js`, `ssh-keys-ui.js`) into `src/renderer/modules/`, reducing `src/renderer/renderer.js` from ~8,450 lines to ~3,500 lines.
- **Unified Modal UX (`Escape`, Backdrop & Focus)**: Added `registerModalDismissHandlers()` in `src/renderer/modules/dialogs.js` covering all 19 modals with consistent topmost-first `Escape` dismissal, backdrop click close, automatic focus-into-modal, and focus restoration back to the active terminal.
- **Dark Scrollbars & Visual Polish**: Styled dark-theme scrollbars globally (including xterm.js viewports and modals), replaced legacy red borders on Terminal Colors and Icon Picker modals with the standard dark modal border, aligned Highlight Manager's close button with `mini-btn`, moved `.find-bar` clear of split pane headers, shortened Local Shell OSC tab titles (`PowerShell`, `PowerShell 7`, `Command Prompt`, `Git Bash`, `WSL`), and prevented mid-IP line breaks in the Subnet Calculator.

### Fixed
- **Live Settings Search (`#cfg-search`)**: Wired the `#cfg-search` input listener to `filterSettings()` in `src/renderer/modules/settings-ui.js` so searching in Settings filters rows live.

## [0.4.2] - 2026-12-25

### Added
- **Dark Confirm Modal & Non-Blocking Toast Stack**: Replaced all native `window.alert` / `window.confirm` dialogs with a dark Promise-queued `#confirm-modal` (capture-phase `Escape`, backdrop click, focus-Cancel safety on destructive actions) and `#toast-container` notification stack.
- **ESLint Bug-Catcher & CI Smoke Job**: Added `eslint.config.mjs` (`no-undef`, `no-alert`, and bug-catcher rules) plus a parallel `Lint & Smoke Test (Windows)` job in `.github/workflows/ci.yml`.
- **Expanded Regression Test Suites**: Added `scripts/test-main-security.js` (14 tests) and `scripts/test-stability-utils.js` (7 tests) alongside expanded `test-ssh-transport.js` and `test-vault-lock.js` coverage.

### Changed
- **Electron 45 Runtime Upgrade**: Upgraded Electron from `^35.0.0` to `^45.8.2` and resolved safe `npm audit` vulnerabilities.
- **Modular Architecture (`src/main/` & `src/renderer/modules/`)**: Extracted 6 Main Process domains (`importers.js`, `monitor.js`, `net-tools.js`, `sftp.js`, `ssh-keys.js`, `tunnels.js`) and 4 Renderer UI domains (`dialogs.js`, `tunnels-ui.js`, `net-tools-ui.js`, `highlight-ui.js`), reducing `src/main.js` and `src/renderer/renderer.js` by ~4,300 lines combined.
- **Streaming Terminal Logs & Editor Cap**: Switched terminal session logging to persistent per-tab `WriteStream` writers (`src/stability-utils.js`) and capped built-in text editor reads at 5 MB.
- **Input Modal Polish**: Hardened `askInputModal` with `Escape` key dismissal, backdrop click close, focus restoration, and proper modal stacking (`z-index: 4900`).

### Security
- **Electron Sandbox & Permission Hardening**: Enabled renderer `sandbox: true`, denied default Chromium session permissions (`setPermissionCheckHandler` / `setPermissionRequestHandler`, permitting only `clipboard-sanitized-write`), and blocked `will-attach-webview`.
- **SFTP Download Folder Zip-Slip Protection**: Added `sanitizeDownloadFolderName` and `resolveSafeChildPath` to reject remote path traversal segments (`/`, `\`, `:`, `\0`, `..`) in `sftp:downloadFolder`.
- **Renderer HTML Escaping**: Escaped `req.host` / `req.port` in the SSH Host Key verification banner, escaped remote `item.perms` in the Full SFTP Pane, and validated custom icon `data:image/` URLs (`isSafeImageDataUrl`).
- **HTTP Proxy CRLF Injection Protection**: Rejected CRLF/whitespace in `targetHost` and out-of-range `targetPort` before opening HTTP proxy sockets in `src/ssh-transport.js`.
- **External Editor IPC Hardening**: Enforced reading `defaultTextEditor` from Main Process settings in `sftp:editExternal` instead of trusting IPC arguments.
- **Atomic Windows Secret Clipboard & Vault Export Hardening**: Fixed Windows secret clipboard exclusion (`CanIncludeInClipboardHistory = 0`, `CanUploadToCloudClipboard = 0`) via atomic PowerShell `-STA` `DataObject` with Base64 stdin (`src/clipboard-utils.js`), locked `credentials:exportFile`, added throttling on set/remove Master Password, and sanitized `sessions:exportFile`.

### Fixed
- Fixed `app.whenReady()` scope ReferenceErrors (`loadTunnels`, `getTunnelRuntimeSnapshot`, `openSafeExternalUrl`) and routed `sshKeys:deploy` through `resolveSshTransport` (Proxy + Jump Hosts).
- Fixed `Ctrl+K` Command Palette ReferenceErrors (`openQuickLocal`, `openTermColorsModal`).
- Hardened HTTP/SOCKS5 proxy handshakes (`readable` + `unshift` + timeouts), stateful Telnet IAC parser, reconnect race guards, Telnet `exitCode: 0`, recursive SFTP directory deletion, external edit temp-file cleanup, and auto-expiring SSH Host Key prompt registry.

## [0.4.1] - 2026-12-24

### Changed
- **Single Source of Truth for Passwords (`[Credentials]` Vault Only)**:
  - Saved sessions in `[Sessions]` no longer store a duplicate `"password"` field.
  - Sessions linked to a Vault credential (`credentialId`) now store only the reference and resolve the live password from `[Credentials]` at connect time — updating a password in Password Vault immediately takes effect across all linked sessions.
  - Inline passwords entered directly in Session Settings are automatically migrated into the encrypted `[Credentials]` Vault, and legacy `"password"` fields in existing `NovaX.ini` `[Sessions]` are automatically cleaned up upon load/unlock without losing any passwords.
  - Session Settings disables and clearly labels the Password field (`Using Vault credential: ...`) when a Vault credential is selected.

## [0.4.0] - 2026-12-23

### Added
- **KeePass-Style Password Vault (3-Column Manager & Sidebar `Vault` Tab)**:
  - Dedicated 3-column **NovaX Password Vault** modal (Groups tree with nested folders, searchable entry list, and detail/editor pane) plus a quick-access **`Vault` vertical tab** in the Left Sidebar alongside `Sessions`, `SFTP`, and `Macros`.
  - Store general credentials (SSH/Server, Web UI, Database, API keys, Notes) with **Title, Group/Folder, Username, Password, URL, Notes, Favorite (★)**, and a built-in **Password Generator** (8–64 chars, uppercase/lowercase/digits/symbols, optional exclude ambiguous `Il1O0`).
  - **Smart `>_ Type` Auto-Login**: Sends credentials directly into the active terminal without touching the clipboard — automatically fills Username + Password + Enter on NovaX SSH login prompts, detects `Username:` / `login:` prompts in live SSH/Telnet sessions (waiting for `Password:` and submitting automatically), and submits passwords at `sudo` / `enable` prompts.
  - **Quick-Copy in `Ctrl+K` Command Palette** (when Vault is unlocked) and **NovaX JSON Import / Export**.
  - Seamless SSH session integration (`credentialId` dropdown displaying `[Group] Title`).
- **Vault Security Hardening**:
  - **Master Password Required for Vault**: Opening or creating entries in the Password Vault prompts users to configure a Master Password first, automatically upgrading existing secrets to `ENC2:` (`AES-256-GCM`).
  - **Stronger KDF (`scrypt` `N = 131072, r = 8, p = 1`)** for newly set/changed Master Passwords (100% backward-compatible with existing `NovaX.ini` files) plus **exponential unlock throttling** after 3+ failed Master Password attempts.
  - **Windows Clipboard Leakage Protection**: Native Electron clipboard copy with **60-second Auto-Clear** countdown, Windows `Win+V` Clipboard History & Cloud Sync exclusion (`CanIncludeInClipboardHistory = 0`, `CanUploadToCloudClipboard = 0`), and automatic clipboard scrub on Vault lock or app exit.
- **Unit Tests**: Added `scripts/test-vault-entry-utils.js` and expanded `scripts/test-vault-lock.js` covering strong KDF and unlock throttling.

## [0.3.1] - 2026-12-23

### Added
- **Terminal GPU Acceleration (WebGL) & Unicode 11**:
  - Added `@xterm/addon-webgl` with lazy per-pane context management (capped at 8 active contexts, pre-detach disposal in MultiExec, automatic DOM fallback on `onContextLoss`) and live toggle in **Settings → Terminal**.
  - Added `@xterm/addon-unicode11` for accurate wide-character and box-drawing alignment in `tmux`, `btop`, and modern CLI apps.
- **Master Password Lock & Idle Auto-Lock**:
  - Added manual **Lock Now / Lock Vault** buttons, `Ctrl+K` Command Palette action, and configurable **Auto-lock Master Password when idle** timer (`Off`, `5`, `15`, `30`, `60` minutes; default `15` min).
  - Locking zeroes out the Master Key and scrubs decrypted passwords from Main & Renderer memory without disconnecting active terminal tabs, and automatically prompts to unlock when launching, reconnecting, duplicating, or editing locked sessions.
- **SSH Tunneling Reliability (Proxy, Jump Hosts & Auto-Reconnect)**:
  - Extracted shared `src/ssh-transport.js` so SSH Tunnels inherit HTTP/SOCKS5/SSH-forwarding proxies and multi-hop Jump Hosts from linked Saved Sessions and cleanly release all transport sockets on stop.
  - Added **Auto-reconnect on drop** with capped exponential backoff (`2s` → `30s` with jitter), route/status badges, and fatal-error detection (auth failures, `EADDRINUSE`, host-key rejections, or locked vault).
- **Modular Core & Expanded Unit Tests**:
  - Extracted zero-dependency `src/ini-store.js` (hybrid 250ms debounced disk writes + immediate `flushSync()` for secrets and shutdown), `src/vault-utils.js`, and `src/ssh-transport.js` with full CI test coverage (`test-ini-store.js`, `test-vault-lock.js`, `test-ssh-transport.js`).

### Changed
- **Electron Security Hardening**: Added strict Content-Security-Policy (CSP), blocked unexpected window navigation/popups, and routed terminal `WebLinksAddon` clicks through validated `http:` / `https:` external URL opening.
- **SFTP Mode Cleanup**: Removed the unwired `SCP` option from Session Settings and Bulk Edit (leaving `SFTP` / `Off`) and automatically normalized legacy `browserType: "scp"` entries to `"sftp"`.
- Removed unused `ssh2-sftp-client` dependency to slim down the portable build.

### Fixed
- Fixed `ReferenceError` in `loadTunnels()` (`revealSessionSecrets` → `unprotectSessionSecrets`) and included `Tunnels` in Master Password re-keying and vault lock/unlock flows.
- Fixed fail-closed encryption so saving new plaintext secrets while Master Password is locked prompts for unlock instead of silently downgrading to `ENC1:`.
- Fixed duplicate `app:` key in `src/preload.js` so `app.exit`, `app.checkUpdate`, and `app.openExternal` are all properly exposed.

## [0.3.0] - 2026-12-22

### Added
- **Custom Keyword Highlighting**:
  - Unified portable Rule-Set system stored in `NovaX.ini` (auto-migrates legacy `syntaxHighlight` settings).
  - Built-in **Network / Cisco** and **Linux / Logs** rule sets with one-click restore defaults.
  - Full rule editor with plain-text & Regex matching, case-sensitivity toggle, foreground/background hex colors, bold styling, priority reordering, section dividers, and **Live Preview**.
  - **SecureCRT `.ini` (`Keyword List V2`)** and NovaX `.json` import/export with automatic BGR ↔ RGB color conversion.
  - ANSI-safe highlighting engine that preserves server-supplied colors, auto-pauses in Alternate Screen Buffer apps (`vim`, `htop`, `nano`, `less`), supports per-session overrides, and adds a tabbar quick switcher (`HL: ...`).
- **Network Tools Suite**:
  - **Multi-Ping**: Concurrent monitoring of up to 64 hosts with UP/DOWN state transitions, min/avg/max latency, packet loss %, and CSV export.
  - **Traceroute**: Real-time hop-by-hop route tracing with configurable max hops, timeout, optional DNS resolution, Stop, and Copy.
  - **Subnet / CIDR & Cisco Wildcard Calculator**: Instant IPv4 subnetting (`/0`–`/32`), Cisco wildcard masks, 1-click copy Cisco CLI snippets (OSPF, Standard/Extended ACL, Static Route, Interface), and subnet splitting table.
  - Cross-tab host pre-fill from the active terminal tab plus unified Open Tabs & Saved Sessions pickers.
- **Windows Start Menu Shortcut Scripts**: Added `npm run shortcut:install` and `npm run shortcut:remove` for launching local source builds directly from the Start Menu / Taskbar.

## [0.2.0] - 2026-11-29

### Added
- **Quick Command Palette (`Ctrl+K`)**: Instant search and launch for sessions, macros, tunnels, open tabs, and built-in actions.
- **Macros Sidebar**: Reusable command snippets with `{{var}}` / `{{var=default}}` placeholders, multi-line support, MultiExec broadcasting, and category management.
- **MultiExec V2**: Tiled grid view with per-terminal exclude checkboxes, multi-paste, and synchronized mouse wheel scrolling.
- **Tools Dropdown**: **SSH Key Generator & One-Click Deploy (`ssh-copy-id`)**, **SSH Tunneling** (`-L`, `-R`, `-D` SOCKS5), **Ping Monitor** with live latency chart, and **DNS Lookup**.
- **SSH Host Key Verification (`known_hosts`)**: Interactive host key confirmation and management stored in `NovaX.ini`.
- **Legacy Network Device Compatibility**: Support for legacy KEX and cipher algorithms (prioritizing CTR over GCM) for older routers and switches.
- **Bulk Edit Sessions**: Batch-update settings across selected sessions, entire folders, or all saved sessions with live change preview.
- **SecureCRT `.xml` Import**: Import sessions and nested folder structures from SecureCRT XML exports.
- **Per-Tab Session Logging & Save Output**: Toggle logging per tab, export scrollback to `.log`/`.txt`, and one-click copy all output.
- **GitHub Releases Update Checker**: Automatic and manual update checks supporting System CA and corporate proxies.

### Changed
- Redesigned Configuration dialog with sidebar navigation, live search, and persistent folder expand/collapse state.

## [0.1.0] - 2026-11-28

### Added
- Initial portable Windows x64 release (`NovaX_Portable_0.1.0.exe`).
- Multi-tabbed SSH (password, private key + passphrase, multi-hop Jump Hosts, HTTP/SOCKS5 proxy, compression, keepalive, startup commands), Telnet, and Local Shell (PowerShell / CMD) via `node-pty`.
- Graphical SFTP Browser with drag-and-drop upload, Follow Terminal Folder, file date preservation, and built-in **NovaX Text Editor** / external editor sync.
- 4-mode Split Terminal (Single, 2-Vertical, 2-Horizontal, 2x2 Quad Grid), MultiExec, Remote Monitoring bar, and customizable terminal color themes.
- Single-file `NovaX.ini` portable storage with automatic AES-256-GCM credential encryption and optional Master Password (`scrypt` + `AES-256-GCM`).

[0.4.3]: https://github.com/KTBoom/NovaX/releases/tag/v0.4.3
[0.4.2]: https://github.com/KTBoom/NovaX/releases/tag/v0.4.2
[0.4.1]: https://github.com/KTBoom/NovaX/releases/tag/v0.4.1
[0.4.0]: https://github.com/KTBoom/NovaX/releases/tag/v0.4.0
[0.3.1]: https://github.com/KTBoom/NovaX/releases/tag/v0.3.1
[0.3.0]: https://github.com/KTBoom/NovaX/releases/tag/v0.3.0
[0.2.0]: https://github.com/KTBoom/NovaX/releases/tag/v0.2.0
[0.1.0]: https://github.com/KTBoom/NovaX/releases/tag/v0.1.0
