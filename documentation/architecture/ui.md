# The UI layer

How a screen in Sefer gets its look: Tailwind v4 compiled from the semantic
tokens, one reusable primitive layer, and almost no hand-written CSS.

Read this before adding a screen, a component, or a colour. The design target
is [design direction](design-direction.md) (the designer's mockups in words); this
document is the mechanism.

## Tokens are the theme

`src/app/ui/tokens.css` is the whole design system and the whole Tailwind
configuration. There is no `tailwind.config.*`: v4 compiles from the CSS.

The file has four parts, in order:

1. `@import "tailwindcss" source(none)` plus one explicit `@source` glob over
   `src/`. Automatic source detection roots at the CSS file's own directory,
   which is three levels below the components that use utilities, so the glob
   is both wider and easier to audit.
2. The **ramps** (`--brand-40`, `--neutral-95`, …) and the **semantic contract**
   built from them (`--surface-primary`, `--on-surface-tertiary`,
   `--button-primary-surface`, `--sidebar-surface`, …), then the dark blocks
   that redefine only the semantic names.
3. `@theme inline` for colours and `@theme` for families, the type scale and
   the radii — the bridge that mints a utility from each name.
4. `@layer base`, the reset.

### The rules

- **Semantic names only.** A component says `bg-surface-primary`, never
  `bg-brand-40` and never `bg-slate-50`. Tailwind's own palette is switched off
  (`--color-*: initial`), so a framework colour is a build error rather than a
  colour that ignores the theme. `white`, `black`, `transparent`, `current` and
  `inherit` survive, because a scrim is composed, not themed.
- **Dark is the token swap, not `dark:`.** `:root[data-theme="dark"]` and
  `prefers-color-scheme: dark` under `:not([data-theme="light"])` redefine the
  semantic names; every utility resolves through them and needs no variant. The
  `dark` variant IS redefined in `tokens.css` to match those two selectors, but
  only so that a stray `dark:` cannot disagree with the swap. Do not reach for
  it: if a value differs between themes, it wants a token.
- **Colours go through `@theme inline`**, so `bg-surface-primary` compiles to
  `background-color: var(--surface-primary)` — one hop, and the swap is the
  only indirection.
- **Our radii replace Tailwind's**, so `rounded-lg` is the product's 12px, not
  the framework's 8px. Cards are `rounded-lg`, dialogs `rounded-xl`.
- **Neighbouring controls are `gap-controls` apart** (12px, `--spacing-controls`),
  not a `gap-2` or `gap-3` chosen per screen. `PanelHeader`'s actions and a
  `Dialog`'s footer already use it.
- **A control sizes its own icon** — 20px at `md`, 16px at `sm`
  (`[&>svg]:size-5` / `size-4`, the icon slot only) — so an icon handed to one
  takes no `size`. `lg` (and `Button`'s `flush`) still take the caller's.
- **The shadows are `@utility` rules**, not `@theme` entries. Tailwind parses a
  themed shadow so it can offer `shadow-<color>`, which bakes the light colour
  into the class and leaves the dark override unread. `shadow-small`,
  `shadow-medium` and `shadow-large` are hand-written one-liners instead.
- **Class strings must be literal.** Tailwind scans source text; a name built by
  concatenation (`` `bg-${tone}-500` ``) compiles to nothing. That is why the
  primitives keep their variant tables as literal strings at module scope.

`src/app/ui/app.css` is the only global stylesheet, imported once from
`src/App.tsx`. It holds what could not have carried a class: the `<body>`
ground, and `.editor-host` — the CodeMirror frame, whose class
`src/app/ui/BookEditor.tsx` writes itself. Before adding a rule there, answer
which element could not have carried the class instead.

### The highlight pair

`--surface-highlight` / `--on-surface-highlight` is where a FOUND MATCH is
painted: a soft yellow in light, a muted amber in dark. It is not
`--surface-warning`, which the excerpt cards used to borrow — a warning is a
judgement about the text and a highlight is a place in it, and one token
serving both meant restyling a finding would have restyled every search hit.
Everything that shows a match uses the pair: `.cm-excerpt-hit` on an
excerpt's marks (the read-only reader and the satellite Edit opens), and
`.cm-mode-regular .usfm-hit` in the page itself.

`--editor-font-size` is the other value written onto `<html>` from outside a
component: the scripture column's own size, applied by `src/app/ui/theme.ts`
from the `editor.fontSize` preference, read by `.cm-mode-regular .cm-content`.

`packages/editor/src/editor.css` is a separate, hand-written CodeMirror theme owned by
the editor module. It is not part of this layer, but it is the same palette:
the REGULAR projection derives every colour from the semantic tokens — paper
is `--surface-primary`, ink `--on-surface-primary`, verse and chapter numbers
`--brand-base`, selection a brand tint — so the page the reader edits is a
white card among white cards and follows the theme without a second dark
block. Four apparatus hues (footnote, cross-reference, nested editor) keep
literal values, because the token set has no name for that distinction, and
they are the ONLY literals left in the regular projection — a fifth, the amber
ring on the note being edited, stayed light-mode amber on a dark card and is
now the warning line at half strength. USFM mode keeps its own terminal
palette on purpose: a terminal is a terminal in both schemes.

Checked against the prototype role by role
(`../scripture-editor-proto-2/src/app/ui/styles/modules/usfm.css.ts` and
`designSystem.css.ts`), the projection matches on every value the two share:
paper `surface-primary` (neutral-100 / neutral-20), ink `on-surface-primary`
(neutral-5 / neutral-90), verse and chapter numbers `brand-base` (brand-40 /
brand-70) and bold, chapter in the serif, poetry on the 16/32/64/96px ladder.
Three roles differ on purpose. Our verse number is SUPERSCRIPT, which is what
the designer's mockup asks for, and a superscript at 0.66em carries the same
weight on the page as the prototype's 0.85em inline number. Poetry is not
italicised, because the mockup asks only that it be indented. The footnote
BLOCK — a rule and then "a. Philemon 1:4 …" at the foot — has no prototype
counterpart at all: the prototype keeps notes inline in nested editors, and
the block is the mockup's.

## The primitives

`src/app/ui/primitives/` is the reusable layer, behind one `index.ts`. Screens
import from the directory, never from a file inside it.

| Export               | Shape                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `cx(...parts)`       | Flattens Solid's own `JSX.ClassValue` into one string. (`cx.ts` also holds `variants`, the lookup-table-to-class helper the primitives use internally.)                                                                                                                                                                                                                                                                                                                                                                              |
| `Button`             | `variant` primary/secondary/accent/tertiary/quiet/link/danger, `size` sm/md/lg/flush, `icon`, `loading`, plus every `<button>` prop. `aria-pressed` styles itself (brand; `quiet`, a toggle on the canvas, takes the paper instead); `aria-disabled` is the disabled that stays focusable.                                                                                                                                                                                                                                           |
| `IconButton`         | `label` (REQUIRED — the `aria-label` and the tooltip), `icon`, `variant` subtle/filled/outlined/quiet/bare/tinted, `size` xs/sm/md/lg. `tinted` is a grey chip that is also a switch.                                                                                                                                                                                                                                                                                                                                                |
| `Input`              | Every `<input>` prop except `size`; `size` sm/md/lg, `icon` (leading slot), `wrapperClass`.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `Select`             | Native `<select>`, styled, with a drawn chevron; `size`, `wrapperClass`.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `SegmentedControl`   | `items` (`{ value, label, shortLabel?, icon?, disabled? }`), `value` (or `undefined`: none chosen), `onChange`, `label`, `size` sm/md/lg, `iconsWhenNarrow`. A radio group; arrows move.                                                                                                                                                                                                                                                                                                                                             |
| `Switch`             | `checked`, `onChange`, `label` or `aria-label`, `id`, `disabled`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `Badge`              | `tone` neutral/brand/warning/error/success/muted, `size`. `severityTone(severity)` maps a finding's severity to one.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `Card`               | Every `<section>` prop, plus `padded` (off for full-bleed bodies).                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `PanelHeader`        | `title`, `subtitle`, `actions`, `level` 2/3.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `Tooltip`            | `label`, `side`, `children` (the element it wraps).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `Popover`            | `trigger` or `anchor` (anything with `getBoundingClientRect`, for a popup over text; open it yourself, and focus goes back to where it was), `children`, `label`, `side`, `align`, `sideOffset`/`alignOffset`, `variant` panel/menu/toolbar (a row of choices on the inverted surface), optional `open`/`onOpenChange`, `triggerClass`, `fitViewport`, `contentRef`.                                                                                                                                                                 |
| `Menu`               | `label`, `trigger`, `size` md/lg, and `Popover`'s placement props; rows `MenuItem` (acts, closes; `keepOpen` and `expanded` for a row that unfolds part of the menu), `MenuRadio` (chooses, closes), `MenuCheckbox` (toggles, stays open), `MenuLabel`, `MenuSeparator`. Arrows, Home/End, typeahead, focus on open.                                                                                                                                                                                                                 |
| `Dialog`             | `open`, `onOpenChange`, `title` (required), `description`, `footer`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `Resizable`          | `.Root` (`orientation`, `onSizesChange`), `.Panel` (`initialSize`, `minSize`, `maxSize` as fractions, `minPixels`/`maxPixels` read at each press, `onCollapse` + `collapseHint`: drag well past the minimum to close), `.Handle` (`label`, `edge`: sits on the panel's border, `quiet`).                                                                                                                                                                                                                                             |
| `Kbd`                | A keycap. Show the chord exactly as `src/app/commands.ts` spells it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `EmptyState`         | `icon`, `title`, `description`, one `action`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `DelayedSpinner`     | No props. Any wait: blank for `PENDING_MS` (750ms), then a spinner, never a word.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `createHeld`         | `createHeld(question, load, same?)` → `{ value, answered, failure, late }`. The ONE way a pane consumes a resource handle: a new question interrupts the Effect in flight, the last answer stays on screen undimmed, `answered` is the question that answer is for (label with it, not with the live question), `failure` is the typed error or a `HeldDefect` when the load died, and `late` turns true after `PENDING_MS` for a `DelayedSpinner`. A pane that wrote its own loading state would flicker differently from the next. |
| `CommandMenu`        | `open`, `onClose`, `label`, `placeholder`, `empty`, `rows` (`{ value, title, keys?, testId? }`, in display order), `shows(value)` (the caller's visibility rule, ui-sdk's `filter`), `query`/`onQuery`, `onRun`. The command palette's frame: ui-sdk's Command in a modal dialog; Enter runs the highlighted row, the first showing until the arrows move.                                                                                                                                                                           |
| `MultiSelect`        | `items`, `key`, `children(item)` (the row, with its count), `selected`, `onToggle`, `onSelectMany` (the "Select all" row), `label`, `summary` (the trigger's "all" / "3 of 19"), `narrowed`, `match` (the filter box), `placeholder`, `single`, `look` chip/field, `trigger` (a field's text), `testId`, `empty`. A pick-list in a popup: a drawn checkbox per row, the filter box focused on open.                                                                                                                                  |
| `FilterList`         | `items`, `match(item, query)`, `key`, `children(item)`, `onPick`, `current`, `placeholder`, `label`, and optionally `onQuery` (what was typed, for a caller that searches elsewhere) and `searching` (says "Searching…" rather than "Nothing matches" while that runs). A list you can type at: a filter box that keeps focus, arrows move a highlight, Enter picks. The book and chapter pickers are its shape.                                                                                                                     |
| `VirtualList`        | `sections` (each a key plus keyed rows with a height estimate), `row(item, key)` — `item` is an ACCESSOR, because a row outlives the model it was built from — `pinned`, `focus`, `empty`, `role`, `ref(goTo)`: a section key goes to its first row, a row key to that row. A windowed list with no section headers: every card names its own place.                                                                                                                                                                                 |
| `toasts` + `Toaster` | `info`/`success`/`error`/`progress`/`update`/`advance`/`dismiss`, the one facade over ui-sdk's toast queue; `<Toaster />` is the region, mounted once in `src/routes/_app.tsx`.                                                                                                                                                                                                                                                                                                                                                      |

Icons are `lucide-solid`, imported one at a time
(`import Search from "lucide-solid/icons/search"`), never from the barrel.

### A look the primitive lacks is a variant to add, never a `!` override

`cx` concatenates; it does not merge Tailwind classes. A caller's
`rounded-xl` beside a primitive's `rounded-md` is settled by stylesheet
order, not by who wrote it last, which is what drives callers to `!important`
(`h-auto! rounded-2xl! p-[15px]!`). So each primitive keeps radius and padding
in its SIZE axis, and a new look is a new size or variant in the primitive —
`Button size="lg"` and `variant="accent"` exist because the projects page
needed them. A `class` on a primitive is for layout (`flex-1`, a width), not
for its look.

Units follow the same rule. Text sizes come from the type scale (`text-body`,
`text-caption`), never `text-[11px]`; a width that holds text is rem, so it
grows when somebody raises their browser's font size; hairlines and borders
stay px. See [merging designer code](../../agents/skills/merging-designer-code/SKILL.md).

One primitive's look is plain CSS on purpose: `.button-primary` in
`tokens.css`. Its fill is three background layers with their own clips (the
gradient, a faint white edge, the border box), which no Tailwind class says,
and hover and pressed move the gradient's two ends through registered colour
properties (`@property --button-primary-from` / `-to`) so the change eases
instead of dropping the fill for a frame. `Button variant="primary"` is the
only thing that puts the class on an element; the colours are the
`--button-primary-*` tokens, light and dark, like every other surface.

### ui-sdk replaces corvu, behind the same primitives

[ui-sdk](https://ui-sdk.dev) (`@ui-sdk/solid` over the framework-free
`@ui-sdk/core`, pinned exactly while it is a beta) is where the primitives'
behaviour is going: it replaces corvu and, over time, the behaviour we wrote by
hand (`Menu`'s roving focus, `SegmentedControl`'s arrows, `Switch`, the
toasts). The swap happens one primitive at a time and BEHIND THE SAME PRIMITIVE
APIs, so a screen never notices.

Why ui-sdk: the behaviour of a popup, a list or a menu (focus in and back,
roles, arrows and typeahead, dismissal, placement, the top layer) is a great
deal of careful code that is the same in every product, and we would rather
own the look and the decisions than that code. corvu covered three popups,
pinned Solid to a beta and wrote its own signals from inside effects (the
`EFFECT_WRITES_OWN_SOURCE` warnings); ui-sdk is written for Solid 2, covers
lists, menus, commands, toasts and the resizable split too, and is unstyled,
so our tokens stay the whole look.

What has moved, and what each one kept:

- **`Tooltip`** — ui-sdk's tooltip. The trigger is our `inline-flex` span
  around the caller's element (hover and focus reach it from inside), with
  the content inside the span too, so the caller's siblings are unchanged.
  250 ms to open, 80 ms to close, a press leaves it up (`closeOnPress={false}`),
  and `side` passes through; it flips when there is no room.
- **`Dialog`** — ui-sdk's dialog, modal: the page behind is inert and does
  not scroll, Tab stays inside, Escape or a press on the backdrop
  (`DialogBackdrop`, our overlay) closes it, and focus goes back where it
  came from. A popover or tooltip opened inside stacks above it by opening
  later. The toaster is a `persistentElements` entry, so its buttons stay
  usable while a dialog is open.
- **The command palette** (`CommandMenu`, used by `src/app/ui/CommandPalette.tsx`)
  — ui-sdk's Command inside a modal ui-sdk dialog, so it is in the top layer
  like every other popup instead of a `fixed` overlay below them. What shows
  is still ours: the palette lists "Go to Psalms 23" first when the query
  reads as a reference and no plain command matches, then the commands whose
  title contains the query, then the settings commands (`hiddenUntilTyped`)
  once two letters are typed, matched at word starts against title and
  keywords. That rule is Command's custom `filter`; the rows keep the order
  they are listed in. Shortcuts show through `CommandShortcut` (⌘⇧S, not
  `Mod-Shift-s`) and are never bound there, since the app's key handler
  already runs them.
- **`MultiSelect`** — ui-sdk's Select, `multiple` unless `single`, with a
  search field (`SelectInput`) when there is a `match` and a "Select all"
  row (`SelectSelectAll`) when there is an `onSelectMany`. The Findings
  "Codes" picker is the shape every multi-select keeps: the filter box takes
  focus on open (ui-sdk would put it on the first chosen row, and there every
  row starts chosen, so the primitive focuses the box once the popup is up),
  each row a drawn checkbox (`CheckMark`) and the caller's count badge, a
  summary on the trigger. "Select all" picks every row the filter shows and,
  once they are all picked, reads "Clear all" and clears them; the caller
  gets the whole selection after it (`onSelectMany`), because picking rows
  one by one would read a selection Solid has not written yet. Producer,
  Codes and Books (Findings and Find's custom books) all have it; Producer
  and Findings' Books are listed by count like Codes. The two single pickers
  (Book names, Find's source text) keep a plain check. A `field` trigger is
  the Book names dialog's: the trigger is ui-sdk's own button, so a caller
  hands it text, not a button of its own.
- **`FilterList`** — ui-sdk's Command, inline: the filter is the caller's
  `match`, Enter picks the highlighted row.
- **The landing tables** (`WacsProjects`, `WriterLanguages`) stay ours: they
  are sortable tables (rows and cells, sort headers) over `VirtualList`, and
  ui-sdk's Listbox would make them options in a list and bring no windowing.
- **`toasts` and `Toaster`** — `toasts.*` is still the only way to post one,
  over a ui-sdk queue of our own (`createToaster()`, not ui-sdk's shared
  `toast`). `progress` is a `loading` toast (a spinner, no timer); `update`
  says how it ended, keeping the tone it started with unless told, with a
  fresh timer; `advance` changes only the words of one still loading; an
  error with nowhere to go is shown anyway. ui-sdk adds what ours lacked:
  timers that pause while the pointer or focus is in the stack, F6 to reach
  the newest toast, Escape to dismiss it, swipe, and announcements through a
  live region. The region is in the top layer and every toast shows in a
  column, newest at the bottom, as before. The top layer stacks by showing
  order, so `raiseToasts()` shows the region again after each new toast and
  when a dialog opens; toasts have always sat above dialogs here.
- **`Popover`** — ui-sdk's popover, non-modal (`modal={false}`): the page
  stays usable, and focus or a press leaving the panel closes it. The trigger
  is the same `inline-flex` span (`triggerClass` still styles it); a click or
  Enter on the caller's element inside reaches it. The span takes no focus, so
  `wrappedTrigger()` copies `aria-expanded`/`aria-controls` onto the element
  inside and sends focus back to that element on close. `fitViewport` is
  `max-h-(--available-height)`, ui-sdk's measure of the room beside the
  trigger. `restoreFocus={false}` is `finalFocus="none"`.
  `keepOpenForPasswordManagers` cancels a close (`details.cancel()`) whose
  outside press or focus move landed in an iframe or a custom element.
- **`Menu`** — ui-sdk's menu, over the same trigger span: arrows, Home/End and
  typeahead are ui-sdk's, and our hand-written `rove` is gone. Two differences
  from ours, both the menu pattern's: a disabled row can take the keyboard (it
  shows where you are and does nothing), and a menu opened with the mouse
  focuses the menu rather than its first row. `MenuRadio` is a one-item radio
  group, because callers set `checked` per row and mix radios among plain
  rows (the line menu's kinds); it closes on pick (`closeOnSelect`) as ours
  always did. A menu rendered open — the editor's right-click menu — moves
  focus to its first row itself, since ui-sdk only does that for its trigger.
- **`Coachmark`** — ui-sdk's popover, controlled and not dismissible, with
  no trigger at all: the wrapper is only its `anchor`, so the control inside
  keeps its own presses and keys. It takes no focus when it appears, and keeps
  its settle timer, its `ResizeObserver` and its `aria-describedby` on the
  control. The arrow is a `PopoverArrow` square on the edge facing the control.

The rules it keeps:

- **Only `primitives/` imports it.** `pnpm lint` fails an import of
  `@ui-sdk/*` anywhere else in `src/`; the wrappers are the seam, so a
  library swap is a few files rather than every toolbar in the product.
- **Its parts are unstyled.** They carry `data-slot` and state attributes
  (`data-pressed`, `data-highlighted`, `data-side`, …); a primitive styles them
  with Tailwind over the tokens. `@ui-sdk/core/web.css`, its default look, is
  never imported. `app.css` declares the `ui-sdk` cascade layer first, so the
  little CSS ui-sdk adds for its behaviours is the weakest layer on the page.
- **One core in development.** `vite.config.ts` leaves `@ui-sdk/core` out of
  dependency pre-bundling; otherwise the app and `@ui-sdk/solid` load two
  copies and the components throw.
- **Popups use the browser's top layer**, not a portal and a z-index. A
  tooltip inside a popover, or a popover inside a dialog, stacks by open
  order; a hand-rolled `fixed` overlay (the line menu's frame, the Cmd+F find box) sits
  below any open ui-sdk popup.

Before writing one, read `node_modules/@ui-sdk/solid/docs/llms.txt`, and each
component's page under `docs/components/`.

### `Resizable`: ui-sdk's split, our bounds and our close

`Resizable` is ui-sdk's resizable (the drag, the arrow keys, Home/End, Enter
to close a panel that can close, the separator's `aria-valuenow` and the
page-wide cursor) behind the `Root`/`Panel`/`Handle` shape it always had.
Three things ui-sdk does differently stay ours, built on top of it:

- **Bounds in fractions and pixels.** A panel's `minSize`/`maxSize` is a
  fraction and its `minPixels`/`maxPixels` a measure (the editor's floor is
  the text's measure in its own font). The tighter of the two goes to ui-sdk
  in pixels once the split has a width, and the pixel functions are read again
  at each press on a handle, as they always were.
- **Closing is the caller's.** A panel with `onCollapse` is `collapsible` to
  ui-sdk, which would shrink it to nothing. The close is refused
  (`details.cancel()` in `onLayoutChange`), the sizes go back to where the
  drag began, and `onCollapse` asks; the workspace hides the panel with a
  class rather than shrinking it to zero, so its width comes back.
- **The collapse hint.** ui-sdk holds a panel at its minimum until the drag
  passes halfway to closed and does not say how far past the minimum the
  pointer is, so the handle measures that from the pointer itself.

ui-sdk lays panels out with an inline `flex` shorthand, so a caller's `grow`
or `shrink` class on a panel loses to it; say it with `!` (the sidebar's rail
is `shrink-0!`), as the `flex-basis` overrides already did.

### Cards: one frame, one editor, one list (`src/app/ui/multibuffer/`)

Every list of places in Sefer — Find, Key terms, Findings, Review — is cards
built from three pieces, so a card looks and behaves the same on every screen:

- **`CardFrame`** — named slots in one order: `title`, `gone`, `info`
  (badges), `headerActions`, Edit/Done (from `edit: none | edit`), `open`, and
  `notes`, all above one border; the body; and a footer (`context` on the left,
  `actions` on the right). Every button in a slot is a `CardAction`
  (`CardAction.tsx`): a `button` or an `icon`, drawn by the frame, answering to
  `data-card-action="<id>"`. Nobody hand-builds a card button.
- **`CardEditor`** — a card opened for editing: a satellite over the real Book,
  clipped to the card's lines, with the accent outline and context at full
  strength; Escape ends it. `extensions` carries what a screen draws while you
  type (Review's live diff).
- **`CardList`** — the list and the edit session: one card edited at a time,
  pinned where it stood while the results are re-taken at each pause in
  typing; a card whose result ended says so ("Resolved", "No longer matches",
  "No longer a change") and leaves as one dismissable line after Done.

The gesture is the same everywhere: a card reads until Edit or a double-click,
then it is the Book with the caret in it. `ExcerptCard`/`ExcerptList` and
`DiffCard`/`ReviewReader` are the two users; what differs is what the body
draws (a reading and a paired resource, or a diff) and what the header decides.

Two more pieces make a card's behaviour composable rather than special-cased:

- **The card's view** (`cardState.ts`, pure; `cardViews.ts`, the store) — what
  the reader has done to a card: its reach (the context steps), its own USFM
  switch, the paired side's width, the lines unfolded in it. Held by the
  screen by card key, not by the card, because the list unmounts a card that
  scrolls out and the reader's choices must survive that. Each key is its own
  signal, so `view(key)` wakes only that card: read through one map, a "Why?"
  on one Findings card re-ran every mounted card.
- **The card spec** (`excerpts/cardSpec.ts`) — what a screen's cards DO, each
  behaviour a union: `marks` (hits, or toned), `edit` (none, or a satellite),
  `usfm` (never, or when a card has a reason), `context` (none, or the steps),
  `open` (none, or to the editor: the card's title becomes the link), plus the `title`, `info`, `notes` and
  `actions` slots as functions of the card and its view (`notes` of the card
  alone, so a card's lines are not rebuilt when its view moves). `excerptCard(...)` is
  the default; Find and Key terms both edit in place with chapter context;
  Findings names only what differs. The outline's options are a
  separate `OutlineSpec`, because they describe the list, not a card.

### The multibuffer: `virtual-core`, and why not `solid-virtual`

`VirtualList` is the one windowed list in the product. Find, Key terms
(`ExcerptList`), `/findings` and the WACS catalogue on `/projects` (`WacsProjects`)
all render through it, which is what keeps two
long lists in the same project from scrolling differently.

**The geometry is TanStack's; the forty lines of Solid binding are ours.** Will
asked for `@tanstack/solid-virtual` (2026-09-15) rather than the hand-rolled
windowing that was inside `ExcerptList`, and the engine underneath it is what
we took — but the published Solid binding does not run on Solid 2 and cannot be
shimmed into running. The blocker is worth recording, because "it is a Solid 1
package" is not the whole of it:

`@tanstack/solid-virtual@3.13.40` declares `solid-js ^1.3.0`. Three of its
imports are gone in Solid 2 — `mergeProps` (now `merge`), `onMount` and
`createComputed` — and `solid-js/store` moved onto `solid-js`. All four are
shimmable, exactly the way `lucide-solid` is (`tools/vite/lucideSolid.ts`), and
a working shim was written. The one thing that is not shimmable is the SHAPE of
its single `createComputed`: it reads its options and WRITES its item store in
the same function, which is precisely what Solid 2 forbids
(`REACTIVE_WRITE_IN_OWNED_SCOPE`) — and it is not a diagnostic to wave through,
because Solid 2 split tracking from effects on purpose. The `ownedWrite` escape
hatch the diagnostic names is a per-SIGNAL option, and the store being written
is created inside the package. Splitting the function is not available from
outside it either: only the package knows which of its reads are dependencies.
The failure is loud and total — the write throws, TanStack Router reports an
uncaught route error, and the whole shell tears down.

So `VirtualList` depends on **`@tanstack/virtual-core`**, the framework-agnostic
engine both wrappers sit on, which has no framework imports of its own. It is
bound the way the Solid 1 wrapper binds it, with the writes in an effect's
EFFECT phase where Solid 2 allows them. Measurement, the range, the scroll and
resize observers and `scrollToIndex` are all the library's; nothing is
reimplemented. Two Solid 2 details the binding had to get right, both of which
the diagnostics caught:

- **An effect's effect-phase is not a reactive owner.** An `onCleanup`
  registered there never runs (`NO_OWNER_CLEANUP`), so the library's
  `_didMount()` disposer is held at component scope and released by one
  `onCleanup` in the body.
- **A `ref` callback is not a tracking scope, and its element is not in the
  document yet.** Both matter here, and the second one is the more expensive:
  an element that is not in the document measures 0 × 0, and a 0 handed to the
  library as a row's first measurement is what opened `/findings` 8,154px down
  a list nobody had touched (see below). The element goes into a signal and is
  measured from an effect, which runs once it is on the page.

`@tanstack/virtual-core` is in `optimizeDeps.include`. Discovering it when the
first multibuffer route loads triggers a mid-session re-optimization, and a
re-optimization reloads the page — which drops the open project.

**The `<For>` walks KEYS, not virtual items.** `getVirtualItems()` hands back
fresh objects for every index at or below the lowest one whose size moved,
because that is where the library rebuilds its measurements from. Solid
reconciles by reference, so a `<For>` over those items re-created rows on every
measurement — and a row is not a cheap thing here: an open excerpt editor is a
CodeMirror satellite mounted inside one. Edit opened a satellite, the card
grew, the growth re-created the card, and the card sat on "Opening…" for ever
(fixed 2026-09-16). The `<For>` walks the window's keys instead — the caller's
own verse sid or finding id — which reconcile by value, so a measurement moves
a row rather than replacing it. That is also why `row` takes an accessor: a
row outlives the model it was built from, and has to read the current one.

**A first measurement never moves the viewport.**
`shouldAdjustScrollPositionOnItemSizeChange` is an instance property, not an
option (`setOptions` does not touch it), and it is narrowed to one case: a
RE-measurement of a row this list has measured before, lying entirely above the
fold. That is what compensation is for — a card that grew because it was opened
for editing must not push the row under the reader's eyes down the screen.
Answering FIRST measurements, which the library's default does, moves the
viewport by the sum of every estimate's error: it walked both multibuffers a
third of the way down their lists on arrival, and dragged a fresh query's
results back to the offset the previous query had been left at.

**A rebuild that replaces every row on screen goes back to the top.** The
reader's place in a list is a row, not a number of pixels. An accepted edit
keeps the reader where they were, because the rows they were looking at are
still there under the same keys; a fresh query, or a regrouping of `/findings`,
replaces all of them, and then there is no place left to hold.

### Two Solid 2 facts these wrappers had to learn

- **A JSX expression is a lazy memo.** `a ?? b`, a spread or a call in a prop
  compiles to a getter that creates a memo on first READ. If the library reads
  that prop from inside an effect or an `onSettled`, the memo is created in a
  scope Solid 2 refuses (`PRIMITIVE_IN_FORBIDDEN_SCOPE`) and the page dies. Pass
  a plain variable for anything a library reads late — see `staticOrientation`
  in `Resizable.tsx`.
- **`display: contents` has no box.** A tooltip or popover places itself
  against its trigger's rect (and corvu built the pointer's safe area from
  it), so a contents-display wrapper measures zero and the popup has nowhere
  to go. Our trigger wrappers are `inline-flex` instead.

## Capitalisation: Title Case labels, sentence-case text

Every label and heading reads in Title Case: each word starts with a capital
("Save Changes", "Spiritual Terms", "Review Changes (3)"). Thomas, 2026-12-03,
replacing the sentence case of 2026-11-03 for labels only.

- **One rule draws it, not the messages.** `src/app/ui/app.css` (base layer)
  sets `text-transform: capitalize` on buttons, menu rows, tabs, segments
  (`role="radio"`), field labels, legends, table headers and `h1`–`h6`. The
  messages in `src/app/messages/*.json` stay in sentence case; write new ones
  that way too, and the rule capitalises them.
- **Body text is untouched**: sentences in tooltips, descriptions, notices and
  empty states stay sentences ("All changes are saved automatically.").
- **English only** (`:lang(en)`, which `src/app/locale.ts` keeps on `<html>`).
  Spanish, French and Portuguese capitalise only the first word.
- **Never the editor or resources**: nothing inside `.cm-editor`, `.cm-host`
  or the resources panel (`[data-references]`) is changed.
- **A person's own words opt out.** Put `data-keep-case` on an element that
  shows a project, book or person's name as typed, so "small-nt" or
  "de la Cruz" are not rewritten. A label that must keep a lowercase word can
  use the `normal-case` class, which wins over the rule.

## Icons: one glyph, one command

Every icon Sefer ships is generated from `public/sefer.svg`, the bare samekh
(the app bar also paints it, as a CSS mask, so it stays transparent and
untiled). `pnpm icons` (`tools/icons/generate.ts`) puts it on tiles and has
`tauri icon` rasterise them:

| Output                           | Tile                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------- |
| `public/favicon.svg`             | blue tile in every theme (an SVG theme switch follows the OS, not Chrome)       |
| `public/favicon.ico`             | blue tile — the fallback Safari uses, since it ignores SVG favicons             |
| `public/apple-touch-icon.png`    | blue, full bleed (iOS rounds it)                                                |
| `src-tauri/icons/*` (desktop)    | blue, rounded, on the macOS grid (100 px inset of 1024)                         |
| `src-tauri/icons/ios`, `android` | blue, full bleed; Android gets a smaller glyph on its adaptive foreground layer |

To change an icon, edit the glyph or a tile in the script and rerun it; never
edit a generated file by hand. Not yet done: a simplified glyph for 16 and
32 px, where the folded corner smudges.

## `data-testid`: how a driver finds a control

A screen is driven by an agent or a Playwright script long before it is driven
by a test suite, and both need a handle that survives a reworded label and a
retranslated one. `data-testid` is that handle.

**The rule.** Kebab-case, `<area>-<thing>`, and the area is the piece of chrome
a reader would name — e.g. `app-bar-home`, `sidebar-book-PHM`, `toolbar-undo`,
`kebab-export-zip`, `chapter-tile-3`, `location-next`, `palette-input`,
`editor-host`. A book id or a chapter label keeps its own
spelling (`sidebar-book-3JN`, `chapter-tile-intro`) — it is an identifier, not
prose, and lower-casing it would make the selector disagree with the URL.

**Every primitive already forwards it.** `Button`, `IconButton`, `Input`,
`Select` and `Switch` spread the props they do not consume onto the element
they render, so `data-testid` is an ordinary prop with no support needed from
the primitive. Nothing generates one: a control gets an id when something
drives it, and an id nothing uses is a name to keep in step for no reader.

**What has one today**: the app bar and each of its buttons, the sidebar with its
project button, its Go-to box, each book row and each chapter tile; the
toolbar, its search box, Undo, Redo, Findings, the kebab and each of the
kebab's items; the location bar with its two crumbs and its two arrows; the
command palette and its input; and
the editor card and the CodeMirror host inside it.

There are still no behavioural UI tests (see below). These ids exist so that a verification
run can be written the same way twice.

## Building a screen

Compose primitives and utilities; do not add a stylesheet. The page shape the
migrated routes use:

```tsx
<main class="min-w-0 space-y-4 p-6">
  <PanelHeader title={t("Findings")} subtitle={…} actions={…} />
  <Card>…</Card>
</main>
```

The ground is `surface-secondary`, cards are `surface-primary` with
`rounded-lg`, `border-surface-border` and `shadow-small`. Every user-visible
string is a message or, on a screen not yet converted, `t()` ([interface language](i18n.md)).

There are no behavioural UI tests yet — behaviour is not locked; the three Playwright smoke checks in `e2e/` only prove the built app mounts and routes. Verify a screen by running
it: `pnpm verify:launch`, then drive `<url>/projects?fixture=1` with Playwright
and look at the screenshots in both colour schemes
(`documentation/agents/verification.md`).
