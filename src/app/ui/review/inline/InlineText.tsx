import type { JSX } from "@solidjs/web";
import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { Result } from "effect";
import { Show, createEffect, createMemo, untrack } from "solid-js";

import { m } from "#app/paraglide/messages";
import { chapterGaps } from "#core/book/chapters";
import { diffSkeleton } from "#core/diff/skeleton";
import type { DecisionUnit } from "#core/galley";

import { BookDiff, changed, type BookDiffApi } from "../../diff";
import { EmptyState, type PopoverAnchor } from "../../primitives";
import type { PanelModel } from "../panelModel";
import { createPrepared } from "../reader/createPrepared";
import { createSeats } from "../reader/createSeats";
import type { ReviewBook } from "../reader/types";
import type { createAnalysisOf } from "../ReviewReader";
import type { Item } from "./createInlineItems";

/** Where the popup sits, read once: scrolling the text closes it rather than moving it. */
const anchorAt = (box: DOMRect): PopoverAnchor => ({ getBoundingClientRect: () => box });

type AnalysisOf = ReturnType<typeof createAnalysisOf>;

export function InlineText(props: {
  readonly panel: PanelModel;
  readonly book: ReviewBook | undefined;
  readonly active: Item | undefined;
  /** Bumped when a card is picked: only then does the text move to it. */
  readonly reveal: number;
  /** Show final: every verse as it would end up, no marks. */
  readonly final: boolean;
  /** A faint band behind every line of the active change's verse (`review.band`). */
  readonly band: boolean;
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
  const panel = untrack(() => props.panel);
  const analysisOf = untrack(() => props.analysisOf);
  const prepared = createPrepared({
    books: () => (props.book === undefined ? [] : [props.book]),
    decidable: () => panel.writes.editable(),
    filter: () => "all",
    decision: (bookId, unitId) => panel.units.effectiveFor(bookId, unitId),
    analysisOf,
    label: (address) => untrack(() => panel.shell.location.label(address)),
    excerptSteps: () => 1,
    observability: panel.shell.services.composition.observability,
  });
  const liveFor = createSeats({
    wanted: () => (panel.writes.editable() ? props.book?.bookId : undefined),
    seat: (bookId) => panel.writes.seatBook(bookId),
    analysisOf,
  });
  const usfm = (): boolean => panel.shell.mode() === "usfm";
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
    const before = panel.decisions.originals.get(bookId);
    const now = untrack(() => panel.shell.project()?.book(bookId)?.source().text);
    if (before === undefined || now === undefined || before === now) return units;
    const found = diffSkeleton(panel.shell.services.galley, bookId, before, now);
    if (Result.isFailure(found)) return units;
    // Right after the first take the list may not carry the verse at all (only
    // changed verses are listed until the book counts as decided): add it then.
    const swaps = new Map(
      found.success.units
        .filter(
          (unit) => changed(unit) && panel.decisions.decisionFor(bookId, unit.id) === "baseline",
        )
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
      return held === undefined ? [] : withPassedOver(held.units);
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
              observability={panel.shell.services.composition.observability}
              initial={props.active?.unit}
              live={props.book === undefined ? undefined : liveFor(props.book.bookId)}
              awaitLive={panel.writes.editable()}
              inlineRemoved
              hideLabel
              activeUnit={props.final ? undefined : props.active?.unit.id}
              notes={notesOf}
              settled={(unit) => {
                if (props.book === undefined) return false;
                if (panel.decisions.decisionFor(props.book.bookId, unit.id) !== undefined)
                  return true;
                // Final: a verse not yet decided reads as its default. Only one that
                // defaults to the other side's words keeps marks, which `data-diff-final`
                // above turns into plain text.
                return (
                  props.final && panel.units.effectiveFor(props.book.bookId, unit.id) !== "baseline"
                );
              }}
              incoming={(unit) => {
                if (props.book === undefined) return false;
                const origin = panel.units.originOf(props.book.bookId, [unit]);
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
