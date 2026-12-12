# Custom Keyword Highlighting — Design Document

**Date:** 2026-12-12  
**Project:** NovaX  
**Status:** Draft (Pending User Approval)

---

## 1. Intent & Why

Network engineers and sysadmins using NovaX inspect dense terminal outputs (`show ip int brief`, `show running-config`, syslog, `tail -f`) across Cisco/network devices and Linux servers simultaneously. NovaX currently has a hardcoded `syntaxHighlight` dropdown (`standard`, `shell`, `cisco`, `perl`, `sql`, `none`) that skips any output chunk containing even a single ANSI escape byte (`!out.includes('\x1b')`), making it ineffective on modern colored prompts and non-customizable.

This feature replaces the legacy hardcoded highlighter with a unified, portable **Custom Keyword Highlighting** system that supports multiple named Rule Sets, full SecureCRT `.ini` (`Keyword List V2`) import/export compatibility, per-session overrides, a Live Preview editor, and an ANSI-safe, high-throughput terminal engine.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
1. **Unified Rule-Set System:** Replace legacy `syntaxHighlight` with named Rule Sets, auto-migrating existing user `syntaxHighlight` settings on load.
2. **Full Rule CRUD & Ordering:** Add, edit, delete, enable/disable, and reorder rules (priority: top-to-bottom first-match-wins). Each rule supports plain text or Regex, Case-insensitive toggle, Foreground hex color, optional Background hex color, Bold toggle, and Section/Comment dividers.
3. **Built-in Practical Presets:** Ship ready-to-use editable presets including **Network / Cisco** (`up`/`established`/`permit` green, `down`/`err-disabled`/`administratively down`/`denied` red, IPv4/MAC cyan, interfaces/prompts) and **Linux / Logs** (`ERROR`/`FAIL`/`CRITICAL` red, `WARN` yellow, `OK`/`SUCCESS` green, timestamps/IPs), with a "Restore Built-in Presets" action.
4. **SecureCRT `.ini` & NovaX `.json` Import/Export:**
   - Import SecureCRT `Keyword List V2` `.ini` files (`D:"Match Case"`, `Z:"Keyword List V2"`, `"pattern",00BBGGRR,flags`), converting Windows `COLORREF` BGR (`00BBGGRR`) ↔ RGB (`#RRGGBB`), mapping regex flag (`0x01`), and importing `[*]` headers as disabled Section/Comment rows.
   - Export any Rule Set to SecureCRT `.ini` or NovaX `.json`.
5. **Global + Per-Session Override:** Configure a global active Rule Set + master On/Off switch, and allow individual sessions in Session Settings to override with `Default (Global)`, `None`, or a specific Rule Set.
6. **ANSI-Safe & Fast Engine:** Never corrupt ANSI escape sequences, auto-pause in Alternate Screen Buffer (`vim`, `htop`, `nano`, `less`), and highlight only uncolored/default-color text runs (preserving server-supplied colors like prompts and `ls --color`).
7. **Quick Access & Live Preview:**
   - Tabbar quick pill (`HL: <Set>` / `HL: Off`) with dropdown popover (On/Off, quick Rule Set switcher, Manage Rules).
   - Accessible via **Configuration → Terminal** and **Command Palette (`Ctrl+K`)**.
   - Live Preview inside the Manager modal using the exact same highlighting engine with Cisco / Linux / Custom samples.
8. **Portable `NovaX.ini` Persistence:** Store rules in `[HighlightRules]`, global preferences in `[Settings]`, and per-session override in `[Sessions]` without disturbing existing user data.

### Non-Goals
- Retroactively re-coloring text already written to xterm.js scrollback when toggling rules (changes apply to new incoming output).
- Per-pane regex highlighting of binary file transfers or fullscreen TUI apps.

### Anti-Goals
- **No "MobaXterm" branding** anywhere in UI labels, tooltips, or placeholders (brand is **NovaX**).
- **Never touch** the live user config file `%APPDATA%\NovaX\NovaX.ini`.
- **Never corrupt** terminal escape sequences or freeze the UI during fast `tail -f` / `show running-config` bursts.

---

## 3. Approaches Considered

| Approach | Summary | Trade-offs | Decision |
|---|---|---|---|
| **1. ANSI-Aware Segment Engine in Renderer + Pre-compiled Cache** | Parse incoming `term.onData` chunks into ANSI vs. plain-text segments, track per-tab Alternate Screen & SGR color state, run pre-compiled regex rules with non-overlapping first-match-wins spans, emit TrueColor ANSI with surgical resets (`39`/`49`/`22`). | Fast, exact 24-bit hex colors matching SecureCRT, shares engine with Live Preview, doesn't pollute session log files. Changes apply to new output only. | **Selected** |
| **2. xterm.js Buffer Decoration / Overlay** | Scan visible viewport buffer rows and register xterm decorations over matches. | Can re-color existing scrollback, but degrades severely with dense Cisco output (hundreds of matches/screen) and cannot cleanly restyle foreground/bold text. | Rejected |
| **3. Main-Process Stream Transform** | Transform text in `src/main.js` before IPC. | Requires splitting stream before session logging and duplicating the engine in renderer for Live Preview. | Rejected |

