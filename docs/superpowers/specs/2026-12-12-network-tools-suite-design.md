# NovaX Network Tools Suite — Design Specification

Date: 2026-12-12
Status: Draft (awaiting user approval)

## 1. Intent & Scope

Expand NovaX's existing `#net-tools-modal` (currently **Ping Monitor** and **DNS Lookup**) into a practical **Network Tools Suite** for network/systems engineers, adding:

1. **Traceroute** — real-time hop-by-hop route tracing (`tracert` on Windows) with configurable DNS resolution, max hops, timeout, Stop, and Copy.
2. **Subnet / CIDR & Cisco Wildcard Calculator** — instant offline IPv4 subnetting, Cisco Wildcard Mask, 1-click copy Cisco CLI snippets (OSPF, ACL, Static Route / Interface), and subnet splitting by target prefix.
3. **Cross-Tab UX Improvements** — pre-fill host from the active terminal tab, unified Open Tabs + Saved Sessions dropdowns, and quick host transfer across network tool tabs.

### Non-Goals / Out of Scope
- **TCP Port Tester** — explicitly excluded by user decision.
- No new native dependencies (must preserve single-file portable `NovaX.ini` build).
- No modification to live config `%APPDATA%\NovaX\NovaX.ini`.
- No "MobaXterm" branding anywhere in UI, tooltips, or labels.

## 2. Architecture Approach (Selected: Approach A)

### Approaches Considered
- **Approach A (Selected)**: Split pure-JS logic into testable modules (`src/subnet-calc.js`, `src/traceroute-parser.js`) following the existing `src/highlight-engine.js` UMD pattern, paired with IPC streaming in `src/main.js` / `src/preload.js`. Keeps `renderer.js` clean and enables direct Node unit testing of IPv4 math and `tracert` line parsing.
- **Approach B (Rejected)**: Put all logic inline inside `src/main.js` and `src/renderer/renderer.js`. Increases file bloat in `renderer.js` (already 8,300+ lines) and makes unit testing harder.

## 3. Detailed Design

### 3.1 Pure-JS Modules

#### `src/subnet-calc.js` (UMD -> `window.NovaXSubnetCalc` / `module.exports`)
- **Input parsing**:
  - Accepts `IPv4/CIDR` (e.g., `192.168.10.25/24`), or separate IPv4 + CIDR (`/0`–`/32`), or IPv4 + dotted Subnet Mask (e.g., `255.255.255.0` — validates contiguous mask bits).
  - Uses unsigned 32-bit math (`>>> 0`) so `/0` and `/32` never overflow signed 32-bit integers.
- **Outputs**:
  - Network Address, Broadcast Address, Subnet Mask, CIDR Prefix (`/n`), Cisco Wildcard Mask (`~mask >>> 0`), Total Addresses (`2^(32-n)`), Usable Hosts count, Usable Host Range:
    - `/32`: single host (Usable = 1, Range = `ip - ip`)
    - `/31` (RFC 3021 point-to-point): Usable = 2, Range = `net - bcast`
    - `/0`–`/30`: Usable = `total - 2`, Range = `(net + 1) - (bcast - 1)`
  - IP Class & Scope metadata (Private RFC1918, Loopback, Link-Local, CGNAT, Public).
- **Cisco Snippets (3 presets with 1-click Copy)**:
  1. **OSPF**: `network <network> <wildcard> area 0`
  2. **ACL (Standard / Extended)**: `access-list 10 permit <network> <wildcard>` and `permit ip <network> <wildcard> any`
  3. **Static Route / Interface**: `ip route <network> <mask> <next-hop>` and `ip address <ip> <mask>`
- **Subnet Splitting**:
  - Given current prefix `/n` (`n < 32`), allow selecting a target prefix `/m` (`n + 1 <= m <= 32`).
  - Computes total child subnets `2^(m - n)`.
  - Renders table of child subnets (Index, Network/CIDR, Usable Range, Broadcast, Usable Hosts), capped at **256 rows** with an indicator when truncated (e.g., "Showing first 256 of 1,024 subnets").

#### `src/traceroute-parser.js` (CommonJS for `src/main.js` and Node tests)
- Parses streaming lines from Windows `tracert` (and Unix `traceroute` fallback):
  - Hop lines like:
    - `  1    <1 ms    <1 ms     1 ms  192.168.1.1`
    - `  2     *        *        *     Request timed out.`
    - `  3    12 ms    14 ms    13 ms  dns.google [8.8.8.8]`
    - `  4    15 ms     *      16 ms  10.0.0.1`
  - Returns structured hop object: `{ hop, rtt1, rtt2, rtt3, avgMs, ip, hostname, timedOut, raw }`.
  - Handles partial stdout chunks via a line buffer.

### 3.2 Main Process & Preload IPC (`src/main.js`, `src/preload.js`)

