# Custom Keyword Highlighting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a unified, portable Custom Keyword Highlighting system for NovaX with named Rule Sets, SecureCRT `.ini` & NovaX `.json` import/export, Global + Per-Session overrides, an ANSI-safe TrueColor highlighting engine, a Manager modal with Live Preview, Tabbar quick popover, Settings → Terminal integration, and `Ctrl+K` Command Palette actions.

**Architecture:** Extract the pure highlighting engine, built-in presets (`Network / Cisco`, `Linux / Logs`), and SecureCRT `.ini` / `.json` codec into a UMD module `src/highlight-engine.js` shared by Node tests, `src/main.js`, and `src/renderer/renderer.js`. Persist rule sets in a dedicated `[HighlightRules]` section of `NovaX.ini`, global toggle/active set in `[Settings]` (migrating legacy `syntaxHighlight`), and per-session overrides (`highlightSetId`) in `[Sessions]`.

**Tech Stack:** Electron 35, xterm.js 5.5, Node.js (CommonJS), Vanilla JS/HTML/CSS, Portable `NovaX.ini`.

**Spec:** `docs/superpowers/specs/2026-12-12-custom-keyword-highlighting-design.md`

## Global Constraints

- Brand is **NovaX** — zero occurrences of `"MobaXterm"` in any UI label, tooltip, modal, or placeholder.
- Never modify or delete `%APPDATA%\NovaX\NovaX.ini`.
- Shell is Windows PowerShell 5.1 — chain commands with `;`, never `&&` or `||`.
- Do NOT run `git commit` or `git push` until explicitly instructed by the user.
- Before completion, all of the following MUST pass:
  - `node --check src/highlight-engine.js`
  - `node --check src/main.js`
  - `node --check src/preload.js`
  - `node --check src/renderer/renderer.js`
  - `node scripts/test-highlight-engine.js`
  - `node scripts/smoke-check.js`

## Review Focus

1. **Split ANSI escape sequences across chunk boundaries** (e.g., chunk 1 ends with `\x1b[38;2;255`, chunk 2 starts with `;0;0mERROR`) must be buffered in `hlState.escCarry` so escape bytes are never highlighted or corrupted.
2. **Zero-length or invalid user regexes** (e.g., `(?=up)`, `a*`, `[unclosed`) must never freeze the renderer or throw unhandled exceptions; invalid patterns surface an inline badge in the editor and are skipped at runtime.
3. **Alternate Screen & Server-Colored SGR** (`vim`/`htop` entering `\x1b[?1049h` and exiting `\x1b[?1049l`, or `\x1b[32mgreen prompt\x1b[0m plain ERROR`) must pause highlighting inside alt-screen and inside active SGR fg/bg runs, then resume immediately on exit/reset.
4. **SecureCRT `.ini` edge cases** (BGR `00BBGGRR` hex conversion, `[*]Section_Header` imported as disabled section rows, `flags=00000000` literal/default-color trick lines, escaped quotes) must parse cleanly and round-trip on export.
5. **Rapid high-volume output bursts** (`show running-config` / `tail -f` with >64KB single chunks or 500+ matches/line) must stay responsive via pre-compiled RegExp caching, per-line match caps, and large-chunk fast-path bypass.

---

### Task 1: Core Highlighting Engine, Built-in Presets & SecureCRT Codec

**Files:**
- Create: `src/highlight-engine.js`
- Create: `scripts/test-highlight-engine.js`

**Interfaces:**
- Produces (`window.NovaXHighlight` / `module.exports`):
  - `getBuiltinRuleSets() -> RuleSet[]`
  - `normalizeRuleSet(raw) -> RuleSet`
  - `normalizeRuleSets(rawList) -> RuleSet[]`
  - `bgrHexToRgbHex(bgr8) -> string` (`"000000FF"` → `"#ff0000"`)
  - `rgbHexToBgrHex(rgbHex) -> string` (`"#ff0000"` → `"000000FF"`)
  - `parseSecureCrtKeywordIni(content, fallbackName) -> RuleSet`
  - `serializeSecureCrtKeywordIni(ruleSet) -> string`
  - `parseHighlightImport(content, fileName) -> { ok: boolean, ruleSets?: RuleSet[], error?: string }`
  - `compileRuleSet(ruleSet) -> CompiledRuleSet` (each compiled rule has `{ rule, regex, ansiStart, ansiEnd, error }`)
  - `createStreamState() -> { inAltScreen: boolean, activeFg: boolean, activeBg: boolean, escCarry: string }`
  - `highlightChunk(chunk, compiledSet, streamState) -> string`
  - `renderPreviewHtml(text, compiledSet) -> string` (escapes HTML and wraps matched spans with `<span style="...">` using the exact same non-overlapping span collector)
  - `PREVIEW_SAMPLES: { ciscoBrief: string, ciscoSyslog: string, linuxLog: string }`

