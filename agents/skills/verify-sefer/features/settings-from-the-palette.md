# Settings from the palette

Every row of the Settings page can be changed from the command palette, in a
row drawn by the setting's kind. A person types part of a setting's name
("empty par", "dark", "lang", "zoom") and gets a switch row ("Show empty
paragraph markers" with a switch at its end), a segmented row ("Display mode"
with sun-moon, sun and moon), a page row ("Change language…" with the current
language at its end) or "Zoom: change in Settings". These stay out of the list
until two letters are typed, except "Open books one chapter at a time", which
is listed with nothing typed.

## Sub-features

- `switch`: a boolean row draws a switch; Enter or a click flips it, the
  palette stays open and the switch redraws. The row is the option, with
  `aria-checked`.
- `segments`: a choice of four options or fewer whose labels are icons,
  swatches or 14 characters or fewer draws a segmented control; ←/→ move the
  choice while the row is highlighted, a click on a segment sets it, Enter
  takes the option the query names ("dark") or else the next. The palette stays
  open. The row's name says the value ("Display mode: Dark").
- `page`: any other choice (Language, Review layout) is "Change language…", "Change review layout…"; Enter
  opens a page listing the options, the current one ticked, filterable; Enter on
  an option applies it and closes the palette; Backspace in the empty field or
  Escape goes back to the list with the query restored.
- `open`: a number or text row opens Settings with that row focused.
- `one-chapter`: "Open books one chapter at a time" is listed unasked and also
  flips the open book between one chapter and the whole book.
- `gating`: Advanced and Network rows only while advanced settings are shown.

## How to get to it (user POV)

- ⌘K (Ctrl+K) anywhere, then type two letters or more of a setting's name or
  of one of its options, in any order.

## Driving it with agent-browser

Preconditions: the fixture open (`/projects?fixture=1`, Open project). Rows
carry `data-row` (`action`, `switch`, `segments`, `page`).

1. Switch: `press Meta+k`, `type '[data-testid="palette-input"]' "par empty"`;
   the row "Show empty paragraph markers" has `aria-checked="true"`. `press
   Enter`: the palette is still open and the row reads `aria-checked="false"`.
2. Proof: Escape twice, `press Meta+Comma`, `snapshot -s
   '[data-setting="editor.annotateEmptyParagraphs"]'` shows the switch
   `checked=false`. Flip it again from the palette with Settings open: the
   page's switch follows without leaving the page.
3. Segments: type "dark", Enter; `get attr html data-theme` is `dark` and the
   palette is still open. `press ArrowLeft`: the row's `aria-label` reads
   "Display mode: Light" and `data-theme` is `light`. Type "diff col": the
   row draws two pairs of dots; ArrowRight sets `data-diff-palette` on `html`
   to `blue-orange`.
4. Page: type "lang", Enter; the list is the languages, the current one with
   `aria-checked="true"`. Type "fr": only Français. Clear the field and press
   Backspace: back on the list with "lang" in the field. Enter on an option
   sets the language and closes the palette.
5. One chapter: with nothing typed the list has "Open books one chapter at a
   time"; Enter on it clips the open book to its chapter (and the editor bar's
   One chapter switch agrees).
6. Open: type "zoom", Enter; the URL is `/project/<slug>/settings` and the
   Zoom row's minus button has focus.
7. Gating: "save work" matches nothing until "Show advanced settings" has run.

## Gotchas

- Matching is by word starts against the label, the option labels and the
  key's words, so "back up" finds nothing: the row is labelled "Save work
  after".
- "settings" lists every one of them: "Settings" is a keyword of each.
- A reference ("Ps 23") still shows "Go to…" first and Enter takes it.
- ←/→ move a choice only while a segmented row is highlighted; on any other
  row they move the caret in the field.
- Whether a choice is segments or a page is decided in the language of the
  moment: a label over 14 characters in Spanish makes a page of a choice that
  is segments in English.
- Escape: the first clears the field, the next goes back a page, the last
  closes the palette.

Last walked end to end: 2026-12-01, steps 1, 3, 4, 5 and the pointer click on
a segment on the Web fixture, in English and Spanish. Not walked on desktop.
