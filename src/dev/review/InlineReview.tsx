import type { JSX } from "@solidjs/web";
import { Category, MARKERS } from "@wycliffeassociates/scripture-kitchen/reader";
import type { BookId } from "@wycliffeassociates/sefer-text/book";
import {
  bookAddress,
  chaptersAddress,
  versesAddress,
  type Address,
} from "@wycliffeassociates/sefer-text/location/address";
import { Result } from "effect";
import Braces from "lucide-solid/icons/braces";
import Check from "lucide-solid/icons/check";
import Eye from "lucide-solid/icons/eye";
import EyeOff from "lucide-solid/icons/eye-off";
import Pencil from "lucide-solid/icons/pencil";
import Undo2 from "lucide-solid/icons/undo-2";
import X from "lucide-solid/icons/x";
import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  onCleanup,
  untrack,
} from "solid-js";

import { designStandIn } from "#app/designStandIn";
import { uiLocale } from "#app/locale";
import { m } from "#app/paraglide/messages";
import { BookDiff, changed, replacements, type BookDiffApi, type Replaced } from "#app/ui/diff";
import {
  Button,
  EmptyState,
  IconButton,
  Popover,
  VirtualList,
  cx,
  type PopoverAnchor,
  type VirtualSection,
} from "#app/ui/primitives";
import { createReplaced } from "#app/ui/review/createReplaced";
import { registerChangeSteps } from "#app/ui/review/reader/createCursor";
import { createPrepared } from "#app/ui/review/reader/createPrepared";
import { createSeats } from "#app/ui/review/reader/createSeats";
import type { ReviewBook } from "#app/ui/review/reader/types";
import type { PanelModel } from "#app/ui/review/ReviewPanel";
import { createAnalysisOf } from "#app/ui/review/ReviewReader";
import { nameBlock } from "#app/ui/workspace/blockNames";
import { chapterGaps } from "#core/book/chapters";
import { diffSkeleton } from "#core/diff/skeleton";
import type { DecisionUnit, MergeSide } from "#core/galley";

/**
 * DESIGN EXPLORATION: Review drawn the way Google Docs and Notion draw
 * suggested edits. The same comparison and the same decisions as Review —
 * one card per changed verse, Accept keeps what happened since the last
 * version, Reject puts back what was there — presented as the text with its
 * changes in place and a card per change beside it. Reached from Review's
 * design panel, Layout: inline.
 */

interface Item {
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
  /**
   * What the change does, read while it still differed. Deciding it can make the
   * verse the same on both sides, and a description read then would say nothing
   * changed ("Formatting").
   */
  readonly editor: What;
  /** A change the normal view cannot show: only markup moved. */
  readonly usfmOnly: boolean;
}

type Outcome = "accepted" | "rejected" | undefined;

/** Where the popup sits, read once: scrolling the text closes it rather than moving it. */
const anchorAt = (box: DOMRect): PopoverAnchor => ({ getBoundingClientRect: () => box });

const other = (side: MergeSide): MergeSide => (side === "current" ? "baseline" : "current");

/** What the card list ends with, after the cards: keys no verse can have. */
const NEXT_BOOK = "\0nextBook";
const ALL_DONE = "\0allDone";
/** First guesses at a row's height, the 12px above it included; each row is measured once drawn. */
const CARD_ESTIMATE = 150;
const NEXT_BOOK_ESTIMATE = 150;
const ALL_DONE_ESTIMATE = 100;

/** A card's key: one per verse of a book. */
const itemKey = (bookId: BookId, unitId: string): string => `${bookId} ${unitId}`;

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

/** Plain words for a card: USFM markers out, unless the reader asked to see USFM. */
const words = (text: string, usfm: boolean): string =>
  usfm
    ? text.trim()
    : text
        .replace(/\\[a-z0-9-]+\*?\s?/giu, "")
        .replace(/\s+/gu, " ")
        .trim();

/** Runs that touch read as one phrase; a gap between them reads as "…". */
const joined = (
  runs: readonly { readonly from: number; readonly to: number; readonly text: string }[],
): string => {
  let out = "";
  let end: number | undefined;
  for (const run of runs) {
    out +=
      end === undefined || run.from <= end
        ? run.text
        : run.from === end + 1
          ? ` ${run.text}`
          : ` … ${run.text}`;
    end = run.to;
  }
  return out;
};

interface Part {
  readonly removed: string;
  readonly added: string;
}

/** The USFM markers a markup-only change took out and put in, for its label. */
interface Markers {
  readonly removed: readonly string[];
  readonly added: readonly string[];
  readonly spacing: boolean;
}

interface What extends Part {
  readonly verb: "Add" | "Delete" | "Replace" | "Formatting";
  readonly markers: Markers;
  /** Each tracked change in the verse, in reading order: "love" → "dearly" pairs with itself, not with the verse's other words. */
  readonly parts: readonly Part[];
}

/** The kitchen's row for a marker: what it IS, from the generated table. `\\q2` is the `q` row. */
const rowOf = (marker: string): (typeof MARKERS)[number] | undefined =>
  MARKERS.find((row) => row.name === marker) ??
  MARKERS.find((row) => row.name === marker.replace(/\d+$/u, ""));

/**
 * How a marker's group is said: with its article ("a heading"), alone
 * ("heading"), as several ("headings"), or counted ("3 headings").
 */
