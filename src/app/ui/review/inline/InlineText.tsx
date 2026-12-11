import type { JSX } from "@solidjs/web";
import type { DiffFold } from "@wycliffeassociates/sefer-editor";
import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { Result } from "effect";
import { Show, createEffect, createMemo, createSignal, untrack } from "solid-js";

import { m } from "#app/paraglide/messages";
import { chapterGaps } from "#core/book/chapters";
import { diffSkeleton } from "#core/diff/skeleton";
import type { DecisionUnit } from "#core/galley";

import { BookDiff, changed, type BookDiffApi } from "../../diff";
import { EmptyState, type PopoverAnchor } from "../../primitives";
import { createPrepared } from "../reader/createPrepared";
import { createSeats } from "../reader/createSeats";
import type { ReviewBook } from "../reader/types";
import type { createAnalysisOf } from "../ReviewReader";
import type { Item } from "./createInlineItems";
import type { InlineSource } from "./source";

/** Where the popup sits, read once: scrolling the text closes it rather than moving it. */
const anchorAt = (box: DOMRect): PopoverAnchor => ({ getBoundingClientRect: () => box });

type AnalysisOf = ReturnType<typeof createAnalysisOf>;

export function InlineText(props: {
  readonly source: InlineSource;
  readonly book: ReviewBook | undefined;
  readonly active: Item | undefined;
  /** Bumped when a card is picked: only then does the text move to it. */
  readonly reveal: number;
  /** Show final: every verse as it would end up, no marks. */
  readonly final: boolean;
  /** A faint band behind the active change's verse (`review.band`). */
  readonly band: boolean;
  /** Chapters with no changes fold to one row each run (`review.fold`). */
  readonly fold: boolean;
  /** This book's cards, decided ones too: a chapter holding one never folds. */
  readonly items: readonly Item[];
  /** `onChange`: the click landed on a changed word itself, which alone opens the popup. */
  readonly onClickUnit: (
    bookId: BookId,
    unit: DecisionUnit,
    at: PopoverAnchor,
    onChange: boolean,
  ) => void;
  /** The pointer is over a decided change's underline: say what was decided. */
  readonly onHoverSettled: (bookId: BookId, unit: DecisionUnit, at: PopoverAnchor) => void;
  readonly onLeaveSettled: () => void;
  /** Scrolling the text moves the change away from anything pinned to it. */
  readonly onScroll: () => void;
  readonly analysisOf: AnalysisOf;
  /** Drawn over the text, placed by the parent: the Accept / Reject popup. */
  readonly children?: JSX.Element;
}) {
  const source = untrack(() => props.source);
  const analysisOf = untrack(() => props.analysisOf);
  const prepared = createPrepared({
    books: () => (props.book === undefined ? [] : [props.book]),
    decidable: () => source.editable(),
    filter: () => "all",
    decision: (bookId, unitId) => source.effectiveFor(bookId, unitId),
    analysisOf,
    label: (address) => untrack(() => source.shell.location.label(address)),
    excerptSteps: () => 1,
    observability: source.shell.services.composition.observability,
  });
  const liveFor = createSeats({
    wanted: () => (source.editable() ? props.book?.bookId : undefined),
    seat: (bookId) => source.seatBook(bookId),
    analysisOf,
  });
  const usfm = (): boolean => source.shell.mode() === "usfm";
  /**
   * A verse decided by taking the other side's words no longer differs from
   * them: drawn against the editor's text from before the take instead, so
   * the words that changed keep their settled underline. Worked out with the units it swaps into, so
   * it follows the take's write; the book's own text, as the units lag it.
   */
  const withPassedOver = (units: readonly DecisionUnit[]): readonly DecisionUnit[] => {
    const bookId = props.book?.bookId;
    // Read to follow it: the write landing is what makes a take differ from before.
    const compared = props.book?.currentText;
    if (bookId === undefined || compared === undefined) return units;
    const before = source.originals.get(bookId);
    const now = untrack(() => source.shell.project()?.book(bookId)?.source().text);
    if (before === undefined || now === undefined || before === now) return units;
    const found = diffSkeleton(source.shell.services.galley, bookId, before, now);
    if (Result.isFailure(found)) return units;
    // Right after the first take the list may not carry the verse at all (only
    // changed verses are listed until the book counts as decided): add it then.
    const swaps = new Map(
      found.success.units
        .filter((unit) => changed(unit) && source.decisionFor(bookId, unit.id) === "baseline")
        .map((unit) => [unit.id, unit]),
    );
    if (swaps.size === 0) return units;
    const kept = units.filter((unit) => changed(unit) || !swaps.has(unit.id));
    const keptIds = new Set(kept.map((unit) => unit.id));
    const added = [...swaps.values()].filter((unit) => !keptIds.has(unit.id));
    if (added.length === 0) return kept;
    return [...kept, ...added].toSorted((a, b) => a.place.current - b.place.current);
  };

  // Memos, so a repaint that changed neither reads the last answer: the
  // passed-over units are a second whole-book diff, the notes a walk of the text.
  const units = createMemo(
    (): readonly DecisionUnit[] => {
      const held = prepared()[0];
      if (held === undefined) return [];
      const hidden = props.book?.hidden;
      const all = withPassedOver(held.units);
      return hidden === undefined ? all : all.filter((unit) => !hidden.has(unit.id));
    },
    { name: "inlinePassedOver" },
  );
  let notesFor:
    | { readonly book: ReviewBook; readonly text: string; readonly rows: Notes }
    | undefined;
  const notesOf = (text: string): Notes => {
    const shown = props.book;
    if (shown === undefined) return [];
    if (notesFor?.book === shown && notesFor.text === text) return notesFor.rows;
    notesFor = { book: shown, text, rows: missingChapters(shown, analysisOf, text) };
    return notesFor.rows;
  };

  // Chapters with no changes, folded. The chapters are the engine's places in the
  // text, read once per text; the changed ones are where this book's cards are.
  // A chapter that once held a card stays open while the screen is, so a
  // change typed away does not fold the text under the caret.
  const [opened, setOpened] = createSignal<ReadonlySet<string>>(new Set<string>(), {
    name: "inlineFoldsOpened",
  });
  // Turned off and on again: everything without a change folds again.
  createEffect(
    () => props.fold,
    (on) => {
      if (on) setOpened(new Set<string>());
    },
  );
  const everChanged = new Map<BookId, Set<number>>();
  let spansFor:
    | { readonly book: ReviewBook; readonly text: string; readonly spans: readonly ChapterSpan[] }
    | undefined;
  const foldsOf = (text: string): readonly DiffFold[] => {
    const shown = props.book;
    if (shown === undefined || !props.fold) return [];
    const items = props.items;
    if (spansFor?.book !== shown || spansFor.text !== text)
      spansFor = { book: shown, text, spans: chapterSpans(shown, analysisOf, text) };
    const { spans } = spansFor;
    let kept = everChanged.get(shown.bookId);
    if (kept === undefined) everChanged.set(shown.bookId, (kept = new Set<number>()));
    for (const item of items) for (const chapter of chaptersOf(spans, item.unit)) kept.add(chapter);
    const shownOnce = new Set([
      ...kept,
      ...[...opened()].flatMap((key) =>
        key.startsWith(`${shown.bookId} `) ? [Number(key.slice(shown.bookId.length + 1))] : [],
      ),
    ]);
    return foldRuns(spans, shownOnce, text).map((run) => ({
      ...run,
      render: () =>
        foldRow(shown.name, run.first, run.last, () =>
          setOpened((was) => {
            const next = new Set(was);
            for (let chapter = run.first; chapter <= run.last; chapter++)
              next.add(`${shown.bookId} ${chapter}`);
            return next;
          }),
        ),
    }));
  };

  let api: BookDiffApi | undefined;
  // A card picked shows its verse, unless the change is already on screen; the
  // first show of a book is BookDiff's `initial`.
  createEffect(
    () => props.reveal,
    () => {
      const item = untrack(() => props.active);
      if (item === undefined) return;
      requestAnimationFrame(() => {
        if (api?.shows(item.unit) !== true) api?.showUnit(item.unit);
      });
    },
  );

  // A reading measure of 45–75ch for the TEXT; the card hugs it plus Refine's 3rem a side
  // and 20px for the scrollbar,
  // so the card itself may run past 75ch. The card takes the scripture font and size only
  // so its `ch` is the text's `ch`; the editor and its children set their own type.
  return (
    <section
      class="relative flex min-h-0 w-full max-w-[calc(75ch+6rem+20px)] min-w-[calc(45ch+6rem+20px)] shrink flex-col overflow-hidden rounded-2xl bg-surface-primary font-[family-name:var(--font-scripture)] text-[length:var(--editor-font-size,18px)]"
      ref={(element: HTMLElement) => {
        // Scroll does not bubble; listen in the capture phase for the editor's scroller.
        element.addEventListener("scroll", () => props.onScroll(), { capture: true });
      }}
    >
      <Show when={prepared()[0]} fallback={<EmptyState title={m.review_preparing()} />}>
        {(held) => (
          <div
            // The inline look is BookDiff's (`cm-diff-inline` in editor.css); these two
            // attributes are its switches.
            class="flex min-h-0 flex-1 flex-col"
            data-inline-text
            data-diff-final={props.final ? "" : undefined}
            data-diff-band={props.band && !props.final ? "" : undefined}
            onMouseLeave={() => props.onLeaveSettled()}
            onMouseOver={(event: MouseEvent) => {
              const mark =
                event.target instanceof Element ? event.target.closest(".cm-diff-settled") : null;
              const bookId = props.book?.bookId;
              if (mark === null) {
                props.onLeaveSettled();
                return;
              }
              if (bookId === undefined) return;
              const unit = api?.unitAt({ x: event.clientX, y: event.clientY });
              if (unit === undefined) return;
              // The note starts where the decided words do.
              props.onHoverSettled(bookId, unit, anchorAt(mark.getBoundingClientRect()));
            }}
            onClick={(event: MouseEvent) => {
              const unit = api?.unitAt({ x: event.clientX, y: event.clientY });
              const bookId = props.book?.bookId;
              if (unit === undefined || bookId === undefined) return;
              // The popup sits just above the clicked line, starting 4rem before
              // the click, so the pointer is over its first choice.
              const line =
                event.target instanceof Element ? event.target.closest(".cm-line") : null;
              const row = line?.getBoundingClientRect();
              const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
              const onChange =
                event.target instanceof Element &&
                event.target.closest(".cm-diff-added, .cm-diff-removed") !== null;
              props.onClickUnit(
                bookId,
                unit,
                anchorAt(
                  new DOMRect(
                    event.clientX - 4 * rem,
                    row?.top ?? event.clientY,
                    0,
                    row?.height ?? 0,
                  ),
                ),
                onChange,
              );
            }}
          >
            <BookDiff
              class="min-h-0 flex-1"
              sides={held().sides}
              units={units()}
              split={false}
              usfm={usfm()}
              controls={undefined}
              currentLabel=""
              baselineLabel=""
              observability={source.shell.services.composition.observability}
              initial={props.active?.unit}
              live={props.book === undefined ? undefined : liveFor(props.book.bookId)}
              awaitLive={source.editable()}
              inlineRemoved
              hideLabel
              activeUnit={props.final ? undefined : props.active?.unit.id}
              notes={notesOf}
              folds={foldsOf}
              settled={(unit) => {
                if (props.book === undefined) return false;
                // Published after the suggestion was made: quiet, a dotted underline.
                if (props.book.quiet?.has(unit.id) === true) return true;
                if (source.decisionFor(props.book.bookId, unit.id) !== undefined) return true;
                // Final: a verse not yet decided reads as its default. Only one that
                // defaults to the other side's words keeps marks, which `data-diff-final`
                // above turns into plain text.
                return (
                  props.final && source.effectiveFor(props.book.bookId, unit.id) !== "baseline"
                );
              }}
              incoming={(unit) => {
                if (props.book === undefined) return false;
                const origin = source.originOf(props.book.bookId, [unit]);
                return origin === "there" || origin === "both";
              }}
              ref={(given) => {
                api = given;
              }}
            />
          </div>
        )}
      </Show>
      {props.children}
    </section>
  );
}

