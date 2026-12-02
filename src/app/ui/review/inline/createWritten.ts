import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { createEffect, createSignal, untrack } from "solid-js";

import type { DecisionUnit, MergeSide } from "#core/galley";

import type { PanelModel } from "../panelModel";
import { itemKey } from "./createInlineItems";

/** A decision whose write landed: the Book's undo depth just after it, and the book's text then. */
interface Written {
  readonly bookId: BookId;
  readonly unit: DecisionUnit;
  /** What the step decided, and what was decided before it: Undo goes back to `previous`. */
  readonly side: MergeSide | undefined;
  readonly previous: MergeSide | undefined;
  readonly depth: number;
  readonly after: string;
  /** Undo took the write back, and the decision with it: Redo may make both again. */
  readonly undone: boolean;
}

/**
 * Each decision is its own Undo step in the Book (review.md, "the review is
 * the editor"), and the decision follows its step: Undo taking the write back
 * puts the decision back as it was before it, Redo writing it again makes it
 * again. Keyed by the Book's undo depth, as a satellite's caret history is:
 * below the write's depth it is undone; back at that depth with the text
 * exactly as the write left it, Redo brought it back. A new edit after Undo
 * empties the redo stack, and the write cannot come back. A decision that
 * wrote nothing (the editor's own words kept) has no step to follow.
 */
export function createWritten(panel: PanelModel) {
  const [held, setHeld] = createSignal<{
    readonly round: number;
    readonly steps: ReadonlyMap<string, Written>;
  }>({ round: untrack(panel.decisions.round), steps: new Map() }, { name: "inlineWritten" });
  const steps = (): ReadonlyMap<string, Written> => {
    const now = held();
    return now.round === panel.decisions.round() ? now.steps : new Map();
  };
  const update = (key: string, next: Written | undefined): void => {
    const round = untrack(panel.decisions.round);
    setHeld((was) => {
      const map = new Map(was.round === round ? was.steps : []);
      if (next === undefined) map.delete(key);
      else map.set(key, next);
      return { round, steps: map };
    });
  };
  const bookOf = (bookId: BookId) => untrack(() => panel.shell.project()?.book(bookId));
  const depthOf = (bookId: BookId): number | undefined => bookOf(bookId)?.history()?.depth().undo;

  // Keyed on each book's stamp, which every edit, Undo and Redo moves; the depth is read then.
  createEffect(
    () =>
      [...steps()]
        .map(([key, step]) => ({ key, step, stamp: panel.shell.stampOf(step.bookId)?.revision }))
        // Undo walks back from the newest step, then Redo forward from the oldest.
        .toSorted((a, b) =>
          a.step.undone !== b.step.undone
            ? Number(a.step.undone) - Number(b.step.undone)
            : a.step.undone
              ? a.step.depth - b.step.depth
              : b.step.depth - a.step.depth,
        ),
    (seen) => {
      for (const { key, step } of seen) {
        const { bookId, unit } = step;
        const depth = bookOf(bookId)?.history()?.depth();
        if (depth === undefined) continue;
        const decided = untrack(() => panel.decisions.decisionFor(bookId, unit.id));
        if (!step.undone) {
          if (depth.undo >= step.depth) continue;
          const follows = decided === step.side;
          if (follows) panel.writes.follow(bookId, [unit], step.previous, "undo");
          update(key, follows ? { ...step, undone: true } : undefined);
          continue;
        }
        if (depth.undo === step.depth && bookOf(bookId)?.source().text === step.after) {
          const follows = decided === step.previous;
          if (follows) panel.writes.follow(bookId, [unit], step.side, "redo");
          update(key, follows ? { ...step, undone: false } : undefined);
        } else if (depth.redo === 0) update(key, undefined);
      }
    },
  );

  return {
    /**
     * Decide through `decide`, and remember the step if it wrote one: the
     * book's undo depth moved.
     */
    decide: (
      bookId: BookId,
      unit: DecisionUnit,
      side: MergeSide | undefined,
      decide: () => void,
    ): void => {
      const previous = untrack(() => panel.decisions.decisionFor(bookId, unit.id));
      const before = depthOf(bookId);
      decide();
      const depth = depthOf(bookId);
      const after = bookOf(bookId)?.source().text;
      if (depth === undefined || after === undefined || depth === before) return;
      update(`${itemKey(bookId, unit.id)}@${depth}`, {
        bookId,
        unit,
        side,
        previous,
        depth,
        after,
        undone: false,
      });
    },
  };
}
