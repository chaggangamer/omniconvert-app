# Research: what good tool sites do (Phase 3)

Sites read 2026-12-27: toolsvito.com, jellykit.dev/tools, squoosh.app,
filee.org, toolvio.app, toolvoy.com. Notes are from the sites' own pages
(no third-party reviews were available on them), so "praise" means
"patterns the site itself bets on", and complaints are the pains those
sites position against.

## Patterns to adopt

| Pattern | Source | What we take |
| --- | --- | --- |
| One plain line per tool | ToolsVito | Every tool card and tool page headline says exactly what goes in and what comes out ("JSON → YAML, instantly") |
| Drop-a-file tool suggestions | JellyKit | Dropping any file routes to matching tools automatically (we have this; make it visible on the home drop zone with tool chips, not just auto-routing) |
| Ctrl+K command palette | JellyKit | Keyboard search from anywhere; arrow keys + Enter |
| Recent + favorites with live counts | JellyKit | Header shows them; the home page lists the last few tools used |
| Side-by-side before/after with live size | Squoosh | For image/audio/PDF results: preview both versions and show "before 2.4 MB → after 610 KB" on the result |
| Per-file progress | Filee | Multi-file jobs show a progress row per file, not one indeterminate bar |
| Sensible defaults + advanced folded | Squoosh | Casually: drop, press one button. Advanced options in a collapsed section |
| Sample files to try instantly | Squoosh | Tools with file input offer "try a sample" so the page is usable before the user has a file |
| Category grid with counts | JellyKit/ToolsVito | Home categories show tool counts |
| FAQ answering real task questions | Filee | Not a doc page — short hints under the tool ("Video barely compresses in a ZIP; use MP4/WebM instead") |

## Complaints to design against

- Ads, trackers, upload walls, sign-ups (every site positions against
  this — our zero-egress proof is the answer; show it on the home page).
- "Bouncing between sketchy one-off sites": inconsistent layout between
  tools — one shared tool-page skeleton for all 134.
- Client-side work freezing the tab on big files (Squoosh's known pain):
  progress with a real fraction, cancel, and honest size limits.
- Too many advanced knobs up front (Squoosh codecs): fold advanced.
- Ambiguous privacy claims (Toolvoy's PDF caveat): every tool page states
  locally-processed, and the registry never lies about it.
- Locale-specific tools silently mixed in (Toolvio): our Hindi UI is
  explicit; network-gated tools are hidden until enabled in Settings.

## Layout decision for Phase 4

One skeleton for every tool page, in this order: input (drop zone or
textarea with sample), sensible defaults with "Advanced" folded, one main
Run button, live preview where the type allows it, progress with cancel,
then a result block: preview, size before → after, Open / Save / "Use in
next tool". Errors state what failed and how to fix it, never a raw stack.
Home: large drop zone that suggests tools, search, categories with counts,
recent, favorites. Neubrutalism styling per the owner's palette.
