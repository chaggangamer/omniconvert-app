# Product requirements

A local-first toolbox: every tool runs on the device, nothing uploads, no accounts,
no telemetry. The browser app is the product; the Windows desktop app wraps the same
interface and adds native engines for heavy formats and authorized YouTube downloads.

1. Tools are listed in one registry with honest statuses: ready, planned, needs a
   library, or desktop-only. The UI never promises more than exists.
2. Browser tools handle large inputs without freezing: stream or chunk, show
   progress, stay cancellable, and warn before a file likely exceeds memory.
3. Anything rendered from file content goes through the sanitizers; processed files
   are validated by signature, not extension.
4. Network tools exist only if explicitly enabled in Settings, are labelled, and
   never send file contents.
5. The site works offline as a PWA; the desktop app works offline once engines are
   installed.
6. English and Hindi throughout; a rename is one edit plus the string tables.
7. Every tool ships with tests; tests pass before any commit.
