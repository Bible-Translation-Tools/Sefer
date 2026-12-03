import type { JSX } from "@solidjs/web";
import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { Effect, Result } from "effect";
import Ellipsis from "lucide-solid/icons/ellipsis";
import Eye from "lucide-solid/icons/eye";
import EyeOff from "lucide-solid/icons/eye-off";
import { Show, createMemo, createSignal, onCleanup, untrack } from "solid-js";

import { m } from "#app/paraglide/messages";
import { diffSkeleton } from "#core/diff/skeleton";
import type { DecisionUnit, MergeSide } from "#core/galley";

import { REVIEW_CARDS_WIDTH, shellKeys } from "../../settings";
import { syncWatch } from "../../syncWatch";
import { changed } from "../diff";
import {
  Button,
  EmptyState,
  IconButton,
  Menu,
  MenuCheckbox,
  MenuItem,
  MenuSeparator,
  Resizable,
  VirtualList,
  type PopoverAnchor,
  type VirtualSection,
} from "../primitives";
import { bookName } from "../workspace/books";
import { metadataOf } from "../workspace/project";
import { createReplaced } from "./createReplaced";
import { followSetting } from "./followSetting";
import { ChangeCard } from "./inline/ChangeCard";
import { ChangePopup, PublishedNote } from "./inline/ChangePopup";
import { createInlineItems, itemKey, type Item } from "./inline/createInlineItems";
import { createWritten } from "./inline/createWritten";
import { whatOf } from "./inline/describeChange";
import { InlineText } from "./inline/InlineText";
import { SuggestionHere } from "./panel/SuggestionHere";
import { VersionsWaiting } from "./panel/VersionsWaiting";
import type { PanelModel } from "./panelModel";
import { registerChangeSteps } from "./reader/createCursor";
import type { ReviewBook } from "./reader/types";
import { createAnalysisOf } from "./ReviewReader";
import { SuggestionDecline } from "./SuggestionLine";

/**
 * Review drawn the way Google Docs and Notion draw suggested edits: the text
 * with its changes in place, and a card per changed verse beside it. Accept
 * keeps what happened, Reject puts back what was there. The `/review` default;
 * the side-by-side whole book is the other layout (`review.view`).
 */

const other = (side: MergeSide): MergeSide => (side === "current" ? "baseline" : "current");

/** What the card list ends with, after the cards: keys no verse can have. */
const NEXT_BOOK = "\0nextBook";
const ALL_DONE = "\0allDone";
/** First guesses at a row's height, the 12px above it included; each row is measured once drawn. */
const CARD_ESTIMATE = 150;
const NEXT_BOOK_ESTIMATE = 150;
const ALL_DONE_ESTIMATE = 100;

