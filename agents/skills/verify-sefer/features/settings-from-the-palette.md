# Settings from the palette

Every row of the Settings page can be changed from the command palette. A
person types part of a setting's name ("empty par", "dark", "zoom") and gets
"Show empty paragraph markers: turn off", "Display mode: Dark", "Zoom: change
in Settings". These commands stay out of the list until something is typed.

## Sub-features

- `switch`: a boolean row is one command that says what it will do.
- `choice`: one command per option not in force.
- `open`: a number or text row opens Settings with that row focused.
- `gating`: Advanced and Network rows only while advanced settings are shown.

## How to get to it (user POV)

- ⌘K (Ctrl+K) anywhere, then type two letters or more of a setting's name,
  in any order.

## Driving it with agent-browser

Preconditions: the fixture open (`/projects?fixture=1`, Open project).

1. Find: `press Meta+k`, `type '[data-testid="palette-input"]' "par empty"`;
   the list has "Show empty paragraph markers: turn off".
2. Toggle: `press Enter`; reopen and type "show": it now reads "…: turn on".
3. Proof: `press Meta+Comma`, `snapshot -s '[data-setting="editor.annotateEmptyParagraphs"]'`
   shows the switch `checked=false`. Run the command again with Settings open:
   the switch flips without leaving the page.
4. Choice: type "dark", Enter; `get attr html data-theme` is `dark`, and the
   Display mode control on Settings has Dark checked.
5. Open: type "zoom", Enter; the URL is `/project/<slug>/settings` and the
   Zoom row's minus button has focus.
6. Gating: "save work" matches nothing until "Show advanced settings" has run.

## Gotchas

- Matching is by word starts against the label, so "back up" finds nothing:
  the row is labelled "Save work after".
- "settings" lists every one of them: "Settings" is a keyword of each.
- A reference ("Ps 23") still shows "Go to…" first and Enter takes it.

Last walked end to end: 2026-12-01, steps 1–6 on the Web fixture. Not walked
on desktop, nor in another interface language.
