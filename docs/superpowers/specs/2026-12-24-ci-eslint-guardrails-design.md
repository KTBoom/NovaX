# Design: CI & ESLint Bug-Catcher Guardrails

**Date:** 2026-12-24  
**Size:** Small change  
**Status:** Approved

## Intent & Why
Add automated static analysis (`no-undef`, `no-dupe-keys`, `no-unreachable`, etc.) and Electron smoke testing to CI on every push and pull request so runtime crashes (`ReferenceError`, duplicate keys, broken modals) are caught before merging — especially before upcoming UX and modularization work.

## Approaches Considered
- **Approach A (Chosen): Minimal Bug-Catcher ESLint + Parallel CI Job (`unit-tests` | `lint-and-smoke`)** — High accuracy on 10k+ line files, zero formatting churn, keeps fast unit-test feedback (~15s), and gates PRs with real Electron smoke tests.
- **Approach B (Rejected): Custom regex/AST check + Smoke Test only** — Cannot reliably catch nested scope `no-undef` or `no-dupe-keys` bugs in `renderer.js`.
- **Approach C (Rejected): Full `eslint:recommended` + style rules + pre-commit hook** — Creates noisy style diffs across existing ~15k lines of code before refactoring.

## Goals
1. Add `eslint` and `globals` as `devDependencies` (never bundled into the portable `.exe`) and expose `"lint": "eslint src scripts"` in `package.json`.
2. Create `eslint.config.mjs` (ESLint flat config) with explicit environments:
   - Node (`src/*.js`, `scripts/*.js` excluding UMD modules): `globals.node`
   - UMD shared modules (`highlight-engine.js`, `subnet-calc.js`, `multi-ping-utils.js`, `vault-entry-utils.js`): `globals.node` + `globals.browser`
   - Renderer (`src/renderer/**/*.js`): `globals.browser` + explicit read-only script globals (`mobaApi`, xterm addons, `NovaX*` UMD globals)
3. Enable bug-catching rules only as errors (`no-undef`, `no-dupe-keys`, `no-dupe-args`, `no-dupe-class-members`, `no-duplicate-case`, `no-unreachable`, `no-const-assign`, `no-redeclare`, `no-func-assign`, `no-import-assign`, `no-self-assign`, `no-compare-neg-zero`, `no-cond-assign: ['error', 'except-parens']`, `use-isnan`, `valid-typeof`). Fix any real bugs uncovered.
4. Update `.github/workflows/ci.yml` to run `unit-tests` and `lint-and-smoke` (`npm ci` + `npm run lint` + `npm run test:smoke`) in parallel on `windows-latest`.
5. Add `npm run lint` to `.github/workflows/release.yml` and `AGENTS.md`.

## Non-Goals / Anti-Goals
- No Prettier or formatting/style rules.
- No pre-commit hooks (Husky/lint-staged).
- No `no-unused-vars` enforcement yet (keep focus 100% on runtime bugs).
- No changes to runtime dependencies or portable `.exe` build footprint.
