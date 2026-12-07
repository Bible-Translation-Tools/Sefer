import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { createMemo, createSignal, untrack, type Accessor } from "solid-js";

import { registerChangeSteps } from "../reader/createCursor";
import type { ReviewBook } from "../reader/types";
import type { Item } from "./createInlineItems";
import type { InlineSource } from "./source";

/**
 * Which card is active and which book the text shows. Picking a card makes it
 * active and brings its verse into view; Next and Previous change step through
 * the listed cards. The book changes only when a card in another book is picked.
 * `waiting` is where the screen starts: Review's undecided cards, History's all.
 */
export function createInlineNav(options: {
  readonly source: InlineSource;
  readonly items: Accessor<readonly Item[]>;
  readonly listed: Accessor<readonly Item[]>;
  readonly waiting: Accessor<readonly Item[]>;
  readonly itemOf: (key: string | undefined) => Item | undefined;
  /** The book to show when there are no cards at all. */
  readonly resting?: Accessor<ReviewBook | undefined>;
}) {
  const { source, items, listed, waiting, itemOf } = options;
  const [activeKey, setActiveKey] = createSignal<string | undefined>(undefined, {
    name: "inlineActive",
  });
  const [reveal, setReveal] = createSignal(0, { name: "inlineReveal" });
  /** The card list's own scroll: a card scrolls into view only when it is not already. */
  let goTo: ((key: string, align?: "start" | "auto") => void) | undefined;
  const setScroller = (scrollTo: (key: string, align?: "start" | "auto") => void): void => {
    goTo = scrollTo;
  };
  const showCard = (key: string): void => goTo?.(key, "auto");
  const [shownBook, setShownBook] = createSignal<BookId | undefined>(undefined, {
    name: "inlineBook",
  });
  /** Make a card active and bring its verse into view in the text. */
  const pick = (key: string | undefined): void => {
    const picked = itemOf(key);
    if (picked !== undefined) setShownBook(picked.book.bookId);
    setActiveKey(key);
    setReveal((count) => count + 1);
    if (key !== undefined) showCard(key);
  };
  registerChangeSteps((delta) =>
    untrack(() => {
      const done = source.shell.services.composition.observability.span(
        "review.diff.step",
        "inline",
      );
      const keys = listed().map((item) => item.key);
      const at = keys.indexOf(active()?.key ?? "");
      const to = at < 0 ? (delta > 0 ? 0 : keys.length - 1) : at + delta;
      const key = keys[Math.min(Math.max(to, 0), keys.length - 1)];
      if (key !== undefined) pick(key);
      done();
    }),
  );
  const bookId = (): BookId | undefined =>
    shownBook() ?? waiting()[0]?.book.bookId ?? source.books()[0]?.bookId;
  const waitingHere = createMemo(
    (): readonly Item[] => waiting().filter((item) => item.book.bookId === bookId()),
    { name: "inlinePendingHere" },
  );
  /** This book's cards, decided ones too: the chapters they are in never fold. */
  const itemsHere = createMemo(
    (): readonly Item[] => items().filter((item) => item.book.bookId === bookId()),
    { name: "inlineItemsHere" },
  );
  const active = createMemo((): Item | undefined => itemOf(activeKey()) ?? waitingHere()[0], {
    name: "inlineActiveItem",
  });
  const book = (): ReviewBook | undefined =>
    source.books().find((entry) => entry.bookId === bookId()) ??
    active()?.book ??
    options.resting?.();

  return {
    activeKey,
    setActiveKey,
    reveal,
    pick,
    showCard,
    setScroller,
    bookId,
    book,
    active,
    itemsHere,
    waitingHere,
  };
}
