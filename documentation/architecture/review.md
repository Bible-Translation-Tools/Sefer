# Review

**One screen for one question: these two texts differ; which do I keep.**

`/review` replaces two screens. Save & Review diffed the editor against the
file and offered Revert; Compare put the project beside a zip and offered
Apply. They had different words for the same things (`baseline`/`working`
against `left`/`right`), two ideas of what a difference is (a verse row against
a line hunk), two inline diffs, and one of them had the file hard-coded on one
side. Will, 2026-09-15: _"yes on one screen"_.

`/history?review=1` redirects here. `/history` keeps the commit
timeline, which is the screen about what HAS happened rather than what is about
to.

- `src/app/ui/review/` — the screen and its two layouts (`InlineReview.tsx` and `inline/`, the
  default; `ReviewReader.tsx` and `reader/`, side by side), the source table.
- `src/core/compare/` — the port, the comparison, the plan, the one write.
- `src/core/galley/diff.ts` — the decision-unit types and the engine door.
- `src/core/diff/skeleton.ts` — the cache in front of that door.
- `src/core/save/`, `src/core/recovery/` — the two modules that write bytes.

---

## 1. Both sides are sources

The rule the module exists to hold: **neither side is a closure over the
current project**. Both sides implement one port, `CompareSource`
(`src/core/compare/source.ts`):

```ts
interface CompareSource {
  readonly id: string; // stable within a session
  readonly label: string; // "In the editor", "Last version", "shared-nt"
  readonly kind: CompareSourceKind; // "project" | "folder" | an open string ("disk", "recorded", "remote")
  readonly canApply: boolean; // may this side be written?
  books(): Effect<readonly BookId[], CompareError>;
  read(bookId): Effect<{ text: string; stamp?: SourceStamp }, CompareError>;
  apply?(bookId, text): Effect<Receipt, CompareError>; // required iff canApply
}
```

Every Effect carries `R = never`: a source captures what it needs — a Project,
or a `FileSystem` and a root — when it is CONSTRUCTED, so a comparison can be
run from a component, a command or a test with one `run` and no context.

Core has five kinds, and the LEFT and RIGHT pickers (`src/app/ui/review/sources.ts`) offer six choices over them:

| picker choice      | core source                                               | what                                                                        | writable |
| ------------------ | --------------------------------------------------------- | --------------------------------------------------------------------------- | -------- |
| In the editor      | `currentProjectSource` (`project`)                        | the books as the editor holds them, unsaved keystrokes included             | **yes**  |
| Last version       | `savedSource` (`disk`, `src/core/compare/pastSources.ts`) | each book's recorded version (`SaveCoordinator.baseline`, "Two baselines")  | no       |
| Last recorded      | `recordedSource` (`recorded`, same file)                  | the blobs at HEAD, read once per commit (`src/app/ui/panels/recorded.ts`)   | no       |
| The shared project | `sharedSource` (`remote`, same file)                      | the blobs at the remote-tracking ref, as of the last check                  | no       |
| A zip              | `folderSource` (`folder`)                                 | a `.zip` unpacked into a scratch folder first — a zip is not a kind in core | no       |
| A folder           | `folderSource` (`folder`)                                 | any directory the `FileSystem` port can read                                | no       |

Left defaults to the editor and right to the last version, because that is the
comparison a reader wants nine times in ten — **not** because the screen knows
anything about them. Any pairing is legal, a zip against a folder included. The
same source on both sides is not: a text is never a review of itself, and the
option is disabled on the other side's picker rather than silently ignored.

### The target is whichever side can be written

`canApply` decides, and only the open project says `true`. So:

