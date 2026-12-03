import type { BookId } from "@wycliffeassociates/sefer-text/book";
import {
  bookAddress,
  chaptersAddress,
  versesAddress,
  type Address,
} from "@wycliffeassociates/sefer-text/location/address";
import { createEffect, createMemo, createSignal, untrack, type Accessor } from "solid-js";

import { designStandIn } from "#app/designStandIn";
import { m } from "#app/paraglide/messages";
import { suggestionDetails } from "#app/suggestions";
import type { DecisionUnit, MergeSide } from "#core/galley";

import { changed, type Replaced } from "../../diff";
import type { PanelModel } from "../panelModel";
import type { ReviewBook } from "../reader/types";
import { editorWhat, type What } from "./describeChange";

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
 * Who made the other side's changes, for the cards: a suggestion's author
 * when this is a suggestion, else the other side's short name. Real commit
 * authors for the shared project are a later step.
 */
function createTheirName(panel: PanelModel): Accessor<string> {
  const [author, setAuthor] = createSignal<string | undefined>(undefined, {
    name: "inlineSuggestionAuthor",
  });
  createEffect(
    () => ({ project: panel.shell.project(), number: panel.route.search().pull }),
    ({ project, number }) => {
      if (project === undefined || number === undefined) return;
      void suggestionDetails(panel.shell.services, project, number).then((held) =>
        setAuthor(held?.suggestion.author),
      );
    },
  );
  // A design build's suggestion stands in after the screen opens, so it is read here, not fetched.
  const standIn = (): string | undefined =>
    __SEFER_DESIGN__
      ? (designStandIn().author ?? designStandIn().suggestion?.suggestion.author)
      : undefined;
  return () => standIn() ?? author() ?? panel.sides.rightShort();
}

/** Who is editing on this device: "You", or the design build's stand-in. */
const myName = (): string =>
  (__SEFER_DESIGN__ ? designStandIn().editor : undefined) ?? m.review_you();

/**
 * One card per changed verse, and per decided one. A decided card says what
 * was decided: its description is read from the verse as it stood before the
 * decision (`before`), so a take that made both sides read the same, or hand
 * edits after, do not change it.
 */
export function createInlineItems(
  panel: PanelModel,
  before: (bookId: BookId, unitId: string) => Replaced | undefined,
) {
  const theirName = createTheirName(panel);
  const items = createMemo(
    (): readonly Item[] => {
      const out: Item[] = [];
      const theirs = theirName();
      const mine = myName();
      for (const book of panel.units.readerBooks()) {
        for (const unit of book.skeleton.units) {
          // Published after the suggestion was made: quiet in the text, not a card.
          if (book.quiet?.has(unit.id) === true) continue;
          const decided = panel.decisions.decisionFor(book.bookId, unit.id);
          if (!changed(unit) && decided === undefined) continue;
          const key = itemKey(book.bookId, unit.id);
          const reference = untrack(() => panel.shell.location.label(addressOf(book.bookId, unit)));
          const origin = panel.units.originOf(book.bookId, [unit]);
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
    const decided = panel.decisions.decisionFor(item.book.bookId, item.unit.id);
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