type GroupForm = "article" | "single" | "plural" | "counted";
type GroupWords = (inputs: { readonly form: GroupForm; readonly count: number }) => string;

/** A marker's spec group in words, keyed by the kitchen's Category: one message each. */
const GROUPS: Readonly<Record<number, GroupWords>> = {
  [Category.ParaBody]: m.review_marker_group_para_body,
  [Category.ParaPoetry]: m.review_marker_group_para_poetry,
  [Category.ParaTitlesSections]: m.review_marker_group_para_titles_sections,
  [Category.ParaLists]: m.review_marker_group_para_lists,
  [Category.ParaIntroductions]: m.review_marker_group_para_introductions,
  [Category.ChapterVerse]: m.review_marker_group_chapter_verse,
};
/** The group a marker is counted in; `undefined` for one the spec groups nowhere Sefer names. */
const groupOf = (marker: string): GroupWords | undefined =>
  // The spec files `\\b` under poetry; to a reader it is the gap between stanzas.
  marker === "b"
    ? m.review_marker_group_stanza_break
    : GROUPS[rowOf(marker)?.category ?? Category.Unknown];

/**
 * One marker in words: Sefer's own name where it has one (`blockNames.ts`,
 * "Poetry 2"), else the kitchen's group for it ("heading"), with the marker beside.
 */
const named = (marker: string, form: "article" | "single" = "article"): string => {
  const name = nameBlock(marker);
  if (name !== `\\${marker}`) return m.review_marker_named({ name, marker: `\\${marker}` });
  const group = groupOf(marker);
  return group === undefined
    ? `\\${marker}`
    : m.review_marker_named({ name: group({ form, count: 1 }), marker: `\\${marker}` });
};

/**
 * A markup-only change in words: one change is named ("Removed Poetry 2
 * (\\q2)"), several of one group are counted ("Added 3 paragraphs"), a mix is
 * summed up, and anything else falls back to "Formatting changed".
 */
const markupLabel = (markers: Markers): string => {
  const { removed, added } = markers;
  if (removed.length === 0 && added.length === 0)
    return markers.spacing ? m.review_spacing_changed() : m.review_formatting_changed();
  const [gone] = removed;
  const [come] = added;
  if (removed.length === 1 && added.length === 0 && gone !== undefined)
    return m.review_removed_markers({ count: 1, what: named(gone) });
  if (removed.length === 0 && added.length === 1 && come !== undefined)
    return m.review_added_markers({ count: 1, what: named(come) });
  if (removed.length === 1 && added.length === 1 && gone !== undefined && come !== undefined)
    return `${named(gone, "single")} → ${named(come, "single")}`;
  const all = [...removed, ...added];
  const groups = [...new Set(all.map((marker) => groupOf(marker) ?? m.review_marker_group_other))];
  const [only] = groups;
  if (groups.length === 1 && only !== undefined && (removed.length === 0 || added.length === 0)) {
    const what = only({ form: "counted", count: all.length });
    return removed.length === 0
      ? m.review_added_markers({ count: all.length, what })
      : m.review_removed_markers({ count: all.length, what });
  }
  return m.review_changed_marker_groups({
    count: all.length,
    groups: new Intl.ListFormat(uiLocale(), { type: "conjunction" }).format(
      groups.map((group) => group({ form: "plural", count: all.length })),
    ),
  });
};

const markersIn = (
  runs: readonly { readonly what: string; readonly kind: string; readonly text: string }[],
  kind: string,
): string[] =>
  runs
    .filter((run) => run.kind === kind && run.what === "markup")
    .flatMap((run) => [...run.text.matchAll(/\\([a-z]+\d*)\*?/giu)].map((match) => match[1] ?? ""))
    .filter((marker) => marker !== "");

const partVerb = (part: Part): "Add" | "Delete" | "Replace" =>
  part.removed === "" ? "Add" : part.added === "" ? "Delete" : "Replace";

/** Taking the other person's words turns the diff around: theirs come in, the editor's go. */
const whatOf = (item: Item): What => {
  const what = item.editor;
  if (item.accept === "current") return what;
  const verb = what.verb === "Add" ? "Delete" : what.verb === "Delete" ? "Add" : what.verb;
  return {
    verb,
    removed: what.added,
    added: what.removed,
    parts: what.parts.map((part) => ({ removed: part.added, added: part.removed })),
    markers: { ...what.markers, removed: what.markers.added, added: what.markers.removed },
  };
};

/** The two texts a unit's ranges point into: the book's, or the editor's as it stood before a decision. */
interface Texts {
  readonly currentText: string;
  readonly baselineText: string;
}

