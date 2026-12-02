import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { createSignal } from "solid-js";

import type { DecisionUnit, MergeSide } from "#core/galley";

import { keyOf } from "./helpers";

export function createDecisions() {
  const [decisions, setDecisions] = createSignal<ReadonlyMap<string, MergeSide>>(new Map(), {
    name: "reviewDecisions",
  });
  const [receipt, setReceipt] = createSignal("", { name: "reviewReceipt" });
  const [showChoices, setShowChoices] = createSignal(true, { name: "reviewShowChoices" });
  const originals = new Map<BookId, string>();
  /** Bumped by every start over: what a layout remembers about the decisions before it is dropped. */
  const [round, setRound] = createSignal(0, { name: "reviewRound" });

  const startOver = (): void => {
    setDecisions(new Map());
    originals.clear();
    setRound((was) => was + 1);
    setReceipt("");
    setShowChoices(true);
  };

  const decisionFor = (bookId: BookId, unitId: string): MergeSide | undefined =>
    decisions().get(keyOf(bookId, unitId));

  const decide = (
    bookId: BookId,
    staticUnits: readonly DecisionUnit[],
    side: MergeSide | undefined,
  ): void => {
    setDecisions((held) => {
      const next = new Map(held);
      for (const unit of staticUnits) {
        const key = keyOf(bookId, unit.id);
        if (side === undefined) next.delete(key);
        else next.set(key, side);
      }
      return next;
    });
  };

  return {
    decisions,
    receipt,
    showChoices,
    setShowChoices,
    originals,
    round,
    startOver,
    decisionFor,
    decide,
  };
}

export type Decisions = ReturnType<typeof createDecisions>;
