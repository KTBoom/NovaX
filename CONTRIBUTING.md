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

## Guidelines
- **Portable-first:** Avoid adding unnecessary native dependencies or writing files outside the portable `NovaX.ini` / temp runtime directory.
- **Security & Privacy:** Never commit real credentials, SSH keys, personal `NovaX.ini` files, or machine-specific local paths.
- **Focused PRs:** Keep pull requests scoped to a single feature or bug fix and include clear reproduction/test steps.
- **Commit messages:** Follow Conventional Commits (e.g., `feat(net-tools): ...`, `fix(ssh): ...`, `docs: ...`).
