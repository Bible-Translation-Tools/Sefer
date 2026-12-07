import type { Book, BookId } from "@wycliffeassociates/sefer-text/book";
import * as TextResult from "@wycliffeassociates/sefer-text/result";
import { createMemo, untrack, type Accessor } from "solid-js";

import { revertUnits, type UnitChanges } from "#core/diff/units";
import type { Analysis, DecisionUnit } from "#core/galley";

import { m } from "../../paraglide/messages";
import type { Shell } from "../../ProjectContext";
import type { DiffSides } from "../diff/DiffCard";
import type { Range } from "../diff/hunks";
import { toasts } from "../primitives";
import { changesOf, type BookChanges } from "./changes";

/**
 * Your text against a version, for History: what each change of the version
 * would bring back if adopted, and whether your text reads differently now.
 * Shared by History's cards and its inline layout.
 */

/** A change, as much of it as Adopt needs: a cards-view hunk or one inline verse. */
export interface Spot {
  readonly bookId: BookId;
  readonly units: readonly DecisionUnit[];
}

export interface Yours {
  readonly book: Book;
  readonly version: UnitChanges | undefined;
  readonly before: UnitChanges | undefined;
  readonly sides: DiffSides | undefined;
}

const point = (at: number): Range => ({ from: at, to: at });

const overlaps = (a: Range, b: Range): boolean =>
  a.from === a.to || b.from === b.to
    ? a.from <= b.to && b.from <= a.to
    : a.from < b.to && b.from < a.to;

const yoursFor = (
  shell: Shell,
  changes: BookChanges,
  analysis: (role: "version" | "yours", bookId: BookId, text: string) => Analysis,
): Yours | undefined => {
  const galley = shell.services.galley;
  const texts = changes.changes;
  const book = shell.project()?.book(changes.bookId);
  if (texts === undefined || book === undefined) return undefined;
  const stamp = book.source().stamp;
  const against = (text: string): UnitChanges | undefined =>
    changesOf(galley, book, { bookId: changes.bookId, stamp, text }).changes;
  const version = against(texts.workingText);
  const before = against(texts.baselineText);
  const sides: DiffSides | undefined =
    version === undefined
      ? undefined
      : {
          bookId: changes.bookId,
          baselineText: version.baselineText,
          currentText: version.workingText,
          baseline: analysis("version", changes.bookId, version.baselineText),
          current: analysis("yours", changes.bookId, version.workingText),
        };
  return { book, version, before, sides };
};

export const createYours = (
  shell: Shell,
  selected: Accessor<string>,
  shown: Accessor<readonly BookChanges[]>,
) => {
  const yoursAnalyzers = new Map<string, (text: string) => Analysis>();
  const yoursAnalysis = (role: "version" | "yours", bookId: BookId, text: string): Analysis => {
    const key = `${role}\0${bookId}`;
    let analyze = yoursAnalyzers.get(key);
    if (analyze === undefined) {
      analyze = shell.services.galley.memoize();
      yoursAnalyzers.set(key, analyze);
    }
    return analyze(text);
  };

  // Lazy: a book is compared with your text the first time a card asks, not every book of the
  // version at once (forty books was eighty whole-book diffs on the main thread; Will, 2026-12-07).
  return createMemo(
    (): YoursMap => {
      const held = new Map<BookId, BookChanges>();
      if (selected() !== "")
        for (const changes of shown())
          if (changes.firstTime !== true) held.set(changes.bookId, changes);
      // Your text changing in any of them starts the answers over.
      for (const bookId of held.keys()) void shell.stampOf(bookId)?.revision;
      const answers = new Map<BookId, Yours | undefined>();
      return {
        get: (bookId) => {
          if (answers.has(bookId)) return answers.get(bookId);
          const changes = held.get(bookId);
          const mine =
            changes === undefined
              ? undefined
              : untrack(() => yoursFor(shell, changes, yoursAnalysis));
          answers.set(bookId, mine);
          return mine;
        },
      };
    },
    { name: "historyYours" },
  );
};

/** Your text against the version, a book at a time, worked out when first asked for. */
export interface YoursMap {
  readonly get: (bookId: BookId) => Yours | undefined;
}

export const yoursAt = (
  yours: YoursMap,
  at: Spot,
  side: "baseline" | "current",
): readonly DecisionUnit[] => {
  const held = yours.get(at.bookId);
  const changes = side === "current" ? held?.version : held?.before;
  if (changes === undefined) return [];
  const spans = at.units.map(
    (unit) =>
      (side === "current" ? unit.current : unit.baseline) ??
      point(side === "current" ? unit.place.current : unit.place.baseline),
  );
  return changes.units.filter((mine) =>
    spans.some((span) => overlaps(span, mine.baseline ?? point(mine.place.baseline))),
  );
};

export const adopt = (
  shell: Shell,
  yours: YoursMap,
  at: Spot,
  side: "baseline" | "current",
): void => {
  const held = yours.get(at.bookId);
  const changes = side === "current" ? held?.version : held?.before;
  const picked = yoursAt(yours, at, side);
  if (held === undefined || changes === undefined || picked.length === 0) {
    toasts.success({ title: m.history_already_in_your_text() });
    return;
  }
  const done = revertUnits(shell.services.galley, held.book, changes, picked);
  if (TextResult.isFailure(done)) {
    toasts.error({ title: m.history_adopt_refused(), message: done.failure.reason });
    return;
  }
  toasts.success({ title: m.history_adopted_into_your_text() });
  shell.changed({ kind: "book.apply", books: [at.bookId] });
};