/**
 * A row for every run of chapters the text lacks or leaves empty, one row per
 * run: "Psalms 4–150 · No content available", before the next chapter there is.
 * The chapters it has are the engine's places in it, the whole book's count the canon's.
 */
type Notes = readonly { readonly at: number; readonly text: string }[];

function missingChapters(book: ReviewBook, analysisOf: AnalysisOf, text: string): Notes {
  const held = analysisOf(book.bookId, "current", text)
    .units(book.bookId)
    .flatMap((unit) => {
      if (unit.chapter === 0) return [];
      if (unit.address.kind === "chapters")
        return [{ chapter: unit.chapter, at: unit.marker, filled: false }];
      return unit.address.kind === "verses"
        ? [{ chapter: unit.chapter, at: unit.marker, filled: true }]
        : [];
    });
  return chapterGaps(book.bookId, held, text.length).map((gap) => ({
    at: gap.at,
    text: m.review_book_chapters_no_content({
      book: book.name,
      chapters: gap.from === gap.to ? `${gap.from}` : `${gap.from}–${gap.to}`,
    }),
  }));
}

/** A chapter's stretch of the text: from its first place to where the next chapter's starts. */
interface ChapterSpan {
  readonly chapter: number;
  readonly from: number;
  to: number;
}

function chapterSpans(book: ReviewBook, analysisOf: AnalysisOf, text: string): ChapterSpan[] {
  const spans: ChapterSpan[] = [];
  for (const unit of analysisOf(book.bookId, "current", text).units(book.bookId)) {
    if (unit.chapter === 0) continue;
    const last = spans.at(-1);
    if (last?.chapter === unit.chapter) last.to = Math.max(last.to, unit.to);
    else spans.push({ chapter: unit.chapter, from: unit.from, to: unit.to });
  }
  return spans;
}

