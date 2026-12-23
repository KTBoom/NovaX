# Changelog

All notable changes to **NovaX** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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

[0.3.0]: https://github.com/KTBoom/NovaX/releases/tag/v0.3.0
[0.2.0]: https://github.com/KTBoom/NovaX/releases/tag/v0.2.0
[0.1.0]: https://github.com/KTBoom/NovaX/releases/tag/v0.1.0