---

## 4. Architecture & Data Model

### 4.1 `NovaX.ini` Storage Schema

1. **`[Settings]`** (in `getDefaultSettings()` in `src/main.js`):
   - `highlightEnabled`: `boolean` (default `true`)
   - `activeHighlightSetId`: `string` (default `'builtin-linux-logs'` or migrated from legacy `syntaxHighlight`: `'cisco'` → `'builtin-network-cisco'`, `'none'` → `highlightEnabled: false`, others → `'builtin-linux-logs'`)
   - Legacy `syntaxHighlight` key is read for one-time migration if `activeHighlightSetId` is absent, without breaking older configs.
2. **`[HighlightRules]`** (new portable store key `highlightRules` in `createEmptyPortableStore()`, serialized via `writePayloadEntry('HighlightRules', store.highlightRules)` / `readPayloadSection('HighlightRules')`):
   ```json
   [
     {
       "id": "builtin-network-cisco",
       "name": "Network / Cisco",
       "builtin": true,
       "rules": [
         {
           "id": "r-1",
           "enabled": true,
           "isSection": false,
           "label": "Up / Established",
           "pattern": "\\b(up|established|connected|permit|\\[OK\\])\\b",
           "isRegex": true,
           "caseInsensitive": true,
           "fg": "#32cd32",
           "bg": "",
           "bold": true
         }
       ]
     }
   ]
   ```
3. **`[Sessions]`**:
   - Optional field `highlightSetId`: `""` (inherit Global), `"none"` (disable for this session), or `<ruleSetId>`.

### 4.2 SecureCRT `.ini` Import & Export Specification

- **Import Parser (`parseSecureCrtKeywordIni(content, fallbackName)`):**
  - Reads `D:"Match Case"=00000001` (`1` → `caseInsensitive: false`, `0` → `caseInsensitive: true`).
  - Reads entries under `Z:"Keyword List V2"=<hexCount>`, matching lines of form ` "<pattern>",<8-hex-BGR>,<8-hex-flags>` (handling escaped quotes if present).
  - **Color conversion:** `00BBGGRR` → `#RRGGBB` (`R = hex.slice(6,8)`, `G = hex.slice(4,6)`, `B = hex.slice(2,4)`).
  - **Flags:** `(parseInt(flagsHex, 16) & 1) !== 0` → `isRegex: true`, else `false`.
  - **Section/Comment detection:** Patterns starting with `[*]` (e.g. `[*]Interfaces`) are imported with `isSection: true`, `enabled: false`, `label: pattern.replace(/^\[\*\]/, '').replace(/_/g, ' ')`, preserving structure and color in the editor without running as active regexes.
  - Patterns like `.*|setasregextosetdefaultcolor` with `flags === 0` are imported with `isRegex: false` (harmless literal) and `enabled: false` if matching known SecureCRT default-color tricks.
- **Export Serializer (`serializeSecureCrtKeywordIni(ruleSet)`):**
  - Emits `S:"Keyword List"=`, `D:"Match Case"=...`, `Z:"Keyword List V2"=<hexCount>`, and each rule as ` "<pattern>",00BBGGRR,<flags>`. Section rows export as `"[*]<label>"` so round-tripping stays readable in SecureCRT.
- **NovaX `.json` Import/Export:** Full-fidelity export/import preserving `bg`, `bold`, per-rule `caseInsensitive`, `enabled`, and `label`.

### 4.3 ANSI-Aware Highlighting Engine

Implemented as a clean, self-contained module/section in `src/renderer/renderer.js` (also testable directly in Node):

1. **Per-Tab Stream State (`tab.hlState`):**
   - `inAltScreen`: `boolean` — set `true` on `\x1b[?1049h`, `\x1b[?1047h`, `\x1b[?47h`; set `false` on `\x1b[?1049l`, `\x1b[?1047l`, `\x1b[?47l`.
   - `hasActiveColor`: `boolean` — updated when scanning CSI SGR sequences (`\x1b[<params>m`):
     - Empty or contains `0` → `false`.
     - Contains `39` (default fg) without a new fg code → clears fg; `49` clears bg. Track `activeFg` and `activeBg` booleans (`hasActiveColor = activeFg || activeBg`).
     - Codes `30-37`, `90-97`, `38` → `activeFg = true`; `40-47`, `100-107`, `48` → `activeBg = true`.
   - `escCarry`: `string` — if a chunk ends mid-ANSI-escape (e.g. trailing `\x1b[38;2;`), carry up to 64 bytes to the next chunk so split escape sequences are never misclassified as plain text.
2. **Tokenizing Chunks:**
   - Regex splits input into ANSI sequences (CSI `\x1b\[[0-?]*[ -/]*[@-~]`, OSC `\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)`, DCS/APC/PM, and 2-char `\x1b[@-Z\\-_]`) vs. plain text segments.
   - ANSI tokens pass through untouched (updating `tab.hlState`).
   - Plain text segments are skipped if `inAltScreen || hasActiveColor || segment.length === 0 || segment.length > 65536`.
