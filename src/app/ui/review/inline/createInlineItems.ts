import type { BookId } from "@wycliffeassociates/sefer-text/book";
import {
  bookAddress,
  chaptersAddress,
  versesAddress,
  type Address,
} from "@wycliffeassociates/sefer-text/location/address";
import { createMemo, untrack } from "solid-js";

import type { DecisionUnit, MergeSide } from "#core/galley";

import { changed, type Replaced } from "../../diff";
import type { ReviewBook } from "../reader/types";
import { editorWhat, type What } from "./describeChange";
import type { InlineSource } from "./source";

export interface Item {
  /** One per card: a verse both sides changed is two cards, one per side. */
  readonly key: string;
  readonly book: ReviewBook;
  readonly unit: DecisionUnit;
  readonly reference: string;
  /** The side Accept chooses: the editor's for a change made here, the other side's for one from there. */
  readonly accept: MergeSide;
  /** Who made the change: this editor's person, or the other side's. */
  readonly from: string;
  /** Both sides changed this verse: Accept takes theirs, Reject keeps the editor's. */
  readonly both: boolean;
  /** Against a suggestion: the editor's own work, not published yet. Accept keeps it. */
  readonly yours: boolean;
  /**
   * What the change does, read while it still differed. Deciding it can make the
   * verse the same on both sides, and a description read then would say nothing
   * changed ("Formatting").
   */
  readonly editor: What;
  /** A change the normal view cannot show: only markup moved. */
  readonly usfmOnly: boolean;
}

export type Outcome = "accepted" | "rejected" | undefined;

/** A card's key: one per verse of a book. */
export const itemKey = (bookId: BookId, unitId: string): string => `${bookId} ${unitId}`;

/** Where a unit is, as an Address the shell's `location.label` names: the front matter is the book. */
const addressOf = (bookId: BookId, unit: DecisionUnit): Address => {
  const at = unit.currentAddr ?? unit.baselineAddr;
  if (at === undefined || at.kind === "frontMatter") return bookAddress(bookId);
  if (at.kind === "chapterOpen") return chaptersAddress(bookId, at.chapter);
  return versesAddress(
    bookId,
    { chapter: at.chapter, verse: at.first },
    { chapter: at.chapter, verse: at.last },
  );
};

/**
 * One card per changed verse, and per decided one. A decided card says what
 * was decided: its description is read from the verse as it stood before the
 * decision (`before`), so a take that made both sides read the same, or hand
 * edits after, do not change it.
 */
export function createInlineItems(
  source: InlineSource,
  before: (bookId: BookId, unitId: string) => Replaced | undefined,
) {
  const items = createMemo(
    (): readonly Item[] => {
      const out: Item[] = [];
      const { mine, theirs } = source.names();
      for (const book of source.books()) {
        for (const unit of book.skeleton.units) {
          // Published after the suggestion was made: quiet in the text, not a card.
          if (book.quiet?.has(unit.id) === true) continue;
          // Hidden by the person (`review.hideSpacing`): neither marked nor a card.
          if (book.hidden?.has(unit.id) === true) continue;
          const decided = source.decisionFor(book.bookId, unit.id);
          if (!changed(unit) && decided === undefined) continue;
          const key = itemKey(book.bookId, unit.id);
          const reference = untrack(() =>
            source.shell.location.label(addressOf(book.bookId, unit)),
          );
          const origin = source.originOf(book.bookId, [unit]);
          const was = before(book.bookId, unit.id);
          // A markup-only change is described by its markers ("Removed a poetry line (\\q2)"), not as USFM text.
          const editor =
            was === undefined
              ? editorWhat(unit, book, false)
              : editorWhat(
                  was.unit,
                  { currentText: was.analysis.text, baselineText: book.baselineText },
                  false,
                );
          const base = {
            book,
            unit,
            reference,
            key,
            editor,
            usfmOnly: editor.verb === "Formatting",
          };
          // One card per verse, so one decision per card: a verse both sides
          // changed is theirs to Accept, or the editor's to keep with Reject.
          if (origin === "both" || origin === "there")
            out.push({
              ...base,
              accept: "baseline",
              from: theirs,
              both: origin === "both",
              yours: false,
            });
          else
            out.push({
              ...base,
              accept: "current",
              from: mine,
              both: false,
              yours: origin === "yours",
            });
        }
      }
      return out;
    },
    { name: "inlineReviewItems" },
  );

  const outcomeOf = (item: Item): Outcome => {
    // Only an explicit choice counts: the engine's presets still wait for one here.
    const decided = source.decisionFor(item.book.bookId, item.unit.id);
    if (decided === undefined) return undefined;
    return decided === item.accept ? "accepted" : "rejected";
  };
  const pending = createMemo(
    (): readonly Item[] => items().filter((item) => outcomeOf(item) === undefined),
    { name: "inlinePending" },
  );
  const done = createMemo(
    (): readonly Item[] => items().filter((item) => outcomeOf(item) !== undefined),
    { name: "inlineDone" },
  );
  const byKey = createMemo(
    (): ReadonlyMap<string, Item> => new Map(items().map((item) => [item.key, item] as const)),
    { name: "inlineItemsByKey" },
  );
  const itemOf = (key: string | undefined): Item | undefined =>
    key === undefined ? undefined : byKey().get(key);

  return { items, outcomeOf, pending, done, itemOf };
}
