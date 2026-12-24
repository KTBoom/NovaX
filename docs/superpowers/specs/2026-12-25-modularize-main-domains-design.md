# Design: Modularize 6 Self-Contained Domains out of `src/main.js`

**Date:** 2026-12-25  
**Size:** Medium structural refactor  
**Status:** Approved

## Intent & Why
Reduce `src/main.js` from ~4,531 lines to ~2,500 lines by extracting 6 loosely coupled domains into `src/main/*.js` using CommonJS modules and explicit dependency injection (`ctx`), improving readability, maintainability, and testability without changing behavior, IPC contracts, or portable `.exe` packaging.

## Approaches Considered
- **Approach A (Chosen): Extract 6 self-contained domains (`importers`, `monitor`, `net-tools`, `sftp`, `ssh-keys`, `tunnels`) into `src/main/*.js`** — Cuts `src/main.js` nearly in half with low regression risk while keeping core Store/Vault/Terminals/Window intact.
- **Approach B (Rejected): Full 12-module rewrite of `src/main.js` in one shot** — High risk due to tightly coupled Store/Vault/Sessions/Terminals state.
- **Approach C (Rejected): Extract only pure parsers** — Leaves `src/main.js` at ~3,800+ lines with IPC handlers still monolithic.

## Modules Created
- `src/main/importers.js` — Pure parsers for terminal color themes (`.json`, `.ini`, `.xres`) and SecureCRT `.xml` / NovaX `.json` sessions.
- `src/main/monitor.js` — Remote SSH & local Windows system monitoring (`monitor:poll`).
- `src/main/net-tools.js` — Ping, DNS lookup, and streaming Traceroute (`netTools:*`, `stopAllTraceroutes`).
- `src/main/sftp.js` — SFTP & local file browser, recursive delete, upload/download progress, editor read/write/external sync (`sftp:*`).
- `src/main/ssh-keys.js` — `~/.ssh` key listing, generation, deletion, and one-click deploy via `resolveSshTransport` (`sshKeys:*`).
- `src/main/tunnels.js` — SSH tunneling (`-L`, `-R`, `-D` SOCKS5), auto-reconnect, auto-start, shutdown cleanup (`tunnels:*`).

## Non-Goals
- Zero IPC channel or payload changes (`src/preload.js` and `src/renderer/renderer.js` untouched).
- Zero new runtime/build dependencies.
- `src/renderer/renderer.js` modularization deferred to a separate future step if desired.
