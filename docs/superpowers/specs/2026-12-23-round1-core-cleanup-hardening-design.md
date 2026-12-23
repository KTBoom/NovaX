# Round 1 — Core Cleanup, Performance & Security Hardening Design

**Date:** 2026-12-23  
**Status:** Approved

## 1. Intent & Why
Eliminate technical debt, synchronous disk-write UI stutters on `NovaX.ini`, unwired UI options (`SCP`), terminal rendering bottlenecks during heavy output, and renderer/vault security gaps in **NovaX `v0.3.0`**, while preserving the single-file Windows portable executable architecture (`NovaX.ini` single-file storage, zero new native addons).

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
1. **INI Store Extraction & Hybrid Persistence (`src/ini-store.js`)**: Extract `parseNovaXIni`, `serializeNovaXIni`, `browserType: 'scp' -> 'sftp'` normalization, and atomic disk persistence into a zero-dependency pure-Node module with dedicated unit tests (`scripts/test-ini-store.js`). Use a 250ms debounced write for routine mutations and immediate synchronous flush (`flushSync()`) for critical secret mutations and app shutdown (`before-quit` / `--smoke-test`).
2. **Preload & Dependency Cleanup**: Merge duplicate `app` keys in `src/preload.js` so `window.mobaApi.app` exposes `{ exit, checkUpdate, openExternal }`. Remove unused `"ssh2-sftp-client"` from `package.json`, and add pure-JS v5-compatible `"@xterm/addon-webgl": "^0.18.0"` and `"@xterm/addon-unicode11": "^0.8.0"`.
3. **Remove Unwired `SCP` Option**: Remove `SCP` pills/options in Session Settings and Bulk Edit so only `SFTP` and `Off` remain, while automatically normalizing any legacy `browserType: "scp"` in `NovaX.ini` or imported files to `"sftp"`.
4. **Terminal GPU Acceleration (WebGL) & Unicode 11**: Enable `allowProposedApi: true`, `Unicode11Addon` (`activeVersion = '11'`), and lazy `WebglAddon` management attached only to currently visible non-SFTP panes (capped at 8 active WebGL contexts, disposing before MultiExec DOM detaches, and falling back cleanly to DOM on `onContextLoss`), with a live Settings toggle (`terminalWebgl`, default `true`).
5. **Electron CSP & Navigation Hardening**: Add a strict `<meta http-equiv="Content-Security-Policy">` to `src/renderer/index.html`, block `will-navigate` and `setWindowOpenHandler` in `createWindow()`, wire `WebLinksAddon` to `openExternal`, and allow validated `http:` and `https:` URLs via `new URL()`.
6. **Master Password Lock / Auto-Lock & `loadTunnels()` Fix**:
   - Fix `loadTunnels()` `ReferenceError` (`revealSessionSecrets` -> `unprotectSessionSecrets`) and include `Tunnels` in Master Password re-keying, unlock, lock, and `flushSync()`.
   - Make `encryptSecretString()` fail-closed when Master Password is enabled & locked (never silently downgrading new plaintext secrets to `ENC1:`, while preserving existing `ENC2:` tokens on non-secret edits).
   - Store non-secret HMAC `lockTags` on master-encrypted `[Credentials]` envelopes so `unprotectSessionSecrets()` accurately marks sessions with `hasLockedSecret: true` (covering inline `ENC2:`, `credentialId`, and post-login `kind: 'password'` vault entries).
   - Add `credentials:lock` IPC (`masterKeyBuffer.fill(0)` + memory scrubbing in Main & Renderer, without disconnecting active terminal tabs), unlock gating on locked session launch/edit/reconnect/duplicate/secret-save/import, `"Lock Now"` / `"Lock Vault"` UI buttons, Command Palette action, and configurable idle Auto-Lock (`masterAutoLockMinutes`: `0` / `5` / `15` [default] / `30` / `60`).

### Non-Goals
- Implementing a POSIX Shell/SCP file browser backend.
- Refactoring SSH Tunneling (`proxy`, `jumpHosts`, `auto-reconnect`) — deferred to Round 2.
- Splitting all 8,500 lines of `src/renderer/renderer.js` into separate files.

### Anti-Goals
- Introducing any native Node addon that breaks `npm run build:portable`.
- Losing unsaved data/secrets on app exit due to debounced writes.
- Disconnecting active SSH sessions when Master Password auto-locks.
- Breaking base64 Custom Icons or inline theme previews via CSP.
- Reading or modifying live `%APPDATA%\NovaX\NovaX.ini` or `dist\NovaX.ini` during tests.

## 3. Constraints
- Single-file Windows x64 portable build (`NovaX.ini` alongside `.exe`).
- `.github/workflows/ci.yml` and `.github/workflows/release.yml` run `node scripts/test-*.js` before `npm ci`, so `src/ini-store.js`, `src/vault-utils.js`, and their unit test scripts must use Node.js built-ins only (zero `electron` or `node_modules` imports).
- CSP must allow `style-src 'self' 'unsafe-inline'` and `img-src 'self' data: blob:`.

## 4. Approaches Considered
- **Approach A (Selected):** Targeted module extraction (`src/ini-store.js` + `src/vault-utils.js`) with unit tests and hybrid debounce/sync flush — balances testability, performance, and low regression risk.
- **Approach B:** Minimal in-place patches inside `main.js` and `renderer.js` — bloats monoliths further and prevents standalone unit testing of INI persistence and vault lock logic.
- **Approach C:** Full monolith refactor into 10+ modules alongside bug fixes — high regression risk in global-scope `renderer.js`.

## 5. Key Calls Made & Approved
- Fix pre-existing `loadTunnels()` `revealSessionSecrets` `ReferenceError` and include `Tunnels` in Master Password re-keying.
- Fail-closed encryption when locked + scrub open tabs' `sessionConfig` / `entry.config` / modals on lock without disconnecting live terminals.
- Store non-secret HMAC `lockTags` on `[Credentials]` to detect post-login saved passwords accurately when locked.
- Allow validated `http:` and `https:` URLs in `app:openExternal` and route `WebLinksAddon` through it.
- Cap active WebGL contexts at 8 and dispose before MultiExec DOM detaches.
- Default `masterAutoLockMinutes` to `15` minutes and `terminalWebgl` to `true`.
