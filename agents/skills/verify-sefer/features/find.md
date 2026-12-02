# Find

A person searches their project's text, and its source and reference texts.
Each result shows in place as the same card Key terms uses, so it can be read
and edited where it is, and a replace term lets them change matches one click
at a time.

## Sub-features

- `search` a query over the project, results counted.
- `replace` a replace term; each result card replaces its first remaining
  match per click, in reading order. There is no Replace all.
- `open` the card's title opens the place in the editor.
- `regex` the Regular expression switch, shown only in Tech and project
  manager mode.

## How to get to it (user POV)

- The sidebar's Find, or `/project/<slug>/find`.
- `?q=<text>` fills the query.
- Settings › Appearance › "Tech and project manager mode" (or type "tech" in
  the palette) shows the regex switch.

## Driving it with agent-browser

Preconditions:

- A `verify:launch` instance and `--session verify`. The fixture is enough.
  Jude 1:14 in `small-nt` holds "thousands" twice, which is the case for
  `replace`.

- **Search.** Open `/project/small-nt/find?q=Blessed&fixture=1` (small-nt
  resolves cold). The element with `[data-count]` reads a number above `0`.
- **Replace.** Search `thousands`, then fill
  `[data-testid=find-replacement]` with a word. Only then does the card show
  `[data-card-action=replace]` ("Replace with “…”"). Click it once: the verse
  reads "<word> and thousands" and the card stays. Click again: both are
  replaced and the card drops out of the results.
- **Open.** Click a card's `[data-card-title-link]`: the editor opens at that
  verse.
- **Regex.** The "Regular expression" button is absent from the query row
  until Tech and project manager mode is on, then present.
- **Proof.** Screenshot the card before, after one click and after two, and
  record `data-count`. `errors()` is `[]`.

## Gotchas

- `[data-count]` is `0` while a search runs; wait for it to settle.
- Typing in the query box searches as you go; the URL may lag the box.
- An empty replace term shows no Replace button: it never deletes a match.
- Reference searches (`scope=reference`) are read-only and show no replace
  field.

Walked 2026-12-01: `search` and `replace` (Jude 1:14, two clicks). `open` and
`regex` not walked with this file.
