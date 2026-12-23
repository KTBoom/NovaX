# Contributing to NovaX

Thank you for your interest in contributing to **NovaX**!

## Development Setup

### Prerequisites
- **Node.js** v18+
- **Windows 10/11 (x64)** for ConPTY (`node-pty`) and portable executable builds

### Run Locally
```bash
git clone https://github.com/KTBoom/NovaX.git
cd NovaX
npm install
npm start
```

## Testing & Verification

Before opening a pull request, please verify your changes with the built-in test scripts:

```bash
# Unit tests
node scripts/test-highlight-engine.js
node scripts/test-net-tools.js

# App smoke test (uses an isolated temporary NovaX.ini)
npm run test:smoke
```

### Building the Portable Executable
```bash
npm run build:portable
```
The output portable binary is written to `dist/NovaX_Portable_<version>.exe`.

## Release Process (Automated via GitHub Actions)

Publishing a new release is handled automatically by `.github/workflows/release.yml`:

1. Bump `"version"` in `package.json` and `package-lock.json`, and update `CHANGELOG.md`.
2. Commit the release bump (`chore(release): bump version to X.Y.Z`).
3. Create and push the matching version tag:
   ```bash
   git tag vX.Y.Z
   git push origin main vX.Y.Z
   ```
4. GitHub Actions runs unit tests, builds `NovaX_Portable_X.Y.Z.exe` on `windows-latest`, executes the portable smoke test, calculates SHA-256, and creates a **Draft GitHub Release** with the `.exe` attached ready to review and publish.

## Guidelines
- **Portable-first:** Avoid adding unnecessary native dependencies or writing files outside the portable `NovaX.ini` / temp runtime directory.
- **Security & Privacy:** Never commit real credentials, SSH keys, personal `NovaX.ini` files, or machine-specific local paths.
- **Focused PRs:** Keep pull requests scoped to a single feature or bug fix and include clear reproduction/test steps.
- **Commit messages:** Follow Conventional Commits (e.g., `feat(net-tools): ...`, `fix(ssh): ...`, `docs: ...`).
