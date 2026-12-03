import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { Result } from "effect";

import { m } from "#app/paraglide/messages";
import type { DecisionUnit } from "#core/galley";
import type { Diff } from "#core/sync/facts";
import { bookFacts } from "#core/sync/facts";

import type { Shell } from "../../../ProjectContext";
import type { Services } from "../../../services";
import type { SendOutcome, settleWithShared } from "../../../syncActions";
import { writerWatch } from "../../../writerWatch";
import { combineRefusal, combineTrouble, receiveRefusal } from "../../cloud/copy";
import type { Origin } from "../../diff";
import type { ReviewBook } from "../ReviewReader";

export const TYPING_PAUSE_MS = 400;

export const LIVE = new Set(["project", "disk"]);

export const keyOf = (bookId: BookId, unitId: string): string => `${bookId}\0${unitId}`;

type SettleOutcome = Awaited<ReturnType<typeof settleWithShared>>;

export const refusedDetail = (outcome: Extract<SettleOutcome, { kind: "refused" }>): string => {
  if (outcome.receive !== undefined) return receiveRefusal(outcome.receive, outcome.books ?? []);
  if (outcome.combine !== undefined) return combineRefusal(outcome.combine);
  if (outcome.state !== undefined) return combineTrouble(outcome.state);
  return outcome.description;
};

export const settledMessage = (copyReview: boolean, settledNames: readonly string[]): string => {
  const books = settledNames.join(", ");
  if (copyReview) {
    return settledNames.length === 0
      ? m.review_combined_with_your_copy()
      : m.review_combined_books_with_your_copy({ books });
  }
  return settledNames.length === 0
    ? m.review_combined_with_the_shared_project_2()
    : m.review_combined_books_with_the_shared({ books });
};

export type ReceiptAction = "see" | "copy" | "retry" | "send" | "open" | "offer" | "publish";

export interface ReceiptLine {
  readonly tone: "success" | "warning" | "error" | "muted";
  readonly title: string;
  readonly detail?: string;
  readonly action?: ReceiptAction;
}

export const sendAction = (
  outcome: SendOutcome,
): "see" | "copy" | "retry" | "send" | "open" | undefined => {
  if (outcome.kind === "held") return "send";
  if (outcome.kind !== "refused") return undefined;
  if (outcome.reason === "Rejected") return outcome.toCopy === true ? "copy" : "see";
  if (outcome.reason === "Unauthorized") return outcome.noWrite === true ? "retry" : "open";
  return "retry";
};

export interface ChangedSides {
  readonly here: ReadonlySet<string>;
  readonly there: ReadonlySet<string>;
  /**
   * Against a suggestion: what the editor holds that its last recorded version does not, its own
   * unpublished work. What `here` holds beyond it was published after the suggestion was made.
   */
  readonly yours?: ReadonlySet<string>;
}

/**
 * Where a passage's difference came from, against the common version. Against a suggestion,
 * "here" is told apart: the editor's own unpublished work (`yours`), or text published after the
 * suggestion was made (`published`), which its author never saw and is not a decision.
 */
export const originAmong = (
  sides: ChangedSides | undefined,
  units: readonly DecisionUnit[],
): Origin | undefined => {
  if (sides === undefined) return undefined;
  let here = false;
  let there = false;
  let yours = false;
  for (const unit of units)
    for (const sid of [unit.currentAddr?.sid, unit.baselineAddr?.sid]) {
      if (sid === undefined) continue;
      if (sides.yours?.has(sid) === true) yours = true;
      if (sides.here.has(sid)) here = true;
      if (sides.there.has(sid)) there = true;
    }
  if ((here || yours) && there) return "both";
  if (sides.yours === undefined) {
    if (here) return "here";
  } else if (yours) return "yours";
  else if (here) return "published";
  if (there) return "there";
  return undefined;
};

export const changedSinceOf = (
  services: Services,
  baseTexts: ReadonlyMap<BookId, { readonly text: string }>,
  editorOnLeft: boolean,
  books: readonly ReviewBook[],
  /** Against a suggestion: the last recorded version's texts, to tell the editor's own work apart. */
  headTexts?: ReadonlyMap<BookId, { readonly text: string }>,
): ReadonlyMap<BookId, ChangedSides> => {
  const out = new Map<BookId, ChangedSides>();
  const diff: Diff = (before, after) => {
    const found = services.galley.diff(before, after);
    return Result.isSuccess(found) ? found.success : undefined;
  };
  for (const book of books) {
    const ancestor = baseTexts.get(book.bookId)?.text;
    if (ancestor === undefined) continue;
    const editor = editorOnLeft ? book.currentText : book.baselineText;
    const facts = bookFacts(
      {
        bookId: book.bookId,
        path: "",
        base: ancestor,
        mine: editor,
        theirs: editorOnLeft ? book.baselineText : book.currentText,
      },
      diff,
    );
    const here = new Set(facts.mine.refs);
    const there = new Set(facts.theirs.refs);
    if (headTexts === undefined) {
      out.set(book.bookId, { here, there });
      continue;
    }
    const head = headTexts.get(book.bookId)?.text;
    // A book the last version lacks is the editor's own, all of it.
    const yours =
      head === undefined
        ? here
        : new Set(
            bookFacts(
              { bookId: book.bookId, path: "", base: head, mine: editor, theirs: head },
              diff,
            ).mine.refs,
          );
    out.set(book.bookId, { here, there, yours });
  }
  return out;
};

export const writerSide = (shell: Shell) => {
  const project = shell.project();
  const work = writerWatch.facts(project?.root).work;
  if (project === undefined || work.length === 0) return undefined;
  const owners = [...new Set(work.map((each) => each.owner))];
  const texts = new Map<BookId, { text: string; stamp: { revision: number; length: number } }>();
  for (const book of project.books) {
    const text = book.source().text;
    texts.set(book.id, { text, stamp: { revision: 0, length: text.length } });
  }
  for (const each of work)
    texts.set(each.book, {
      text: each.proposal,
      stamp: { revision: 0, length: each.proposal.length },
    });
  return {
    label: m.review_from_writer_owners({ owners: owners.join(", ") }),
    texts: { head: `writer:${work.map((each) => each.head.slice(0, 7)).join("+")}`, texts },
  };
};
