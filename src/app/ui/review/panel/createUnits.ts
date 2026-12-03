import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { Result } from "effect";
import { createMemo } from "solid-js";

import type { BookComparison } from "#core/compare";
import type { DecisionUnit, MergeSide } from "#core/galley";

import type { Services } from "../../../services";
import type { Origin } from "../../diff";
import type { ReviewBook } from "../ReviewReader";
import type { Compare } from "./createCompare";
import type { Decisions } from "./createDecisions";
import type { ReviewRoute } from "./createReviewRoute";
import type { Sides } from "./createSides";
import { changedSinceOf, keyOf, originAmong, type ChangedSides } from "./helpers";

export interface UnitsInputs {
  readonly services: Services;
  readonly route: ReviewRoute;
  readonly sides: Sides;
  readonly decisions: Decisions;
  readonly compare: Compare;
  readonly nameOf: (bookId: BookId) => string;
}

type ReviewBooks = () => readonly ReviewBook[];
type OriginOf = (bookId: BookId, units: readonly DecisionUnit[]) => Origin | undefined;
type Preset = (bookId: BookId, unit: DecisionUnit) => MergeSide | undefined;
type EffectiveFor = (bookId: BookId, unitId: string) => MergeSide | undefined;

function createReviewedBooks(inputs: UnitsInputs) {
  const { services, nameOf } = inputs;
  const { rightId, againstShared, common, version } = inputs.sides;
  const { pull } = inputs.route;
  const { changed, skeletons } = inputs.compare;

  const reviewBooks = createMemo(
    (): readonly ReviewBook[] => {
      const out: ReviewBook[] = [];
      for (const book of changed()) {
        if (book.leftText === undefined || book.rightText === undefined) continue;
        const found = skeletons().get(book.bookId);
        if (found === undefined || Result.isFailure(found)) continue;
        out.push({
          bookId: book.bookId,
          name: nameOf(book.bookId),
          currentText: book.leftText,
          baselineText: book.rightText,
          skeleton: found.success,
        });
      }
      return out;
    },
    { name: "reviewBooks" },
  );

  const changedSince = createMemo(
    (): ReadonlyMap<BookId, ChangedSides> => {
      if (!againstShared()) return new Map();
      const base = common.recorded();
      const editorOnLeft = rightId() === "shared";
      // Against a suggestion the editor's own work is told apart from what was published after
      // it was made, by the last recorded version: until that is read, both read as "here".
      const head = pull() !== undefined && version.recorded().read ? version.recorded() : undefined;
      return changedSinceOf(services, base.texts, editorOnLeft, reviewBooks(), head?.texts);
    },
    { name: "reviewChangedSince" },
  );

  const originOf: OriginOf = (bookId, units) => originAmong(changedSince().get(bookId), units);
  return { reviewBooks, originOf };
}

/** What a suggestion offers: its own changes and the passages both sides changed, not the editor's. */
const offered = (origin: Origin | undefined): boolean => origin === "there" || origin === "both";

/**
 * Against a suggestion, every difference is shown, labelled by where it came from (review.md,
 * "Every difference is shown"). Text published after the suggestion was made is QUIET: in the
 * text, not a card or a decision, so Accept all cannot undo it. The reader books carry those
 * passages as `quiet`.
 */
function createQuiet(inputs: UnitsInputs, reviewBooks: ReviewBooks, originOf: OriginOf) {
  const { pull } = inputs.route;

  const quiet = createMemo(
    (): ReadonlyMap<BookId, ReadonlySet<string>> => {
      const out = new Map<BookId, ReadonlySet<string>>();
      if (pull() === undefined) return out;
      for (const book of reviewBooks()) {
        const ids = new Set<string>();
        for (const unit of book.skeleton.units)
          if (unit.status !== "unchanged" && originOf(book.bookId, [unit]) === "published")
            ids.add(unit.id);
        if (ids.size > 0) out.set(book.bookId, ids);
      }
      return out;
    },
    { name: "reviewQuiet" },
  );
  const isQuiet = (bookId: BookId, unitId: string): boolean =>
    quiet().get(bookId)?.has(unitId) === true;

  const readerBooks = createMemo(
    (): readonly ReviewBook[] => {
      const books = reviewBooks();
      const held = quiet();
      if (held.size === 0) return books;
      return books.map((book) => {
        const passages = held.get(book.bookId);
        return passages === undefined ? book : { ...book, quiet: passages };
      });
    },
    { name: "reviewReaderBooks" },
  );

  /** The passages the suggestion offers, undecided or not. */
  const offeredCount = (): number => {
    let count = 0;
    for (const book of reviewBooks())
      for (const unit of book.skeleton.units)
        if (unit.status !== "unchanged" && offered(originOf(book.bookId, [unit]))) count += 1;
    return count;
  };
  /** Books in which the suggestion offers something. */
  const offeredBooks = (): number =>
    reviewBooks().filter((book) =>
      book.skeleton.units.some(
        (unit) => unit.status !== "unchanged" && offered(originOf(book.bookId, [unit])),
      ),
    ).length;
  return { isQuiet, readerBooks, offeredCount, offeredBooks };
}