/** The chapter holding `at`, by its place in the text. */
const chapterAt = (spans: readonly ChapterSpan[], at: number): number | undefined => {
  let low = 0;
  let high = spans.length - 1;
  let found: ChapterSpan | undefined;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const span = spans[mid];
    if (span === undefined) break;
    if (span.from <= at) {
      found = span;
      low = mid + 1;
    } else high = mid - 1;
  }
  return found?.chapter;
};

/**
 * The chapters a change is drawn in: where its words start (a card shows its
 * verse there) and, for one this text lacks, both sides of the point its
 * removed words are drawn at. Not where it ends: a verse's span runs on to
 * the next place, which may be the next chapter's head.
 */
const chaptersOf = (spans: readonly ChapterSpan[], unit: DecisionUnit): readonly number[] => {
  const at = unit.current?.from ?? unit.place.current;
  const found = [
    chapterAt(spans, at),
    unit.current === undefined ? chapterAt(spans, at - 1) : undefined,
  ];
  return found.filter((chapter): chapter is number => chapter !== undefined);
};

/**
 * Runs of folded chapters, each one stretch of whole lines: chapters that
 * follow one another in number and in the text, so a chapter the book lacks
 * (its own row, `missingChapters`) always stands between two runs.
 */
function foldRuns(
  spans: readonly ChapterSpan[],
  shown: ReadonlySet<number>,
  text: string,
): { from: number; to: number; key: string; first: number; last: number }[] {
  const runs: { from: number; to: number; key: string; first: number; last: number }[] = [];
  let run: { start: ChapterSpan; end: ChapterSpan } | undefined;
  const close = (): void => {
    if (run === undefined) return;
    // Whole lines inside the run: from the first line start in it to the last line end.
    const { start, end } = run;
    const from =
      start.from === 0 || text[start.from - 1] === "\n"
        ? start.from
        : text.indexOf("\n", start.from) + 1;
    const to = end.to >= text.length ? text.length : text.lastIndexOf("\n", end.to - 1);
    if (from < to)
      runs.push({
        from,
        to,
        key: `${start.chapter}-${end.chapter}`,
        first: start.chapter,
        last: end.chapter,
      });
    run = undefined;
  };
  for (const span of spans) {
    if (shown.has(span.chapter)) {
      close();
      continue;
    }
    if (run !== undefined && run.end.chapter + 1 === span.chapter && run.end.to === span.from)
      run.end = span;
    else {
      close();
      run = { start: span, end: span };
    }
  }
  close();
  return runs;
}

/** A folded run's row: one button, which shows the run. */
function foldRow(book: string, first: number, last: number, show: () => void): HTMLElement {
  const chapters = first === last ? `${first}` : `${first}–${last}`;
  const row = document.createElement("button");
  row.type = "button";
  row.className = "cm-diff-note cm-diff-fold";
  row.dataset["diffFold"] = chapters;
  const label = document.createElement("span");
  label.textContent = `${m.review_fold_no_changes({ book, chapters })} · `;
  const action = document.createElement("span");
  action.className = "cm-diff-fold-show";
  action.textContent = m.review_fold_show({ count: last - first + 1, chapters });
  row.append(label, action);
  row.addEventListener("click", (event) => {
    // Not a click on the text: no card picks up from it.
    event.stopPropagation();
    show();
  });
  return row;
}