const editorWhat = (unit: DecisionUnit, book: Texts, usfm: boolean): What => {
  const markers: Markers = {
    removed: markersIn(unit.text?.baseline ?? [], "removed"),
    added: markersIn(unit.text?.current ?? [], "added"),
    spacing: unit.isWhitespaceChange,
  };
  const visible = (what: string): boolean => what === "text" || (what === "markup" && usfm);
  if (unit.status === "added" && unit.current !== undefined)
    return {
      verb: "Add",
      removed: "",
      added: words(book.currentText.slice(unit.current.from, unit.current.to), usfm),
      parts: [],
      markers,
    };
  if (unit.status === "deleted" && unit.baseline !== undefined)
    return {
      verb: "Delete",
      removed: words(book.baselineText.slice(unit.baseline.from, unit.baseline.to), usfm),
      added: "",
      parts: [],
      markers,
    };
  const removed = words(
    joined(
      (unit.text?.baseline ?? []).filter(
        (run) => run.kind === "removed" && visible(run.what) && run.text.trim() !== "",
      ),
    ),
    usfm,
  );
  const added = words(
    joined(
      (unit.text?.current ?? []).filter(
        (run) => run.kind === "added" && visible(run.what) && run.text.trim() !== "",
      ),
    ),
    usfm,
  );
  const parts = replacements(unit, usfm)
    .map((part) => ({ removed: words(part.removed, usfm), added: words(part.added, usfm) }))
    .filter((part) => part.removed !== "" || part.added !== "");
  if (removed !== "" && added !== "") return { verb: "Replace", removed, added, parts, markers };
  if (removed !== "") return { verb: "Delete", removed, added, parts, markers };
  if (added !== "") return { verb: "Add", removed, added, parts, markers };
  return { verb: "Formatting", removed, added, parts, markers };
};

/**
 * One card per changed verse, and per decided one. A decided card says what
 * was decided: its description is read from the verse as it stood before the
 * decision (`before`), so a take that made both sides read the same, or hand
 * edits after, do not change it.
 */
function createItems(
  panel: PanelModel,
  before: (bookId: BookId, unitId: string) => Replaced | undefined,
) {
  return createMemo(
    (): readonly Item[] => {
      const out: Item[] = [];
      const theirs = designStandIn().author ?? panel.sides.rightShort();
      const mine = designStandIn().editor ?? m.review_you();
      for (const book of panel.units.readerBooks()) {
        for (const unit of book.skeleton.units) {
          if (book.hidden?.has(unit.id) === true) continue;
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
            out.push({ ...base, accept: "baseline", from: theirs, both: origin === "both" });
          else out.push({ ...base, accept: "current", from: mine, both: false });
        }
      }
      return out;
    },
    { name: "inlineReviewItems" },
  );
}

function Quoted(props: { readonly text: string; readonly tone: "removed" | "added" }) {
  return (
    <span
      class={cx(
        "break-words",
        props.tone === "removed" ? "text-on-surface-tertiary line-through" : "text-brand",
      )}
    >
      {m.review_quoted({ text: props.text })}
    </span>
  );
}

/** Where a message puts a component: the message said with a hole, split around it. */
const HOLE = "\u0000";
function Said(props: {
  readonly message: (inputs: { readonly text: string }) => string;
  readonly children: JSX.Element;
}) {
  const parts = (): readonly string[] => props.message({ text: HOLE }).split(HOLE);
  return (
    <>
      {parts()[0]}
      {props.children}
      {parts()[1]}
    </>
  );
}

function WhatHappened(props: { readonly what: What }) {
  return (
    <Show when={props.what.parts.length < 2} fallback={<PartsHappened parts={props.what.parts} />}>
      <OneChange what={props.what} />
    </Show>
  );
}