- project on either side → the review edits it. In the model the working text
  is always the `left` side (picking it on the right swaps the two sides); on
  screen it is drawn on the RIGHT, the other side on the left, so a reader of
  a left-to-right script reads was-then-now, the way History lays out time
  (`ReviewReader`'s `currentFirst`, off by default). The chip, the pickers and
  each card's buttons follow the same order: "Last version → In the editor",
  "Take the last version's", "Keep the editor's". The colours follow the columns, not
  the editor: the right column is "now", its words green, the left's red.
  Against the shared project `currentFirst` is on too (Will, 2026-11-10): what comes from
  outside reads as what this device has, then what is arriving, so the editor is on the left
  and the shared project on the right (`editorFirst` in `createSides.ts`).
  Against a suggestion `currentFirst` is on (Will, 2026-11-06): a pull request
  reads as the shared project, then what the suggestion would make of it, so the
  editor is drawn on the LEFT, labelled "Your latest version" (short: "your latest
  version", as in "Use your latest version's for all"; it was "The shared project (latest)"
  until 2026-12-02, which stopped being true once the editor's own unpublished work showed
  beside it), in red, and the suggestion on the right in green; the chip reads "Your latest
  version → The suggested changes", and the screen is always two columns,
  since the one-column reading is the editor's text with the other side as
  "was".
- neither side is the project → the review is **for reading**: a "Reading
  only" badge, no Edit, no double-click, no Keep / Take. A review between two
  copies neither of which is this project is a reading, and offering a write
  with nowhere to put it would be worse than saying so.

### What a new source needs

A git checkpoint, another local project or a remote is a NEW FILE in
`src/core/compare` and one more line in its `index.ts`. Nothing in
`compare.ts`, `decisions.ts` or the screen changes. It must:

1. answer `books()` in its own canonical order, and `read(bookId)` with the
   canonical text (LF, no BOM — decode through `@wycliffeassociates/sefer-text/source`);
2. fail `Absent` for a book it does not hold, and never for one it does;
3. say `canApply: false` unless it can really be written, and supply `apply` if
   it says `true`;
4. add one entry to `src/app/ui/review/sources.ts`, which is where a picker and
   a label live — core never opens a dialog.

**Freshness.** A source is ideally a frozen SNAPSHOT, so a side cannot move
under a decision already made. `recorded` and `folder` are;
`project` and `disk` deliberately are not, because a review of the editor that
did not follow the editor is a review of nothing. They read live, and the
screen re-takes the whole comparison on every shell tick while either of them
is on a side. A comparison is still a snapshot — this simply takes a new one.

### Against the shared project

"The shared project" is the other side of a receive or a combine, as a source like any other: the
blobs at `refs/remotes/origin/<branch>`, read once per head (`createRecordedVersion(shell, "shared")`),
never written by a review — it changes only by sending. The cloud popover's "See the changes" and a
contested row of the incoming plan open it as `/project/$slug/review?against=shared`; `?pull=<n>`
reads a suggestion's head instead, labelled as that suggestion, and `?copy=1` the person's own copy
as another of their devices left it, labelled "Your copy" ([git](git.md), Suggested changes).

Only this pairing has a third text: the version both sides last agreed on, the merge base, read as
`createRecordedVersion(shell, "base")` (a suggestion's is fetched onto a shallow clone before Review opens; [git](git.md), "How much history a clone takes"). Against it, every card says where its change came from —
**changed there**, **changed here**, or **changed in both places** — from the same change facts the
sync policy decides with (`bookFacts`, `src/core/sync/facts.ts`), so Review and the cloud popover
cannot disagree about which passages both people touched. It is plain words in the card's header, not a
chip, and only "changed in both places" takes a colour (warning): it is the one that asks something
of the reader. The tint stays by side.

Every passage has a side before anyone chooses: changed only there is preset to theirs, changed
only here to mine, and the card shows the preset as its decision. A passage changed in both places
has none, and Save waits until each has a choice. Pressing it SETTLES the difference
rather than only recording the editor: the presets still set to theirs are taken into the project's
text, and then the project's text — choices, presets and anything typed into the cards — is what is
recorded, with everything else the other side changed, as one version: a receive and a version, or
one decision commit ([sync](sync.md), "A contested book, settled in Review").

### Against a suggestion

`?pull=<n>` is the same pairing with a suggestion's head as theirs, and these things differ
([git](git.md), Suggested changes). The one way in is Suggestions → To review → **Review**
(`SuggestionsCard`), which fetches the head and opens `/review?against=shared&pull=<n>`; the cloud
popover's "See them" and the sidebar's Suggestions tab lead there. It opens in whichever layout
`review.view` names, inline by default, in the same buffer as any other review: no dialog of its
own.

- **Whose it is.** Side by side, a line above the cards (`SuggestionLine`): who offered it, its
  title, when — with **Decline…**, a note box, on that line. Inline, the cards name the author
  (below) and **Decline…** sits beside Save and Back to editor (`SuggestionDecline`, the same form and the
  same `declineSuggestion`); pressed, its note box takes the toolbar's next row. The rest of the
  side-by-side's notices stay out of the inline layout on purpose (the plan item, "The surface").
  The suggestion's side explains itself as its author's copy, as they last sent it, not as the
  shared project.
- **Every difference is shown, labelled by where it came from** (ruled 2026-12-02; replaces
  hiding the editor's own changes behind "Show them"). The comparison stays three-way, but the
  editor sees all of it, because what an editor is after is the latest reading against the
  suggestion's reading, and a hidden passage is one Save would record without anyone looking:
  - _The suggestion's change_ (`originOf` is `there`): a card naming its author, preset to theirs.
  - _Changed in both places_: a card with no preset; Save waits for it.
  - _Your work, not published yet_ (differs from the last recorded version): a card, "Yours, not
    published yet", preset to yours. Its review here is its Publish review.
  - _Published after this suggestion was made_ (between the merge base and the last recorded
    version): quiet, not a decision, with a tooltip saying the suggestion's author never saw it.
    Without this label a suggestion made against an older version would read as its author
    undoing everything published since, and Accept all would do exactly that. Who published it is
    not named yet (the commit-authors follow-up).

  Built in `createUnits` over `changedSinceOf` (`panel/helpers.ts`): against a suggestion the
  change facts take a third reading, the last recorded version (`sides.version`, HEAD), and
  `originAmong` splits "here" into `yours` (differs from HEAD) and `published` (the rest of what
  differs from the merge base). Overlaps stay `both`. Published passages are the reader books'
  `quiet` set: inline, no card and a dotted underline whose hover note (`PublishedNote`) is the
  tooltip; side by side, no Take / Keep in the gutter (`Controls.quiet`), the words underlined
  quietly, the gutter's title the same note, and Take all / Keep all pass them by. A "yours" card
  says so under its text inline, and in the side-by-side gutter's title. The headline and
  "keeping none is declining" count only what the suggestion offers (`there` and `both`).

- **From the latest version, in stages.** Opening a suggestion first checks the shared project, so
  the review starts from the latest version and a device that was behind does not show newer
  published text as differences. Behind with nothing unpublished: a silent fast-forward, since the
  editor has no text of their own to protect, the published text was reviewed by whoever published
  it, and anything of it the suggestion contradicts surfaces as a card. Behind with unpublished
  work: the incoming review comes first, labelled as the step before the suggestion (receive
  already refuses to write over unpublished edits to a file it changes). Asking the suggestion's
  author to update their copy first is not required; the quiet label gives the same safety
  without sending anyone back, which suits people who do not use git. Built as
  `catchUpWithShared` (`src/app/syncActions.ts`, a plain `receive` inside the sync machine's
  settle, operation `suggestion.catchUp`), called by `SuggestionsCard` after `fetchSuggestion`:
  it answers `current`, `received`, `review` (a refusal over this device's own work: `diverged`,
  `unrecorded`, `review`, `moved`) or `unreachable` (offline, or the fetch failed: the suggestion
  opens as before). `review` opens `/review?against=shared&before=<n>`, which says above either
  layout, in a tinted notice naming the suggestion's author (`BeforeSuggestion`), that it is the
  step before the suggestion; once its Save has brought the latest version
  in, Done goes on to `?pull=<n>`. The route remounts the review for each `pull` and `before`, so
  the second step starts with fresh sides and no decisions.
- **Two commits, each meaning one thing.** Save records the editor's unpublished work as its own
  version first, then the merge with the suggestion's head as a parent, then sends. Git will not
  merge over uncommitted changes either.

  Built as `recordOwnWork` (`src/app/recordVersion.ts`, operation `suggestion.ownWork`), called
  by the record action before the settle. A book's own work is the last recorded version with
  every passage the editor changed AND reads differently from the suggestion (taken words, or
  words written the same as the suggestion's, belong to the merge); that text goes on the file
  just long enough to be committed, under autosave's hold, and the book is marked recorded as
  that text. The settle then runs with `merge`: no second "kept" version, and `combine` with
  `alwaysMerge`, so even a device with nothing since the suggestion was made gets one merge
  commit rather than a fast-forward and a version. After a merge the decided books are marked
  recorded as their files read. The first commit's message is fixed ("My changes, before
  bringing in a suggestion"); the reviewer's message goes on the merge, and is the note the
  author reads. The receipt names only the merge.

- **Nothing to show is not "No differences".** When the editor already reads everything the
  suggestion offers — its author reviewing their own, or a reviewer who took it already — the
  screen says so, and that Save brings it into the shared project and closes it. The inline layout
  says it too (`SuggestionHere`), with Save and Back to editor under it, since it has no cards to sit beside.
- **Save always sends**, to the shared project whatever the reviewer's own mode, even when the
  fast-forward left nothing new to record: the versions it brought are what the shared project lacks.
- **The dialog's switch, "Close the suggestion as brought in"**, on by default: off keeps it open
  for taking more later. On, the reviewer's Save message becomes the note its author reads.
- **Keeping none of it is declining it.** When the suggestion still offers passages and none is
  taken — counted by the decisions as made, since a take is written into the editor at once and its
  passage then reads unchanged — Save is closed and the dialog offers only Decline. Recording anyway
  would join the suggestion's history and close it as brought in. With nothing left to differ (its
  versions already here), Save stays open: it is what sends them and closes it.

After a Save that brought one in, Done goes back to the Suggestions tab.

### The screen never says "left" or "right"

`left` and `right` are the model's words — `BookComparison` and the screen's
decision map keep them, and should, because the model has two sides and no opinion about
them. `baseline` and `current` are the ENGINE's words for the same two sides
(right and left respectively), and the decision wire uses them verbatim. The
SCREEN says what each source calls itself, and each choice carries a
`shortLabel` ("the editor", "the last version", "the zip") so a button can read
"Take the last version's" rather than "Take right". A reader choosing between two copies of
their own work is not reading a coordinate system.

The colours follow the same thought, and this is why they are not red and
green. Red/green is a judgement — it says one side is a deletion and the other
an addition, which is true of a diff against your own past and false of a
comparison between two people's work. So the tint is by SIDE: the brand tint
for the left, a neutral tint for the right, each with a start-edge rule so the
pair still reads for someone who cannot separate the hues.

---

## 2. The unit is Onion's decision unit

A difference is a **decision unit**, addressed by reference: a verse, a bridge
(`\v 5-7`), a chapter's opening matter, the front matter before the first `\c`.
A reviewer reads "1:4", not "lines 12–14".

That shape is the engine's. `onion/src/diff.rs` cuts each side into blocks at
its own table-of-contents anchors, pairs them by a deliberately loose key (book

- chapter + verse START, so a moved or rebridged verse still pairs and a
  renumbered one reads as a delete plus an add), and reports coalesced bridges,
  duplicate contexts, pure relabels and markup-only changes.

`src/core/galley/diff.ts` mirrors that wire in TypeScript — `DiffSkeleton`,
`DecisionUnit`, `Slot`, `Addr`, `CoveredBy`, `UnitTextDiff` — and binds the
door off the wasm module. See [galley.md](galley.md).

`diffSkeleton(galley, book, baselineText, currentText)`
(`src/core/diff/skeleton.ts`) is the **one function the screen calls**, and
since scripture-kitchen v0.1.0 it is a cache in front of `Galley.diff` and
nothing else. The review re-derives its units on every shell tick, and an
engine diff of two whole books per tick is exactly the cold path this screen
must not be; the key is the pair of texts, so there is nothing to invalidate.

### There is no second diff on this screen

Review's alignment is the engine's and nothing else — Will, 2026-09-15: "the
engine is the only diff". Since 2026-09-27 it is the only diff in Sefer: History
and the project's writes use the same decision units
([diff and multibook](diff-and-multibook.md)).

The badge still says **engine diff**, because a reviewer deciding what to keep
is entitled to know what aligned it. What it no longer does is choose between
two answers.

`Galley.diff` is still a `Result`, and that is not hedging. The doors are free
functions probed by name off the wasm module, so an artifact that is not the
pinned build is a real failure mode: the screen says "this build's engine has
no diff door" and offers no plan for that book. One refused book withdraws the
whole plan, because a partial plan is a write nobody asked for.

### Word marks

`diff` takes a TEXT MODE as its third argument (`"none" | "words" | "chars"`)
and Sefer asks for `"words"`. Each unit then carries runs
`{from, to, kind, what, note}` that TILE the unit's span on each side, markup
included: `what` is `"markup" | "text" | "whitespace"`, and `note` is true
inside a footnote or cross-reference. `decodeSkeleton` slices
each run's `text` from its own side, so a `TextRun` is located and readable.

Both views are marked from those runs and nothing else, whitespace included:
spaces typed between two sentences are a change, and a gap nothing marked
read as a rendering fault. In Whole book a unit is decided from a thin column
on the line between the two texts, `‹ 9 ›` — a chevron pointing at the text it
chooses, the verse between them — and verses that start on the same line stack
there; one marker per line used to drop every verse after the first. A card
has no gutter controls: its header decides it. The markup view uses
every run; the reading uses `readingRuns` (the non-markup ones). A note is its
own reading: the engine never lets a word span its edge, so a note added
after `grace` leaves `grace` unmarked, and the card sets note runs apart
(italic, a gap before) instead of joining them to the word before. There is no
Sefer-side word LCS any more. It decides nothing the engine had not already
decided, and a second opinion about which words changed is the thing the
sid-aligned rule exists to prevent.

### The reading: three layers

**The chrome is small**, so the reading has the screen. The title is
**Review changes**, and its ? says why the person is here and how much there is,
in a sentence picked by how they arrived (`ReviewReason`: unsaved work, a
suggestion, their copy, incoming work, Writer; `m.review_why_*`, "29 changes in
4 books"). Under it, what is compared is said as a sentence a translator reads
without knowing git, with who made the version and when, read from its commit
(`Recorded.made`): "Your changes since you last saved · Dec 3, 11:40", "New in
the shared project · from Ana, Dec 2", "A suggestion for your project". The way
in already chose the two sides, so the pickers (From, To) wait behind "Compare
something else…". A pairing picked by hand keeps the chip of the two names
("Last version → In the editor"). **Save** is the header's one primary
button, with Back to editor, the way back (`useBackToEditor`; not "Cancel": leaving undoes nothing, Reject does the undoing, Will 2026-12-07), beside it; it opens a
dialog for its message, and the dialog stays
open on its receipt: a line for this device and a line for the shared
project ([sync](sync.md), "One reading for every surface"). That dialog is one machine,
`src/core/save/recordPhase.ts`: `editing`, `recording`, and `recorded` with its receipt line and
its send line. `createReceipt.ts` holds the phase and sends the events; a run in flight is neither
doubled by a second press nor abandoned by closing the dialog, a record that throws ends on a
receipt that says so, and a send that answers after its receipt was closed changes nothing. Its chart, drawn from the
transition table by `pnpm docs:charts`:

<!-- chart:record-phase -->

```mermaid
stateDiagram-v2
  [*] --> editing
  editing --> recording : start
  recording --> editing : stopped
  recording --> recorded : answered
  recorded --> recording : start
  recorded --> recorded : sending, sent
  recorded --> editing : close
```

<!-- /chart:record-phase -->

Clear these decisions (in Decide all) takes, in an editable review, every
take back out of the text, one Undo step per book.
Choosing another source starts over: no decisions, and the takes already
written stay as ordinary edits; every start over bumps `decisions.round`, so
whatever a layout remembered about the last round's decisions is dropped. Recovered work is the one recovery banner every
project screen shows, and only when there is some.

**Two layouts, one setting.** `/review` opens **the whole book** (below, "The inline layout"),
the text with its changes in place and a card per change beside it; Settings › Editor, "Default
Review UI" (`review.view`: `inline` | `verses`, also in the palette), switches it to **verse by
verse**, `ReviewReader`'s cards, side by side when there is room or unified (`review.layout`), and
back. A stored `book` (the old full-chapter side by side, gone from `/review` on 2026-12-03) reads as
`verses`. "Review layout" shows only for verse by verse, and "Shade the active change's verse" and
"Fold chapters with no changes" only for the whole book (a setting row's `shownWhen`). It is a person's preference, not a
design tweak, and both layouts read and write the same decisions (`PanelModel`,
`src/app/ui/review/panelModel.ts`).

The verse-by-verse reading's own toolbar is the second row, every
control one size: the kind filter, a View menu (layout, USFM markup),
Decide all, and next and previous. On `/review` it is the cards only (`ReviewReader`'s `scope`
prop); the whole book is the inline layout's. History follows `review.view` as Review does (the
inline layout, below); in verse by verse, it and the Writer migration still offer
both scopes, Changes / Whole book, remembered in `review.scope`. Whole book adds the editor's location strip
above its two texts (`LocationStrip`, `Crumbs`): Book · Chapter listing only the
books and chapters with changes and how many, picking one going to its first
change — it is the side-by-side layout's book picker, since the sidebar is hidden on `/review`
(a stand-in for the designer to shape); the arrows step chapter to chapter; and the chain (`FollowToggle`)
links the two texts' scrolling by verse (`createAlignedGroup`), on by default.
Review has the screen to itself: the project sidebar is hidden on `/review`
(`_app.tsx`), and its tabs are History and Suggestions (`VersionTabs`); the
per-book list that used to be a Changes tab (`BooksSidebar`) is gone, and with
it deciding a whole book from a row's menu.

There is no status line under the header any more (`SyncLine` was removed on
2026-12-02): how many and where is the title's ? sentence, the toolbar shows
only where you are ("2 of 4") once you step, and the shared project's state —
to receive, not sent yet, checked when — is the cloud popover's.

There is no ⋮ menu: Clear these decisions is in Decide all, History is its own
screen, and the last backup is Save's tooltip. The toolbar is Changes / Whole book, View (which also holds
which changes to show, and says "View · words only" when it hides some), and
Decide all with the arrows, all quiet. Against a suggestion, whose it is is
one sentence, without its versions' messages. The cloud popover follows the
same rules: its headline in ink with a dot when it wants something, labels in
sentence case, times in ink rather than brand, "to receive" in the status
line's words, and "checked … ago" beside its refresh; Suggestions lists To
review first, then Yours, as quiet sections with a "checked … ago" and refresh
in the page header.

The cards are calmer to match: Take / Keep are quiet until one is chosen (the
chosen one takes the brand outline), Edit is quiet on every card screen, the
context steps are faint until the pointer or focus is on the card, and
"modified" is not said on every card — only "added" and "deleted" are.

**The states a review passes through, said rather than guessed at:**

- **Waiting for a side.** A side read out of a commit (the shared project, the
  last version) has its texts a moment after the screen opens. Compared before
  they land it held no books, and every book read "only in the editor"; so the
  screen says "Reading the shared project…" until they do. A side that truly
  holds no books is one sentence ("The shared project holds no books yet"),
  never a list of sixty-six names.
- **Every change decided.** When something was decided, nothing is left
  undecided and both sides read the same, the cards — each now "unchanged",
  which reads as "did it work?" — give way to **Every change is decided**, with
  Save and **Show my choices**. The card sits OVER a reader that stays mounted
  and hidden (it ignores its zero width while hidden, so an automatic layout
  does not flip), so showing the choices is instant; replacing the reader threw
  away every book's prepared diff. A decided card hides the engine's status
  ("unchanged") for the same reason; the pressed button and the checked column
  say what happened.
- **Whole book builds once.** Its two editors wait for the book to be seated
  (`awaitLive`) and for the reader's width; the seat is kept through a
  re-comparison; and the view is keyed on the BOOK, not on its prepared entry,
  which a comparison replaces. Each of the three had been a full rebuild of two
  Genesis editors on entering Whole book.

The differences are drawn ON the two texts, as the editor reads them — the
diff view recipe (`@wycliffeassociates/sefer-editor` `mountDiffView`) paints units and word runs on each
side's own document, in regular mode or USFM (the header's **Show USFM
markup** switch). `src/app/ui/review/ReviewReader.tsx` holds it together (its parts in
`review/reader/`; the panel's in `review/panel/`), over `src/app/ui/diff/`. This and the next
bullets describe the side-by-side layout, and the cards History and the migration still use. Three layers, and each can change without the others:

- **The engine** — decision units and word runs, and the decision map above.
  Every view reads and writes the same map, keyed by book and unit, so
  switching view never loses a decision.
- **Layout** (`review.layout`: `auto` | `unified`; a stored `split`, the old forced side by side, reads as `auto`) — side by side,
  each text its own, the other side's words red on ITS side only, and the two
  panes scrolling on their own (next / previous change brings the unit to the
  middle of both: following each other by place was too eager once the
  heights differ); or unified,
  drawn the way Zed draws hunks (`DiffHunk`, `hunkPaint`). The final text is
  what is reviewed: nothing is drawn on it but a bar beside each changed
  unit's own rows, whose tooltip names it ("Changed 3:5"). Clicking the bar,
  or the verse's number, opens the other
  side's wording at that verse, read-only, with its removed words red, and
  tints the current verse with its added words green. It is a block INSIDE the
  paragraph, so the paragraph breaks at the verse, not above a `\p` of thirty
  verses. The bars are a CodeMirror layer measured per unit, not gutter
  markers: in the reading a paragraph is one line, and in USFM verses can share
  a line, so a line cannot say which verse changed. Nothing struck ever sits
  in the text being edited. `auto` splits when the reading is at least 960 px
  wide. (Inline strike-through, and a "guess" drawn before the comparison
  while typing, were both tried on 2026-09-28 and dropped as noise:
  matklad's "unified vs split diff" is the argument. The inline layout,
  below, brings strike-through back on purpose.)
- **Scope** (`review.scope`: `changes` | `book`; History and the migration only, `/review`'s
  side by side is always the book) — one CARD per TOC unit that
  changed (a verse, a bridge, a chapter's head), as Find has one card per verse
  with a hit: every change the engine reports inside that unit is on it, and
  its key is the unit's address, so it does not move when a change appears or
  goes around it. Context is the excerpt setting (`excerpts.context`, 0 by
  default: the verse alone) and each card's own control (one more above, the
  chapter, one more below, and beside them the fold toggle the paired
  reference card has — "Show only the change", and again to bring the context
  back; the one control and one rule, `stepExtent`, on every card in Sefer);
  changes that fall in a card's context are painted
  there too, and neighbouring cards may show the same context, as Find's do.
  Across every book that differs; each card's title names its whole place
  ("Genesis 3:6"), so the list has no book headers. Or the WHOLE
  BOOK with its changes drawn in place, the other pane of a split following
  your place by unit (the reference pane's `watchLocation` pattern). A card's
  book icon opens it in the book at the same change, and Changes returns to
  that card; a double-click edits, as on every card.

Both preferences are in Settings and on the reading's toolbar, which remembers
them. Scattered edits read better as cards and a rewrite reads better as the
book, so the scope is a toggle a reader flips, not a setting they visit.

**The kind filter** — All, Words, Markup and spacing — narrows the cards, the
navigation and the bulk actions to one kind, using the engine's own
classification (`isUsfmStructureChange`, `isWhitespaceChange`). A card with
formatting changes says "markup only" / "whitespace only" in its header, as words and not a chip, and has a
code icon that switches that card alone to USFM. In the reading those changes are
invisible, but a card never switches mode by itself; it once did, and a
view that changes under the reader unasked reads as a bug.

**Next and previous change** — the arrows, `Alt-F5` / `Alt-Shift-F5` (VS
Code's own, as `Alt-F8` is for findings), or `runCommand` (`review.change.next`,
`review.change.previous`, not listed in the palette). Cards step from the card last stepped to while it is
still on screen, else from the one at the top of the list (from the top card
alone, the last few cards — on screen together, with nothing below to scroll
to — could never be reached); the card stepped to is outlined. The book steps from where
the reader IS — the middle of their pane, read at the click, not a remembered
place: the next change after it or the previous one before it, skipping the one
sitting at the middle, centred in both panes; past the end of a book it crosses
into the next, and with nothing further anywhere it shows the last change again,
so a change is never lost to a scroll. The counter
says where you are.

**Decisions in three sizes.** A unit, in the gutter: ✓ keeps the current
side's text, ↶ takes the other's, pressing the chosen one again clears it. A
card, in its header ("Take the last version's", "Keep the editor's", at Edit's weight;
the pressed one says which side, and the engine's status — "unchanged", once
a take makes both sides read the same — is hidden on a decided card).
Everything the view shows, from the
toolbar's Decide all: every book in Changes, the book on screen in Whole book,
always over the changes the kind filter shows, with the count and the books
named at the top of the menu. A decided unit stops shouting and puts
nothing over the text: a card whose changes are all decided one way says so in
that side's column caption, in brand with a check ("✓ In the editor"), beside
the pressed button. Strikeout means removed words and nothing else. Decide all in
Changes is project-wide: it was held back on the grounds that one click over
every change in a project is not a question somebody can answer, and is offered
now because a review against the shared project is usually a handful of
changes the reader has just read. Each book's take is still its own Undo step.

**Editability is a property of what is loaded.** When the left side is this
project in the editor, the review IS the editor. There is no mode to pick.
A take is written into the editor at once (`review.diff.take`: the engine's
edits for that unit over the live text, `galley.mergeSplices`, applied
through `book.apply` as one Undo step; nothing else moves). Every
card's current side, and the whole book's, edits the real Book on a
double-click or Edit, with the diff as a plugin on it (`liveDiff` in
`packages/editor/src/surfaces/diffView.ts`). So "take theirs, then fix the comma" is a
click and some typing, the way a Find card is. A taken unit keeps its card,
washed, its button pressed and reading "Taken from the file"; pressing it
again puts it back, which merges the ORIGINAL's unit into the live text,
whatever else was written since. The
file is still written only by Record a version.

The DIFF names the tint, not the decision. A taken verse edited afterwards
differs again, and is red and green like any change. The decided wash marks
only a verse that reads exactly as the side it was decided for.

There was a "decide, then apply" mode, removed 2026-09-28. Decisions sat in a
map until an Apply wrote them (`applyPlan`, deleted with it). A decision
somebody has to remember to apply later is a decision that gets lost, and it
made Review the one list of places in Sefer that did not edit like the
others. An N-way review is not designed.

**Editing a card follows Find's lifecycle.** Edit (or a double-click) opens
the card's current side as the Book; the diff decorations map through the
typing, and a WORD mark the edit touches drops at once (a unit's tint maps, so
the verse does not flash); the comparison runs at a pause in typing, batched
(`TYPING_PAUSE_MS`), and the engine's cached diff means only the touched book
is diffed again; the new diff is painted only if it was taken of exactly the
text in the editor. Nothing is diffed per keystroke, in either layout. A
decision is the one write that does not wait: its book is diffed again at once
(`compare.patchLive`, a `review.diff.patch` span), so the card repaints as the
decision lands, and the next comparison confirms it. The editor keeps its own
range while it is edited rather than re-clipping to each comparison's hunk. A card edited back to the other
side's text says "No longer a change", clears its marks, and leaves as one line
after Done.

**Tints are marks, not line classes.** In the reading a paragraph is one visual
line, so a line class tinted every verse in it; a mark is exactly the unit.

**The colours are was/now**, red for the other side's words and green for the
current side's, which is right for a review against your own past (the
default: editor against disk) and says more than it should when both sides are
somebody's work. The side tint this chapter argued for above belonged to the
column cards; whether the reading needs it too is open, and is the
`compare.colours` setting below.

### The inline layout

The designer's layout, as Google Docs and Notion draw suggested edits, and
`/review`'s default in every build since 2026-12-02 (`review.view`, above). Where it goes from
here — it runs at Publish — is ruled in
`planning/items/2026-12-02-inline-review-becomes-review-at-publish.mdx`.

**One layout, two screens.** The inline layout is not Review's alone: History draws a version
against its parent with it too, under the same `review.view` setting (Will, 2026-12-07). What the
layout reads is `InlineSource` (`review/inline/source.ts`): the books, whether the text is editable,
decisions and origins, and who made a change. Review fills it from its `PanelModel`
(`reviewSource.ts`); History from the version's books, with nothing decided and the text
read-only (`src/app/ui/panels/HistoryInline.tsx`). The shared parts are `InlineFrame.tsx` (the text
beside the cards, the width remembered), `createInlineNav.ts` (the active card, the book on show,
Next and Previous change) and `createInlineView.tsx` (band, fold, hide spacing, USFM and their ⋯ menu items). Hide spacing
(`review.hideSpacing`, off by default, Will 2026-12-07) is `withoutSpacing` in `source.ts`: a
change the engine calls whitespace-only goes into the book's `hidden` set, so it has no card and no
mark and is never asked about; undecided, it takes its default (kept against your own work). The
band washes the verse's own text, not its line: in the reading view one line is a whole paragraph,
an empty `\s5` hidden inside it, and a line wash shaded every verse of it.
Review adds the decisions on top: Save and Back to editor, Show final, Hide decided, Accept and Reject,
Decide all. History adds none of those; its active card offers Adopt this version and Adopt before
(`ChangeCard`'s `actions`), each only where adopting would change your text, and says "Yours
differs" when your text reads otherwise now. The cards layout hides Adopt the same way rather than
disabling it. Above History's cards: the version's title with a quiet way back on its row, then
one book picker (a badge per book was a wall on a forty-book version) with the view's ⋯ beside it.
While a picked version's changes are read the screen says so rather than showing the last
version's, and your text is compared with the version a book at a time, when a card first asks
(`createYours` in `panels/historyYours.ts`).

"Its parent" is the first parent, read through `Git.againstFirstParent` (the Web answers from the
book index, git2 from `<id>^`). A book's own history cannot answer it: like `git log -- <path>`,
it leaves out a merge whose book matches one of its parents, so an accepted suggestion (a merge
that took the suggester's side) used to show "changed only project files". The books' own
histories answer only for a version with no parent here, the first or the edge of a shallow clone.

`src/app/ui/review/InlineReview.tsx` is Review's screen; its parts are in `review/inline/`:
`createInlineItems.ts` (one item per changed verse, its outcome, the pending and decided lists),
`describeChange.ts` (what a card says a change does, markup-only changes in words),
`ChangeCard.tsx`, `InlineText.tsx` (the one buffer), `ChangePopup.tsx` and `createWritten.ts`. A
card names who made the change: the other side's short name ("the shared project"), or a
suggestion's author against a suggestion (`suggestionDetails`; a design build's "suggestion" Review
state stands one in), and "You" for this device. Against a suggestion the cards leave out what only
the editor changed, as side by side does (`ReviewBook.hidden`), and Save, its dialog and Decline
are the side-by-side's own (above). Real commit authors for the
shared project are not read yet; a design build's Review state stands in names
(`designStandIn`, read only under `__SEFER_DESIGN__`).

- **One buffer.** The book is one `BookDiff` over the live Book, unified,
  with the other side's words struck through in place (`cm-diff-inline` in
  `editor.css`). A verse decided by taking the other side's words no longer
  differs from them, so it is drawn against the editor's text from before the
  take and keeps a settled underline. A run of chapters the book lacks is one
  row ("Psalms 4–150 · No content available", `chapterGaps`).
- **A card per changed verse** beside it, in a `VirtualList` keyed by verse.
  A verse both sides changed is one card: Accept takes theirs, Reject keeps
  the editor's. A markup-only change is said in words ("Removed Poetry 2
  (\q2)"), and its badge shows the USFM; leaving Review puts the mode back.
- **Decided cards stay put**, marked, with Accept and Reject still there: the
  other one switches sides, the chosen one again takes the decision back.
  Hide decided takes them out of the list; Show final draws the text as it
  would end up. A decided verse edited by hand reads **Custom**, and Accept or
  Reject again puts that side's text back (`writes.restore`,
  `review.diff.restore`). Save waits until every change is decided; a book
  done offers **Next book**.
- **The popup.** Clicking a changed word opens Accept / Reject over it
  (`Popover`, toolbar variant); hovering a decided change's underline says
  what was decided, with Undo. Scrolling the text closes it.
- **The band.** The active verse is tinted, and its lines banded behind it:
  Settings › Editor, "Shade the active change's verse" (`review.band`), on by default.
- **Chapters with no changes fold.** Each run of them is one locked row in the text, "Psalms 3 ·
  No changes · Show chapter 3" (or "chapters 4–7"), drawn like the missing-chapters row beside it
  so the two read alike; the row is a button that shows the run. Settings › Editor, "Fold chapters
  with no changes" (`review.fold`), on by default, also in the palette; turned off, the whole book
  reads through, and turned on again everything without a change folds again. The fold is the
  editor's (`DiffPaint.folds` in `surfaces/diffView.ts`): a block replace the caret steps over and
  an edit cannot reach into (a select-all and delete leaves it), while the Book's own changes still
  arrive. The chapters are the engine's places (`analysis.units`), read once per text; a chapter
  holds a change when a card's verse starts in it (for a verse this text lacks, either side of
  where its removed words are drawn), so the active card, picking one, Alt-F5 and the popup never
  land in a fold. A chapter that once held a card stays shown while the screen is open, so a change
  typed away does not fold the text under the caret; one a re-compare gives a card unfolds.

**A decision follows its Undo step.** Each decision is one Undo step in the
Book, as in the cards, and here the decision follows the text: Undo taking the
write back puts the decision back as it was, Redo makes it again
(`createWritten`, keyed by the Book's undo depth, as a satellite's caret
history is; `writes.follow`, a `review.diff.follow` span with its cause). A new
edit after Undo empties the redo stack, and the step is forgotten.

**What a decision wrote over** is `createReplaced`
(`src/app/ui/review/createReplaced.ts`), one for both layouts: each unit as it
stood before its first decision. The cards read it for their "Was" line; the
inline cards describe a change from it, since a take makes both sides read the
same and a description read then would say nothing changed. It is dropped when
`decisions.round` moves.

---

## 3. One mental model: the review is the editor

Clicking "Keep the editor's" or "Take the last version's" writes at once, one Undo
step each. `aria-pressed` rather than a radio group, because there are three
states and two buttons: undecided is neither pressed. Clicking the pressed
one again clears it, and a take cleared is put back.

**Revert is that, exactly.** Taking the last version's text for a unit is what
"revert this verse" has always meant, and the screen says so rather than
offering a second button that does the same thing under a different name.

A book only one side holds is not written: a project's book set is fixed
when it opens (`discoverBooks` is a snapshot), so Review cannot add or remove
a book yet, and it says so in one line.

---

## 4. Save: autosave writes the file, a version is recorded on purpose

Two writes, kept apart (ruled 2026-11-18; the plan is
`planning/items/2026-11-18-autosave-to-disk-the-journal-goes-review-moves-to-.mdx`,
which reverses the explicit-only model of 2026-09-14):

| What             | Written by                                 | When                                                                                                           |
| ---------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| The project file | `Autosave` → `SaveCoordinator.save`        | 1.5 s after typing stops, at most every 5 s; at once on blur, a hidden page, closing the window or the project |
| A version        | `recordVersion` → `saveAll` + `Git.commit` | Review's **Save** (or the app bar's Save with "Skip review of my changes" on)                                  |

