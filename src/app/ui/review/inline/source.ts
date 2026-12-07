import type { EditorBook } from "@wycliffeassociates/sefer-editor";
import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { createMemo, type Accessor } from "solid-js";

import type { DecisionUnit, MergeSide } from "#core/galley";

import type { Shell } from "../../../ProjectContext";
import type { Origin } from "../../diff";
import type { ReviewBook } from "../reader/types";

/**
 * What the inline layout reads: the books it draws and, for a screen that
 * decides, the decisions. Review fills it from its panel model; History from
 * one version against its parent, where nothing is decided and the text is
 * read-only. The layout itself never knows which.
 */
export interface InlineSource {
  readonly shell: Shell;
  /** The books with something to show, each with its skeleton. */
  readonly books: Accessor<readonly ReviewBook[]>;
  /** The text takes edits and the cards take decisions: Review once it is live; History never. */
  readonly editable: Accessor<boolean>;
  /** A choice made on a verse, if any. */
  readonly decisionFor: (bookId: BookId, unitId: string) => MergeSide | undefined;
  /** The side a verse is drawn as: the choice, or the default until there is one. */
  readonly effectiveFor: (bookId: BookId, unitId: string) => MergeSide | undefined;
  /** Where a change came from: here, there, both, yours or published. */
  readonly originOf: (bookId: BookId, units: readonly DecisionUnit[]) => Origin | undefined;
  /** Each book's text before its first decision: a take is drawn against it. */
  readonly originals: ReadonlyMap<BookId, string>;
  readonly seatBook: (bookId: BookId) => Promise<EditorBook | undefined>;
  /** Who made a change on this side ("You") and on the other. */
  readonly names: Accessor<{ readonly mine: string; readonly theirs: string }>;
}

/**
 * The same source with every change that only moves spacing hidden (`review.hideSpacing`): it
 * reads in the text as it is, with no card and no mark, and is never asked about. Undecided, it
 * takes its default as every unasked change does: kept against your own work, the other side's
 * against a suggestion.
 */
export const withoutSpacing = (source: InlineSource, hide: Accessor<boolean>): InlineSource => {
  const books = createMemo(
    (): readonly ReviewBook[] => {
      const shown = source.books();
      if (!hide()) return shown;
      return shown.map((book) => {
        const hidden = new Set<string>();
        for (const unit of book.skeleton.units)
          if (unit.status !== "unchanged" && unit.isWhitespaceChange) hidden.add(unit.id);
        return hidden.size === 0 ? book : { ...book, hidden };
      });
    },
    { name: "inlineWithoutSpacing" },
  );
  return { ...source, books };
};