- [ ] **Step 1: Write failing unit test suite `scripts/test-highlight-engine.js`**
  Tests covering:
  - `bgrHexToRgbHex` / `rgbHexToBgrHex` round-trip (`000000FF` ↔ `#ff0000`, `00FFFF00` ↔ `#00ffff`, `0000A5FF` ↔ `#ffa500`).
  - `parseSecureCrtKeywordIni` on sample V2 INI (and real `Cisco Words - DkBg.ini` if present) verifying `Match Case`, `[*]` → `isSection: true, enabled: false`, regex flag bit `0x01`, and `serializeSecureCrtKeywordIni` round-trip.
  - `highlightChunk` preserves ANSI sequences, skips active SGR color (`\x1b[32mERROR\x1b[0m ERROR` highlights only the second `ERROR`), pauses in `\x1b[?1049h` and resumes on `\x1b[?1049l`, handles split `\x1b[38;2;` across two chunks, enforces first-match-wins priority (`up->down` beats `up`), handles zero-length regex (`a*`) and invalid regex (`[unclosed`) without hanging/throwing, emits surgical resets (`\x1b[39;22m` not `\x1b[0m`), and bypasses >64KB single chunks.
  - `renderPreviewHtml` safely escapes `<script>` and wraps matches in colored `<span>` tags.
  - Performance benchmark: 500 lines of Cisco `show ip int brief` highlighted in <150ms.

- [ ] **Step 2: Run test to verify it fails**
  Run: `node scripts/test-highlight-engine.js`
  Expected: FAIL (`Cannot find module '../src/highlight-engine.js'`).

- [ ] **Step 3: Implement `src/highlight-engine.js`**
  Implement UMD module exporting all functions above, with rich built-in presets `Network / Cisco` (`builtin-network-cisco`) and `Linux / Logs` (`builtin-linux-logs`), ANSI tokenizer, per-tab state updater, non-overlapping line span collector, surgical TrueColor SGR emitter, HTML preview renderer, and SecureCRT `.ini` + NovaX `.json` parsers/serializers.

- [ ] **Step 4: Run test suite and syntax check**
  Run: `node --check src/highlight-engine.js; node scripts/test-highlight-engine.js`
  Expected: All assertions PASS, exit code 0.

---

### Task 2: Portable `NovaX.ini` Storage, Legacy Migration & IPC Handlers

**Files:**
- Modify: `src/main.js` (portable store `highlightRules`, `getDefaultSettings`, legacy `syntaxHighlight` migration, IPC handlers `highlights:*`, `sessions:bulkEdit` optional `highlightSetId`)
- Modify: `src/preload.js` (expose `window.mobaApi.highlights`)

**Interfaces:**
- Consumes: `require('./highlight-engine.js')` (`getBuiltinRuleSets`, `normalizeRuleSets`)
- Produces (`window.mobaApi.highlights`):
  - `list() -> Promise<RuleSet[]>`
  - `save(ruleSets) -> Promise<RuleSet[]>`
  - `importFile() -> Promise<{ ok: boolean, canceled?: boolean, fileName?: string, ext?: string, content?: string, error?: string }>`
  - `exportFile({ defaultName, format, content }) -> Promise<{ ok: boolean, canceled?: boolean, filePath?: string, error?: string }>`

- [ ] **Step 1: Wire `[HighlightRules]` in `NovaX.ini` portable store (`src/main.js`)**
  - Add `highlightRules: null` to `createEmptyPortableStore()`.
  - Serialize via `writePayloadEntry('HighlightRules', store.highlightRules)` in `serializeNovaXIni()`.
  - Parse via `store.highlightRules = readPayloadSection('HighlightRules')` in `parseNovaXIni()`.
  - Map `'highlight_rules.json': 'highlightRules'` in `STORE_FILE_KEY_MAP` (matching existing `readStoreSection`/`writeStoreSection` pattern).
  - Implement `loadHighlightRuleSets()` (returns normalized stored list or `getBuiltinRuleSets()` if empty) and `saveHighlightRuleSets(list)`.