**⌘S (Mod-S, `book.save`) writes what autosave holds, at once, and opens
nothing**: it is the habit key, and Review is not a habit. The app bar's Save
button and the menu's Save & Review are `book.review`; ⌘⇧S is
`project.saveAll`, "Record a version", which opens Review too.

**"Saved" means the file holds the work.** The app bar's Save button reads
`Autosave`'s states: "Saving changes…" while an edit waits, "Saved" once it is
written, "Save" with a warning when a write failed (the books stay waiting and
go again with the next edit). Pressing it is still Save & Review. Nothing
requires a version until work comes in or goes out (WACS, a sideload); that is
when review is mandatory, and the sync paths ask for it ([sync](sync.md)):
books that differ from HEAD count as `uncommitted` in the sync reading and make
the project `ahead`, and the menu's one **Review and publish** (or the popover's button of the
same name) opens Review with `upload=1`. Its Save dialog has a switch, "Also send to the shared
project" (or "to your copy"), offered whenever the project has a remote and on to begin with only
when "Send my changes on save" is; the button reads Save and send while it is on, and Save keeps the
version on this device only while it is off. By where the project is: not on WACS yet, or
WACS ahead, opens the sync popover; unsaved work opens Review; versions only opens the same screen
listing them, with Upload; nothing greys it out, "Everything is on WACS". Signed out it is Save
changes: Review, and a version on this device. The menu has no Check for updates (the cloud pill
fetches on its own) and no separate Save changes (2026-12-03). Publish to WACS, for a project not
there yet, records its books as a "First version" first when the project has never kept one: a
repository with no commit has nothing to push.
There is no journal and no "restore unsaved work" banner: the file is the
backup.