- Reuse `isValidNetHost(target)` validation.
- Track active traceroute child process(es) by `runId` (Map in `main.js`). Starting a new run or closing the window/modal kills any previous active run cleanly.
- **IPC Channels**:
  - `netTools:tracerouteStart(opts)` -> `{ host, resolveHostnames = false, maxHops = 30, timeoutMs = 2000 }`
    - Clamps `maxHops` to `1..64`, `timeoutMs` to `500..10000`.
    - On Windows (`process.platform === 'win32'`): spawns `tracert` with `['-h', String(maxHops), '-w', String(timeoutMs), ...(resolveHostnames ? [] : ['-d']), target]` and `{ windowsHide: true }`.
    - On non-Windows: spawns `traceroute` with `['-m', String(maxHops), '-w', String(Math.ceil(timeoutMs / 1000)), ...(resolveHostnames ? [] : ['-n']), target]`.
    - Returns `{ ok: true, runId }` immediately and streams events via `event.sender.send('netTools:tracerouteEvent', payload)`:
      - `{ runId, type: 'hop', hop: { ... } }`
      - `{ runId, type: 'info', text }` (header/status lines)
      - `{ runId, type: 'done', code, stopped }`
      - `{ runId, type: 'error', error }`
  - `netTools:tracerouteStop(runId?)` -> kills active child process (on Windows uses `child.kill()`), returns `{ ok: true }`.
- **Preload (`window.mobaApi.netTools`)**:
  - Keep existing `ping` and `dns`.
  - Add `tracerouteStart(opts)`, `tracerouteStop(runId)`, and `onTracerouteEvent(cb)` returning an unsubscribe function (same pattern as `tunnels.onStatus`).

### 3.3 UI & UX (`src/renderer/index.html`, `src/renderer/renderer.js`, `src/renderer/styles.css`)

- **Modal `#net-tools-modal`**:
  - Widen `.net-tools-modal` to `780px` (`max-width: 96vw`) to comfortably display Traceroute tables and Subnet Calculator cards/tables.
  - Tabs: `Ping Monitor` (`ping`), `DNS Lookup` (`dns`), `Traceroute` (`traceroute`), `Subnet / CIDR` (`subnet`).
  - Modal title: `Network Tools`.
- **Host Selection & Cross-Tab UX**:
  - Populate session/target dropdowns with two `<optgroup>`s: **Open Tabs** (tabs with `tab.sessionConfig?.host`) and **Saved Sessions** (`state.sessions` with `host`), applied to both **Ping Monitor** and **Traceroute**.
  - When opening `#net-tools-modal`, if the active terminal tab has a `host`, pre-fill the target input of the opened tab (Ping / DNS / Traceroute) when that input is empty.
  - Provide quick "Send host to..." action buttons (e.g., `→ Ping`, `→ DNS`, `→ Traceroute`) so users can pivot a host across tabs in one click without retyping.
  - Closing `#net-tools-modal` automatically stops both Ping Monitor and any running Traceroute.
- **Traceroute Tab (`#net-pane-traceroute`)**:
  - Controls: Target selector (Open Tabs + Saved Sessions), Host/IP input, `Max Hops` (default 30), `Timeout (ms)` (default 2000), checkbox `Resolve hostnames` (unchecked by default = `-d`), `Start` / `Stop`, `Clear`, `Copy Result`.
  - Live table: `Hop #`, `IP / Host`, `RTT 1`, `RTT 2`, `RTT 3`, `Status` (badge: `OK` / `TIMEOUT *` / `PARTIAL`).
  - Status line showing running state / completion summary.
- **Subnet / CIDR Tab (`#net-pane-subnet`)**:
  - Input bar: IPv4 / CIDR input (e.g., `10.20.30.45/24`) + CIDR slider/select (`/0`–`/32`) + Subnet Mask input (kept in sync bidirectionally; instant live calculation on input).
  - Quick CIDR preset pills (`/30`, `/29`, `/28`, `/24`, `/22`, `/16`).
  - Summary grid: Network Address, Broadcast, Usable Range, Usable Hosts, Subnet Mask, **Cisco Wildcard Mask**, Total IPs, IP Scope.
  - Cisco Snippets panel: 3 copyable code blocks (`OSPF`, `ACL`, `Static Route / Interface`) with 1-click `Copy` button and visual "Copied!" feedback.
  - Subnet Splitter panel: Target Prefix dropdown (`/(n+1)` .. `/32`), summary count, and scrollable table (capped at 256 rows).
- **Entry Points**:
  - Toolbar **Tools** popover (`#tools-popover`): add `Traceroute` (`data-tool="traceroute"`) and `Subnet / CIDR Calculator` (`data-tool="subnet"`).
  - **Command Palette (`Ctrl+K`)**: add `Tools: Traceroute` and `Tools: Subnet / CIDR Calculator` actions with rich keywords (`traceroute tracert hop route`, `subnet cidr wildcard cisco acl ospf mask ip`).

## 4. Verification Plan

1. Unit tests via Node script (`node` assertions) for `src/subnet-calc.js` (covering `/0`, `/8`, `/24`, `/30`, `/31`, `/32`, mask validation, Cisco wildcard/snippets, subnet split capping) and `src/traceroute-parser.js` (Windows `tracert` normal, `<1 ms`, `*` timeout, hostname `[ip]`, partial timeout).
2. Syntax checks:
   - `node --check src/main.js`
   - `node --check src/preload.js`
   - `node --check src/renderer/renderer.js`
   - `node --check src/subnet-calc.js`
   - `node --check src/traceroute-parser.js`
3. Smoke test: `node scripts/smoke-check.js`
4. Brand check: verify no "MobaXterm" strings introduced in UI/HTML/CSS/renderer labels.