export function InlineReview(props: { readonly panel: PanelModel }): JSX.Element {
  const panel = untrack(() => props.panel);
  const analysisOf = createAnalysisOf(panel.shell.services);
  const replaced = createReplaced({
    decision: (bookId, unitId) => panel.decisions.decisionFor(bookId, unitId),
    decide: (bookId, units, side) => panel.writes.decideAny(bookId, units, side),
    live: () => panel.writes.editable(),
    analysis: (bookId) => {
      const found = panel.units.readerBooks().find((entry) => entry.bookId === bookId);
      return found === undefined ? undefined : analysisOf(bookId, "current", found.currentText);
    },
    round: () => panel.decisions.round(),
  });
  const { items, outcomeOf, pending, done, itemOf } = createInlineItems(panel, replaced.before);
  const written = createWritten(panel);
  // Typing re-diffs on the typing pause like every review: the live text drops
  // a touched word's mark at once, and the pause's compare marks it again.

  const verseIn = (text: string, unit: DecisionUnit): string =>
    unit.current === undefined ? "" : text.slice(unit.current.from, unit.current.to);
  /**
   * Decided, then edited in the text: "Custom edits for this verse", as
   * Spiritual terms says it. A take differs from the side it took again; a
   * verse kept as it was no longer reads as it did when it was kept.
   */
  const customOf = (item: Item): boolean => {
    const decided = panel.decisions.decisionFor(item.book.bookId, item.unit.id);
    if (decided === undefined) return false;
    if (decided === "baseline") return changed(item.unit);
    const was = replaced.before(item.book.bookId, item.unit.id);
    return (
      was !== undefined &&
      verseIn(item.book.currentText, item.unit) !== verseIn(was.analysis.text, was.unit)
    );
  };
  /** A decision, written into the text: Undo of that write takes it back (`createWritten`). */
  const write = (item: Item, side: MergeSide | undefined): void => {
    const { bookId } = item.book;
    written.decide(bookId, item.unit, side, () => replaced.decide(bookId, [item.unit], side));
  };
  /** Picking a side again throws the hand edits away: that side's text comes back. */
  const repick = (item: Item, outcome: "accepted" | "rejected"): void => {
    const side = outcome === "accepted" ? item.accept : other(item.accept);
    const decided = panel.decisions.decisionFor(item.book.bookId, item.unit.id);
    const was = replaced.before(item.book.bookId, item.unit.id);
    // The editor's own side was never written, so it comes back from the book as it was decided.
    if (side === "current" && decided === "current" && was !== undefined) {
      panel.writes.restore(item.book.bookId, [item.unit], was.analysis.text);
      return;
    }
    write(item, side);
  };

  /** The text as it would end up: each verse as decided, or as its default when not yet. */
  const [final, setFinal] = createSignal(false, { name: "inlineFinal" });
  const keys = shellKeys(panel.shell.services.settings);
  const setSetting = (key: typeof keys.reviewBand, on: boolean): void =>
    void panel.shell.services.run(Effect.result(panel.shell.services.settings.set(key, on)));
  /** The active verse's lines banded as well as its words tinted: Settings, `review.band`. */
  const band = followSetting(
    panel.shell.services,
    shellKeys(panel.shell.services.settings).reviewBand,
    "inlineBand",
  );
  /** Chapters with no changes fold to a row each run: Settings, `review.fold`. */
  const fold = followSetting(
    panel.shell.services,
    shellKeys(panel.shell.services.settings).reviewFold,
    "inlineFold",
  );
  // Plain value: Resizable.Panel reads its sizes once, at registration; the split owns the width after.
  const cardsWidth = untrack(() => panel.shell.reviewCardsWidth());
  /**
   * Versions waiting, from "Review and upload": once shown, the screen stays
   * until the person leaves, so Upload's outcome is read rather than replaced
   * by "No differences" the moment nothing is waiting any more.
   */
  let waitingSeen = false;
  const showWaiting = createMemo(
    (): boolean =>
      (waitingSeen ||=
        panel.route.upload() &&
        (syncWatch.sync(panel.shell.project()?.root)?.reading.ahead.length ?? 0) > 0),
    { name: "inlineShowWaiting" },
  );
  /** Decided cards leave the list while this is on. */
  const [hideDecided, setHideDecided] = createSignal(false, { name: "inlineHideDecided" });
  const listed = (): readonly Item[] => (hideDecided() ? pending() : items());

  const [activeKey, setActiveKey] = createSignal<string | undefined>(undefined, {
    name: "inlineActive",
  });
  const [reveal, setReveal] = createSignal(0, { name: "inlineReveal" });
  /** The card list's own scroll: a card scrolls into view only when it is not already. */
  let goTo: ((key: string, align?: "start" | "auto") => void) | undefined;
  const showCard = (key: string): void => goTo?.(key, "auto");
  /** The book on show: it changes only when the person picks a card in another book or Next book. */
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
  /** Next and previous change: the card after or before the active one, in the list's order. */
  registerChangeSteps((delta) =>
    untrack(() => {
      const done = panel.shell.services.composition.observability.span(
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
    shownBook() ?? pending()[0]?.book.bookId ?? panel.units.readerBooks()[0]?.bookId;
  const pendingHere = createMemo(
    (): readonly Item[] => pending().filter((item) => item.book.bookId === bookId()),
    { name: "inlinePendingHere" },
  );
  /** This book's cards, decided ones too: the chapters they are in never fold. */
  const itemsHere = createMemo(
    (): readonly Item[] => items().filter((item) => item.book.bookId === bookId()),
    { name: "inlineItemsHere" },
  );
  const active = createMemo((): Item | undefined => itemOf(activeKey()) ?? pendingHere()[0], {
    name: "inlineActiveItem",
  });
  /**
   * Nothing differs: the book the person came from, as it reads, so the text
   * stays where it was instead of the screen going blank. Its skeleton is the
   * book against itself, every passage unchanged; typing in it re-compares.
   */
  const restingBook = createMemo(
    (): ReviewBook | undefined => {
      if (items().length > 0) return undefined;
      const project = panel.shell.project();
      if (project === undefined) return undefined;
      const wanted = panel.shell.lastLocation(project.root)?.bookId;
      const id = project.books.find((each) => each.id === wanted)?.id ?? project.books[0]?.id;
      const found = id === undefined ? undefined : project.book(id);
      if (found === undefined) return undefined;
      const text = found.source().text;
      const skeleton = diffSkeleton(panel.shell.services.galley, found.id, text, text, {
        unchanged: true,
      });
      if (Result.isFailure(skeleton)) return undefined;
      return {
        bookId: found.id,
        name: bookName(found.id, metadataOf(project)),
        currentText: text,
        baselineText: text,
        skeleton: skeleton.success,
      };
    },
    { name: "inlineRestingBook" },
  );
  const book = (): ReviewBook | undefined =>
    panel.units.readerBooks().find((entry) => entry.bookId === bookId()) ??
    active()?.book ??
    restingBook();
  /** The first undecided card in the next book that has one, after this book in reading order. */
  const nextBook = (): Item | undefined => {
    const books = panel.units.readerBooks().map((entry) => entry.bookId);
    const at = books.indexOf(bookId() ?? books[0]);
    // This book's followers first, then round to the start.
    const order = [...books.slice(at + 1), ...books.slice(0, Math.max(at, 0))];
    for (const next of order) {
      const found = pending().find((item) => item.book.bookId === next);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  /** This book is decided and another is not: the list ends by offering it. */
  const nextShown = createMemo(
    (): Item | undefined =>
      pendingHere().length === 0 && pending().length > 0 ? nextBook() : undefined,
    { name: "inlineNextBook" },
  );
  /** The cards, then what the list ends with, as one virtual list keyed by card. */
  const rows = createMemo(
    (): readonly VirtualSection<Item | undefined>[] => [
      {
        key: "cards",
        rows: [
          ...listed().map((item) => ({ key: item.key, item, estimate: CARD_ESTIMATE })),
          ...(nextShown() === undefined
            ? []
            : [{ key: NEXT_BOOK, item: undefined, estimate: NEXT_BOOK_ESTIMATE }]),
          ...(pending().length === 0
            ? [{ key: ALL_DONE, item: undefined, estimate: ALL_DONE_ESTIMATE }]
            : []),
        ],
      },
    ],
    { name: "inlineCardRows" },
  );

  // The text stays in the mode the person chose: deciding never switches it. A
  // markup-only card's badge shows USFM on request, and leaving Review puts the
  // mode back as it was.
  const modeBefore = untrack(() => panel.shell.mode());
  const usfm = (): boolean => panel.shell.mode() === "usfm";
  const toggleUsfm = (): void => panel.shell.setMode(usfm() ? "default" : "usfm");
  onCleanup(() => panel.shell.setMode(modeBefore));

  const decide = (item: Item, outcome: "accepted" | "rejected" | undefined): void => {
    const side =
      outcome === undefined ? undefined : outcome === "accepted" ? item.accept : other(item.accept);
    setPopup(undefined);
    // The card stays, marked, and stays the active one: flipping between
    // Accept and Reject shows each in the text. Moving on is the person's.
    write(item, side);
    setActiveKey(item.key);
  };

  /**
   * Every card decided one way at once: the ones still waiting, and the ones
   * decided the other way, as picking again on each card would. For everyone,
   * for now: a project-wide format (Format every book) makes thousands of
   * spacing changes nobody will click through one by one.
   * One write per book and side, as the side-by-side Decide all does, so a
   * project with thousands of changes is decided in a few edits, not one
   * re-compare per card; Undo takes each book's back as one step.
   */
  const notYet = (outcome: "accepted" | "rejected"): readonly Item[] =>
    items().filter((item) => outcomeOf(item) !== outcome);
  const decideAll = (outcome: "accepted" | "rejected"): void => {
    const groups = new Map<string, { bookId: BookId; side: MergeSide; units: DecisionUnit[] }>();
    for (const item of untrack(() => notYet(outcome))) {
      const side = outcome === "accepted" ? item.accept : other(item.accept);
      const key = `${item.book.bookId}\0${side}`;
      const group = groups.get(key) ?? { bookId: item.book.bookId, side, units: [] };
      group.units.push(item.unit);
      groups.set(key, group);
    }
    setPopup(undefined);
    for (const { bookId, side, units } of groups.values()) replaced.decide(bookId, units, side);
  };

  const [popup, setPopup] = createSignal<
    { readonly at: PopoverAnchor; readonly key: string; readonly settled?: boolean } | undefined
  >(undefined, { name: "inlinePopup" });
  const popupItem = (): Item | undefined => itemOf(popup()?.key);
  // A settled change's note is a tooltip: it leaves a moment after the pointer does.
  let closing: ReturnType<typeof setTimeout> | undefined;
  const closeSoon = (): void => {
    clearTimeout(closing);
    closing = setTimeout(() => setPopup(undefined), 300);
  };
  onCleanup(() => clearTimeout(closing));
  /** Over text published after the suggestion was made: say so, as a tooltip. */
  const [published, setPublished] = createSignal<
    { readonly at: PopoverAnchor; readonly unit: string } | undefined
  >(undefined, { name: "inlinePublishedNote" });
  let closingPublished: ReturnType<typeof setTimeout> | undefined;
  const closePublishedSoon = (): void => {
    clearTimeout(closingPublished);
    closingPublished = setTimeout(() => setPublished(undefined), 300);
  };
  onCleanup(() => clearTimeout(closingPublished));

  const fromText = (
    bookId: BookId,
    unit: DecisionUnit,
    at: PopoverAnchor,
    onChange: boolean,
  ): void => {
    // A decided card stays in the list, so a decided change finds its card too.
    const found = itemOf(itemKey(bookId, unit.id));
    if (found === undefined) return;
    setActiveKey(found.key);
    showCard(found.key);
    setPopup(
      onChange && outcomeOf(found) === undefined && panel.writes.editable()
        ? { at, key: found.key }
        : undefined,
    );
  };

  return (
    <Show
      when={panel.compare.result()}
      fallback={
        <EmptyState
          title={
            panel.compare.comparing() ? m.review_comparing() : m.review_nothing_to_review_yet()
          }
        />
      }
    >
      {/* Nothing to review still keeps the screen: the header, its controls and "Compare
      something else…" stay, so the base can be changed; the list says there is nothing. */}
      <Show
        when={items().length > 0 || (panel.route.pull() === undefined && !showWaiting())}
        fallback={
          <Show
            when={panel.route.pull() !== undefined}
            fallback={
              // From "Review and upload" with versions waiting: what will go, and Upload.
              <Show
                when={showWaiting()}
                fallback={<EmptyState title={m.review_no_differences()} />}
              >
                <VersionsWaiting />
              </Show>
            }
          >
            {/* Everything the suggestion offers is here already: Save is what brings it in and closes it. */}
            <div class="flex flex-col items-center gap-3 [&>div]:ms-0" data-inline-suggestion-here>
              <SuggestionHere />
              {panel.header("actions")}
            </div>
          </Show>
        }
      >
        {/* The text keeps its own measure, centred in what the split gives it; the cards take the rest. */}
        <div class="flex min-h-0 flex-1 bg-surface-canvas" data-inline-review>
          <Resizable.Root
            class="min-h-0 flex-1"
            onSizesChange={(sizes) => {
              const cards = sizes[1];
              if (cards !== undefined) panel.shell.setReviewCardsWidth(cards);
            }}
          >
            <Resizable.Panel class="flex min-h-0 justify-center pe-2">
              <InlineText
                panel={panel}
                book={book()}
                active={active()}
                reveal={reveal()}
                final={final()}
                band={band()}
                fold={fold()}
                items={itemsHere()}
                onClickUnit={fromText}
                onScroll={() => setPopup(undefined)}
                analysisOf={analysisOf}
                onLeaveSettled={() => {
                  if (popup()?.settled === true) closeSoon();
                  if (published() !== undefined) closePublishedSoon();
                }}
                onHoverSettled={(bookId, unit, at) => {
                  if (book()?.quiet?.has(unit.id) === true) {
                    clearTimeout(closingPublished);
                    if (published()?.unit !== unit.id) setPublished({ at, unit: unit.id });
                    return;
                  }
                  const found = itemOf(itemKey(bookId, unit.id));
                  if (found === undefined || outcomeOf(found) === undefined) return;
                  clearTimeout(closing);
                  if (popup()?.key === found.key) return;
                  setPopup({ at, key: found.key, settled: true });
                }}
              >
                <ChangePopup
                  item={popupItem()}
                  at={popup()?.at}
                  settled={popup()?.settled === true}
                  outcomeOf={outcomeOf}
                  onDecide={decide}
                  onClose={() => setPopup(undefined)}
                  onEnter={() => clearTimeout(closing)}
                  onLeave={() => {
                    if (popup()?.settled === true) closeSoon();
                  }}
                />
                <PublishedNote
                  at={published()?.at}
                  onClose={() => setPublished(undefined)}
                  onEnter={() => clearTimeout(closingPublished)}
                  onLeave={closePublishedSoon}
                />
              </InlineText>
            </Resizable.Panel>
            <Resizable.Handle label={m.review_resize_columns()} />
            <Resizable.Panel
              initialSize={cardsWidth}
              minSize={REVIEW_CARDS_WIDTH.min}
              maxSize={REVIEW_CARDS_WIDTH.max}
              minPixels={() => 280}
              class="flex min-h-0 flex-col"
            >
              {/* The title, Save and Cancel stay at the top; only the cards scroll. */}
              <aside class="flex min-h-0 w-full flex-1 flex-col">
                <div class="flex flex-col gap-3 bg-surface-canvas px-3 pt-3 pb-2 [&_.ms-auto]:ms-0">
                  {panel.header("title")}
                  <div class="flex flex-wrap items-center gap-2 [&>div]:ms-0">
                    {panel.header("actions", () => pending().length === 0)}
                    {/* A suggestion's one action besides Save: closing it. Its author is on the cards. */}
                    <Show when={panel.route.pull()}>
                      {(number) => <SuggestionDecline number={number()} />}
                    </Show>
                    <Button
                      variant="quiet"
                      icon={<Eye aria-hidden="true" />}
                      aria-pressed={final() ? "true" : "false"}
                      title={m.review_show_final_hint()}
                      data-inline-final
                      onClick={() => setFinal((was) => !was)}
                    >
                      {m.review_show_final()}
                    </Button>
                    <Button
                      variant="quiet"
                      icon={<EyeOff aria-hidden="true" />}
                      aria-pressed={hideDecided() ? "true" : "false"}
                      class="ms-auto"
                      data-inline-hide-decided
                      onClick={() => setHideDecided((was) => !was)}
                    >
                      {m.review_hide_decided()}
                      <span class="text-on-surface-secondary tabular-nums">
                        {done().length} / {items().length}
                      </span>
                    </Button>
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
                      <MenuCheckbox
                        checked={band()}
                        onChange={(on) => setSetting(keys.reviewBand, on)}
                        data-testid="inline-band"
                      >
                        {m.settings_review_band()}
                      </MenuCheckbox>
                      <MenuCheckbox
                        checked={fold()}
                        onChange={(on) => setSetting(keys.reviewFold, on)}
                        data-testid="inline-fold"
                      >
                        {m.settings_review_fold()}
                      </MenuCheckbox>
                      <MenuCheckbox
                        checked={usfm()}
                        onChange={toggleUsfm}
                        data-testid="inline-usfm"
                      >
                        {m.review_show_usfm_markup()}
                      </MenuCheckbox>
                      {/* For everyone, for now (Will, 2026-12-03): "Format every book" makes
                      thousands of spacing changes nobody will click through one by one. */}
                      <>
                        <MenuSeparator />
                        <MenuItem
                          disabled={notYet("accepted").length === 0}
                          onSelect={() => decideAll("accepted")}
                          data-testid="inline-accept-all"
                        >
                          {m.review_accept_all()}
                        </MenuItem>
                        <MenuItem
                          disabled={notYet("rejected").length === 0}
                          onSelect={() => decideAll("rejected")}
                          data-testid="inline-reject-all"
                        >
                          {m.review_reject_all()}
                        </MenuItem>
                      </>
                    </Menu>
                  </div>
                </div>
                {/* The scroller clips what overflows it, the cards' shadows too: 8px of room each side.
                Virtual and keyed by card, so only the cards in view are mounted and a decision
                does not remake every card (or lose the list's place). */}
                <VirtualList<Item | undefined>
                  class="min-h-0 flex-1 overflow-y-auto px-2 pb-4"
                  sections={rows()}
                  ref={(scrollTo) => {
                    goTo = scrollTo;
                  }}
                  row={(row, key) =>
                    key === NEXT_BOOK ? (
                      <Show when={nextShown()}>
                        {(next) => (
                          <div
                            class="flex flex-col items-center gap-3 px-4 pt-9 pb-6 text-center"
                            data-inline-book-done
                          >
                            <p class="text-small text-on-surface-secondary">
                              {m.review_every_change_in_book_is_decided({
                                book: book()?.name ?? "",
                              })}
                            </p>
                            <Button
                              size="md"
                              variant="primary"
                              data-inline-next-book
                              onClick={() => pick(next().key)}
                            >
                              {m.review_next_book_name({ book: next().book.name })}
                            </Button>
                          </div>
                        )}
                      </Show>
                    ) : key === ALL_DONE ? (
                      <p class="px-4 pt-9 pb-6 text-center text-small text-on-surface-secondary">
                        {items().length === 0
                          ? m.review_no_differences()
                          : panel.form.unsaved().length === 0 && !panel.form.namesQueued()
                            ? m.review_every_change_is_decided_as_last_version()
                            : m.review_every_change_is_decided_save()}
                      </p>
                    ) : (
                      <Show when={row()}>
                        {(item) => (
                          <div class="pt-3">
                            <ChangeCard
                              item={item()}
                              what={whatOf(item())}
                              usfm={usfm()}
                              onToggleUsfm={toggleUsfm}
                              active={active()?.key === key}
                              editable={panel.writes.editable()}
                              onActivate={() => pick(key)}
                              onDecide={(outcome) => decide(item(), outcome)}
                              outcome={outcomeOf(item())}
                              onUndo={() => decide(item(), undefined)}
                              custom={customOf(item())}
                              onRepick={(outcome) => repick(item(), outcome)}
                            />
                          </div>
                        )}
                      </Show>
                    )
                  }
                />
              </aside>
            </Resizable.Panel>
          </Resizable.Root>
        </div>
      </Show>
    </Show>
  );
}
