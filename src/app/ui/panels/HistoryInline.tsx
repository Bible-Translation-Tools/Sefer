import type { JSX } from "@solidjs/web";
import type { BookId } from "@wycliffeassociates/sefer-text/book";
import Ellipsis from "lucide-solid/icons/ellipsis";
import { For, Show, createMemo, untrack, type Accessor } from "solid-js";

import { m } from "../../paraglide/messages";
import type { Shell } from "../../ProjectContext";
import {
  Badge,
  Button,
  IconButton,
  Menu,
  Select,
  VirtualList,
  type VirtualSection,
} from "../primitives";
import { ChangeCard } from "../review/inline/ChangeCard";
import { createInlineItems, itemKey, type Item } from "../review/inline/createInlineItems";
import { createInlineNav } from "../review/inline/createInlineNav";
import { createInlineView } from "../review/inline/createInlineView";
import { whatOf } from "../review/inline/describeChange";
import { InlineFrame } from "../review/inline/InlineFrame";
import { InlineText } from "../review/inline/InlineText";
import { withoutSpacing, type InlineSource } from "../review/inline/source";
import type { ReviewBook } from "../review/reader/types";
import { createAnalysisOf } from "../review/ReviewReader";
import { adopt, yoursAt, type Spot, type YoursMap } from "./historyYours";

/** First guess at a card's height, the 12px above it included; each is measured once drawn. */
const CARD_ESTIMATE = 150;

const NO_ORIGINALS: ReadonlyMap<BookId, string> = new Map<BookId, string>();

/**
 * One version against its parent, drawn as Review draws changes: the text
 * with the version's changes in place, a card per changed verse beside it.
 * Nothing is decided here and the text is read-only. The active card offers
 * Adopt, and only where adopting would change your text (Will, 2026-12-07).
 */
