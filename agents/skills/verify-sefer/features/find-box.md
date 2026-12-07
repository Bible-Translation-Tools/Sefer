# Find box (Cmd+F)

A small box floating over the editor. It finds every match in the project,
counts them, and steps through them one at a time. With a source text open
beside the book, that text's matches are searched across the whole project
too, mixed in reading order (book, verse, then the source's match before the
translation's). It opens as the search field alone; the replace field and
Previous/Next appear once something is typed, and Replace once there is a
replacement. Previous and Next say where they go by book code: "PHM 1:3". When
every match is in the source text, the replace field is greyed with a tooltip
saying why. The search icon in the header opens /find with the words.

## Sub-features

- `count`: "n of total". The total stays the same while stepping from book to book.
- `step`: Previous and Next, labelled with where they go by book code ("3JN 1:6").
- `replace`: the field greyed when only the source text has the word; Replace shown once there is a replacement.
- `advanced`: the header's search icon opens /find with the query.
- `source`: the open source text's matches, interleaved project-wide.
- `chapter`: in chapter view, stepping to a match in another chapter shows that chapter.

## How to get to it (user POV)

- Cmd+F (Ctrl+F) in the editor, or right-click › Find.
- Enter / Shift+Enter in the box steps, as the buttons do.

## Driving it with agent-browser

Preconditions:

- A `verify:launch` instance and `--session verify`. For `source`: the
  fixture has no source text, so pick one the way a person does. Open
  `/project/small-nt/find?fixture=1`, choose the "Source text" combobox's
  "Unlocked Literal Bible, New Testament (seeded mistakes)", then go to
  `/project/small-nt/book/PHM?fixture=1` (pushState) and click "Show Resources".

- **Open.** Click into the editor (a real mouse down and up), then
  `press Meta+f`. `[data-testid=find-box]` is there.
- **Count.** `type "[data-testid=find-box-input]" "love"`, and
  `[data-testid=find-box-count]` reads `1 of 38` (both texts, Philemon, 3 John and Jude).
- **Step.** Click `[data-testid=find-box-next]` about ten times. The page goes
  from PHM to 3JN and the total stays `38`. The buttons' text names the
  neighbouring places by book code.
- **Chapter.** In Psalms, search "blessed" and click Next: the header goes
  "Psalms 1" → "Psalms 2" → "Psalms 1".
- **Proof.** Screenshots before and after crossing a book, the count on each
  step, and `errors()` is `[]`.

## Gotchas

- The source's matches count only while a pane for the current book is open.
  In a book the source text lacks (Psalms against the NT fixture), the total
  drops to the translation's alone.
- The fixture's shared books have one chapter each, so `chapter` with a
  source match in another chapter can't be walked on the fixture.

Walked 2026-12-04: `count`, `step` and `source` (Philemon to 3 John), and
`chapter` (translation only, Psalms). Not walked: a source match in another
chapter, replace from the box.