`Autosave` (`src/core/save/autosave.ts`) follows `project.edits`, keeps the
books waiting, and on its debounce writes each one `SaveCoordinator.unwritten`
says still differs from its file. The delay is Settings › Advanced, "Save work
after" (`shell.backupIdleMs`). The window and page events and the desktop
close (`beforeWindowClose`, which Tauri waits for) are wired in
`src/app/services.ts`; closing a project flushes in `lifecycle.ts`.
`Autosave.hold(effect)` writes what is waiting, then writes nothing until
`effect` ends: a receive or combine runs inside it (`standingAside`), because
`handOver` puts the incoming text into the open books as ordinary edits and
sync writes those files itself; recording a version runs inside it so nothing
moves between the commit and marking the books recorded; finishing a transfer
runs inside it so its refusal sees every edit.

Recording a version calls `saveAll` (writes anything autosave has not reached;
a receipt for every book that differs from its version either way) and then
`Git.commit`, as one action. The commit takes those receipts plus what each
save kept current beside its book — a burrito's `metadata.json` checksums.
The version is by a person ([sync](sync.md), "Who a version is by"). The
default message is worked out from the books against their last version.
When "Send my changes on save" is on, the send follows the commit; a refused
send leaves the version recorded.

`ProjectContext.saveState` has three states: `unsaved` (an edit autosave has
not written yet), `on disk, not recorded` (written, no version holds it), and
`recorded`. The Save button's tooltip and the diagnostics' `unsavedBooks` use
"not recorded"; `unwrittenBooks` counts the first.