- [ ] **Step 2: Add global highlight settings & legacy migration in `src/main.js`**
  - Add `highlightEnabled: true` and `activeHighlightSetId: 'builtin-linux-logs'` to `getDefaultSettings()`.
  - In `loadSettings()`, if `stored.activeHighlightSetId` is undefined and `stored.syntaxHighlight` exists:
    - `'none'` → `highlightEnabled = false`
    - `'cisco'` → `activeHighlightSetId = 'builtin-network-cisco'`
    - others → `activeHighlightSetId = 'builtin-linux-logs'`
  - Add `highlightSetId: { kind: 'string' }` to `BULK_EDIT_SCHEMA` if present so Bulk Edit remains consistent.

- [ ] **Step 3: Add `highlights:*` IPC handlers in `src/main.js` and expose in `src/preload.js`**
  - `highlights:list` → `loadHighlightRuleSets()`
  - `highlights:save` → `saveHighlightRuleSets(ruleSets)`
  - `highlights:importFile` → `dialog.showOpenDialog` filtering `.ini` (SecureCRT Keyword List) and `.json` (NovaX Rule Sets), reading UTF-8 content.
  - `highlights:exportFile` → `dialog.showSaveDialog` with `.ini` or `.json` filter, writing UTF-8 content.
  - Expose `highlights: { list, save, importFile, exportFile }` in `src/preload.js`.

- [ ] **Step 4: Verify syntax**
  Run: `node --check src/main.js; node --check src/preload.js`
  Expected: Exit code 0.

---

### Task 3: Terminal Stream Integration, Quick Pill, Settings, Session Settings & Command Palette

**Files:**
- Modify: `src/renderer/index.html` (script include, Tabbar Quick Pill + Popover, Settings → Terminal highlight controls, Session Settings `field-highlight-set`)
- Modify: `src/renderer/renderer.js` (state, compiled cache, `term.onData` integration, Settings/Session wiring, Quick Pill + Popover, Command Palette items)
- Modify: `src/renderer/styles.css` (styles for `#btn-highlight-quick` and `#highlight-popover`)

**Interfaces:**
- Consumes: `window.NovaXHighlight`, `window.mobaApi.highlights`
- Produces:
  - `state.highlightRuleSets`, `getCompiledHighlightSet(setId)`, `resolveHighlightSetIdForTab(tab)`
  - `updateHighlightQuickPill()`, `openHighlightModal(focusSetId?)` (hooked up in Task 4)

- [ ] **Step 1: Add `<script src="../highlight-engine.js"></script>` before `renderer.js` in `src/renderer/index.html`**

- [ ] **Step 2: Add UI hooks in `src/renderer/index.html`**
  - Tabbar: add `#btn-highlight-quick` pill button right before `#btn-cmd-palette` and `#highlight-popover` container.
  - Settings → Terminal: replace `#set-syntax-highlight` row with:
    - Master switch `#set-highlight-enabled`
    - Default rule set `<select id="set-highlight-set">` + `<button id="btn-open-highlight-manager">Manage rules...</button>`
  - Session Settings: add `Keyword highlighting` `<select id="field-highlight-set">` right below `#field-scheme`.

- [ ] **Step 3: Wire engine, cache, Settings, Session Settings, Quick Pill & Command Palette in `src/renderer/renderer.js`**
  - Load `state.highlightRuleSets` on init via `window.mobaApi.highlights.list()`.
  - Maintain `compiledHighlightCache` (Map `setId -> { rev, compiled }`) invalidated whenever rule sets are saved.
  - In `createTerminalTab`, initialize `tab.hlState = window.NovaXHighlight.createStreamState()` and `tab.highlightSetId = session?.highlightSetId || ''`.
  - Replace legacy `syntaxHighlight` block in `window.mobaApi.term.onData` with:
    - Resolve active set ID (`tab.highlightSetId` if `'none'` or non-empty, else `state.settings.activeHighlightSetId` if `state.settings.highlightEnabled`).
    - Run `window.NovaXHighlight.highlightChunk(data, compiled, tab.hlState)`.
  - Populate `#set-highlight-set` and `#field-highlight-set` dynamically; save `highlightEnabled`, `activeHighlightSetId` in Settings submit and `highlightSetId` in Session submit.
  - Implement Tabbar Quick Pill + Popover (toggle Global On/Off, switch Global or Active Tab Rule Set, open Manager).
  - Add Command Palette (`Ctrl+K`) actions: Toggle Keyword Highlighting, Manage Keyword Highlighting Rules, and quick-switch to each Rule Set.
  - Update Quick Pill label whenever active tab, settings, or rule sets change.

