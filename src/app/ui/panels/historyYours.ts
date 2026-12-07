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

  return createMemo(
    (): ReadonlyMap<BookId, Yours> => {
      const out = new Map<BookId, Yours>();
      if (selected() === "") return out;
      const held = shown().filter((changes) => changes.firstTime !== true);
      for (const changes of held) void shell.stampOf(changes.bookId)?.revision;
      return untrack(() => {
        for (const changes of held) {
          const mine = yoursFor(shell, changes, yoursAnalysis);
          if (mine !== undefined) out.set(changes.bookId, mine);
        }
        return out;
      });
    },
    { name: "historyYours" },
  );
};

export type YoursMap = ReadonlyMap<BookId, Yours>;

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