### The write path, end to end

```text
keystroke → phases → apply → publish ─┬─ the view renders
                                      ├─ windows apply the same changes
                                      ├─ Autosave: waiting, debounce armed
                                      └─ ProjectAnalysis: stale(bookId)
debounce / blur / close → Autosave.flush → save(book) → serialize(path)
                          → read the text → writeFileAtomic → written baseline
Review's Save → recordVersion → hold( saveAll → Git.commit → recorded(book) )
```

`save(book)` takes the file's turn first (`serialize(path)`, one `Semaphore`
permit per path) and only then reads the book's stamp and text, encodes, and
`writeFileAtomic`s (the `<path>.sefer-tmp` sibling renamed over the target,
[storage](storage.md)). Reading inside the turn means queued saves write the
newest text, and the written baseline is exactly the bytes that landed. A
conflicted book refuses with `Conflict` instead of overwriting. Autosave's
writes are `save(book, { checked: true })`: inside the turn they read the file
first, and a file that is not the written baseline (changed or removed
outside Sefer) marks the book conflicted. The Save button then offers one
toast per book, **Keep mine** (`resolve(change, "keepMine")`, then a flush);
reopening the project takes the file.

### Two baselines

`Baseline { bookId; path; stamp; hash?; text; savedAt }`
(`src/core/save/baseline.ts`) is a value with no operations. The coordinator
keeps two per book:

