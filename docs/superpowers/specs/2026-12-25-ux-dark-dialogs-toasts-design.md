# Design: Dark Confirm Modal & Non-Blocking Toast Notifications

**Date:** 2026-12-25  
**Size:** Small change  
**Status:** Approved

## Intent & Why
Replace all 19 native `window.alert` and `window.confirm` calls in `src/renderer/renderer.js` with custom in-app dark UI dialogs and toasts to eliminate Windows Electron native dialog input focus bugs and match NovaX's dark visual language.

## Approaches Considered
- **Approach A (Chosen): Dark Confirm Modal (`showConfirmModal`) + Non-blocking Toast (`showToast`)** — Clear confirmation modal for destructive/important actions (13 sites) and sleek non-blocking toasts for transient info/error messages (6 sites).
- **Approach B (Rejected): Single Unified Dialog Modal for both Confirm & Alert** — Forces a click to dismiss minor informational notices.
- **Approach C (Rejected): Inline 2-click Confirm + Toast** — Unsuitable for Bulk Edit, folder deletion, and active session close confirmation.

## Goals
1. Add `#confirm-modal` (`z-index: 5000`, above all other modals) with `showConfirmModal({ title, message, confirmText, cancelText, danger })`:
   - Serialized via internal Promise queue so back-to-back confirms (e.g. closing multiple connected tabs) never collide.
   - Danger styling (`.moba-btn.danger`) and default focus on Cancel when `danger: true` to prevent accidental Enter-key deletions.
   - Capture-phase `Escape` handling (`stopImmediatePropagation`) so closing the confirm modal never closes an underlying modal, plus focus restoration on close.
   - Make `closeTab(tabId)` `async` and await it sequentially in "Close other tabs" / "Close all tabs" handlers, re-checking tab index after `await`.
2. Add `#toast-container` (`z-index: 6000`, bottom-right above status bar) with `showToast(message, type, durationMs)`:
   - Supports `info`, `warn`, `error` variants, max 4 stacked, XSS-safe (`textContent`), manual close button, pause auto-dismiss on hover, never steals focus.
3. Add `'no-alert': 'error'` to `eslint.config.mjs` to permanently prevent native `alert`/`confirm`/`prompt` regressions, and assert `#confirm-modal` and `#toast-container` presence in `--smoke-test` / `scripts/smoke-check.js`.

## Non-Goals
- Do not change `#input-modal`.
- Do not add external UI libraries.
