# Sefer feature map

The maintained source for verifying what a person can do in Sefer. Read
[the skill](../SKILL.md) first for launching, the doctor check, conventions and
cleanup; then use the matching file here as the recipe.

## Baseline

- A `pnpm verify:launch` instance (Web) or `pnpm verify:desktop` (desktop),
  started by this run. Never someone's own `pnpm dev`.
- One named agent-browser session (`--session verify`), so state never
  leaks into another run.
- `__sefer.observability.errors()` is `[]` before the first action.

## Each file

An H1 and one paragraph on what the person sees, then four H2s in this order:

1. `Sub-features`: short ids, one line each.
2. `How to get to it (user POV)`: every entry point a person uses.
3. `Driving it with agent-browser`: `Preconditions:`, then labelled steps,
   each pairing the action with the exact command and the result to see.
4. `Gotchas`: traps that waste a run or make it prove the wrong thing.

The last line says when it was last walked end to end, and what that walk
left out.

## Features

- [Edit and save](./edit-and-save.md): open a project, change a verse, Save &
  Review, and the version in History. The fixture is enough.
- [Migrate from Writer](./migrate-from-writer.md): Writer repos, a language's
  books, choosing between copies, Assemble, the replayed history. Needs the
  network.
- [Translation Notes](./translation-notes.md): choosing and downloading notes in
  the reference column, notes following the caret. Needs the network.
- [Find](./find.md): searching the project, and replacing one match per click.
- [Find box](./find-box.md): Cmd+F over the editor; the count, stepping across
  books and chapters, and the source text's matches mixed in. The fixture is enough.
- [Book names](./book-names.md): every book's names in one dialog, edits, missing
  rows, and the names findings. The fixture is enough except for the manifest
  comparison.
- [Import from Word or LibreOffice](./import-document.md): a `.docx` or `.odt`
  into the open book, previewed, one Undo. The fixture is enough with a
  generated document.
- [Settings from the palette](./settings-from-the-palette.md): any setting by
  typing part of its name, switches, choices, and the rows that open Settings.
  The fixture is enough.

Not mapped yet: Findings, Key terms (`/terms`), Suggestions, Cloud sync
(needs a WACS account), import from a folder or zip. Add each as it's next
verified.

- [Chapter labels](./chapter-labels.md): the book's label, numbers only, the dialog's
  add-a-word, Standardize and the wrong-number repair. The fixture is enough.
