# Security Policy

## Supported Versions

Only the latest minor release of **NovaX** receives security fixes and updates:

| Version | Supported |
| ------- | --------- |
| 0.4.x   | Yes       |
| < 0.4.0 | No        |

## Security Architecture Overview

NovaX is a portable SSH, Telnet, SFTP, and terminal client designed to keep credentials encrypted at rest:

- **Credential Encryption & Password Vault:** Secrets stored in `NovaX.ini` are encrypted using **AES-256-GCM** (`ENC1:`) rather than plaintext, and session passwords are stored exclusively in the `[Credentials]` Vault as a single source of truth.
- **Master Password (`ENC2:`):** Enabling a Master Password in **Settings → Security** (required for the Password Vault) derives an encryption key via **`scrypt` (`N = 131072, r = 8, p = 1`)** + **AES-256-GCM**, enforces exponential unlock throttling across unlock/change/remove operations, and supports manual **Lock Now** and idle **Auto-Lock**.
- **Windows Clipboard Protection:** Copying secrets from the Password Vault writes Windows exclusion markers (`CanIncludeInClipboardHistory = 0`, `CanUploadToCloudClipboard = 0`, `ExcludeClipboardContentFromMonitorProcessing = 0`) atomically alongside `UnicodeText`, auto-clears the clipboard after 60 seconds, and scrubs secrets on Vault lock or app exit.
- **Electron Process Isolation:** The renderer runs with a strict Content-Security-Policy (CSP), `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, validated `http:`/`https:` external URL opening, and blocked unexpected navigation/popups.
- **SSH Host Key Verification:** Server host keys are verified against `known_hosts` stored in `NovaX.ini` with interactive confirmation on new or changed keys.

## Reporting a Vulnerability

**Please do not open a public GitHub issue for security vulnerabilities.**

Instead, please report security issues privately using one of the following methods:

1. **GitHub Private Vulnerability Reporting (Preferred):** Use the **Security → Advisories → Report a vulnerability** button on this repository (`https://github.com/KTBoom/NovaX/security/advisories/new`).
2. **Direct Contact:** If private reporting is unavailable, open a minimal issue asking for a private contact channel without disclosing exploit details.

### What to Include
- Affected NovaX version (e.g., `v0.4.1`) and Windows version
- Clear description of the vulnerability and potential impact
- Steps to reproduce or proof-of-concept (without real credentials or private keys)

We aim to acknowledge reports within **72 hours** and provide a fix or mitigation plan as quickly as possible.