3. **Line-Aware Priority Matching:**
   - Plain text segment is split by `(\r?\n)` so line anchors (`^`, `$`) in SecureCRT rules work per line.
   - Pre-compiled rules (cached by `ruleSetId` + revision counter) run in priority order (index `0..N-1`).
   - Non-overlapping span collector: collect matches `[start, end, rule]` where `[start, end)` does not intersect any already-claimed span (first-match-wins). Guard against zero-length matches (`if (m[0].length === 0) re.lastIndex++`) and cap matches per line (e.g. 500) to prevent pathological hangs.
4. **Surgical ANSI Emission:**
   - Sort claimed spans by `start` and emit:
     - Prefix: `\x1b[` + parts (`1` if bold, `38;2;R;G;B` if fg, `48;2;R;G;B` if bg) + `m`
     - Matched text
     - Suffix: `\x1b[` + reset parts (`22` if bold, `39` if fg, `49` if bg) + `m`
   - Never emits `\x1b[0m` so unrelated terminal attributes (underline, italic, etc.) remain intact.

### 4.4 UI & Integration Points

1. **Tabbar Quick Pill (`#btn-highlight-quick` in `index.html`):**
   - Placed next to `#btn-cmd-palette` (`Ctrl+K`).
   - Displays compact status: e.g. `HL: Cisco` (accented when active) or `HL: Off` (muted).
   - Clicking opens a lightweight popover menu right below the pill:
     - Master toggle switch (`Keyword Highlighting: On / Off`)
     - Quick list of Rule Sets (shows active global set, and if active tab has a session override, indicates it and lets you switch the active tab's live set too)
     - `Manage Highlight Rules...` button (opens `#highlight-modal`).
2. **Configuration → Terminal (`#settings-panel-terminal`):**
   - Replaces legacy `Syntax highlighting` `<select>` with:
     - `Keyword highlighting` toggle switch (`#set-highlight-enabled`)
     - `Default rule set` dropdown (`#set-highlight-set`)
     - `Manage rules...` button (`#btn-open-highlight-manager`)
3. **Session Settings Modal:**
   - Adds `Keyword highlighting` dropdown (`Default (Global)`, `None`, plus all saved Rule Sets) stored on `session.highlightSetId`.
4. **Command Palette (`Ctrl+K`):**
   - `Toggle Keyword Highlighting (On/Off)`
   - `Manage Keyword Highlighting Rules...`
   - `Highlight Preset: <Rule Set Name>` for each saved Rule Set.
5. **Keyword Highlighting Manager Modal (`#highlight-modal`):**
   - **Left Sidebar (Rule Sets):** List of all Rule Sets with active indicator, `+ New Set`, `Duplicate`, `Rename`, `Delete` (cannot delete last remaining set; built-in sets can be edited or restored via `Restore Defaults`), `Import (.ini / .json)`, `Export (.ini / .json)`.
   - **Main Panel (Rules Table):**
     - Toolbar: Set name, rule count, `+ Add Rule`, `+ Add Section`, filter input.
     - Rows: Enable checkbox, Up/Down priority buttons, Pattern input (with inline red border + tooltip on invalid regex), `.*` (Regex) toggle, `Aa` (Case-sensitive/insensitive) toggle, FG color swatch/picker, BG color swatch/picker + clear `×`, `B` (Bold) toggle, Delete button. Section rows render as clean divider headers with editable title.
   - **Bottom Panel (Live Preview):**
     - Sample selector (`Cisco: show ip int brief`, `Cisco: syslog & config`, `Linux: syslog`, `Custom`) + terminal-styled preview box rendered in real time via an HTML converter over the exact same span-matching engine (so what you see in preview matches xterm.js 1:1).
   - **Footer:** `Save & Apply` / `Cancel` (persists to `NovaX.ini` via IPC and updates compiled cache immediately).

### 4.5 IPC Surface (`src/preload.js` & `src/main.js`)

Add `window.mobaApi.highlights`:
- `list()` → `ipcMain.handle('highlights:list')`
- `save(ruleSets)` → `ipcMain.handle('highlights:save')`
- `importFile()` → `ipcMain.handle('highlights:importFile')` (native open dialog for `*.ini;*.json`, returns `{ ok, fileName, ext, content }`)
- `exportFile({ defaultName, format, content })` → `ipcMain.handle('highlights:exportFile')` (native save dialog for `.ini` or `.json`)

---

## 5. Verification Plan

Before claiming completion:
1. `node --check src/main.js`
2. `node --check src/preload.js`
3. `node --check src/renderer/renderer.js`
4. `node scripts/smoke-check.js`
5. Automated engine & SecureCRT `.ini` parser verification script (run against real `Cisco Words - DkBg.ini` and `Cisco Words.ini` in read-only mode, testing BGR→RGB accuracy, ANSI preservation, Alternate Screen pause, SGR color preservation, priority ordering, and high-throughput chunk benchmark).
6. Audit all modified UI files to verify zero occurrences of `"MobaXterm"` in UI/tooltips.
