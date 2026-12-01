# Findings, project analysis, and fixes

Galley produces diagnostics in the same call that produces structure. This is where they go, and what may be done with them.

## The sinks, as they now exist

| sink                      | who                                                                                                          | when                                                                                            | code                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 1a · editor inline, Onion | the editor's lint recipe                                                                                     | synchronously, every keystroke, from the current state's analysis                               | `packages/editor`                                       |
| 1b · editor inline, Sous  | `sousField`, pushed in by `showCorpusFindings`                                                               | when ProjectAnalysis publishes — never on the keystroke path                                    | `packages/editor`, fed from `src/app/ui/BookEditor.tsx` |
| 2 · Findings, per book    | `fromAnalysis(bookId, analysis, stamp)`                                                                      | off the keystroke path for other books; from the editor's own analysis for the instantiated one | `src/core/findings/`                                    |
| 3 · ProjectAnalysis       | `census`, `findings`, `findingTotals`, `crossBook`, `crossBookOf`, `watch`                                   | debounced ~150 ms after a publish; once per project open                                        | `src/core/analysis/`                                    |
| 4 · Observability         | `note('book.analyze', …)` with `book.id`, `analysis.diagnostics`, `analysis.errors`; a `corpus.publish` span | per analysis; per publication                                                                   | inside ProjectAnalysis                                  |
| 5 · Fixes                 | `preview(finding, book, analysis)`                                                                           | on demand, per finding                                                                          | `src/core/fixes/`                                       |

Sink 4 carries counts and codes only. A diagnostic's message quotes the document, so it lives in sinks 1, 2 and 5 and never in telemetry.

### Why sink 1 has two halves

The editor can recompute Onion's diagnostics for free — it already parses the document on every keystroke, and rebuilding the marks from the current state is what makes an inline mark structurally unable to be stale. It can recompute nothing of Sous: a corpus finding is a judgement about the project, produced by a whole-corpus publication that happens ~150 ms after the reader stops typing. So the two halves flow in opposite directions and meet at one `linter`:

- **Onion** is pulled, synchronously, by `findings(state)`.
- **Sous** is pushed, by `BookEditor` — which already holds the one `book.changes` subscription and already calls `projectAnalysis.supply` — on every `ProjectAnalysis.watch()` event. It asks `crossBookOf(bookId)` for this book's share and drops anything `stale`, so only findings stamped with the revision on screen are handed over.

`sousField` then enforces the same rule from the other side: **any document change empties it**. Nothing maps a corpus offset through a `ChangeSet`, because the result would be an underline in a plausible but unmeasured place — exactly the failure the two stamps exist to prevent. The next publication refills it within the scheduler's quiet window, and until then the reader sees Onion's marks alone.

The field is declared to the linter through `needsRefresh`, not through `forceLinting` alone. CodeMirror's lint plugin schedules a run on a document change and `force()` only shortens a run it has already scheduled — and a corpus publication arrives _after_ that run finished, by construction. `needsRefresh` is what makes a second, document-independent source legal at all.

