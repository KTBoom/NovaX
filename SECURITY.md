# Security Policy

## Supported Versions

Only the latest minor release of **NovaX** receives security fixes and updates:

| Version | Supported |
| ------- | --------- |
| 0.3.x   | Yes       |
| < 0.3.0 | No        |

## Security Architecture Overview

NovaX is a portable SSH, Telnet, SFTP, and terminal client designed to keep credentials encrypted at rest:

- **Credential Encryption:** Passwords and SSH key passphrases stored in `NovaX.ini` are encrypted using **AES-256-GCM** (`ENC1:`) rather than plaintext.
- **Optional Master Password:** Users can enable a Master Password in **Settings → Security**, which derives an encryption key via **`scrypt`** + **AES-256-GCM** and requires unlocking on startup.
- **SSH Host Key Verification:** Server host keys are verified against `known_hosts` stored in `NovaX.ini` with interactive confirmation on new or changed keys.

## Reporting a Vulnerability

**Please do not open a public GitHub issue for security vulnerabilities.**

Instead, please report security issues privately using one of the following methods:

1. **GitHub Private Vulnerability Reporting (Preferred):** Use the **Security → Advisories → Report a vulnerability** button on this repository (`https://github.com/KTBoom/NovaX/security/advisories/new`).
2. **Direct Contact:** If private reporting is unavailable, open a minimal issue asking for a private contact channel without disclosing exploit details.

### What to Include
- Affected NovaX version (e.g., `v0.3.0`) and Windows version
- Clear description of the vulnerability and potential impact
- Steps to reproduce or proof-of-concept (without real credentials or private keys)

We aim to acknowledge reports within **72 hours** and provide a fix or mitigation plan as quickly as possible.