export function HistoryInline(props: {
  readonly shell: Shell;
  readonly books: readonly ReviewBook[];
  /** The version's author: every card's change is theirs. */
  readonly author: string;
  readonly yours: Accessor<YoursMap>;
  /** The version's title and what it changed, above the cards. */
  readonly header: JSX.Element;
}): JSX.Element {
  const shell = untrack(() => props.shell);
  const view = createInlineView(shell);
  const raw: InlineSource = {
    shell,
    books: () => props.books,
    editable: () => false,
    decisionFor: () => undefined,
    effectiveFor: () => undefined,
    originOf: () => "here",
    originals: NO_ORIGINALS,
    seatBook: () => Promise.resolve(undefined),
    names: () => ({ mine: props.author, theirs: props.author }),
  };
  const source = withoutSpacing(raw, view.hideSpacing);
  const analysisOf = createAnalysisOf(shell.services);
  const { items, itemOf } = createInlineItems(source, () => undefined);
  const nav = createInlineNav({ source, items, listed: items, waiting: items, itemOf });

  const rows = createMemo(
    (): readonly VirtualSection<Item>[] => [
      {
        key: "cards",
        rows: items().map((item) => ({ key: item.key, item, estimate: CARD_ESTIMATE })),
      },
    ],
    { name: "historyInlineRows" },
  );

  /** Each book's cards, in the version's book order: the picker's options. */
  const perBook = createMemo(
    (): readonly { readonly book: ReviewBook; readonly count: number }[] =>
      props.books.map((book) => ({
        book,
        count: items().filter((item) => item.book.bookId === book.bookId).length,
      })),
    { name: "historyInlinePerBook" },
  );
  /** Picking a book goes to its first change. */
  const showBook = (bookId: string): void => {
    const first = items().find((item) => item.book.bookId === bookId);
    if (first !== undefined) nav.pick(first.key);
  };

  /** Adopt this version, and Adopt before it: each only where your text reads otherwise. */
  const actionsOf = (item: Item): JSX.Element => {
    const spot: Spot = { bookId: item.book.bookId, units: [item.unit] };
    const differsNow = yoursAt(props.yours(), spot, "current").length > 0;
    const differsBefore = yoursAt(props.yours(), spot, "baseline").length > 0;
    if (!differsNow && !differsBefore) return undefined;
    return (
      <>
        <Show when={differsNow}>
          <p class="w-full text-smallest text-on-surface-tertiary" data-history-yours-differs>
            {m.history_yours_differs()}
          </p>
          <Button
            size="md"
            variant="secondary"
            data-history-adopt="current"
            onClick={(event: MouseEvent) => {
              event.stopPropagation();
              adopt(shell, props.yours(), spot, "current");
            }}
          >
            {m.history_adopt_this_version()}
          </Button>
        </Show>
        <Show when={differsBefore}>
          <Button
            size="md"
            variant="secondary"
            data-history-adopt="baseline"
            onClick={(event: MouseEvent) => {
              event.stopPropagation();
              adopt(shell, props.yours(), spot, "baseline");
            }}
          >
            {m.history_adopt_before()}
          </Button>
        </Show>
      </>
    );
  };

  return (
    <InlineFrame
      shell={shell}
      text={
        <InlineText
          source={source}
          book={nav.book()}
          active={nav.active()}
          reveal={nav.reveal()}
          final={false}
          band={view.band()}
          fold={view.fold()}
          items={nav.itemsHere()}
          analysisOf={analysisOf}
          onClickUnit={(bookId, unit) => {
            const found = itemOf(itemKey(bookId, unit.id));
            if (found !== undefined) nav.pick(found.key);
          }}
          onHoverSettled={() => {}}
          onLeaveSettled={() => {}}
          onScroll={() => {}}
        />
      }
      header={
        <>
          {props.header}
          {/* Which book, as one control rather than a badge per book (Will, 2026-12-07); the view's ⋯ on the same row. */}
          <div class="flex min-w-0 items-center gap-2" data-history-book>
            <Show
              when={perBook().length > 1}
              fallback={
                <Show when={perBook()[0]}>
                  {(one) => (
                    <span class="flex min-w-0 flex-1 items-center gap-2">
                      <strong
                        class="truncate text-small font-semibold text-on-surface-primary"
                        data-keep-case
                      >
                        {one().book.name}
                      </strong>
                      <Badge tone="warning">{m.common_count_changes({ count: one().count })}</Badge>
                    </span>
                  )}
                </Show>
              }
            >
              <Select
                size="sm"
                wrapperClass="min-w-0 flex-1"
                class="w-full"
                aria-label={m.history_book()}
                value={nav.bookId() ?? ""}
                data-history-book-pick
                onChange={(event) => showBook(event.currentTarget.value)}
              >
                <For each={perBook()}>
                  {(entry) => (
                    <option value={entry.book.bookId}>
                      {m.history_book_with_changes({
                        book: entry.book.name,
                        changes: m.common_count_changes({ count: entry.count }),
                      })}
                    </option>
                  )}
                </For>
              </Select>
            </Show>
            {/* How this view draws: the defaults are in Settings, this changes them. */}
            <Menu
              label={m.review_more_actions()}
              side="bottom"
              align="end"
              trigger={
                <IconButton
                  label={m.review_more_actions()}
                  size="sm"
                  icon={<Ellipsis />}
                  data-inline-more
                />
              }
            >
              {view.menuItems()}
            </Menu>
          </div>
        </>
      }
      cards={
        <VirtualList<Item>
          class="min-h-0 flex-1 overflow-y-auto px-2 pb-4"
          sections={rows()}
          ref={nav.setScroller}
          row={(row, key) => (
            <Show when={row()}>
              {(item) => (
                <div class="pt-3">
                  <ChangeCard
                    item={item()}
                    what={whatOf(item())}
                    usfm={view.usfm()}
                    onToggleUsfm={view.toggleUsfm}
                    active={nav.active()?.key === key}
                    editable={false}
                    onActivate={() => nav.pick(key)}
                    actions={actionsOf(item())}
                  />
                </div>
              )}
            </Show>
          )}
        />
      }
    />
  );
}
