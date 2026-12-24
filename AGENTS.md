# NovaX — Agent & Contributor Instructions

## Project Overview
**NovaX** is a portable Windows x64 multi-tabbed Terminal, SSH, Telnet, and SFTP client built with Electron, xterm.js, `node-pty`, and `ssh2`. All configuration, sessions, highlight rules, `known_hosts`, and encrypted credentials live in a single portable `NovaX.ini` file alongside the executable.

## Core Rules
- **Brand:** Always use **NovaX** in UI labels, docs, and tooltips. Never reference third-party client names as NovaX branding.
- **Live Config Safety:** Never read, modify, or delete a developer's live `%APPDATA%\NovaX\NovaX.ini` or `dist\NovaX.ini`. For tests or demos, always isolate with a temporary directory via `NOVAX_PORTABLE_DIR` and `NOVAX_NO_LEGACY_MIGRATE=1`.
- **Privacy:** Never commit personal usernames, corporate emails, local machine paths (`C:\Users\...`), real credentials, or private keys.
- **Portable Architecture:** Avoid introducing new native dependencies that break `npm run build:portable` (`electron-builder` single-file portable `.exe`).

## Verification Commands
Run before committing or releasing:
```powershell
node scripts/test-highlight-engine.js
node scripts/test-net-tools.js
node scripts/test-ini-store.js
node scripts/test-vault-lock.js
node scripts/test-ssh-transport.js
node scripts/test-vault-entry-utils.js
node scripts/test-main-security.js
node scripts/test-stability-utils.js
npm run lint
npm run test:smoke
```

## Release Process (GitHub Actions CI/CD)
Releases are automated via `.github/workflows/release.yml` on `windows-latest`. **Do not manually build and upload the ~82 MB `.exe` unless the user explicitly requests a local build.**

1. Update `"version"` in both `package.json` and `package-lock.json` (root and `packages[""]`).
2. Add the new version section to `CHANGELOG.md`.
3. Run unit tests (`node scripts/test-highlight-engine.js` and `node scripts/test-net-tools.js`).
4. Commit the version bump (`chore(release): bump version to X.Y.Z`), create tag `vX.Y.Z`, and push both:
   ```powershell
   git tag vX.Y.Z
   git push origin main vX.Y.Z
   ```
5. GitHub Actions (`Build & Release (Windows Portable)`) will automatically validate the tag, run unit tests, build `NovaX_Portable_X.Y.Z.exe`, run the portable smoke test (`SMOKE_EXE`), compute SHA-256, and create a **Draft GitHub Release** with the `.exe` attached for final review and publishing.
