# NovaX Network Tools Suite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expand NovaX's `#net-tools-modal` with a real-time streaming **Traceroute** tab, an offline **Subnet / CIDR & Cisco Wildcard Calculator** tab, cross-tab host UX (active-tab pre-fill, Open Tabs + Saved Sessions dropdowns, host pivot buttons), and direct access from the Toolbar **Tools** menu and **Command Palette (`Ctrl+K`)**.

**Architecture:** Extract pure IPv4/CIDR math (`src/subnet-calc.js`, UMD like `src/highlight-engine.js`) and `tracert` line parsing (`src/traceroute-parser.js`, CommonJS) so both can be unit-tested directly under Node. Stream `tracert` / `traceroute` hops from `src/main.js` to the renderer via `src/preload.js` IPC events (`netTools:tracerouteEvent`), with automatic child-process cleanup on stop, modal close, or window close.

**Tech Stack:** Electron, Node.js (`child_process.spawn`), Vanilla JS/HTML/CSS (no new native dependencies).

**Spec:** `docs/superpowers/specs/2026-12-12-network-tools-suite-design.md`

## Global Constraints
- Brand is **NovaX** — zero occurrences of `"MobaXterm"` in any new UI, labels, or tooltips.
- Do NOT add new native dependencies (preserve single-file portable `NovaX.ini` build).
- Do NOT modify or delete live user config `%APPDATA%\NovaX\NovaX.ini`.
- Shell is Windows PowerShell 5.1 (chain commands with `;`, never `&&`).
- Do NOT run `git commit` or `git push` until explicitly instructed by the user.
- Final verification MUST pass: `node scripts/test-net-tools.js`, `node --check src/main.js`, `node --check src/preload.js`, `node --check src/renderer/renderer.js`, `node --check src/subnet-calc.js`, `node --check src/traceroute-parser.js`, and `node scripts/smoke-check.js`.

## Review Focus
1. **IPv4 `/0` and `/32` bit-shift overflow**: `0xffffffff << 32` in JS evaluates to `0xffffffff` instead of `0`; `cidrToMaskInt(0)` MUST return `0` and `cidrToMaskInt(32)` MUST return `0xffffffff >>> 0`.
2. **Non-contiguous subnet masks**: Masks like `255.0.255.0` must be rejected cleanly with an error object, never silently converted to a bogus CIDR.
3. **Chunked `tracert` stdout splitting**: Partial lines across stdout chunks (`\r\n` or `\n`) must be buffered until newline so hop lines are never dropped or corrupted.
4. **Orphaned `tracert` process**: Starting a second traceroute, closing the modal, or closing the app while a trace is running must kill the previous child process and ignore late events from old `runId`s.
5. **Large subnet split freeze**: Splitting `/8` into `/24` (65,536 subnets) must cap output rows at `256` and return `totalSubnets` + `truncated: true` so the UI never freezes.

---

### Task 1: Subnet / CIDR & Cisco Wildcard Calculator Module

**Files:**
- Create: `src/subnet-calc.js`
- Create: `scripts/test-net-tools.js`

**Interfaces:**
- Consumes: none (pure JS, zero dependencies)
- Produces (UMD export `window.NovaXSubnetCalc` / `module.exports`):
  - `parseIp(ipStr: string) -> number | null` (unsigned 32-bit int)
  - `intToIp(num: number) -> string`
  - `cidrToMaskInt(prefix: number) -> number` (unsigned 32-bit int, `0..32`)
  - `maskToCidr(maskStr: string) -> number | null` (validates contiguous mask bits)
  - `calculateSubnet(ipInput: string, prefixOrMask?: number | string) -> { ok: true, ip, prefix, mask, wildcard, network, networkInt, broadcast, broadcastInt, totalAddresses, usableHosts, firstUsable, lastUsable, usableRange, scope, snippets: { ospf, aclStd, aclExt, staticRoute, iface } } | { ok: false, error: string }`
  - `splitSubnets(networkInt: number, prefix: number, targetPrefix: number, maxRows?: number) -> { ok: true, totalSubnets, truncated, rows: Array<{ index, network, cidr, usableRange, broadcast, usableHosts }> } | { ok: false, error: string }`