- **written** — what the file holds, as Sefer last wrote or read it.
  `unwritten(book)` compares against it (autosave's question), and
  `externalChanges` against it (an outside change is a file that is not it).
- **recorded** — the last version, local HEAD. `baseline(book)` returns it and
  `dirty(book)` compares against it: Review's default left side ("Last
  version", the `disk` source by id), the changes panel, the Save tooltip and
  which books a record or a combine includes all mean this.

`adopt(book)` seeds both from the book's text as it opens. On open,
`adoptRecorded` (`src/app/shell/lifecycle.ts`) asks git which files differ
from HEAD, and for each book among them sets the recorded baseline from
HEAD's blob (`recordedAs`; a book HEAD lacks gets the empty text, so all of
it reads as new). A folder outside git, or a status that fails, leaves every
book recorded as its file, which is also why a 66-book project with no
repository does not offer to record all 66. `recorded(book)` moves it to the
written one after a commit; `takeDisk(book, …, "keep")` moves both, since it
follows a fast-forward or a combine.

Within a session the stamp's revision decides; when both sides carry an engine
hash, the hash decides, so a same-length replacement never passes as saved.
`SaveCoordinatorLive({ hasher })` takes the engine's xxh3 from composition.
Baselines, conflicts and the books Save has seen are keyed by `BookId` and the
coordinator lives for the session, so `forget()` clears them when a project
closes.

