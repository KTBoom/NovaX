# Track C Design: Auto-detect Local Shells & Keyboard Shortcuts Cheatsheet (`v0.4.3`)

## Intent & Why
Give daily users and close teammates one-click access to every installed Windows local shell (`Windows PowerShell`, `PowerShell 7`, `Command Prompt`, `Git Bash`, `WSL`) directly from the tab bar, plus an always-reachable searchable Keyboard Shortcuts Cheatsheet (`Ctrl+/`), ready to ship as a clean `v0.4.3` update before beginning `v0.5.0` feature work.

## Goals, Non-Goals, Anti-Goals
- **Goals:**
  - Zero-native-dep auto-detection of installed local shells using fast, cached `fs.existsSync` checks (no subprocess spawning on boot).
  - Windows Terminal–style `[ + | ▾ ]` split button on the tab bar (`+` opens configured default shell; `▾` lists detected shells), synced with Settings (`Default shell`), Session modal, and Command Palette (`Ctrl+K`).
  - Searchable 2-column Keyboard Shortcuts Cheatsheet modal (`Ctrl+/`, Command Palette, and Status Bar `?` button) integrated with unified `Escape` / Backdrop / Focus handling.
  - Unit tests (`scripts/test-local-shells.js`) + interactive E2E smoke test coverage (`src/main/smoke-runner.js`).
- **Non-Goals:** Custom arbitrary shell profile/args editor, customizable keybinding remapping, or slow `wsl -l` per-distro enumeration at boot.
- **Anti-Goals:** Synchronous child-process spawning at startup, showing uninstalled shells in the picker, letting `Ctrl+/` leak into xterm (`^_`), or breaking single-file portable `.exe` builds.

## Approaches Considered
1. **Approach 1 (Chosen) — Split `[ + | ▾ ]` button + Status Bar `?` trigger + `Ctrl+/` modal:**
   - High discoverability for daily team usage without needing to remember hidden right-click menus.
2. **Approach 2 (Rejected) — Right-click `+` only, no Status Bar trigger:**
   - Zero extra chrome, but hides both features from teammates.

## Architecture
- **Main Process:** `src/main/local-shells.js` exports `detectLocalShells`, `buildLocalShellLaunch` (supporting `powershell`, `pwsh`, `cmd`, `bash` with `['--login', '-i']`, and `wsl`), and `resolveDefaultLocalShell`. Exposed via IPC `shells:list` (`mobaApi.shells.list()`).
- **Renderer:**
  - `.tab-add-group` with `#btn-tab-add` (`+`), `#btn-tab-add-menu` (`▾`), and `#local-shell-popover`.
  - `src/renderer/modules/shortcuts-ui.js` (`window.NovaXShortcutsUi`) manages `#shortcuts-modal` and `#shortcuts-search`, registered in `registerModalDismissHandlers`.