- [ ] **Step 1: Write failing unit tests for `src/subnet-calc.js` in `scripts/test-net-tools.js`**
  Assert:
  - `calculateSubnet('192.168.10.25/24')`: `network === '192.168.10.0'`, `broadcast === '192.168.10.255'`, `mask === '255.255.255.0'`, `wildcard === '0.0.0.255'`, `usableHosts === 254`, `firstUsable === '192.168.10.1'`, `lastUsable === '192.168.10.254'`, `scope === 'Private (RFC 1918)'`, `snippets.ospf === 'network 192.168.10.0 0.0.0.255 area 0'`, `snippets.aclStd === 'access-list 10 permit 192.168.10.0 0.0.0.255'`, `snippets.staticRoute === 'ip route 192.168.10.0 255.255.255.0 <next-hop>'`.
  - `calculateSubnet('10.0.0.5', '255.255.255.252')`: `prefix === 30`, `usableHosts === 2`, `wildcard === '0.0.0.3'`.
  - `/31` (`10.0.0.0/31`): `usableHosts === 2`, `firstUsable === '10.0.0.0'`, `lastUsable === '10.0.0.1'`.
  - `/32` (`10.0.0.7/32`): `usableHosts === 1`, `network === '10.0.0.7'`, `broadcast === '10.0.0.7'`, `wildcard === '0.0.0.0'`.
  - `/0` (`0.0.0.0/0`): `mask === '0.0.0.0'`, `wildcard === '255.255.255.255'`, `totalAddresses === 4294967296`, `usableHosts === 4294967294`.
  - Non-contiguous mask `maskToCidr('255.0.255.0') === null` and `calculateSubnet('10.0.0.1', '255.0.255.0').ok === false`.
  - Invalid IP `calculateSubnet('999.1.2.3/24').ok === false`.
  - `splitSubnets` on `192.168.10.0/24` -> `/26`: `totalSubnets === 4`, `truncated === false`, `rows.length === 4`, `rows[1].cidr === '192.168.10.64/26'`.
  - `splitSubnets` on `10.0.0.0/8` -> `/24` with `maxRows = 256`: `totalSubnets === 65536`, `truncated === true`, `rows.length === 256`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `node scripts/test-net-tools.js`
  Expected: FAIL (`Cannot find module '../src/subnet-calc.js'`)

- [ ] **Step 3: Implement `src/subnet-calc.js`**
  Use UMD wrapper exposing `NovaXSubnetCalc` (matching `src/highlight-engine.js`). Use unsigned 32-bit arithmetic (`>>> 0`) and explicit `prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0`.

- [ ] **Step 4: Run test & syntax check to verify pass**
  Run: `node --check src/subnet-calc.js; node scripts/test-net-tools.js`
  Expected: Exit 0, all subnet assertions pass.

---

### Task 2: Traceroute Output Parser Module

**Files:**
- Create: `src/traceroute-parser.js`
- Modify: `scripts/test-net-tools.js`

**Interfaces:**
- Consumes: none
- Produces (`module.exports`):
  - `parseTracerouteLine(line: string) -> { hop: number, rtt1: string, rtt2: string, rtt3: string, avgMs: number | null, ip: string, hostname: string, timedOut: boolean, partial: boolean, raw: string } | null`
  - `createLineSplitter(onLine: (line: string) => void) -> { push(chunk: string | Buffer): void, flush(): void }`

- [ ] **Step 1: Add failing traceroute parser tests to `scripts/test-net-tools.js`**
  Assert:
  - Windows normal: `'  1    <1 ms    <1 ms     1 ms  192.168.1.1'` -> `hop: 1, rtt1: '<1 ms', rtt2: '<1 ms', rtt3: '1 ms', ip: '192.168.1.1', hostname: '', timedOut: false, partial: false`.
  - Windows hostname + IP: `'  3    12 ms    14 ms    13 ms  dns.google [8.8.8.8]'` -> `hop: 3, ip: '8.8.8.8', hostname: 'dns.google', avgMs: 13`.
  - Windows full timeout: `'  2     *        *        *     Request timed out.'` -> `hop: 2, rtt1: '*', rtt2: '*', rtt3: '*', timedOut: true, ip: '*'`.
  - Windows partial timeout: `'  4    15 ms     *      17 ms  10.0.0.1'` -> `hop: 4, ip: '10.0.0.1', timedOut: false, partial: true, avgMs: 16`.
  - Header/non-hop line: `'Tracing route to 8.8.8.8 over a maximum of 30 hops'` -> `null`.
  - `createLineSplitter`: feeding `'  1   1 ms   1 ms'` then `'   1 ms  1.1.1.1\r\n  2   *   *   *\r\n'` emits 2 complete lines; `flush()` emits any trailing non-empty line.

