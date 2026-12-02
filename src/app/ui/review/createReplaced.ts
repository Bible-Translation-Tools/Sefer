import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { createSignal, untrack } from "solid-js";

import type { Analysis, DecisionUnit, MergeSide } from "#core/galley";

import { changed, type Hunk, type Replaced } from "../diff";

type Decide = (bookId: BookId, units: readonly DecisionUnit[], side: MergeSide | undefined) => void;

export interface ReplacedOptions {
  readonly decision: (bookId: BookId, unitId: string) => MergeSide | undefined;
  readonly decide: Decide;
  /** Decisions are written into the editor as they are made: a take rewrites the verse. */
  readonly live: () => boolean;
  /** The current side's analysis, which a unit's ranges point into while it still differs. */
  readonly analysis: (bookId: BookId) => Analysis | undefined;
  /** Bumped when the review starts over: what was held for the round before is dropped. */
  readonly round?: () => number;
}

export interface ReplacedRecords {
  /** `decide`, holding each unit as it stood before its first decision. */
  readonly decide: Decide;
  /** What each take in a hunk wrote over, for its "Was" line. */
  readonly replacedOf: (hunk: Hunk) => readonly Replaced[];
  /**
   * The unit as it stood before its decision, while it is decided: what the
   * decision changed, read while it still differed. Taking the other side's
   * words makes the verse read as theirs, and a description read then would say
   * nothing changed.
   */
  readonly before: (bookId: BookId, unitId: string) => Replaced | undefined;
}

const keyOf = (bookId: string, unitId: string): string => `${bookId}\0${unitId}`;

/**
 * What each decision wrote over. Taking the other side rewrites the editor when
 * decisions are live, so the editor's words are kept here, as they stood when
 * the unit was first decided or taken; clearing drops them. Undo in the text
 * clearing a decision does not come through here, so Redo deciding it again
 * finds them still held.
 */
export function createReplaced(options: ReplacedOptions): ReplacedRecords {
  const roundNow = (): number => options.round?.() ?? 0;
  const [held, setHeld] = createSignal<{
    readonly round: number;
    readonly units: ReadonlyMap<string, Replaced>;
  }>({ round: untrack(roundNow), units: new Map() }, { name: "reviewReplaced" });
  const units = (): ReadonlyMap<string, Replaced> => {
    const now = held();
    return now.round === roundNow() ? now.units : new Map();
  };

  const decide: Decide = (bookId, staticUnits, side) => {
    const analysis = untrack(() => options.analysis(bookId));
    const round = untrack(roundNow);
    setHeld((was) => {
      const next = new Map(was.round === round ? was.units : []);
      for (const unit of staticUnits) {
        const key = keyOf(bookId, unit.id);
        const decided = untrack(() => options.decision(bookId, unit.id));
        if (side === undefined) next.delete(key);
        // A first decision, or a take over a verse that was kept: it writes over the verse as it stands.
        else if (
          analysis !== undefined &&
          (decided === undefined || (side === "baseline" && decided !== "baseline"))
        )
          next.set(key, { unit, analysis });
      }
      return { round, units: next };
    });
    options.decide(bookId, staticUnits, side);
  };

  const before = (bookId: BookId, unitId: string): Replaced | undefined =>
    options.decision(bookId, unitId) === undefined ? undefined : units().get(keyOf(bookId, unitId));

  const replacedOf = (hunk: Hunk): readonly Replaced[] =>
    hunk.units.flatMap((unit) => {
      if (options.decision(hunk.bookId, unit.id) !== "baseline" || !options.live()) return [];
      const found = units().get(keyOf(hunk.bookId, unit.id));
      return found === undefined || found.unit.current === undefined || !changed(found.unit)
        ? []
        : [found];
    });

  return { decide, replacedOf, before };
}
