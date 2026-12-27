# Contributing

Short version: tests first, one commit per change, nothing that phones home.

## Pre-commit hook

Run once after cloning:

```sh
git config core.hooksPath .githooks
```

The hook runs `npm run typecheck` and `npm run test:unit` and blocks the commit
while either is red. It uses no extra dependencies.

## Setup

Follow docs/RUN_LOCALLY.md. Everything runs from the local folder; there is no cloud
step.

## Ground rules

- Write the test before the fix or feature. Run `npm run test:unit` and `npm run build`
  before you push.
- UI text lives in `src/strings/` (English and Hindi). No literals in components.
- The product name is only in `src/appname.ts` and the string tables.
- New npm dependencies need a written entry in docs/DECISIONS.md first. GPL/AGPL
  dependencies are not accepted (see THIRD_PARTY_LICENSES.md).
- No telemetry, analytics, CDN loads, or remote fonts, ever.
- Processed output is rendered through the sanitizers in `src/lib/`; never `innerHTML`
  with raw input.
- Keep comments for reasons that are not obvious from the code.

## Commits

One logical change per commit, plain short message, imperative ("Add watch folders",
not "Added watch folders ✨").

## Security

Found something exploitable? Use the process in SECURITY.md, not a public issue.
