<div align="center">
  <img src="build/icon.png" alt="NovaX Logo" width="84" />
  <h1>NovaX</h1>
  <p><strong>Portable multi-tabbed Terminal, SSH, Telnet &amp; SFTP client for Windows</strong><br />with Password Vault, Custom Keyword Highlighting, and Network Tools Suite</p>

  <p>
    <a href="https://github.com/KTBoom/NovaX/actions/workflows/ci.yml">
      <img src="https://img.shields.io/github/actions/workflow/status/KTBoom/NovaX/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" />
    </a>
    <a href="https://github.com/KTBoom/NovaX/releases/latest">
      <img src="https://img.shields.io/github/v/release/KTBoom/NovaX?style=flat-square&color=0284c7&label=Latest%20Release" alt="Latest Release" />
    </a>
    <a href="https://github.com/KTBoom/NovaX/releases">
      <img src="https://img.shields.io/github/downloads/KTBoom/NovaX/total?style=flat-square&color=16a34a&label=Downloads" alt="Downloads" />
    </a>
    <img src="https://img.shields.io/badge/platform-Windows%20x64-0078d4?style=flat-square" alt="Platform Windows x64" />
    <a href="LICENSE">
      <img src="https://img.shields.io/github/license/KTBoom/NovaX?style=flat-square" alt="MIT License" />
    </a>
  </p>

  <p>
    <a href="https://github.com/KTBoom/NovaX/releases/latest">
      <img src="https://img.shields.io/badge/Download%20Portable%20.exe-Latest%20Release-2563eb?style=for-the-badge&logo=windows" alt="Download Latest Portable .exe" />
    </a>
  </p>
  <sub>Single-file Windows x64 portable executable — no installation required. All settings, sessions, and encrypted credentials live in one <code>NovaX.ini</code> alongside the <code>.exe</code>.</sub>
</div>

---

## Screenshots

### Main Workspace & Session Manager
![NovaX Main Workspace](docs/screenshots/main-workspace.png)

### Custom Keyword Highlighting (with SecureCRT `.ini` Import & Live Preview)
![NovaX Keyword Highlighting Manager](docs/screenshots/keyword-highlighting.png)

### Built-in Network Tools Suite (Ping, Multi-Ping, DNS, Traceroute & Subnet / Cisco Wildcard)
![NovaX Network Tools Suite](docs/screenshots/network-tools.png)

---

## Features

- **Connectivity:** Full SSH client (password, private key + passphrase, multi-hop Jump Hosts, HTTP/SOCKS5 proxy, zlib compression, keepalive, startup commands, legacy network device KEX/ciphers), Telnet, and Local Shell (PowerShell, Command Prompt, WSL) via `node-pty`.
- **Graphical SFTP Browser:** Built-in remote file browser with upload/download, drag-and-drop upload, folder creation, rename/delete, **Follow terminal folder**, and file date preservation.
- **Built-in Text Editor:** Edit remote or local files directly with **NovaX Text Editor** or launch an external editor with automatic sync.
- **Workspace & Productivity:**
  - 4-mode split terminal view (Single, 2-Vertical, 2-Horizontal, 2x2 Quad Grid)
  - **MultiExec** mode to broadcast commands to all open terminals
  - Session Manager with nested folders, Quick Connect, Bulk Edit, custom device icons, SecureCRT `.xml` import, and `.json` import/export
  - **SSH Tunneling** manager (Local `-L`, Remote `-R`, Dynamic SOCKS5 `-D`) with inherited Proxy / multi-hop Jump Hosts &amp; Auto-Reconnect on drop, plus **SSH Key Generator / One-Click Deploy**
  - **KeePass-Style Password Vault** (3-column Vault manager + Left Sidebar `Vault` tab) with nested groups, Favorites, Password Generator, **60s Auto-Clear clipboard** (excluded from Windows `Win+V` Clipboard History), **Smart Auto-Login (`>_ Type`)** directly to the active terminal, JSON import/export, and `Ctrl+K` quick-copy
  - **Macros** sidebar &amp; **Quick Command Palette** (`Ctrl+K`)
  - **Remote Monitoring** bar (CPU, RAM, Network, Uptime, Disks) for SSH sessions
  - **Network Tools Suite:** **Ping Monitor**, **Multi-Ping** (concurrent host monitoring with CSV export), **Traceroute** (live hop-by-hop trace), **DNS Lookup**, and **Subnet / CIDR &amp; Cisco Wildcard Calculator** (with 1-click Cisco CLI snippets and subnet splitting)
  - GPU-accelerated terminal rendering (**WebGL** with automatic DOM fallback + **Unicode 11**), customizable terminal color themes (`.json`, `.ini`, `.xres` import / `.json` export), **Custom Keyword Highlighting** (editable rule sets, built-in Network/Cisco &amp; Linux/Logs presets, SecureCRT `.ini` import/export, per-session overrides, and live preview), search (`Ctrl+F`), Copy-on-Select, and automatic session logging
- **Portable &amp; Encrypted Storage:**
  - Single-file Windows portable build (`NovaX_Portable_<version>.exe`) with built-in GitHub Releases update checker
  - Stores settings, sessions, highlight rules, credentials, and `known_hosts` in a single `NovaX.ini` file alongside the executable
  - Mandatory Master Password (`scrypt N=131072` + `AES-256-GCM`) for Password Vault with unlock throttling, **Lock Now** &amp; idle **Auto-Lock**, strict Electron CSP, and SSH Host Key verification (`known_hosts`)

## Getting Started

### Prerequisites

- Node.js (v18+ recommended)
- Windows 10/11 64-bit (for ConPTY / portable Windows build)

### Development

```bash
npm install
npm start
```

### Windows Start Menu Shortcut (Launch Latest Source Directly)

Create a Start Menu shortcut that launches the latest local source directly via Electron (no console window, supports pinning to Taskbar, and reuses `%APPDATA%\NovaX\NovaX.ini`):

```bash
npm run shortcut:install
```

To remove the Start Menu shortcut:

```bash
npm run shortcut:remove
```

### Smoke Test

```bash
npm run test:smoke
```

### Build Portable Executable (Windows x64)

```bash
npm run build:portable
```

## License

This project is licensed under the [MIT License](LICENSE).