function createPresets(
  inputs: UnitsInputs,
  reviewBooks: ReviewBooks,
  originOf: OriginOf,
): { preset: Preset; effectiveFor: EffectiveFor } {
  const { againstShared } = inputs.sides;
  const { decisionFor } = inputs.decisions;

  const preset: Preset = (bookId, unit) => {
    if (!againstShared()) return undefined;
    const origin = originOf(bookId, [unit]);
    if (origin === "there") return "baseline";
    // The editor's own work is preset to the editor's; published text is kept as it is.
    return origin === "here" || origin === "yours" || origin === "published"
      ? "current"
      : undefined;
  };

  const effectiveFor: EffectiveFor = (bookId, unitId) => {
    const held = decisionFor(bookId, unitId);
    if (held !== undefined || !againstShared()) return held;
    const unit = reviewBooks()
      .find((book) => book.bookId === bookId)
      ?.skeleton.units.find((entry) => entry.id === unitId);
    return unit === undefined ? undefined : preset(bookId, unit);
  };
  return { preset, effectiveFor };
}

function createTallies(
  inputs: UnitsInputs,
  reviewBooks: ReviewBooks,
  originOf: OriginOf,
  isQuiet: (bookId: BookId, unitId: string) => boolean,
  preset: Preset,
  effectiveFor: EffectiveFor,
) {
  const { pull } = inputs.route;
  const { againstShared } = inputs.sides;
  const { decisions, decisionFor } = inputs.decisions;

  /**
   * What the suggestion offers and how much of it is taken: decisions as made (a take is written
   * at once and its passage then reads unchanged), and the presets of the rest. The editor's own
   * work and the quiet published text are not the suggestion's to offer.
   */
  const suggestionTally = (): { readonly offered: number; readonly taken: number } => {
    let offered = 0;
    let taken = 0;
    if (pull() === undefined) return { offered, taken };
    const unitOf = new Map<string, readonly [BookId, DecisionUnit]>();
    for (const book of reviewBooks())
      for (const unit of book.skeleton.units)
        unitOf.set(keyOf(book.bookId, unit.id), [book.bookId, unit]);
    const owned = (bookId: BookId, unit: DecisionUnit): boolean => {
      const origin = originOf(bookId, [unit]);
      return origin === "yours" || origin === "published" || origin === "here";
    };
    for (const [key, side] of decisions()) {
      const found = unitOf.get(key);
      if (found !== undefined && side === "current" && owned(...found)) continue;
      offered += 1;
      if (side === "baseline") taken += 1;
    }
    for (const book of reviewBooks())
      for (const unit of book.skeleton.units) {
        if (unit.status === "unchanged" || decisionFor(book.bookId, unit.id) !== undefined)
          continue;
        if (owned(book.bookId, unit)) continue;
        offered += 1;
        if (preset(book.bookId, unit) === "baseline") taken += 1;
      }
    return { offered, taken };
  };
  const declineOnly = (): boolean => {
    const tally = suggestionTally();
    return tally.offered > 0 && tally.taken === 0;
  };

  const undecidedBoth = (): number => {
    if (!againstShared()) return 0;
    let count = 0;
    for (const book of reviewBooks())
      for (const unit of book.skeleton.units)
        if (
          unit.status !== "unchanged" &&
          decisionFor(book.bookId, unit.id) === undefined &&
          preset(book.bookId, unit) === undefined
        )
          count += 1;
    return count;
  };

  const totals = () => {
    let total = 0;
    let decided = 0;
    for (const book of reviewBooks())
      for (const unit of book.skeleton.units) {
        // Published after the suggestion was made: shown, but not a decision.
        if (isQuiet(book.bookId, unit.id)) continue;
        const held = effectiveFor(book.bookId, unit.id);
        if (unit.status === "unchanged" && held === undefined) continue;
        total += 1;
        if (held !== undefined) decided += 1;
      }
    return { total, decided };
  };
  return { declineOnly, undecidedBoth, totals };
}

export function createUnits(inputs: UnitsInputs) {
  const { changed } = inputs.compare;
  const { reviewBooks, originOf } = createReviewedBooks(inputs);
  const quiet = createQuiet(inputs, reviewBooks, originOf);
  const { preset, effectiveFor } = createPresets(inputs, reviewBooks, originOf);
  const tallies = createTallies(inputs, reviewBooks, originOf, quiet.isQuiet, preset, effectiveFor);

  const oneSided = (): readonly BookComparison[] =>
    changed().filter((book) => book.presence !== "both");

  return { reviewBooks, originOf, ...quiet, preset, effectiveFor, ...tallies, oneSided };
}

export type Units = ReturnType<typeof createUnits>;