### Serialisation style: the dominant form, written back

Sefer **writes back the form it read** — the dominant line ending and the byte
order mark, recorded on `Source.form` by `decode` and re-applied by `encode`.
A mixed file therefore becomes uniform in its majority form the first time it
is saved. The form is never an identity: baselines, diffs, stamps and `dirty`
all speak canonical text. The rules are in [source and book](source.md).

### Conflicts

Sefer surfaces external changes and never auto-merges. `externalChanges(source)`
takes the watcher stream Project owns, reads each candidate file back, and
compares it with the baseline — the hash when both sides have one, otherwise
canonical-text equality. A change that matches what we wrote is dropped. Every
surviving change marks its book conflicted, and `save` on a conflicted book
fails with `SaveError { reason: 'Conflict' }` rather than overwriting a file
that moved under us.

`resolve(change, choice)` answers one: `keepMine` clears the conflict;
`takeDisk` re-reads and decodes the file and submits it as **one** trusted
`revert` through `book.apply`, then promotes the on-disk text to the baseline;
`compare` changes nothing and returns the on-disk text as a `Baseline`-shaped
value.

`SaveError`'s reasons are `PermissionDenied | DiskFull | Conflict | Refused |
Io`. `effect/FileSystem` normalises host errors into a tag set with no disk-full
member, so `DiskFull` is recognised from the syscall text the host preserved;
everything unrecognised is `Io`.

---

## 5. Recovery

There is none beyond the file. The recovery journal (`src/core/recovery`), its
banner and Review's restore list were removed on 2026-11-18 with the move to
autosave: a crash loses at most the last second or two of typing.
Journals an older build wrote stay in `<appData>/journals`; nothing reads them.

---

## Not yet

- Adding or removing a book (`Unsupported`, above).
- `compare.colours: "sideTint" | "redGreen"`. Named, not registered; the
  reading is red/green today (above).
- More sources: a git checkpoint, another local project. The port is the
  point; each is a new file.