Both halves are drawn by the one `linter`, so there is one set of marks, one popover and one keyboard order over them; the left-edge marks (`findingMarks`, [editor](editor.md#diagnostics-sink-1)) and a verse number's menu read the same set. `source` is what distinguishes them for a reader: `onion/<code>` or `sous/<code>`. Only the Onion half carries an action — `fixes.preview` refuses a Sous finding `NotEngineFix`, and offering a button that always refuses would be a lie in the interface. The action applies through the bound view, which is `book.fromView`, which is the one write path: Undo, Save, Recovery and the panel all hear the receipt. It re-analyzes the live document first and discards the edits if the engine stamp moved.

## The one shape

`Finding { id, bookId, severity, code, producer, message, details?, described?, from, to, stamp, engine, fix?, expected? }` — `src/core/findings/finding.ts` is the only place either producer is translated into it.

- `severity` is `error | warning | info`. Onion's `hint` folds into `info`; a code that says nothing at the document's declared `\usfm` version (and the whole `form` category) is **dropped**, so the census counts stay honest.
- Sous carries no severity ladder at all, so Sefer's presentation policy is stated once in `corpusSeverity`: Hygiene is an error (a control character or a conflict marker is a defect in the file), Presence is a warning, everything statistical is info.
- `code` is the catalogue name for Onion (`unknown-marker`) and `sous.<lane>[.<class>]` for Sous (`sous.hygiene.C0Control`, `sous.convention.Rarity`).
- `id` is `producer:bookId:code:from-to`. **Row indices are not durable identities** — the next publication renumbers everything — so identity is semantic, and two rows with the same code at the same span are one finding.
- `from`/`to` are UTF-16 offsets into the text the stamps name, exactly as the engine reported them. Nothing shifts an offset. A Sous publication whose `coordinateSpace` is UTF-8 is dropped whole rather than mixed with UTF-16 findings.
- `message` is plain panel text; for a Sous finding it is the headline, and `details` and `described` are its second tier ("What a Sous finding says", below).
- `fix` is a **pointer** (`{ kind: 'engine', diagnosticIndex }`), not the edits: a panel of four hundred findings resolves none of them.
- `expected` is the number an Onion ordering finding expected, the catalogue's `expectedNumber` aux (`chapter-duplicate`, `verse-duplicate`, `verse-out-of-order`, `verse-gap`, `missing-verse-one`…): "verse 3 repeats the verse at 3; expected 4" is span "3" (the span is the number itself) and `expected: 4`. It is what the message's `{aux}` is filled from, carried as a number so a caller can act on it without reading the message or the text. Nothing in the app reads it today (the Triage verse numbers workflow's Renumber did, until the tutorials and workflows were removed on 2026-12-01).
- `Finding` carries no Address. A chapter:verse address is only derivable from a table of contents, and one from another revision names the wrong verse with total confidence — so `navigateTarget(finding)` returns only the book and span, and a label comes from `shell.location.addressAt`, which names a place only when the analysis it is handed matches the finding's engine stamp.

## Freshness

Two stamps, two scopes. `stamp` is the Book's `SourceStamp`: within one Book's lifetime the revision decides, and `stale(finding, book)` is the check a panel makes before navigating. `engine` is the `EngineStamp` (the engine's xxh3 hash plus length): it survives across Book lifetimes and is what `Fixes.preview` reads before it will touch text. Length alone never decides.

`ProjectAnalysis.fresh(bookId, stamp)` answers whether the held analysis is the one for that stamp. A book with no analysis reports zero counts in the census — read `fresh` to tell that apart from a clean book.

## What ProjectAnalysis holds

One project's worth of stamped, disposable analyses, plus the last Galley publication. It exists because a translator must not have to open sixty-six files to learn whether the project has errors (vision §11.1), so `attach(project)` analyzes **every** book once at project open and registers each as a corpus target.

It takes **one** service, `Galley`. The per-book `analyze` and the whole-corpus `update`/`remove`/`publish` are two halves of one handle in this process, and they were only ever two services because they used to be two processes; the `CorpusEngine` port and its native implementation are both deleted. Every engine call here is synchronous, which is what lets a debounced publication guard itself with a revision checked once on entry: JavaScript cannot run a keystroke handler in the middle of a wasm call, so nothing can move underneath one. See [Galley](galley.md). A refused publication **retains**, exactly as a refused parse does: the note is recorded, the previous snapshot stands, and the next pass registers the book again.

- `attach` subscribes to every `book.changes` and to `project.changed` (a seat swap replaces the object holding the canonical text, so the old subscription is dead). A change marks the book stale and arms one scheduling fiber.
- **One fiber, not one per book.** It waits for ~150 ms of quiet (or 1 s from the start of a burst), then re-analyzes every pending book and publishes the corpus **once** — `publish()` is whole-corpus and a snapshot replaces the previous one entirely, so per-book publication would judge the corpus n times for one gesture.
- The instantiated book is never analyzed twice: the editor hands its current parse in through `supply(bookId, analysis)`, which composition wires. The scheduler then owes that book only its corpus registration. A supplied analysis is used only if it still `describesExactly` the Book's text.
- An engine refusal **retains**: the last analysis stays, the entry stays stale, `note('book.analyze', 'failed', …)` records it; a refused publication is `note('corpus.publish', 'failed', …)`. A failed refresh never reports a clean project (vision §11.4).
- `findings()` is memoised until something changes; `crossBook()` is the Sous half alone, and `crossBookOf(bookId)` one book's share of it. The Sous half is converted a book at a time, only when something asks (`corpusReader`): a publication on every keystroke used to convert — and format, through IntlMessageFormat — every finding in every book for a list nothing showed. The badges read `findingTotals()`, counted from severities without converting; a finding's `message` and `details` are formatted the first time they are read; and the shell holds no list, only which publication it is on, so the whole list is built when the Findings panel or a finding command asks for it.

Filtering and grouping are presentation policy. `findings.ts` orders findings by book (project order), then severity, then position; hiding a category is the shell's business and does not alter analysis truth.

## Filters and views

`src/core/findings/filter.ts` is that presentation policy, written as pure functions over the one shape — no Effect, no Solid, no host. It is in core because it is a total function over `Finding` that a satellite panel, a diff view or a headless report would want identically; it takes the freshness answer as a callback (`isStale`) because only the shell holds the Books.

- `applyFilter(findings, filter, isStale?)` is **subtractive only, and never re-orders**. The caller's order is `list`'s order, and a filter that re-sorted would quietly override it. `isStale` is consulted only when `hideStale` is set, so the default panel pays for no freshness checks.
- `FindingsFilter` has two kinds of field. `severities` and `producers` are allow-lists (absent = hidden). `books` and `codes` are `null` for "no restriction", which is **not** `[]` — an empty list matches nothing, and the helper honours that literally; the chip row normalises a set the reader has emptied back to `null` so the UI cannot strand them on a blank screen.

**A filter never deletes a finding.** Nothing on the panel writes to `ProjectAnalysis`; the census, the inline marks and the corpus counts are untouched by a chip. The header therefore always reads "N of TOTAL shown", so a filtered panel can never present as a clean project (vision §11.4), and stale rows are dimmed with their badge rather than dropped unless the reader asks.

What persists and what does not (vision §11.4: "category and severity filters should be persistent user preferences"):

| part                                              | where it lives                                                   | why                                                   |
| ------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------- |
| `severities`, `producers`, `hideStale`            | `findings.filter` in Settings, declared in `src/app/settings.ts` | lasting choices about how someone reads               |
| `text`                                            | a session signal on `/findings`                                  | a remembered text filter presents as an empty project |
| `books`                                           | a session signal                                                 | a remembered book set hides the book you just opened  |
| the view (by book, by code, by severity, or flat) | a session signal                                                 | a way of looking at what is on screen now             |

`findings.filter` is a `Schema.Struct`, and the Settings form draws one widget per `kind` (`boolean | string | number`) — so the key is registered in `shellKeys` but deliberately left out of `shellSettings`. Its editor is the panel's own filter toolbar (`src/app/ui/panels/FindingsFilters.tsx`), which seeds from `Settings.get`, writes through `Settings.set` on every click (no debounce — a click is a deliberate act) and stays live on a fiber over `settings.changes`, exactly as `ProjectContext` does for `editor.preferChapterView`.

Core cannot navigate. `navigateTarget` returns a value; the shell calls `project.instantiate(bookId)`, mounts a view and scrolls the semantic span into place. The span stays exact even when visual mode hides the markup it covers (vision §11.3) — a presentation anchor is the view's decision, never a substitution here, because the same span is what a fix would edit.

## The page

`/findings` is sink 2 on screen: `src/app/ui/panels/FindingsPanel.tsx`, `findingsFeed.ts` beside it, the filter toolbar above, and nothing else.

**It is the Find multibuffer — the same component, not a lookalike.** Will, 2026-09-15: _"it must be the SAME consistent multibuffer the reader already knows from Find."_ The purpose is that a reader scanning a place sees everything that might be wrong there in one go, with the workflow they already have from searching. So a finding is not a row: it is a line in the header of the CARD for the verse it falls in, and the card is `ExcerptCard` under `ExcerptList` over `createExcerptFeed`, with the same body (the editor's own reading of the range), the same verse numbers, the same context either side and the same context control, no section headers, the same windowing (`primitives/VirtualList`), and the same Edit-as-satellite over the canonical Book. The page adds nothing to the card but a card spec (`excerpts/cardSpec.ts`) and an outline spec: its marks are `toned` by severity, its USFM switch is offered `when` a finding sits in markup, it has no way out to the editor (`open: none`), and its slots are the severity badges (`info`), the finding lines (`notes`) and Fix (`actions`). Everything else is `excerptCard`'s default — what Find does.

**The sidebar is the book picker, not an outline.** Will, 2026-12-01: the sidebar must be the main Bible picker, with the project's book names, not a list of raw codes. `FindingsSidebar` hands `workspace/BookPicker.tsx` — the component `ProjectSidebar` draws — only the books and chapters holding a shown finding (front matter as an Intro tile), each wearing its count, and a book or tile press scrolls the list to its first card in whichever view is on. It does not filter: the Books dropdown does that.

**An occurrence remembers its finding.** `findingsFeed.ts` turns each filtered finding into an `Occurrence` carrying the `Finding` itself, and `core/excerpts` hands the very objects back on `Excerpt.hits` — so a card is asked what it is about rather than re-matching offsets, which is the arithmetic that silently answers "the wrong ones" when two findings share a span. `group` then does what it does for Find: one excerpt per TOC unit, ± the context setting, per-book groups with counts.

**A mark is coloured by severity.** The body is the projection with each finding's span marked, through `ExcerptCardProps.markTone` — the semantic `surface-error` / `surface-warning` pairs, deliberately not `surface-highlight`, because a highlight is a place in the text and a severity is a judgement about it. The keyboard cursor's ring is Find's ring, added on top of whichever mark it lands on.

**A card reads like every other card: what it is at the top, what to do at the bottom.** The header holds the place and the severity badge (each severity, when a card mixes them), a code icon when a finding sits in markup, and "stale"; a line per finding under the title row, inside the header's border, says the code and why; the footer holds Fix. There is no Go and no Open in editor on a finding's card — the context steps widen it to the chapter, and Enter on the current card opens the editor.

**A finding inside markup keeps the verse as its body.** A span that produced no mark in the projection has no character in the reading — it is inside a marker name, an attribute, a control character — which is the same answer `quote` gives as `projected: false`, read off the excerpt's own marks rather than by projecting a second window. Such a card offers a code icon among its header actions: it switches that card alone to USFM, where the span is marked — the switch every excerpt card has (the spec's `usfm: when`), held in the card's view so it survives scrolling away, and the same icon Review's "markup only" card carries. Off by default: raw USFM is never the card's default body in regular mode; in USFM mode it IS the body, with the span marked, exactly as Find already showed it.

**Grouping is the view, and a section is not always a book.** "By book" is the natural grouping, with a book's FRONT MATTER as its own section above chapter 1 — an excerpt with no verse anchor labels itself "Genesis 0", which is a chapter nobody has, and the card is relabelled "Genesis · front matter". By code, by severity and flat are the same cards under a different header, and a verse holding two codes appears in two sections carrying only that section's findings each — which is why a row's key is `<section>|<sid>` and why `OutlineSpec.rowKey` exists at all. A header's badge counts FINDINGS, never cards.

**A run of identical findings folds.** Consecutive findings in one card with the same `code` AND the same `message` collapse to one line carrying `× N`, which expands on click — seventy-six lines of "\s5 is not a known marker" is a wall, not a report. Purely presentational: the header count, the chip counts and the census are untouched.

**The filters are dropdowns, in one row.** Severity, Producer, Books and Codes each fold into a Popover; the text filter and "Hide stale" stay inline, because a text filter is the control a reader reaches for without planning to and a search box behind a menu is a search box nobody uses. Each trigger says what its group is narrowed to and wears the brand tint when it is hiding something — a folded filter that does not say it is filtering is exactly how a reader comes to believe a project is clean.

**`?code=` and `?pattern=` are accepted, and neither is authoritative.** `/inventory` links here with "the other sites of this convention"; the link was already being sent and was silently dropped, because a route that does not validate a search param does not receive it. `code` seeds the Codes filter — a seed, not a lock. `pattern` is different and deliberately is NOT a `FindingsFilter` field: it is an address another screen hands over for one visit, not a preference anybody sets, so it narrows the list the page calls "all" and the header's "N of TOTAL shown" stays honest about the question that was asked. A banner says the list is narrowed and offers the way out.

**A Sous finding carries what its sentence compares.** `Finding.comparison` (`src/core/findings/compare.ts`) is kitchen's own queries for the message (`described.queries`, `sous-messages.md` "Queries"), passed through whole when there is a `this` query among them and absent otherwise (hygiene, presence, source copy, the lengths). Each query has a purpose — `this` (the form here), `alternative` (what the reader might write instead), `others` (the comparison the details name) — and is either a literal (needle, `caseSensitive`, `wholeWord`) or a Unicode regex kitchen built from escaped marks and fixed classes (a class beside a mark, a case after one). Sefer writes none of them and keeps no probe of its own. The line carries a magnifying glass (`SearchDialog`) that shows them as lists without leaving the page ([search](search.md), "Asking from another screen"). The searches read the verse text, not the stream Sous measured, so their counts are close to the sentence's rather than promised equal: on en_ulb GEN 48:20's `'.` is 3 and EXO 38:26's `—\p{Nd}` is 2, as their sentences say, while JOB 12:23's `he` is 6,940 against the sentence's 6,889.

**A card's reference is derived, or there is no card.** An excerpt exists only because a parse of the text the finding was measured in placed it, so "Philemon 1:4" on a card is a fact. Nothing here ever guesses a verse: a chapter and verse from another revision would name the wrong place with total confidence, which is the failure the two stamps exist to prevent.

**Fix is offered only where it can be honoured.** The button appears on the line when the finding carries a `fix` pointer, and pressing it computes `fixes.preview` on demand — a page of four hundred findings resolves none of them until someone asks. A preview computed from text the book has since moved past is refused (`Stale`), and `fixes.apply` goes through `book.apply`, the one write path, so a fix from this page is the same event a fix from the editor is. A book nobody has opened has no Book to apply to, and the page says so rather than failing quietly.

**The keyboard cursor walks cards, and only once it has been moved.** The arrows step (no `j`/`k`), Enter opens the card's first finding in the editor, and the card the cursor is on wears Find's ring. Until the reader presses a key there is no current card: the ring and the scroll belong to a gesture somebody made. The cursor is LOCAL to this route, deliberately — the shell has its own findings cursor over the unfiltered list (`editor.findings.next` walks the whole project, which is what that command means), and a cursor here that honoured the filter but shared that state would make the palette command jump according to a filter it never mentioned.

**A helper is waiting for core.** `foldRuns` (the identical-run fold) is a pure function over values core already owns and belongs beside `quote`; it lives in `findingsFeed.ts` until a pass is allowed to edit `src/core`.

**The list opens at the top, and Edit opens a card.** Both were broken here and on `/find` in exactly the same way until 2026-09-16, because both are one component: the list arrived scrolled 8,154px down, and a card asked to edit sat on "Opening…" for ever. Neither was about findings — the two causes are the measurement and the reconciliation of `primitives/VirtualList`, written up in [the UI layer](ui.md#the-multibuffer-virtual-core-and-why-not-solid-virtual).

## What fixes can and cannot do

Sefer writes no USFM transformations. Onion attaches the edits to the diagnostic that found the problem, and `src/core/fixes/fixes.ts` only carries them to `book.apply(changes, 'fix', trustedBy('fix'))` — the one write path, so Undo, Save, Recovery and the panel all learn about the edit.

- `preview` refuses `Stale` unless the analysis `describesExactly` the Book's current text **and** matches the finding's engine stamp **and** the diagnostic at that index still carries the same code. Three checks because they catch different mistakes; a same-length edit passes a length check alone.
- `applyFix` refuses `Stale` if the Book's revision moved since the preview.
- Whether the edit is admissible at all is the Book's business: an editor-backed Book runs its phases, and a fix that would break structure is refused by the rules, not by a check here.
- `formatBook`/`applyFormat` are the same machinery over the engine's whole-book transaction — see [Format](#format) below.
- Sous findings never carry edits — they measure. `preview` refuses them `NotEngineFix`, and sink 1 offers them no button for the same reason.
- Inside the editor the door is the bound view, not `Fixes.applyFix`: the lint recipe's own `applyFix` (`packages/editor/src/recipes/lint.ts`) dispatches the engine's edits with `trusted.of('lint-fix')`, and because the view was bound with `dispatchTransactions: (trs) => book.fromView(view, trs)` that IS `book.apply` — the same phases, the same receipt. The freshness check is the engine stamp rather than the revision: the editor re-analyzes the live document and compares hashes, so a same-length edit made while the tooltip was open is caught. `preview`/`applyFix` remain the door for a surface with no view, which is the panel.

## Format

`format.book` and `format.project` apply **the engine's** whole-book transaction, and Sefer writes no part of it. Engine-asks item 1 landed in scripture-kitchen v0.1.0; `Fixes.FORMAT_DOOR` and its refusal are gone.

`Fixes.formatBook(galley, book)` calls the module's `formatEdits(text, opts)` and hands back a `FormatPreview { bookId, changes, stamp, empty }`. `Fixes.applyFormat(preview, book)` puts the changes through one `book.apply(changes, 'format', trustedBy('format'))` after checking the Book has not moved since the preview — the same staleness rule a fix preview obeys, for the same reason: the offsets would otherwise land in text nobody looked at.

It is a `FormatPreview` and not a `FixPreview`. Format is not a repair offered at a site and there is no finding behind it; giving it a fabricated `Finding` so it could share a type would be a lie in the shape of a convenience. What the two do share is the vocabulary a caller needs — the changes, and the stamp that says which text they are offsets into.

**"Already formatted" is now a sentence Sefer can say honestly.** `FormatPreview.empty` is what the formatter had nothing to do; the command reports it rather than applying an empty transaction, which would spend a revision and an Undo step on nothing.

### Why edits, and not the formatted document

The module also exports `format(text, opts)`, which answers the whole rewritten string. Sefer deliberately uses `formatEdits`:

- **One Undo step that a reviewer can read.** The edits go through the Book as ONE transaction — one revision, one receipt for Save, Recovery, ProjectAnalysis and the panel. A replaced document would undo correctly too, and would appear in a diff as a single change covering every character in the book.
- **The Book still judges it.** An editor-backed Book runs its phases over the changes like any other write. The origin is trusted, so the keyboard guards stand aside the way they do for a fix-it, but nothing skips the one write path.

`format.project` runs the same call across books through `MultiBook.runAcrossBooks('format', …)`: one `apply` per book with origin `project.format`, which the editor-backed Book isolates in its history — so Undo takes back that book's share of the operation and nothing the reader typed around it.

### Why there is still no formatter in Sefer

Unchanged, and worth keeping written down. `onion::format` merges **two** edit sets — the lint rows flagged `formatter` in the catalogue, and the FORM channel (`Severity::Form`) that `lint` never reaches — colliding them by row order, first writer wins. Sefer can see the first half and cannot see the second at all, so a TypeScript pass would reproduce half of format and silently diverge on the rest. Two formatters that disagree about scripture is the worst bug available here.

The options are not offered either. `FormatOpts` has a dozen switches (`verse_breaks`, `collapse_blank_lines`, `block_marker_own_line`, `remove_markers`, `repairs`…) and Sefer passes none of them: the engine's own defaults are what "Format" means, and choosing among them is a settings surface nobody has designed. `src/core/galley/format.ts` types all of them, so the day someone designs it the plumbing is one object.

## Overlay

"Match formatting from source" in the UI; **Overlay** in the [glossary](../glossary.md). Where Format consults no other text, an overlay carries a source Resource's paragraphing onto this project's book: `Fixes.overlayBook(galley, book, sourceText, opts?)` answers a `FormatPreview` from the engine's overlay doors (Sefer decides nothing about where a paragraph goes), and `Fixes.applyOverlay` writes it with origin `overlay` — never `format`, so history, the save status and the trace say what changed the paragraphing.

Three commands, one implementation (`src/app/commands.ts`):

| command           | scope                                                | writes                                                                                   |
| ----------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `overlay.chapter` | the chapter at the cursor (`{ scope: { chapter } }`) | one `apply`, one Undo step                                                               |
| `overlay.book`    | the focused book (also the toolbar button)           | one `apply`, one Undo step                                                               |
| `overlay.project` | every book the source also has                       | `MultiBook.runAcrossBooks('overlay', …)`: one `apply` per book, origin `project.overlay` |

- **The source is the first resource bound under the `source` role**, read through `Library.readBook`. Never a `reference`: a reference is read beside the text, not a shape to take. A project with two sources bound needs a picker these commands do not have yet.
- **No preview, no confirm.** Undo is the preview: the thing to judge is the result in the reader's own editor.
- **The page does not move.** The write runs inside `withoutScrolling`, the same guard that keeps Undo from throwing the reader out of a footnote.
- **What it leaves is shown.** An overlay inserts inside-verse blocks empty on purpose — where a verse's text splits is unknowable across languages. After the write the reader is taken to the first such block at or after the cursor (within the chapter, for `overlay.chapter`), `editor.annotateEmptyParagraphs` is turned on if it was off, and the report says both.

## Sous's new lanes

v0.1.0 gave Sous two more rule codes and two more channels, and `corpusCode`/`corpusSeverity` in `src/core/findings/finding.ts` name all of them:

| wire                    | code                                          | severity  | on by default |
| ----------------------- | --------------------------------------------- | --------- | ------------- |
| `Presence`              | `sous.presence.Missing` / `.Extra` / `.Empty` | `warning` | yes           |
| `SourceCopy`            | `sous.source-copy`                            | `info`    | **no**        |
| channel `LetterRun`     | `sous.convention.LetterRun`                   | `info`    | yes           |
| channel `SentenceStart` | `sous.convention.SentenceStart`               | `info`    | yes           |

Presence is a `warning` because a verse coverage gap is usually real and occasionally deliberate; everything statistical stays `info`. Source-copy is off in the engine's defaults because a borrowed proper name would otherwise be a finding in every verse that carries one, and turning it on needs references registered with their text — `Galley.wordlessReferences()` counts the ones that were not.

The two new channels are convictions like any other and reach `/inventory` through the same pattern table; see [Character inventory](inventory.md).

## What a Sous finding says

```text
describeFinding(finding, pattern, { siteText: "He", bookCount: 66, bookName, patternBooks, snapshot, before })
  → { id: "convention.casing", params: { word: "He", usualWord: "he", … }, queries: [ … ] }
headline  “He” is capitalized here; this project writes “he” (6,889 times).
details   Of its 6,893 uses in the middle of a sentence, this form appears 4 times, in 3 of 66
          books. After [;], the next word is lowercase 4,367 of 4,891 times.
```

Kitchen decides why a squiggle fired and names it as a message id with parameters (`sous-messages.ts`); its English catalog (`sous-messages.en.json`, ICU MessageFormat) is the wording, a headline and details per id. `src/core/findings/messages.ts` is Sefer's only formatter: one `intl-messageformat` per id and tier, cached, locale `en`. Sefer writes no finding sentence of its own, and every Sous kind — hygiene, presence, source copy, length and every convention channel, `BookRate` included — goes through it. The `code` is unchanged (`sous.convention.<Channel>`).

- **One headline.** A site matching several rows names only its finest pattern, and only that pattern is described. The reasons list is no longer printed.
- **The words come from the text.** The engine keys a word by hash, so `corpusReader`'s resolver hands back the published text with each book (`PublishedBook.text`, the held analysis the publication measured) and `siteText` is its slice at the finding's UTF-16 span. The same resolver names a book for `BookRate` (`PublishedBook.name`, through `bookName` in `packages/text/src/location/bookName.ts`).
- **Two tiers.** `message` is the headline: one fact, and at most one alternative the reader might write. `details` is the supporting numbers — what is usual, how often, where — and the Findings panel shows it behind a "Why?" on the line, opened per line in the card's view like a folded run. The editor's squiggle popover shows the headline only.
- **Marks are keycaps.** The catalog wraps every mark it quotes in `<g>`, because `“"”` cannot be read. `render` gives plain text with the tag dropped and the mark kept (`message`, `details`: tooltips, the text filter, the fold's identity); `renderRich` hands each mark to the caller, and `SousSentence` (`src/app/ui/panels/`) draws it as a `Kbd`. The editor's finding popup draws the same parts through `sousSentenceNode` beside it — plain DOM with `KBD_CLASS`, handed to the editor as `CorpusFinding.renderMessage` — because a plain-text "after . here … the word after .." reads as a doubled full stop: the mark, then the sentence's own. A screen renders rich from `described`, never by parsing `message` back.
- **The context is complete.** `bookName` is the display name ("all in Isaiah"). `patternBooks` is kitchen's `booksByPattern(snapshot)`, built once per publication by `corpusReader`, so a two-book spread is named rather than counted. `snapshot` is the publication, which answers `before`: for a Casing finding only, `PublishedBook.mask` (the book's `verseText` mask through `GalleyService.mask`, asked for once per book and ignored when its source length is not the published text's) supplies the last few kept spans before the word, and kitchen's `markBefore` reads the mark from that reading with the markers out — a raw `\q2` between `;` and `He` would read as a digit.
- **Queries run on demand.** `described.queries` is kitchen's searches behind the message (`Finding.comparison` above). Nothing runs them until the reader opens the magnifying glass.
- Both tiers quote the document, so they stay panel text and never reach telemetry.

## Proofreading settings

Settings has a Proofreading card (`src/app/ui/SousSettingsPanel.tsx`) generated from kitchen's `SOUS_SETTINGS`: grouped by kitchen's `group`, each row kitchen's label, its plain description above the control, the control by `kind` (switch; number within its range; a share-bp shown as a percent), the default and a reset, and one Reset all. Sefer's only copy is the three group headings (`SOUS_GROUPS`, typed `satisfies Record<SousSettingGroup, …>`).

They are stored globally, like every other preference, as one key (`sous.settings`) holding only the values the reader changed. `sousValues` fills the rest from kitchen's defaults and ignores a stored value that no longer fits its key's kind or range, so a setting kitchen adds or drops needs no migration.

`ProjectContext` hands the engine the whole set before any project attaches, and on every change calls `galley.setSettings`, then `ProjectAnalysis.rejudge()`: the publication judged under the old settings is dropped, every book is marked stale, and the scheduler's one debounced pass re-analyzes and republishes once — the path an edit takes. The stores are told at once, so no screen keeps showing findings from the old settings while the pass runs; the snapshot id hashes the whole config, so the engine reuses nothing judged under it either.

## Suppressions: "this is fine"

A reader can answer a Sous finding three ways, narrowest first (`src/app/ui/panels/SuppressActions.tsx`): **Fine here** on the line, and behind More **Always allow “…”** and **Turn off “<check>”**. Each raises a toast with Undo. The plan and the reasoning: `planning/items/2026-10-06-project-state-and-suppressions.mdx`.

| Answer             | Saved as                                                                      | Where                                                         |
| ------------------ | ----------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Fine here          | kitchen's site identity, `v1:s:<verse>:<flagged text>:<ordinal>`              | `.sefer/sous-chef-suppressions.json`, `here`                  |
| Always allow “…”   | kitchen's pattern identity, `v1:p:…`; the check still watches everything else | the same file, `everywhere`                                   |
| Turn off “<check>” | the check's switch (`checkSwitchOf`, `src/app/sousSettings.ts`)               | the proofreading settings, which are global, so every project |

**Names, not offsets.** The identities are kitchen's (`@wycliffeassociates/scripture-kitchen/sous-identity`, re-exported through `#core/galley`; contract in kitchen's `sous-messages.md`, "Stable identity"). Sefer supplies the verse as galley spells the unit it is in (`formatReference` of `addressAt` at the unit's start) (`GEN 1:2`, a segment `GEN 1:3a`, a bridge `GEN 1:1-2`, a list by its hull, text before verse 1's tile by its chapter, `PSA 3`, the introduction `GEN 0`; since 0.1.21 a heading belongs to the verse it introduces, so a suppression saved earlier on a finding inside a heading shows again), and counts the ordinal over the verse's raw USFM, never a reading text: raw text cannot be redefined under a saved identity, and a miscount only ever shows a finding again. So an edit elsewhere in the verse leaves a suppression alone; editing the flagged text, renumbering the verse, or adding the same text earlier in it brings the finding back. Whatever these strings say is saved, so their format is fixed.

**One split, read by everything.** `corpusReader` (`src/core/findings/finding.ts`) splits each book into shown and suppressed, so `findings()`, `crossBookOf` (the editor's squiggles) and `findingTotals` (the bell) agree. A finding's keys (`Finding.suppression`) are computed when first read; with nothing suppressed, nothing computes them and the counts still come from severities alone. `ProjectAnalysis.setSuppressions` applies a set, `suppressed()` lists what it hides, and the panel's "N marked fine" shows them with Show again (Stop allowing, for one allowed everywhere).

**Read, written, pruned.** `src/app/suppressions.ts` reads the file when a project opens, before `attach`, so the first publication is already filtered; writes it atomically through `src/core/project/deviceFile.ts` (key-term approvals use the same helper); never saves over a file it could not read; and prunes a `here` entry once its verse no longer holds the flagged text at that ordinal. Pruning decides on the TEXT, never on whether a finding still fires: a check switched off hides findings whose text is still there. `everywhere` is never pruned. A change is the shell event `findings.suppress`.

**Not yet:** lint (Onion) findings, which have no identity until kitchen ask 15; a note saying why; sharing with the team (`.sefer/` reaches no commit, zip or teammate).
