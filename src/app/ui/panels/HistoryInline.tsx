import type { JSX } from "@solidjs/web";
import type { BookId } from "@wycliffeassociates/sefer-text/book";
import Ellipsis from "lucide-solid/icons/ellipsis";
import { Show, createMemo, untrack, type Accessor } from "solid-js";

import { m } from "../../paraglide/messages";
import type { Shell } from "../../ProjectContext";
import { Button, IconButton, Menu, VirtualList, type VirtualSection } from "../primitives";
import { ChangeCard } from "../review/inline/ChangeCard";
import { createInlineItems, itemKey, type Item } from "../review/inline/createInlineItems";
import { createInlineNav } from "../review/inline/createInlineNav";
import { createInlineView } from "../review/inline/createInlineView";
import { whatOf } from "../review/inline/describeChange";
import { InlineFrame } from "../review/inline/InlineFrame";
import { InlineText } from "../review/inline/InlineText";
import type { InlineSource } from "../review/inline/source";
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
  const source: InlineSource = {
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
  const analysisOf = createAnalysisOf(shell.services);
  const { items, itemOf } = createInlineItems(source, () => undefined);
  const view = createInlineView(shell);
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
            title={m.history_write_this_wording_into_your()}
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
            title={m.history_write_this_wording_into_your()}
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
          <div class="flex items-center justify-end">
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
