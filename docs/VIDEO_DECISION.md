# Video in the browser — decision doc

Written 2026-12-12. No video library is installed; the owner chooses. Registry
metadata was queried with `npm view` (no install) for the numbers below.

## Options compared

| Option | Licence | Size | What it can do | Drawbacks |
| --- | --- | --- | --- | --- |
| ffmpeg.wasm (`@ffmpeg/ffmpeg` + `@ffmpeg/core`) | wrapper MIT; **core GPL-2.0-or-later** (verified via `npm view`, 0.12.10) | wrapper 72 kB; **core ~65 MB unpacked, ~31 MB wasm download at runtime** | the full FFmpeg surface in a tab | **GPL core — prohibited by this project's licence rules**; huge download; single-thread core is slow; multithread core needs SharedArrayBuffer, which static hosts cannot enable without COOP/COEP headers |
| WebCodecs + `mp4-muxer` / webm-muxer | WebCodecs is a browser API (no download, no licence); `mp4-muxer` MIT (156 kB, verified) | ~156 kB | decode/encode H.264, VP8/VP9, AV1 (hardware where available); mux MP4/WebM; fast and memory-friendly | Chromium/Edge today (Firefox shipping progressively); no filters, no subtitles burn-in, no exotic codecs; API is low-level |
| Desktop only | FFmpeg in the Tauri app, engine stays on disk | 0 in the browser | everything FFmpeg does, with hardware encoders | not available on phones or to non-Windows browsers |

## Recommendation

Do **not** install ffmpeg.wasm: its core is GPL-2.0-or-later, which this project's
licence rules exclude, and the 31 MB runtime download fails the "fast site" goal.

For browser video, use **WebCodecs with an MIT muxer** for the common cases
(H.264/VP9 MP4/WebM at chosen resolution and bitrate), keep desktop FFmpeg for
everything heavier, and mark video tools accordingly in the registry. WebCodecs
needs a DECISIONS.md entry for `mp4-muxer` before installation, and a capability
probe (`VideoEncoder.isConfigSupported`) with a clear "your browser cannot encode
this" message where it is missing.

## Status

Updated 2026-12-16. `npm view mediabunny` today reports version 1.66.8,
licence MPL-2.0, 12,041,298 bytes unpacked (~11.5 MB). MPL-2.0 is not on this
project's allowlist (MIT, Apache-2.0, ISC, BSD family), so Mediabunny stays
uninstalled.

Shipped (2026-12-14): WebCodecs + `mp4-muxer` 5.2.2 (MIT) power the
video-convert-browser tool; verified in real Edge with ffprobe (see
scripts/video-check.mjs).

Trade-off: mp4-muxer is deprecated in favour of Mediabunny, but it stays for
now. It is MIT (on the allowlist), already installed, and the browser video
path was verified end to end in real Edge. Migrating would add an MPL-2.0
dependency (~11.5 MB unpacked) that needs the owner's explicit approval,
rewrite the muxing calls for no user-visible gain, and trade a working,
verified library for an unverified one. The migration becomes worth it only
when mp4-muxer stops receiving fixes or a capability we need appears only in
Mediabunny. Nothing breaks by staying on mp4-muxer today; re-check this
decision if a scheduled `npm view` shows a new major of either package.

## Re-check 2026-12-25

Mediabunny's licence was re-read from the npm registry (`registry.npmjs.org/mediabunny/latest`):
version 1.66.8, licence **MPL-2.0** — still outside this project's allowlist
(MIT, Apache-2.0, ISC, BSD). mp4-muxer (MIT) stays. Nothing to migrate.