- [ ] **Step 2: Run test to verify it fails**
  Run: `node scripts/test-net-tools.js`
  Expected: FAIL (`Cannot find module '../src/traceroute-parser.js'`)

- [ ] **Step 3: Implement `src/traceroute-parser.js`**
  Parse Windows `tracert` hop lines (`^\s*(\d+)\s+...`) with 3 probe tokens (`<1 ms`, `N ms`, or `*`) plus trailing host/IP/timeout text, plus a fallback for Unix `traceroute` lines.

- [ ] **Step 4: Run test & syntax check to verify pass**
  Run: `node --check src/traceroute-parser.js; node scripts/test-net-tools.js`
  Expected: Exit 0, all subnet + traceroute parser assertions pass.

---

### Task 3: Main Process & Preload Traceroute Streaming IPC

**Files:**
- Modify: `src/main.js:4098-4163` (and app/window cleanup hook)
- Modify: `src/preload.js:158-161`

**Interfaces:**
- Consumes: `src/traceroute-parser.js` (`parseTracerouteLine`, `createLineSplitter`), existing `isValidNetHost` in `src/main.js`
- Produces (`window.mobaApi.netTools`):
  - `ping(host, timeoutMs)` (existing)
  - `dns(host)` (existing)
  - `tracerouteStart({ host, resolveHostnames, maxHops, timeoutMs }) -> Promise<{ ok: true, runId: string } | { ok: false, error: string }>`
  - `tracerouteStop(runId?) -> Promise<{ ok: true }>`
  - `onTracerouteEvent(cb: (payload) => void) -> () => void`

- [ ] **Step 1: Add traceroute IPC handlers and process tracking to `src/main.js`**
  - Require `./traceroute-parser` near top or inside network tools block.
  - Maintain `const activeTraceroutes = new Map();` (`runId -> { child, stopped }`) and helper `stopAllTraceroutes(senderId?)`.
  - In `netTools:tracerouteStart`: validate `host` with `isValidNetHost`, clamp `maxHops` (`1..64`, default `30`), `timeoutMs` (`500..10000`, default `2000`), stop any existing traceroute for that sender, spawn `tracert` (Windows: `['-h', String(maxHops), '-w', String(timeoutMs), ...(resolveHostnames ? [] : ['-d']), target]`, `{ windowsHide: true }`) or `traceroute` (Unix), stream parsed `hop` and `info` events via `event.sender.send('netTools:tracerouteEvent', ...)` (guarding `!event.sender.isDestroyed()`), and send `done` or `error` on close/error.
  - In `netTools:tracerouteStop`: kill matching `runId` (or all active runs if omitted), mark `stopped = true`.
  - Call `stopAllTraceroutes()` on `before-quit` / window `closed` so no orphan `tracert.exe` processes remain.

- [ ] **Step 2: Expose traceroute methods in `src/preload.js`**
  Add `tracerouteStart`, `tracerouteStop`, and `onTracerouteEvent` (returning cleanup function) inside `netTools: { ... }`.

- [ ] **Step 3: Verify syntax**
  Run: `node --check src/main.js; node --check src/preload.js`
  Expected: Exit 0 with no errors.

---

### Task 4: Network Tools Suite UI, Cross-Tab UX & Entry Points

**Files:**
- Modify: `src/renderer/index.html:99-118`, `src/renderer/index.html:1916-1982`, `src/renderer/index.html:2199-2205`
- Modify: `src/renderer/renderer.js:6688-6690`, `src/renderer/renderer.js:6889-7092`
- Modify: `src/renderer/styles.css:5700-5708`

**Interfaces:**
- Consumes: `window.NovaXSubnetCalc`, `window.mobaApi.netTools.{ping, dns, tracerouteStart, tracerouteStop, onTracerouteEvent}`, `state.sessions`, `state.tabs`, `state.activeTabId`
- Produces:
  - `#net-tools-modal` tabs: `ping`, `dns`, `traceroute`, `subnet`
  - Toolbar `#tools-popover` buttons with `data-tool="traceroute"` and `data-tool="subnet"`
  - Command Palette actions: `Tools: Traceroute` and `Tools: Subnet / CIDR Calculator`

