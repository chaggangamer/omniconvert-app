# Design

## Foundation

`shared/tokens.css` owns the palette, type sizes, spacing, radius and motion; the
brand accents are cyan `#22D3EE` and indigo `#6366F1` on a deep slate `#111827`.
`src/ui/shell.css` lays out the tools shell on top of those tokens. Light and dark
follow the system until the user picks one; the choice lives on `data-theme`.
Contrast stays at or above 4.5:1, focus is always visible, reduced motion collapses
transitions to zero, tap targets stay at 48 px on phones, and the layout works from
360 px phones to desktop.

## Tools shell

One solid primary action per screen. Colour and icons mark actions, file types and
status — never decoration. The home page is a calm drop zone, a short tagline, and
tool cards in a grid: name, one-line summary, no marketing words. Categories are
tabs, not pill chips. Tools that are not ready render with a dashed border, a badge
saying exactly why (planned, needs a library, desktop app), and no fake affordances.

The drop zone is a real button: dashed ring, hover and drag-over states, keyboard
reachable. The command palette (Ctrl+K) is a dialog with a combobox input and a
listbox; arrows move, Enter opens, Esc closes, focus returns to the opener.

## Tool pages

The runner renders states, not vibes: empty input shows a hint, running shows a
progress bar with Cancel, stopped says nothing was written, errors say what to do
next, and success offers Copy and Download (never auto-open). A tool that throws is
caught by an error boundary so the rest of the shell keeps working. Selects are custom
listboxes; switches are `role="switch"`; file fields list name and size with a
memory warning before heavy runs. Output panels are shared by every tool.

## Desktop wrapper

The native-jobs screen (`#/desktop`) keeps the older queue layout: inputs beside
output options, persistent default folder, queue rows with status, progress,
warnings, Retry on failure, and Open output folder on success. Theme, language and
accent persist there as before.