- [ ] **Step 4: Add CSS for Quick Pill & Popover in `src/renderer/styles.css`**

- [ ] **Step 5: Verify syntax**
  Run: `node --check src/renderer/renderer.js`
  Expected: Exit code 0.

---

### Task 4: Keyword Highlighting Manager Modal with Live Preview

**Files:**
- Modify: `src/renderer/index.html` (add `#highlight-modal` markup)
- Modify: `src/renderer/renderer.js` (modal state, Rule Set CRUD, Rule CRUD/reorder, Import/Export SecureCRT `.ini` & `.json`, Restore Built-ins, Live Preview rendering)
- Modify: `src/renderer/styles.css` (modal layout, rule table controls, color swatches, section rows, Live Preview terminal panel)

**Interfaces:**
- Consumes: `window.NovaXHighlight`, `window.mobaApi.highlights`, `updateHighlightQuickPill()`, `invalidateHighlightCache()`
- Produces: `openHighlightModal(initialSetId?)`, `closeHighlightModal()`

- [ ] **Step 1: Add `#highlight-modal` HTML in `src/renderer/index.html`**
  - Two-column modal (styled consistently with `#term-colors-modal` / `#settings-modal`):
    - Left sidebar: Rule Sets list, `+ New`, `Duplicate`, `Rename`, `Delete`, `Import (.ini/.json)`, `Export .ini`, `Export .json`, `Restore Defaults`.
    - Right main pane:
      - Header bar: Set name, active indicator, filter box, `+ Add Rule`, `+ Add Section`.
      - Scrollable rule list (`#hl-rules-list`) with columns: Enable, Priority Up/Down, Pattern/Title, `.*` Regex, `Aa` Case, FG color, BG color + Clear, `B` Bold, Delete.
      - Live Preview panel (`#hl-preview-box`) with sample tabs (`Cisco Brief`, `Cisco Syslog`, `Linux Log`, `Custom`) and optional editable custom textarea.
    - Footer: status hint + `Cancel` + `Save & Apply`.

- [ ] **Step 2: Implement Manager Modal logic in `src/renderer/renderer.js`**
  - Clone `state.highlightRuleSets` into working copy when opening modal so Cancel discards edits cleanly.
  - Implement Rule Set selection, creation, duplication, inline rename, deletion, and Restore Built-in Presets (merges/restores built-in sets without wiping user's custom sets).
  - Implement Rule add/section-add/edit/toggle/reorder/delete with immediate regex validation feedback (`invalid-regex` class + error tooltip) and instant Live Preview re-render via `window.NovaXHighlight.renderPreviewHtml()`.
  - Implement Import (calls `window.mobaApi.highlights.importFile()`, parses via `NovaXHighlight.parseHighlightImport()`, adds new set and selects it) and Export (`.ini` via `serializeSecureCrtKeywordIni` or `.json`).
  - `Save & Apply`: persists via `window.mobaApi.highlights.save(workingSets)`, updates `state.highlightRuleSets`, invalidates cache, refreshes Settings/Session dropdowns and Quick Pill, closes modal.

- [ ] **Step 3: Style `#highlight-modal` in `src/renderer/styles.css`**
  - Dark NovaX aesthetic, compact readable rule rows, clear FG/BG color swatches, crisp monospace Live Preview panel, responsive scroll areas.

- [ ] **Step 4: Verify syntax**
  Run: `node --check src/renderer/renderer.js`
  Expected: Exit code 0.

---

### Task 5: Final Verification, Branding Audit & Smoke Check

**Files:**
- Verify all modified/created files.

- [ ] **Step 1: Run all syntax checks**
  Run: `node --check src/highlight-engine.js; node --check src/main.js; node --check src/preload.js; node --check src/renderer/renderer.js`
  Expected: Exit code 0 with zero errors.

- [ ] **Step 2: Run engine & SecureCRT `.ini` unit test suite**
  Run: `node scripts/test-highlight-engine.js`
  Expected: All tests PASS.

- [ ] **Step 3: Run Electron smoke test**
  Run: `node scripts/smoke-check.js`
  Expected: Exit code 0, `hasTerminal: true`, `iniExists: true`, `leakedPlaintext: false`.

- [ ] **Step 4: Branding & safety audit**
  - Verify zero occurrences of `"MobaXterm"` in modified HTML/JS UI strings/tooltips.
  - Verify `git status` shows only intended project files and live `%APPDATA%\NovaX\NovaX.ini` was never modified.
