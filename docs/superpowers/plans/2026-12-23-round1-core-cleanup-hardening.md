# Round 1 — Core Cleanup, Performance & Security Hardening Implementation Plan

**Goal:** Deliver Round 1 of NovaX Improvements & Bug Fixes: extract a zero-dependency hybrid debounced/sync `NovaX.ini` store with unit tests, clean up `preload.js` & unused `ssh2-sftp-client`, remove the unwired `SCP` UI option (normalizing legacy `'scp'` to `'sftp'`), add lazy WebGL + Unicode 11 terminal rendering, add Electron CSP & navigation hardening, and implement Master Password Lock / Auto-Lock (plus fix the `loadTunnels()` `revealSessionSecrets` crash bug).

**Spec:** `docs/superpowers/specs/2026-12-23-round1-core-cleanup-hardening-design.md`

## Tasks
- [x] **Task 0:** Save approved design spec and implementation plan documents.
- [x] **Task 1:** Extract pure-Node `src/ini-store.js` with hybrid debounce / `flushSync` & `scripts/test-ini-store.js`, wire into `src/main.js`, and register in CI/release workflows and `AGENTS.md`.
- [x] **Task 2:** Remove unused `ssh2-sftp-client`, install `@xterm/addon-webgl@^0.18.0` and `@xterm/addon-unicode11@^0.8.0`, and fix duplicate `app` key + add `credentials.lock` / `onLocked` in `src/preload.js`.
- [x] **Task 3:** Remove unwired `SCP` option from `src/renderer/index.html`, `src/renderer/renderer.js`, and `src/main.js`, normalizing legacy `'scp'` -> `'sftp'`.
- [x] **Task 4:** Add lazy WebGL (capped at 8 contexts, pre-detach disposal, `onContextLoss` fallback, `terminalWebgl` setting) and Unicode 11 (`allowProposedApi: true`).
- [x] **Task 5:** Add strict CSP in `src/renderer/index.html`, block `will-navigate` / `setWindowOpenHandler` in `src/main.js`, and route `WebLinksAddon` through validated `http:`/`https:` `openSafeExternalUrl`.
- [x] **Task 6:** Extract `src/vault-utils.js` + `scripts/test-vault-lock.js`, fix `loadTunnels()` crash & tunnel re-keying, implement fail-closed encryption, `lockTags` / `hasLockedSecret`, `credentials:lock`, memory scrubbing, unlock gating, Lock UI buttons, Command Palette entry, and idle Auto-Lock timer.
- [x] **Task 7:** Run all unit tests (`test-highlight-engine`, `test-net-tools`, `test-ini-store`, `test-vault-lock`) and `npm run test:smoke`.