/** A verse with several tracked changes: one line each, where they stand in the verse. */
function PartsHappened(props: { readonly parts: readonly Part[] }) {
  return (
    <ul class="space-y-1 text-small text-on-surface-secondary" data-inline-parts>
      <For each={props.parts}>
        {(part) => (
          <li>
            <Show when={partVerb(part) === "Replace"}>
              <Quoted text={part.removed} tone="removed" /> →{" "}
              <Quoted text={part.added} tone="added" />
            </Show>
            <Show when={partVerb(part) === "Delete"}>
              <Said message={m.review_delete_text}>
                <Quoted text={part.removed} tone="removed" />
              </Said>
            </Show>
            <Show when={partVerb(part) === "Add"}>
              <Said message={m.review_add_text}>
                <Quoted text={part.added} tone="added" />
              </Said>
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
}

function OneChange(props: { readonly what: What }) {
  return (
    <div class="space-y-1 text-small text-on-surface-secondary">
      <Show when={props.what.verb === "Replace"}>
        <p>
          <Said message={m.review_replace_text}>
            <Quoted text={props.what.removed} tone="removed" />
          </Said>
        </p>
        <p>
          <Said message={m.review_with_text}>
            <Quoted text={props.what.added} tone="added" />
          </Said>
        </p>
      </Show>
      <Show when={props.what.verb === "Delete"}>
        <p>
          <Said message={m.review_delete_text}>
            <Quoted text={props.what.removed} tone="removed" />
          </Said>
        </p>
      </Show>
      <Show when={props.what.verb === "Add"}>
        <p>
          <Said message={m.review_add_text}>
            <Quoted text={props.what.added} tone="added" />
          </Said>
        </p>
      </Show>
      <Show when={props.what.verb === "Formatting"}>
        <p data-inline-markup>{markupLabel(props.what.markers)}</p>
      </Show>
    </div>
  );
}

function CardHead(props: {
  readonly item: Item;
  /** Ids for the name and the reference: what the card's own button is called. */
  readonly ids: { readonly from: string; readonly reference: string };
  readonly end?: JSX.Element;
  /** The text shows USFM now; the badge on a markup-only change turns it on and off. */
  readonly usfm: boolean;
  readonly onToggleUsfm: () => void;
}) {
  return (
    <div class="flex min-w-0 items-center gap-2">
      <span
        aria-hidden="true"
        class="grid size-8 shrink-0 place-items-center rounded-full bg-surface-secondary text-smallest font-semibold text-on-surface-secondary uppercase"
      >
        {props.item.from.slice(0, 1)}
      </span>
      <span
        id={props.ids.from}
        class="min-w-0 truncate text-small font-semibold text-on-surface-primary"
      >
        {props.item.from}
      </span>
      <span
        id={props.ids.reference}
        class="min-w-0 flex-1 truncate text-small text-on-surface-secondary"
      >
        {props.item.reference}
      </span>
      <Show when={props.item.usfmOnly}>
        <IconButton
          variant="tinted"
          size="xs"
          label={props.usfm ? m.review_hide_usfm() : m.review_only_visible_in_usfm()}
          icon={<Braces aria-hidden="true" />}
          aria-pressed={props.usfm ? "true" : "false"}
          // Above the card's own button, which covers the card.
          class="relative shrink-0"
          data-inline-usfm
          onClick={(event: MouseEvent) => {
            event.stopPropagation();
            props.onToggleUsfm();
          }}
        />
      </Show>
      {props.end}
    </div>
  );
}

function PendingCard(props: {
  readonly item: Item;
  readonly what: What;
  readonly active: boolean;
  readonly editable: boolean;
  readonly onActivate: () => void;
  readonly onDecide: (outcome: "accepted" | "rejected") => void;
  /**
   * Decided cards stay in the list: Accept and Reject stay too, the chosen one
   * marked. The other switches sides; the chosen one again takes it back.
   */
  readonly outcome?: Outcome;
  readonly onUndo?: () => void;
  /** Decided, then edited by hand: the verse is neither side's text any more. */
  readonly custom?: boolean;
  /** Pick a side again over custom edits: that side's text comes back. */
  readonly onRepick?: (outcome: "accepted" | "rejected") => void;
  readonly usfm: boolean;
  readonly onToggleUsfm: () => void;
}) {
  const ids = { from: createUniqueId(), reference: createUniqueId() };
  return (
    <div
      data-inline-card={props.item.key}
      data-active={props.active ? "" : undefined}
      class="relative space-y-3 rounded-xl bg-surface-primary p-4 transition-[box-shadow,opacity] data-active:shadow-medium not-data-active:opacity-60 not-data-active:hover:opacity-100"
    >
      {/* The whole card picks it: a real button laid over the card, named by its
          head; the buttons inside sit above it (`relative`). Not CardFrame: its
          bordered header and footer are not this card's look. */}
      <button
        type="button"
        aria-labelledby={`${ids.from} ${ids.reference}`}
        // m-0: out of the card's space-y, which would lift its bottom edge.
        class="absolute inset-0 m-0 cursor-pointer rounded-xl"
        data-inline-pick
        onClick={() => props.onActivate()}
      />
      <CardHead
        ids={ids}
        item={props.item}
        usfm={props.usfm}
        onToggleUsfm={props.onToggleUsfm}
        end={
          <Show
            when={props.custom !== true ? props.outcome : undefined}
            fallback={
              <Show when={props.custom === true}>
                <span
                  class="flex shrink-0 items-center gap-1 text-small font-semibold text-on-surface-primary"
                  data-inline-outcome="custom"
                >
                  <Pencil size={16} aria-hidden="true" />
                  {m.review_outcome_custom()}
                </span>
              </Show>
            }
          >
            {(outcome) => (
              <span
                class={cx(
                  "flex shrink-0 items-center gap-1 text-small font-semibold",
                  outcome() === "accepted" ? "text-brand" : "text-on-surface-error",
                )}
                data-inline-outcome={outcome()}
              >
                <Show when={outcome() === "accepted"} fallback={<X size={16} aria-hidden="true" />}>
                  <Check size={16} aria-hidden="true" />
                </Show>
                {outcome() === "accepted"
                  ? m.review_outcome_accepted()
                  : m.review_outcome_rejected()}
              </span>
            )}
          </Show>
        }
      />
      <WhatHappened what={props.what} />
      <Show when={props.item.both}>
        <p class="text-smallest text-on-surface-tertiary" data-inline-both>
          {m.review_you_changed_this_verse_too()}
        </p>
      </Show>
      <Show when={props.custom === true}>
        <p class="text-smallest text-on-surface-secondary" data-inline-custom>
          {m.review_custom_edits_for_this_verse()}
        </p>
      </Show>
      <Show when={props.custom === true && props.active && props.editable}>
        <div class="grid grid-cols-2 gap-2">
          <Button
            size="md"
            variant="secondary"
            icon={<Check />}
            class="relative"
            data-inline-repick="accepted"
            onClick={(event: MouseEvent) => {
              event.stopPropagation();
              props.onRepick?.("accepted");
            }}
          >
            {m.review_accept()}
          </Button>
          <Button
            size="md"
            variant="secondary"
            icon={<X />}
            class="relative"
            data-inline-repick="rejected"
            onClick={(event: MouseEvent) => {
              event.stopPropagation();
              props.onRepick?.("rejected");
            }}
          >
            {m.review_reject()}
          </Button>
        </div>
      </Show>
      <Show when={props.custom !== true && props.active && props.editable}>
        <div class="grid grid-cols-2 gap-2">
          <For each={["accepted", "rejected"] as const}>
            {(side) => (
              <Button
                size="md"
                variant="secondary"
                icon={side === "accepted" ? <Check /> : <X />}
                aria-pressed={props.outcome === side ? "true" : "false"}
                class={cx(
                  "relative",
                  props.outcome === side &&
                    (side === "accepted"
                      ? "ring-2 ring-brand ring-inset"
                      : "ring-2 ring-on-surface-error ring-inset"),
                )}
                data-inline-choice={side}
                onClick={(event: MouseEvent) => {
                  event.stopPropagation();
                  if (props.outcome === side) props.onUndo?.();
                  else props.onDecide(side);
                }}
              >
                {side === "accepted" ? m.review_accept() : m.review_reject()}
              </Button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

type AnalysisOf = ReturnType<typeof createAnalysisOf>;

function TextPanel(props: {
  readonly panel: PanelModel;
  readonly book: ReviewBook | undefined;
  readonly active: Item | undefined;
  /** Bumped when a card is picked: only then does the text move to it. */
  readonly reveal: number;
  /** Show final: every verse as it would end up, no marks. */
  readonly final: boolean;
  /** A faint band behind every line of the active change's verse (`review.band`). */
  readonly band: boolean;
  /** `onChange`: the click landed on a changed word itself, which alone opens the popup. */
  readonly onClickUnit: (
    bookId: BookId,
    unit: DecisionUnit,
    at: PopoverAnchor,
    onChange: boolean,
  ) => void;
  /** The pointer is over a decided change's underline: say what was decided. */
  readonly onHoverSettled: (bookId: BookId, unit: DecisionUnit, at: PopoverAnchor) => void;
  readonly onLeaveSettled: () => void;
  /** Scrolling the text moves the change away from anything pinned to it. */
  readonly onScroll: () => void;
  readonly analysisOf: AnalysisOf;
  /** Drawn over the text, placed by the parent: the Accept / Reject popup. */
  readonly children?: JSX.Element;
}) {
  const panel = untrack(() => props.panel);
  const analysisOf = untrack(() => props.analysisOf);
  const prepared = createPrepared({
    books: () => (props.book === undefined ? [] : [props.book]),
    decidable: () => panel.writes.editable(),
    filter: () => "all",
    decision: (bookId, unitId) => panel.units.effectiveFor(bookId, unitId),
    analysisOf,
    label: (address) => untrack(() => panel.shell.location.label(address)),
    excerptSteps: () => 1,
    observability: panel.shell.services.composition.observability,
  });
  const liveFor = createSeats({
    wanted: () => (panel.writes.editable() ? props.book?.bookId : undefined),
    seat: (bookId) => panel.writes.seatBook(bookId),
    analysisOf,
  });
  const usfm = (): boolean => panel.shell.mode() === "usfm";
  /**
   * The active verse, decided by taking the other side's words, no longer
   * differs from them: drawn against the editor's text from before the take,
   * so what was passed over still shows beside it.
   */
  /**
   * A verse decided by taking the other side's words no longer differs from
   * them: drawn against the editor's text from before the take instead, so
   * the words that changed keep their settled underline. Worked out with the units it swaps into, so
   * it follows the take's write; the book's own text, as the units lag it.
   */
  const withPassedOver = (units: readonly DecisionUnit[]): readonly DecisionUnit[] => {
    const bookId = props.book?.bookId;
    // Read to follow it: the write landing is what makes a take differ from before.
    const compared = props.book?.currentText;
    if (bookId === undefined || compared === undefined) return units;
    const before = panel.decisions.originals.get(bookId);
    const now = untrack(() => panel.shell.project()?.book(bookId)?.source().text);
    if (before === undefined || now === undefined || before === now) return units;
    const found = diffSkeleton(panel.shell.services.galley, bookId, before, now);
    if (Result.isFailure(found)) return units;
    // Right after the first take the list may not carry the verse at all (only
    // changed verses are listed until the book counts as decided): add it then.
    const swaps = new Map(
      found.success.units
        .filter(
          (unit) => changed(unit) && panel.decisions.decisionFor(bookId, unit.id) === "baseline",
        )
        .map((unit) => [unit.id, unit]),
    );
    if (swaps.size === 0) return units;
    const kept = units.filter((unit) => changed(unit) || !swaps.has(unit.id));
    const keptIds = new Set(kept.map((unit) => unit.id));
    const added = [...swaps.values()].filter((unit) => !keptIds.has(unit.id));
    if (added.length === 0) return kept;
    return [...kept, ...added].toSorted((a, b) => a.place.current - b.place.current);
  };

  // Memos, so a repaint that changed neither reads the last answer: the
  // passed-over units are a second whole-book diff, the notes a walk of the text.
  const units = createMemo(
    (): readonly DecisionUnit[] => {
      const held = prepared()[0];
      return held === undefined ? [] : withPassedOver(held.units);
    },
    { name: "inlinePassedOver" },
  );
  let notesFor:
    | { readonly book: ReviewBook; readonly text: string; readonly rows: Notes }
    | undefined;
  const notesOf = (text: string): Notes => {
    const shown = props.book;
    if (shown === undefined) return [];
    if (notesFor?.book === shown && notesFor.text === text) return notesFor.rows;
    notesFor = { book: shown, text, rows: missingChapters(shown, analysisOf, text) };
    return notesFor.rows;
  };

  let api: BookDiffApi | undefined;
  // A card picked shows its verse, unless the change is already on screen; the
  // first show of a book is BookDiff's `initial`.
  createEffect(
    () => props.reveal,
    () => {
      const item = untrack(() => props.active);
      if (item === undefined) return;
      requestAnimationFrame(() => {
        if (api?.shows(item.unit) !== true) api?.showUnit(item.unit);
      });
    },
  );

  // A reading measure of 45–75ch for the TEXT; the card hugs it plus Refine's 3rem a side
  // and 20px for the scrollbar,
  // so the card itself may run past 75ch. The card takes the scripture font and size only
  // so its `ch` is the text's `ch`; the editor and its children set their own type.
  return (
    <section
      class="relative flex min-h-0 w-full max-w-[calc(75ch+6rem+20px)] min-w-[calc(45ch+6rem+20px)] shrink flex-col overflow-hidden rounded-2xl bg-surface-primary font-[family-name:var(--font-scripture)] text-[length:var(--editor-font-size,18px)]"
      ref={(element: HTMLElement) => {
        // Scroll does not bubble; listen in the capture phase for the editor's scroller.
        element.addEventListener("scroll", () => props.onScroll(), { capture: true });
      }}
    >
      <Show when={prepared()[0]} fallback={<EmptyState title={m.review_preparing()} />}>
        {(held) => (
          <div
            // The inline look is BookDiff's (`cm-diff-inline` in editor.css); these two
            // attributes are its switches.
            class="flex min-h-0 flex-1 flex-col"
            data-inline-text
            data-diff-final={props.final ? "" : undefined}
            data-diff-band={props.band && !props.final ? "" : undefined}
            onMouseLeave={() => props.onLeaveSettled()}
            onMouseOver={(event: MouseEvent) => {
              const mark =
                event.target instanceof Element ? event.target.closest(".cm-diff-settled") : null;
              const bookId = props.book?.bookId;
              if (mark === null) {
                props.onLeaveSettled();
                return;
              }
              if (bookId === undefined) return;
              const unit = api?.unitAt({ x: event.clientX, y: event.clientY });
              if (unit === undefined) return;
              // The note starts where the decided words do.
              props.onHoverSettled(bookId, unit, anchorAt(mark.getBoundingClientRect()));
            }}
            onClick={(event: MouseEvent) => {
              const unit = api?.unitAt({ x: event.clientX, y: event.clientY });
              const bookId = props.book?.bookId;
              if (unit === undefined || bookId === undefined) return;
              // The popup sits just above the clicked line, starting 4rem before
              // the click, so the pointer is over its first choice.
              const line =
                event.target instanceof Element ? event.target.closest(".cm-line") : null;
              const row = line?.getBoundingClientRect();
              const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
              const onChange =
                event.target instanceof Element &&
                event.target.closest(".cm-diff-added, .cm-diff-removed") !== null;
              props.onClickUnit(
                bookId,
                unit,
                anchorAt(
                  new DOMRect(
                    event.clientX - 4 * rem,
                    row?.top ?? event.clientY,
                    0,
                    row?.height ?? 0,
                  ),
                ),
                onChange,
              );
            }}
          >
            <BookDiff
              class="min-h-0 flex-1"
              sides={held().sides}
              units={units()}
              split={false}
              usfm={usfm()}
              controls={undefined}
              currentLabel=""
              baselineLabel=""
              observability={panel.shell.services.composition.observability}
              initial={props.active?.unit}
              live={props.book === undefined ? undefined : liveFor(props.book.bookId)}
              awaitLive={panel.writes.editable()}
              inlineRemoved
              hideLabel
              activeUnit={props.final ? undefined : props.active?.unit.id}
              notes={notesOf}
              settled={(unit) => {
                if (props.book === undefined) return false;
                if (panel.decisions.decisionFor(props.book.bookId, unit.id) !== undefined)
                  return true;
                // Final: a verse not yet decided reads as its default. Only one that
                // defaults to the other side's words keeps marks, which `data-diff-final`
                // above turns into plain text.
                return (
                  props.final && panel.units.effectiveFor(props.book.bookId, unit.id) !== "baseline"
                );
              }}
              incoming={(unit) => {
                if (props.book === undefined) return false;
                const origin = panel.units.originOf(props.book.bookId, [unit]);
                return origin === "there" || origin === "both";
              }}
              ref={(given) => {
                api = given;
              }}
            />
          </div>
        )}
      </Show>
      {props.children}
    </section>
  );
}

/**
 * A row for every run of chapters the text lacks or leaves empty, one row per
 * run: "Psalms 4–150 · No content available", before the next chapter there is.
 * The chapters it has are the engine's places in it, the whole book's count the canon's.
 */
type Notes = readonly { readonly at: number; readonly text: string }[];

function missingChapters(book: ReviewBook, analysisOf: AnalysisOf, text: string): Notes {
  const held = analysisOf(book.bookId, "current", text)
    .units(book.bookId)
    .flatMap((unit) => {
      if (unit.chapter === 0) return [];
      if (unit.address.kind === "chapters")
        return [{ chapter: unit.chapter, at: unit.marker, filled: false }];
      return unit.address.kind === "verses"
        ? [{ chapter: unit.chapter, at: unit.marker, filled: true }]
        : [];
    });
  return chapterGaps(book.bookId, held, text.length).map((gap) => ({
    at: gap.at,
    text: m.review_book_chapters_no_content({
      book: book.name,
      chapters: gap.from === gap.to ? `${gap.from}` : `${gap.from}–${gap.to}`,
    }),
  }));
}

/** One choice in the popup over the text (`Popover variant="toolbar"`): md (48px, text-small, 20px icon), no border. */
function PopupChoice(props: {
  readonly icon: JSX.Element;
  readonly onClick: () => void;
  readonly children: JSX.Element;
}) {
  return (
    <button
      type="button"
      class="flex h-12 cursor-pointer items-center gap-2 rounded-lg px-4 font-medium hover:bg-on-surface-invert/10"
      onClick={() => props.onClick()}
    >
      {props.icon}
      {props.children}
    </button>
  );
}

/** A decision whose write landed: the Book's undo depth just after it, and the book's text then. */
interface Written {
  readonly bookId: BookId;
  readonly unit: DecisionUnit;
  /** What the step decided, and what was decided before it: Undo goes back to `previous`. */
  readonly side: MergeSide | undefined;
  readonly previous: MergeSide | undefined;
  readonly depth: number;
  readonly after: string;
  /** Undo took the write back, and the decision with it: Redo may make both again. */
  readonly undone: boolean;
}

/**
 * Each decision is its own Undo step in the Book (review.md, "the review is
 * the editor"), and the decision follows its step: Undo taking the write back
 * puts the decision back as it was before it, Redo writing it again makes it
 * again. Keyed by the Book's undo depth, as a satellite's caret history is:
 * below the write's depth it is undone; back at that depth with the text
 * exactly as the write left it, Redo brought it back. A new edit after Undo
 * empties the redo stack, and the write cannot come back. A decision that
 * wrote nothing (the editor's own words kept) has no step to follow.
 */
function createWritten(panel: PanelModel) {
  const [held, setHeld] = createSignal<{
    readonly round: number;
    readonly steps: ReadonlyMap<string, Written>;
  }>({ round: untrack(panel.decisions.round), steps: new Map() }, { name: "inlineWritten" });
  const steps = (): ReadonlyMap<string, Written> => {
    const now = held();
    return now.round === panel.decisions.round() ? now.steps : new Map();
  };
  const update = (key: string, next: Written | undefined): void => {
    const round = untrack(panel.decisions.round);
    setHeld((was) => {
      const map = new Map(was.round === round ? was.steps : []);
      if (next === undefined) map.delete(key);
      else map.set(key, next);
      return { round, steps: map };
    });
  };
  const bookOf = (bookId: BookId) => untrack(() => panel.shell.project()?.book(bookId));
  const depthOf = (bookId: BookId): number | undefined => bookOf(bookId)?.history()?.depth().undo;

  // Keyed on each book's stamp, which every edit, Undo and Redo moves; the depth is read then.
  createEffect(
    () =>
      [...steps()]
        .map(([key, step]) => ({ key, step, stamp: panel.shell.stampOf(step.bookId)?.revision }))
        // Undo walks back from the newest step, then Redo forward from the oldest.
        .toSorted((a, b) =>
          a.step.undone !== b.step.undone
            ? Number(a.step.undone) - Number(b.step.undone)
            : a.step.undone
              ? a.step.depth - b.step.depth
              : b.step.depth - a.step.depth,
        ),
    (seen) => {
      for (const { key, step } of seen) {
        const { bookId, unit } = step;
        const depth = bookOf(bookId)?.history()?.depth();
        if (depth === undefined) continue;
        const decided = untrack(() => panel.decisions.decisionFor(bookId, unit.id));
        if (!step.undone) {
          if (depth.undo >= step.depth) continue;
          const follows = decided === step.side;
          if (follows) panel.writes.follow(bookId, [unit], step.previous, "undo");
          update(key, follows ? { ...step, undone: true } : undefined);
          continue;
        }
        if (depth.undo === step.depth && bookOf(bookId)?.source().text === step.after) {
          const follows = decided === step.previous;
          if (follows) panel.writes.follow(bookId, [unit], step.side, "redo");
          update(key, follows ? { ...step, undone: false } : undefined);
        } else if (depth.redo === 0) update(key, undefined);
      }
    },
  );

  return {
    /**
     * Decide through `decide`, and remember the step if it wrote one: the
     * book's undo depth moved.
     */
    decide: (
      bookId: BookId,
      unit: DecisionUnit,
      side: MergeSide | undefined,
      decide: () => void,
    ): void => {
      const previous = untrack(() => panel.decisions.decisionFor(bookId, unit.id));
      const before = depthOf(bookId);
      decide();
      const depth = depthOf(bookId);
      const after = bookOf(bookId)?.source().text;
      if (depth === undefined || after === undefined || depth === before) return;
      update(`${itemKey(bookId, unit.id)}@${depth}`, {
        bookId,
        unit,
        side,
        previous,
        depth,
        after,
        undone: false,
      });
    },
  };
}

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
  const items = createItems(panel, replaced.before);
  const written = createWritten(panel);
  // Typing re-diffs on the typing pause like every review: the live text drops
  // a touched word's mark at once, and the pause's compare marks it again.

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
  /** Tuning the active highlight (`review.band`): the verse's lines banded as well as its words tinted. */
  const [band, setBand] = createSignal(true, { name: "inlineBand", ownedWrite: true });
  registerBandTweak(setBand);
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
  const active = createMemo((): Item | undefined => itemOf(activeKey()) ?? pendingHere()[0], {
    name: "inlineActiveItem",
  });
  const book = (): ReviewBook | undefined =>
    panel.units.readerBooks().find((entry) => entry.bookId === bookId()) ?? active()?.book;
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
      <Show when={items().length > 0} fallback={<EmptyState title={m.review_no_differences()} />}>
        <div class="flex min-h-0 flex-1 justify-center gap-4 bg-surface-canvas" data-inline-review>
          <TextPanel
            panel={panel}
            book={book()}
            active={active()}
            reveal={reveal()}
            final={final()}
            band={band()}
            onClickUnit={fromText}
            onScroll={() => setPopup(undefined)}
            analysisOf={analysisOf}
            onLeaveSettled={() => {
              if (popup()?.settled === true) closeSoon();
            }}
            onHoverSettled={(bookId, unit, at) => {
              const found = itemOf(itemKey(bookId, unit.id));
              if (found === undefined || outcomeOf(found) === undefined) return;
              clearTimeout(closing);
              if (popup()?.key === found.key) return;
              setPopup({ at, key: found.key, settled: true });
            }}
          >
            <Popover
              open={popupItem() !== undefined}
              onOpenChange={(open) => {
                if (!open) setPopup(undefined);
              }}
              anchor={popup()?.at}
              label={popupItem()?.reference ?? ""}
              variant="toolbar"
              side="top"
              align="start"
              sideOffset={6}
              // Focus stays in the text: the popup is a shortcut beside the card's own buttons.
              initialFocus="none"
              contentRef={(panel) => {
                panel.dataset.inlinePopup = "";
                panel.addEventListener("mouseenter", () => clearTimeout(closing));
                panel.addEventListener("mouseleave", () => {
                  if (popup()?.settled === true) closeSoon();
                });
              }}
            >
              <Show when={popupItem()}>
                {(item) => (
                  <Show
                    when={popup()?.settled !== true}
                    fallback={
                      <>
                        <span class="flex items-center gap-2 ps-3 pe-1 whitespace-nowrap text-on-surface-invert/80">
                          <Show
                            when={outcomeOf(item()) === "accepted"}
                            fallback={<X size={20} aria-hidden="true" />}
                          >
                            <Check size={20} aria-hidden="true" />
                          </Show>
                          {outcomeOf(item()) === "accepted"
                            ? m.review_accepted_name_s_change({ name: item().from })
                            : m.review_rejected_name_s_change({ name: item().from })}
                        </span>
                        <PopupChoice
                          icon={<Undo2 size={20} aria-hidden="true" />}
                          onClick={() => decide(item(), undefined)}
                        >
                          {m.common_undo()}
                        </PopupChoice>
                      </>
                    }
                  >
                    <PopupChoice
                      icon={<Check size={20} aria-hidden="true" />}
                      onClick={() => decide(item(), "accepted")}
                    >
                      {m.review_accept()}
                    </PopupChoice>
                    <PopupChoice
                      icon={<X size={20} aria-hidden="true" />}
                      onClick={() => decide(item(), "rejected")}
                    >
                      {m.review_reject()}
                    </PopupChoice>
                  </Show>
                )}
              </Show>
            </Popover>
          </TextPanel>

          {/* The title, Save and Cancel stay at the top; only the cards scroll. */}
          <aside class="-mx-2 flex min-h-0 w-[calc(min(23.75rem,40vw)+1rem)] shrink-0 flex-col">
            <div class="flex flex-col gap-3 bg-surface-canvas px-3 pt-3 pb-2 [&_.ms-auto]:ms-0">
              {panel.header("title")}
              <div class="flex flex-wrap items-center gap-2 [&>div]:ms-0">
                {panel.header("actions", () => pending().length === 0)}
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
                          {m.review_every_change_in_book_is_decided({ book: book()?.name ?? "" })}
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
                    {m.review_every_change_is_decided_save()}
                  </p>
                ) : (
                  <Show when={row()}>
                    {(item) => (
                      <div class="pt-3">
                        <PendingCard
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
        </div>
      </Show>
    </Show>
  );
}

/**
 * DESIGN SCAFFOLDING: the `review.band` tweak, beside Review's own state
 * and layout tweaks (`designStates.ts`). The design surface installs
 * `register` a moment after boot, so this waits for it.
 */
function registerBandTweak(setBand: (band: boolean) => void): void {
  let release: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  const attempt = (): void => {
    // SAFETY: the design surface installs `register` with exactly this shape (`src/dev/designSurface.ts`), and only in a design build; anything else reads as absent.
    const design = globalThis.__sefer?.design as
      | {
          readonly register?: (registration: {
            readonly namespace: string;
            readonly tweaks: readonly {
              readonly key: string;
              readonly label: string;
              readonly kind: "choice";
              readonly options: readonly string[];
            }[];
            readonly onChange: (values: Readonly<Record<string, string>>) => void;
          }) => () => void;
        }
      | undefined;
    if (design?.register === undefined) {
      tries += 1;
      if (tries < 100) timer = setTimeout(attempt, 50);
      return;
    }
    release = design.register({
      namespace: "review",
      tweaks: [{ key: "band", label: "Active verse band", kind: "choice", options: ["on", "off"] }],
      onChange: (values) => setBand(values["review.band"] !== "off"),
    });
  };
  // Out of the mount: registering notifies every screen's tweaks, and none may write mid-render.
  timer = setTimeout(attempt, 0);
  onCleanup(() => {
    if (timer !== undefined) clearTimeout(timer);
    release?.();
  });
}