- [ ] **Step 1: Update `src/renderer/index.html`**
  - Add `<script src="../subnet-calc.js"></script>` right after `../highlight-engine.js`.
  - Add `Traceroute` and `Subnet / CIDR Calculator` buttons in `#tools-popover`.
  - Update `#net-tools-modal`:
    - Title: `Network Tools`
    - Tab bar: `Ping Monitor`, `DNS Lookup`, `Traceroute`, `Subnet / CIDR`
    - Add quick host pivot buttons (`→ DNS`, `→ Traceroute` on Ping; `→ Ping`, `→ Traceroute` on DNS; `→ Ping`, `→ DNS` on Traceroute).
    - Add `#net-pane-traceroute` with target `<select id="net-trace-session">`, `<input id="net-trace-host">`, Max Hops (`30`), Timeout (`2000`), checkbox `Resolve hostnames` (default unchecked), Start/Stop, Clear, Copy Result, status bar, and hop table (`Hop #`, `IP / Host`, `RTT 1`, `RTT 2`, `RTT 3`, `Status`).
    - Add `#net-pane-subnet` with IPv4/CIDR input (`192.168.1.10/24`), CIDR select (`/0`–`/32`), Subnet Mask input, quick CIDR pills (`/30`, `/29`, `/28`, `/24`, `/22`, `/16`), results grid (Network, Broadcast, Usable Range, Usable Hosts, Subnet Mask, Cisco Wildcard Mask, Total IPs, Scope), 3 Cisco Snippet cards with 1-click Copy (OSPF, ACL Std/Ext, Static Route / Interface), and Subnet Splitter section (Target Prefix select + count summary + 256-row capped table).

- [ ] **Step 2: Add dark-theme styling in `src/renderer/styles.css`**
  - Widen `.net-tools-modal` to `780px; max-width: 96vw;`.
  - Style traceroute table (`.net-trace-table`), status badges (`.net-badge-ok`, `.net-badge-partial`, `.net-badge-timeout`), host pivot bar (`.net-pivot-bar`), subnet grid (`.net-sub-grid`, `.net-sub-card`), Cisco snippet blocks (`.net-cisco-list`, `.net-cisco-row`), CIDR pills (`.net-cidr-pills`), and splitter table (`.net-split-wrap`).

- [ ] **Step 3: Wire logic in `src/renderer/renderer.js`**
  - Add Command Palette actions for `Tools: Traceroute` and `Tools: Subnet / CIDR Calculator`.
  - Populate both `#net-ping-session` and `#net-trace-session` with `<optgroup label="Open Tabs">` (from `state.tabs` having `sessionConfig?.host`) and `<optgroup label="Saved Sessions">` (from `state.sessions` having `host`).
  - In `openNetToolsModal(tab)`: pre-fill empty target host input from the active terminal tab's host (`state.tabs.find(t => t.id === state.activeTabId)?.sessionConfig?.host`), focus the appropriate input for the opened tab, and initialize Subnet Calculator preview on first open.
  - Implement host pivot helper `pivotNetToolsHost(fromTab, toTab)` to copy current host and switch tab.
  - Implement Traceroute controller (`startNetTraceroute`, `stopNetTraceroute`, `handleTracerouteEvent`, `copyNetTracerouteResult`), subscribing once to `window.mobaApi.netTools.onTracerouteEvent`, ignoring stale `runId`s, and calling `stopNetTraceroute()` inside `closeNetToolsModal()`.
  - Implement Subnet Calculator controller (`updateNetSubnetCalc`, bidirectional sync between IP/CIDR, CIDR select, and Subnet Mask input, 1-click copy with "Copied!" feedback, and live Subnet Splitter table).

- [ ] **Step 4: Run full verification suite**
  Run:
  ```powershell
  node scripts/test-net-tools.js
  node --check src/main.js; node --check src/preload.js; node --check src/renderer/renderer.js; node --check src/subnet-calc.js; node --check src/traceroute-parser.js
  node scripts/smoke-check.js
  ```
  Also verify zero `"MobaXterm"` strings in new UI additions.
  Expected: All unit tests pass, all `node --check` exit 0, `smoke-check.js` exits 0 with `leakedPlaintext: false`.
