import type { EditorBook } from "@wycliffeassociates/sefer-editor";
import { trustedBy, type BookId } from "@wycliffeassociates/sefer-text/book";
import * as TextResult from "@wycliffeassociates/sefer-text/result";
import { Effect, Result } from "effect";

import type { DecisionUnit, MergeSide } from "#core/galley";

import { describe } from "../../../describe";
import type { Shell } from "../../../ProjectContext";
import type { Services } from "../../../services";
import type { Decisions } from "./createDecisions";
import type { Sides } from "./createSides";
import type { Units } from "./createUnits";

export interface WritesInputs {
  readonly shell: Shell;
  readonly services: Services;
  readonly sides: Sides;
  readonly decisions: Decisions;
  readonly units: Units;
  readonly setNote: (note: string) => void;
  /** Told the book's new text the moment a decision writes it, so the comparison need not wait. */
  readonly onWritten?: (bookId: BookId, text: string, decided: boolean) => void;
}

type Operation = ReturnType<Services["composition"]["observability"]["operation"]>;

function applyTaken(
  inputs: WritesInputs,
  operation: Operation,
  book: NonNullable<ReturnType<NonNullable<ReturnType<Shell["project"]>>["book"]>>,
  bookId: BookId,
  live: string,
  from: string,
  chosen: readonly DecisionUnit[],
  /** The write is a decision, or keeps one: the book is decided. */
  decided: boolean,
): void {
  const { shell, services, setNote } = inputs;
  const merged = services.galley.merge(
    from,
    live,
    new Map(chosen.map((unit) => [unit.id, "baseline" as const])),
    "current",
  );
  if (Result.isFailure(merged)) {
    operation.end("refused", { "review.reason": "merge" });
    setNote(merged.failure.description);
    return;
  }
  const splices = services.galley.mergeSplices(live, merged.success, new Map(), "current");
  if (Result.isFailure(splices)) {
    operation.end("refused", { "review.reason": "merge" });
    setNote(splices.failure.description);
    return;
  }
  if (splices.success.length === 0) {
    operation.end("passed", { "review.wrote": false });
    return;
  }
  const applied = book.apply(splices.success, "compare", trustedBy("compare"));
  operation.end(TextResult.isSuccess(applied) ? "passed" : "refused", {
    "review.wrote": TextResult.isSuccess(applied),
    "review.splices": splices.success.length,
  });
  if (TextResult.isFailure(applied)) setNote(describe(applied.failure));
  else inputs.onWritten?.(bookId, book.source().text, decided);
  shell.changed({ kind: "book.apply", books: [bookId] });
}

function writeNow(
  inputs: WritesInputs,
  bookId: BookId,
  staticUnits: readonly DecisionUnit[],
  side: MergeSide | undefined,
): void {
  const { shell, services } = inputs;
  const { originals, decide, decisionFor } = inputs.decisions;
  const book = shell.project()?.book(bookId);
  const other = inputs.units.reviewBooks().find((entry) => entry.bookId === bookId);
  const live = book?.source().text;
  if (book === undefined || other === undefined || live === undefined) return;
  const taking = side === "baseline";
  const putBack = staticUnits.filter((unit) => decisionFor(bookId, unit.id) === "baseline");
  const operation = services.composition.observability.operation("review.diff.take", {
    "review.book": bookId,
    "review.units": staticUnits.length,
    "review.side": side ?? "clear",
  });
  const from = taking ? other.baselineText : originals.get(bookId);
  const chosen = taking ? staticUnits : putBack;
  if (taking && !originals.has(bookId)) originals.set(bookId, live);
  decide(bookId, staticUnits, side);
  if (from === undefined || chosen.length === 0) {
    operation.end("passed", { "review.wrote": false });
    return;
  }
  applyTaken(inputs, operation, book, bookId, live, from, chosen, side !== undefined);
}

export function createWrites(inputs: WritesInputs) {
  const { shell, services } = inputs;
  const { leftId, target } = inputs.sides;
  const { decisionFor } = inputs.decisions;
  const { preset } = inputs.units;

  const editable = (): boolean => target() === "left" && leftId() === "project";

  const write = (
    bookId: BookId,
    staticUnits: readonly DecisionUnit[],
    side: MergeSide | undefined,
  ): void => writeNow(inputs, bookId, staticUnits, side);

  const decideAny = (
    bookId: BookId,
    staticUnits: readonly DecisionUnit[],
    side: MergeSide | undefined,
  ): void => {
    if (!editable()) return;
    const putBackPreset =
      side === undefined &&
      staticUnits.length > 0 &&
      staticUnits.every(
        (unit) => decisionFor(bookId, unit.id) === undefined && preset(bookId, unit) === "baseline",
      );
    write(bookId, staticUnits, putBackPreset ? "current" : side);
  };

  const seatBook = async (bookId: BookId): Promise<EditorBook | undefined> => {
    const project = shell.project();
    if (project === undefined) return undefined;
    const opened = await services.run(Effect.result(project.instantiate(bookId)));
    if (Result.isFailure(opened)) return undefined;
    return services.seated(bookId);
  };

  /**
   * Put units back as they read in `from`, an earlier text of the same book:
   * re-picking a side after editing the verse it settled on throws the edits away.
   */
  const restore = (bookId: BookId, staticUnits: readonly DecisionUnit[], from: string): void => {
    if (!editable()) return;
    const book = shell.project()?.book(bookId);
    const live = book?.source().text;
    if (book === undefined || live === undefined || staticUnits.length === 0) return;
    const operation = services.composition.observability.operation("review.diff.restore", {
      "review.book": bookId,
      "review.units": staticUnits.length,
    });
    applyTaken(inputs, operation, book, bookId, live, from, staticUnits, true);
  };

  /**
   * Undo in the text took a decision's write back, or Redo made it again: the
   * decision follows the text, and writes nothing itself. The comparison is told
   * the book's text at once, so the card does not wait for the typing pause.
   */
  const follow = (
    bookId: BookId,
    staticUnits: readonly DecisionUnit[],
    side: MergeSide | undefined,
    cause: "undo" | "redo",
  ): void => {
    const operation = services.composition.observability.operation("review.diff.follow", {
      "review.book": bookId,
      "review.units": staticUnits.length,
      "review.side": side ?? "clear",
      "review.cause": cause,
      "review.unit": staticUnits.map((unit) => unit.id).join(","),
    });
    inputs.decisions.decide(bookId, staticUnits, side);
    const text = shell.project()?.book(bookId)?.source().text;
    if (text !== undefined) inputs.onWritten?.(bookId, text, side !== undefined);
    operation.end("passed");
  };

  return { editable, writeNow: write, decideAny, seatBook, restore, follow };
}

export type Writes = ReturnType<typeof createWrites>;
