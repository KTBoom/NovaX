# NovaX

**NovaX** is a portable, multi-tabbed Terminal, SSH, Telnet, and SFTP client built with Electron, xterm.js, `node-pty`, and `ssh2`.

## Features

- **Connectivity:** Full SSH client (password, private key + passphrase, multi-hop Jump Hosts, HTTP/SOCKS5 proxy, zlib compression, keepalive, startup commands), Telnet, and Local Shell (PowerShell, Command Prompt, WSL) via `node-pty`.
- **Graphical SFTP Browser:** Built-in remote file browser with upload/download, drag-and-drop upload, folder creation, rename/delete, **Follow terminal folder**, and file date preservation.
- **Built-in Text Editor:** Edit remote or local files directly with **NovaX Text Editor** or launch an external editor with automatic sync.
- **Workspace & Productivity:**
  - 4-mode split terminal view (Single, 2-Vertical, 2-Horizontal, 2x2 Quad Grid)
  - **MultiExec** mode to broadcast commands to all open terminals
  - Session Manager with nested folders, Quick Connect, Session Presets, custom icons, and `.json` import/export
  - **SSH Tunneling** manager (Local `-L`, Remote `-R`, Dynamic SOCKS5 `-D`)
  - **Macros** sidebar & **Quick Command Palette** (`Ctrl+K`)
  - **Remote Monitoring** bar (CPU, RAM, Network, Uptime, Disks) for SSH sessions
  - **Network Tools Suite:** **Ping Monitor**, **Multi-Ping** (concurrent host monitoring with CSV export), **Traceroute** (live hop-by-hop trace), **DNS Lookup**, and **Subnet / CIDR & Cisco Wildcard Calculator** (with 1-click Cisco CLI snippets and subnet splitting)
  - Customizable terminal color themes (`.json`, `.ini`, `.xres` import / `.json` export), **Custom Keyword Highlighting** (editable rule sets, built-in Network/Cisco & Linux/Logs presets, SecureCRT `.ini` import/export, per-session overrides, and live preview), search (`Ctrl+F`), Copy-on-Select, and automatic session logging
- **Portable & Encrypted Storage:**
  - Single-file Windows portable build (`NovaX_Portable_<version>.exe`)
  - Stores settings, sessions, credentials, and `known_hosts` in a single `NovaX.ini` file alongside the executable
  - Automatic AES-256-GCM credential encryption with optional Master Password (`scrypt` + `AES-256-GCM`) and SSH Host Key verification (`known_hosts`)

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
