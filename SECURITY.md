# Security

## Reporting

Do not open a public issue for anything exploitable. Use GitHub Security Advisories on
this repository ("Report a vulnerability") — the report stays private between you and the
maintainers.

Include: what you found, how to reproduce it (steps or a small file), what you think the
impact is, and the version or commit you tested. If you found a related upstream
vulnerability, say so.

You will get an acknowledgement within 7 days and a status update within 30 days. Fixes
land as regular commits with a credit if you want one. Coordinated disclosure is the
default; we will not publish your report before a fix or an agreed date.

## Scope

The app runs entirely on your device: no upload, no account, no telemetry, no analytics,
no third-party requests in the shipped bundle. Of highest interest: anything that could
send file contents off the device, execute code from a processed file (SVG, HTML, PDF,
archives), escape the web worker sandbox, or break the desktop IPC boundary.

Out of scope: bugs in conversion engines themselves, social engineering, and attacks
requiring physical access to an unlocked device.

## Checks in CI

- `npm audit` high/critical gate plus a `cargo audit` report over `src-tauri`:
  `.github/workflows/security.yml`.
- Red-team regression suite: `tests/unit/redteam.test.mjs` (zip bombs, zip-slip,
  hostile SVG, regex DoS, prototype pollution, PDF JavaScript, oversized files)
  alongside the sanitizer and caps tests in `tests/unit/security.test.mjs`.
- Threat model with per-threat mitigations, enforcement points and tests:
  `docs/THREAT_MODEL.md`.
