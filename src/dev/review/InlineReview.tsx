import type { JSX } from "@solidjs/web";
import { Category, MARKERS } from "@wycliffeassociates/scripture-kitchen/reader";
import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { Result } from "effect";
import Braces from "lucide-solid/icons/braces";
import Check from "lucide-solid/icons/check";
import Eye from "lucide-solid/icons/eye";
import EyeOff from "lucide-solid/icons/eye-off";
import Pencil from "lucide-solid/icons/pencil";
import Undo2 from "lucide-solid/icons/undo-2";
import X from "lucide-solid/icons/x";
import { For, Show, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";

import { designStandIn } from "#app/designStandIn";
import { BookDiff, changed, replacements, type BookDiffApi } from "#app/ui/diff";
import { createCardViews } from "#app/ui/multibuffer/cardViews";
import { Button, EmptyState, VirtualList, cx, type VirtualSection } from "#app/ui/primitives";
import { keyOf } from "#app/ui/review/panel/helpers";
import { createPrepared } from "#app/ui/review/reader/createPrepared";
import { createSeats } from "#app/ui/review/reader/createSeats";
import type { ReviewBook } from "#app/ui/review/reader/types";
import type { PanelModel } from "#app/ui/review/ReviewPanel";
import { nameBlock } from "#app/ui/workspace/blockNames";
import { diffSkeleton } from "#core/diff/skeleton";
import type { Analysis, DecisionUnit, MergeSide } from "#core/galley";

/**
 * DESIGN EXPLORATION: Review drawn the way Google Docs and Notion draw
 * suggested edits. The same comparison and the same decisions as Review —
 * one card per changed verse, Accept keeps what happened since the last
 * version, Reject puts back what was there — presented as the text with its
 * changes in place and a card per change beside it. Reached from Review's
 * design panel, Layout: inline. Nothing here is copy for translation yet.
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

interface Point {
  readonly x: number;
  readonly y: number;
}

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

const referenceOf = (book: ReviewBook, unit: DecisionUnit): string => {
  const at = unit.currentAddr ?? unit.baselineAddr;
  if (at === undefined || at.kind === "frontMatter") return book.name;
  if (at.kind === "chapterOpen") return `${book.name} ${at.chapter}`;
  const verses = at.last > at.first ? `${at.first}–${at.last}` : `${at.first}`;
  return `${book.name} ${at.chapter}:${verses}`;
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

/** A marker's spec group in words, for counting and summing up. */
const GROUPS: Readonly<Record<number, readonly [one: string, many: string]>> = {
  [Category.ParaBody]: ["paragraph", "paragraphs"],
  [Category.ParaPoetry]: ["poetry line", "poetry lines"],
  [Category.ParaTitlesSections]: ["heading", "headings"],
  [Category.ParaLists]: ["list item", "list items"],
  [Category.ParaIntroductions]: ["introduction line", "introduction lines"],
  [Category.ChapterVerse]: ["chapter or verse marker", "chapter or verse markers"],
};
const groupOf = (marker: string, many = false): string => {
  // The spec files `\\b` under poetry; to a reader it is the gap between stanzas.
  if (marker === "b") return many ? "stanza breaks" : "stanza break";
  const group = GROUPS[rowOf(marker)?.category ?? Category.Unknown];
  return (many ? group?.[1] : group?.[0]) ?? (many ? "markers" : "marker");
};

/**
 * One marker in words: Sefer's own name where it has one (`blockNames.ts`,
 * "Poetry 2"), else the kitchen's group for it ("heading"), with the marker beside.
 */
const named = (marker: string, article = "a "): string => {
  const name = nameBlock(marker);
  if (name !== `\\${marker}`) return `${name} (\\${marker})`;
  const row = rowOf(marker);
  return marker !== "b" && (row === undefined || GROUPS[row.category] === undefined)
    ? `\\${marker}`
    : `${article}${groupOf(marker)} (\\${marker})`;
};

/**
 * A markup-only change in words: one change is named ("Removed Poetry 2
 * (\\q2)"), several of one group are counted ("Added 3 paragraphs"), a mix is
 * summed up, and anything else falls back to "Formatting changed".
 */
const markupLabel = (markers: Markers): string => {
  const { removed, added } = markers;
  if (removed.length === 0 && added.length === 0)
    return markers.spacing ? "Spacing changed" : "Formatting changed";
  const [gone] = removed;
  const [come] = added;
  if (removed.length === 1 && added.length === 0 && gone !== undefined)
    return `Removed ${named(gone)}`;
  if (removed.length === 0 && added.length === 1 && come !== undefined)
    return `Added ${named(come)}`;
  if (removed.length === 1 && added.length === 1 && gone !== undefined && come !== undefined)
    return `${named(gone, "")} → ${named(come, "")}`;
  const all = [...removed, ...added];
  const groups = [...new Set(all.map((marker) => groupOf(marker, true)))];
  if (groups.length === 1 && (removed.length === 0 || added.length === 0))
    return `${removed.length === 0 ? "Added" : "Removed"} ${all.length} ${groups[0]}`;
  return `Changed ${groups.join(" and ")} (${all.length} markers)`;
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

const editorWhat = (
  item: { readonly book: ReviewBook; readonly unit: DecisionUnit },
  usfm: boolean,
): What => {
  const { unit, book } = item;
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

/** `remembered`: a card whose decision Undo took back stays listed, so Redo can find it. */
function createItems(panel: PanelModel, remembered: (key: string) => boolean) {
  const described = new Map<string, { readonly editor: What; readonly usfmOnly: boolean }>();
  const describe = (
    key: string,
    base: { readonly book: ReviewBook; readonly unit: DecisionUnit },
    decided: boolean,
  ): { readonly editor: What; readonly usfmOnly: boolean } => {
    const held = described.get(key);
    // Decided, the card keeps saying what was decided, through any hand edits after.
    if (held !== undefined && (decided || !changed(base.unit))) return held;
    // A markup-only change is described by its markers ("Removed a poetry line (\\q2)"), not as USFM text.
    const editor = editorWhat(base, false);
    const fresh = { editor, usfmOnly: editor.verb === "Formatting" };
    described.set(key, fresh);
    return fresh;
  };
  return createMemo(
    (): readonly Item[] => {
      const out: Item[] = [];
      const theirs = designStandIn().author ?? panel.sides.rightShort();
      const mine = designStandIn().editor ?? "You";
      for (const book of panel.units.readerBooks()) {
        for (const unit of book.skeleton.units) {
          if (book.hidden?.has(unit.id) === true) continue;
          const decided = untrack(() => panel.decisions.decisionFor(book.bookId, unit.id));
          const key = itemKey(book.bookId, unit.id);
          if (!changed(unit) && decided === undefined && !remembered(key)) continue;
          const reference = referenceOf(book, unit);
          const origin = panel.units.originOf(book.bookId, [unit]);
          const base = {
            book,
            unit,
            reference,
            key,
            ...describe(key, { book, unit }, decided !== undefined),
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
      “{props.text}”
    </span>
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
              Delete <Quoted text={part.removed} tone="removed" />
            </Show>
            <Show when={partVerb(part) === "Add"}>
              Add <Quoted text={part.added} tone="added" />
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
          Replace <Quoted text={props.what.removed} tone="removed" />
        </p>
        <p>
          With <Quoted text={props.what.added} tone="added" />
        </p>
      </Show>
      <Show when={props.what.verb === "Delete"}>
        <p>
          Delete <Quoted text={props.what.removed} tone="removed" />
        </p>
      </Show>
      <Show when={props.what.verb === "Add"}>
        <p>
          Add <Quoted text={props.what.added} tone="added" />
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
      <span class="min-w-0 truncate text-small font-semibold text-on-surface-primary">
        {props.item.from}
      </span>
      <span class="min-w-0 flex-1 truncate text-small text-on-surface-secondary">
        {props.item.reference}
      </span>
      <Show when={props.item.usfmOnly}>
        <button
          type="button"
          title={props.usfm ? "Hide USFM" : "Only visible in USFM: show it"}
          aria-label={props.usfm ? "Hide USFM" : "Show USFM"}
          aria-pressed={props.usfm ? "true" : "false"}
          class="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md bg-surface-secondary text-on-surface-secondary hover:text-on-surface-primary aria-pressed:bg-surface-tertiary"
          data-inline-usfm
          onClick={(event: MouseEvent) => {
            event.stopPropagation();
            props.onToggleUsfm();
          }}
        >
          <Braces size={14} aria-hidden="true" />
        </button>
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
  return (
    <div
      role="button"
      tabindex={0}
      data-inline-card={props.item.key}
      data-active={props.active ? "" : undefined}
      class="cursor-pointer space-y-3 rounded-xl bg-surface-primary p-4 transition-[box-shadow,opacity] data-active:shadow-medium not-data-active:opacity-60 not-data-active:hover:opacity-100"
      onClick={() => props.onActivate()}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          props.onActivate();
        }
      }}
    >
      <CardHead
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
                  Custom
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
                {outcome() === "accepted" ? "Accepted" : "Rejected"}
              </span>
            )}
          </Show>
        }
      />
      <WhatHappened what={props.what} />
      <Show when={props.item.both}>
        <p class="text-smallest text-on-surface-tertiary" data-inline-both>
          You changed this verse too. Reject keeps your version.
        </p>
      </Show>
      <Show when={props.custom === true}>
        <p class="text-smallest text-on-surface-secondary" data-inline-custom>
          Custom edits for this verse. Accept or Reject again puts that side's text back.
        </p>
      </Show>
      <Show when={props.custom === true && props.active && props.editable}>
        <div class="grid grid-cols-2 gap-2">
          <Button
            size="md"
            variant="secondary"
            icon={<Check />}
            data-inline-repick="accepted"
            onClick={(event: MouseEvent) => {
              event.stopPropagation();
              props.onRepick?.("accepted");
            }}
          >
            Accept
          </Button>
          <Button
            size="md"
            variant="secondary"
            icon={<X />}
            data-inline-repick="rejected"
            onClick={(event: MouseEvent) => {
              event.stopPropagation();
              props.onRepick?.("rejected");
            }}
          >
            Reject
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
                {side === "accepted" ? "Accept" : "Reject"}
              </Button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

function createAnalysisOf(panel: PanelModel) {
  const analyzers = new Map<string, (text: string) => Analysis>();
  return (bookId: BookId, side: "current" | "baseline", text: string): Analysis => {
    const key = `${side}\0${bookId}`;
    let analyze = analyzers.get(key);
    if (analyze === undefined) {
      analyze = panel.shell.services.galley.memoize();
      analyzers.set(key, analyze);
    }
    return analyze(text);
  };
}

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
  readonly onClickUnit: (bookId: BookId, unit: DecisionUnit, at: Point, onChange: boolean) => void;
  /** The pointer is over a decided change's underline: say what was decided. */
  readonly onHoverSettled: (bookId: BookId, unit: DecisionUnit, at: Point) => void;
  readonly onLeaveSettled: () => void;
  /** Scrolling the text moves the change away from anything pinned to it. */
  readonly onScroll: () => void;
  /** Drawn over the text, placed by the parent: the Accept / Reject popup. */
  readonly children?: JSX.Element;
}) {
  const panel = untrack(() => props.panel);
  const analysisOf = createAnalysisOf(panel);
  const prepared = createPrepared({
    books: () => (props.book === undefined ? [] : [props.book]),
    decidable: () => panel.writes.editable(),
    filter: () => "all",
    decision: (bookId, unitId) => panel.units.effectiveFor(bookId, unitId),
    views: createCardViews<never>("inlineReview"),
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
    notesFor = { book: shown, text, rows: missingChapters(shown, text) };
    return notesFor.rows;
  };

  let api: BookDiffApi | undefined;
  let host: HTMLDivElement | undefined;
  // A card picked shows its verse, unless the change is already on screen; the
  // first show of a book is BookDiff's `initial`.
  createEffect(
    () => props.reveal,
    () => {
      const item = untrack(() => props.active);
      if (item === undefined) return;
      requestAnimationFrame(() => {
        if (!onScreen(host)) api?.showUnit(item.unit);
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
      <Show when={prepared()[0]} fallback={<EmptyState title="Preparing…" />}>
        {(held) => (
          <div
            class={cx(
              "flex min-h-0 flex-1 flex-col",
              // The editor's stylesheet is unlayered, so these win only as !important.
              "[&_.cm-diff-added]:bg-transparent! [&_.cm-diff-added]:text-brand! [&_.cm-diff-added]:underline! [&_.cm-diff-added]:decoration-dotted! [&_.cm-diff-added]:underline-offset-4!",
              "[&_.cm-diff-removed]:bg-transparent! [&_.cm-diff-removed]:text-on-surface-tertiary! [&_.cm-diff-removed]:line-through!",
              "[&_.cm-diff-added.cm-diff-active]:decoration-solid! [&_.cm-diff-added.cm-diff-active]:decoration-2!",
              // The active change's words tinted, so the eye finds them coming back from its card.
              "[&_.cm-diff-added.cm-diff-active]:rounded-sm [&_.cm-diff-added.cm-diff-active]:bg-[color-mix(in_oklch,var(--brand-50)_26%,transparent)]! [&_.cm-diff-removed.cm-diff-active]:rounded-sm [&_.cm-diff-removed.cm-diff-active]:bg-[color-mix(in_oklch,var(--brand-50)_14%,transparent)]!",
              // The tweak: its whole verse washed too.
              "data-band:[&_.cm-line:has(.cm-diff-active-verse)]:bg-[color-mix(in_oklch,var(--brand-50)_9%,transparent)]",
              "[&_.cm-diff-settled]:underline [&_.cm-diff-settled]:decoration-on-surface-tertiary [&_.cm-diff-settled]:decoration-dotted [&_.cm-diff-settled]:underline-offset-4 [&_.cm-diff-ghost]:me-1 [&_.cm-diff-ghost]:select-none [&_.cm-diff-letters]:me-0!",
              // The word marks and the cards already say where each change is; no gutter bars.
              "[&_.cm-diff-bars]:hidden!",
              // Show final: words leaving drop out, words arriving read as plain text.
              "data-final:[&_.cm-diff-removed]:hidden! data-final:[&_.cm-diff-added]:text-inherit! data-final:[&_.cm-diff-added]:no-underline! data-final:[&_.cm-diff-settled]:no-underline!",
              // No outline round the text: the card it sits in is the edge.
              "[&_.cm-diff-pane]:border-0!",
              // Refine's page padding (editor.css, `.cm-mode-regular .cm-content`), not the diff's 12px 16px.
              "[&_.cm-diff_.cm-content]:px-12! [&_.cm-diff_.cm-content]:pt-14! [&_.cm-diff_.cm-content]:pb-[30vh]!",
            )}
            data-inline-text
            data-final={props.final ? "" : undefined}
            data-band={props.band && !props.final ? "" : undefined}
            ref={(element: HTMLDivElement) => {
              host = element;
            }}
            onMouseLeave={() => props.onLeaveSettled()}
            onMouseOver={(event: MouseEvent) => {
              const mark =
                event.target instanceof Element ? event.target.closest(".cm-diff-settled") : null;
              const section = host?.parentElement;
              const bookId = props.book?.bookId;
              if (mark === null) {
                props.onLeaveSettled();
                return;
              }
              if (section === null || section === undefined || bookId === undefined) return;
              const unit = api?.unitAt({ x: event.clientX, y: event.clientY });
              if (unit === undefined) return;
              const box = section.getBoundingClientRect();
              const at = mark.getBoundingClientRect();
              props.onHoverSettled(bookId, unit, {
                x: at.left - box.left + 64,
                y: at.top - box.top,
              });
            }}
            onClick={(event: MouseEvent) => {
              const unit = api?.unitAt({ x: event.clientX, y: event.clientY });
              const bookId = props.book?.bookId;
              const section = host?.parentElement;
              if (
                unit === undefined ||
                bookId === undefined ||
                section === undefined ||
                section === null
              )
                return;
              // The popup sits just above the clicked line, starting where the click was.
              const line =
                event.target instanceof Element ? event.target.closest(".cm-line") : null;
              const box = section.getBoundingClientRect();
              const top =
                line instanceof Element ? line.getBoundingClientRect().top : event.clientY;
              const onChange =
                event.target instanceof Element &&
                event.target.closest(".cm-diff-added, .cm-diff-removed") !== null;
              props.onClickUnit(
                bookId,
                unit,
                { x: event.clientX - box.left, y: top - box.top },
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
                // defaults to the other side's words keeps marks, which the CSS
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

// Chapters per book, Protestant canon (USFM ids): what a whole book holds.
const CHAPTERS: Readonly<Record<string, number>> = Object.fromEntries(
  (
    "GEN 50 EXO 40 LEV 27 NUM 36 DEU 34 JOS 24 JDG 21 RUT 4 1SA 31 2SA 24 1KI 22 2KI 25 1CH 29 " +
    "2CH 36 EZR 10 NEH 13 EST 10 JOB 42 PSA 150 PRO 31 ECC 12 SNG 8 ISA 66 JER 52 LAM 5 EZK 48 " +
    "DAN 12 HOS 14 JOL 3 AMO 9 OBA 1 JON 4 MIC 7 NAM 3 HAB 3 ZEP 3 HAG 2 ZEC 14 MAL 4 MAT 28 " +
    "MRK 16 LUK 24 JHN 21 ACT 28 ROM 16 1CO 16 2CO 13 GAL 6 EPH 6 PHP 4 COL 4 1TH 5 2TH 3 1TI 6 " +
    "2TI 4 TIT 3 PHM 1 HEB 13 JAS 5 1PE 5 2PE 3 1JN 5 2JN 1 3JN 1 JUD 1 REV 22"
  )
    .split(" ")
    .flatMap((word, at, all) => (at % 2 === 0 ? [[word, Number(all[at + 1])]] : [])),
);

/**
 * A row for every run of chapters the text lacks or leaves empty, one row per
 * run: "Psalms 4–150 · No content available", before the next chapter there is.
 */
type Notes = readonly { readonly at: number; readonly text: string }[];

function missingChapters(book: ReviewBook, text: string): Notes {
  const starts = new Map<number, number>();
  const filled = new Set<number>();
  const found = [...text.matchAll(/^\\c\s+(\d+)/gmu)];
  found.forEach((match, at) => {
    const chapter = Number(match[1]);
    const end = found[at + 1]?.index ?? text.length;
    if (!starts.has(chapter)) starts.set(chapter, match.index);
    if (/\\v\s/u.test(text.slice(match.index, end))) filled.add(chapter);
  });
  const last = Math.max(CHAPTERS[book.bookId] ?? 0, ...starts.keys());
  const rows: { at: number; text: string }[] = [];
  let run: number | undefined;
  for (let chapter = 1; chapter <= last + 1; chapter++) {
    const missing = chapter <= last && !filled.has(chapter);
    if (missing) {
      run ??= chapter;
      continue;
    }
    if (run === undefined) continue;
    const span = run === chapter - 1 ? `${run}` : `${run}–${chapter - 1}`;
    // Before the next chapter's marker, or after the text when the run reaches the end.
    const at = chapter <= last ? (starts.get(chapter) ?? text.length) : text.length;
    rows.push({ at, text: `${book.name} ${span} · No content available` });
    run = undefined;
  }
  return rows;
}

/** One choice in the dark popup over the text: md (48px, 14px, 20px icon), no border. */
function PopupChoice(props: {
  readonly icon: JSX.Element;
  readonly onClick: () => void;
  readonly children: JSX.Element;
}) {
  return (
    <button
      type="button"
      class="flex h-12 cursor-pointer items-center gap-2 rounded-lg px-4 font-medium hover:bg-white/10"
      onClick={() => props.onClick()}
    >
      {props.icon}
      {props.children}
    </button>
  );
}

/** Every mark of the active change sits inside the text's visible area. */
function onScreen(host: HTMLElement | undefined): boolean {
  // BookDiff keeps other books mounted out of sight; only the laid-out scroller counts.
  const scroller = [...(host?.querySelectorAll(".cm-scroller") ?? [])].find(
    (candidate) => candidate.clientHeight > 0,
  );
  const marks = scroller?.querySelectorAll(".cm-diff-active");
  if (scroller === undefined || marks === undefined || marks.length === 0) return false;
  const view = scroller.getBoundingClientRect();
  return [...marks].every((mark) => {
    const box = mark.getBoundingClientRect();
    return box.top >= view.top && box.bottom <= view.bottom;
  });
}

export function InlineReview(props: { readonly panel: PanelModel }): JSX.Element {
  const panel = untrack(() => props.panel);
  /** A verse's text just before its decision: Undo bringing it back takes the decision back. */
  const beforeDecision = new Map<string, string>();
  /** Decisions Undo took back, with the text they left: Redo bringing it back makes them again. */
  const undone = new Map<string, { readonly side: MergeSide; readonly verse: string }>();
  const items = createItems(panel, (key) => undone.has(key));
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

  /**
   * The verse as its decision left it, and the whole book then: what a hand
   * edit after deciding is measured against, and what re-picking the editor's
   * own side puts back. Taken once the decision's write has landed.
   */
  const settledAs = new Map<string, { readonly verse: string; readonly book: string }>();
  const verseOf = (item: Item): string =>
    item.unit.current === undefined
      ? ""
      : item.book.currentText.slice(item.unit.current.from, item.unit.current.to);
  createEffect(
    () => items().map((item) => ({ item, decided: outcomeOf(item) !== undefined })),
    (seen) => {
      for (const { item, decided } of seen) {
        const { bookId } = item.book;
        const verse = verseOf(item);
        if (!decided) {
          settledAs.delete(item.key);
          // Redo put the decided text back: the decision comes back with it.
          const was = undone.get(item.key);
          if (was !== undefined && verse === was.verse) {
            undone.delete(item.key);
            panel.decisions.held.delete(keyOf(bookId, item.unit.id));
            panel.decisions.decide(bookId, [item.unit], was.side);
          }
          continue;
        }
        const held = settledAs.get(item.key);
        if (held === undefined) {
          settledAs.set(item.key, { verse, book: item.book.currentText });
          continue;
        }
        // Undo in the text took the decision's own write back: the card goes
        // back to undecided rather than reading the old text as a custom edit.
        const before = beforeDecision.get(item.key);
        const side = panel.decisions.decisionFor(bookId, item.unit.id);
        if (
          before !== undefined &&
          before !== held.verse &&
          verse === before &&
          side !== undefined
        ) {
          undone.set(item.key, { side, verse: held.verse });
          panel.decisions.held.add(keyOf(bookId, item.unit.id));
          settledAs.delete(item.key);
          panel.decisions.decide(bookId, [item.unit], undefined);
        }
      }
    },
  );
  /** Decided, then edited in the text: "Custom edits for this verse", as Spiritual terms says it. */
  const customOf = (item: Item): boolean => {
    if (outcomeOf(item) === undefined) return false;
    const held = settledAs.get(item.key);
    return held !== undefined && verseOf(item) !== held.verse;
  };
  /** Picking a side again throws the hand edits away: that side's text comes back. */
  const repick = (item: Item, outcome: "accepted" | "rejected"): void => {
    const side = outcome === "accepted" ? item.accept : other(item.accept);
    const held = settledAs.get(item.key);
    const decided = panel.decisions.decisionFor(item.book.bookId, item.unit.id);
    settledAs.delete(item.key);
    // The editor's own side was never written, so it comes back from the book as it was decided.
    if (side === "current" && decided === "current" && held !== undefined) {
      panel.writes.restore(item.book.bookId, [item.unit], held.book);
      return;
    }
    panel.writes.decideAny(item.book.bookId, [item.unit], side);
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
    const switching = outcome !== undefined && outcomeOf(item) !== undefined;
    undone.delete(item.key);
    panel.decisions.held.delete(keyOf(item.book.bookId, item.unit.id));
    if (outcome === undefined) beforeDecision.delete(item.key);
    // Switching sides keeps the verse as it was before the first decision.
    else if (!switching) beforeDecision.set(item.key, verseOf(item));
    // The other side's text is not a hand edit: it is taken again once written.
    if (switching) settledAs.delete(item.key);
    setPopup(undefined);
    // The card stays, marked, and stays the active one: flipping between
    // Accept and Reject shows each in the text. Moving on is the person's.
    panel.writes.decideAny(item.book.bookId, [item.unit], side);
    setActiveKey(item.key);
  };

  const [popup, setPopup] = createSignal<
    (Point & { readonly key: string; readonly settled?: boolean }) | undefined
  >(undefined, { name: "inlinePopup" });
  const popupItem = (): Item | undefined => itemOf(popup()?.key);
  // A settled change's note is a tooltip: it leaves a moment after the pointer does.
  let closing: ReturnType<typeof setTimeout> | undefined;
  const closeSoon = (): void => {
    clearTimeout(closing);
    closing = setTimeout(() => setPopup(undefined), 300);
  };
  onCleanup(() => clearTimeout(closing));
  const onEscape = (event: KeyboardEvent): void => {
    if (event.key === "Escape") setPopup(undefined);
  };
  document.addEventListener("keydown", onEscape);
  onCleanup(() => document.removeEventListener("keydown", onEscape));

  const fromText = (bookId: BookId, unit: DecisionUnit, at: Point, onChange: boolean): void => {
    // A decided card stays in the list, so a decided change finds its card too.
    const found = itemOf(itemKey(bookId, unit.id));
    if (found === undefined) return;
    setActiveKey(found.key);
    showCard(found.key);
    setPopup(
      onChange && outcomeOf(found) === undefined && panel.writes.editable()
        ? { ...at, key: found.key }
        : undefined,
    );
  };

  return (
    <Show
      when={panel.compare.result()}
      fallback={
        <EmptyState title={panel.compare.comparing() ? "Comparing…" : "Nothing to review yet."} />
      }
    >
      <Show when={items().length > 0} fallback={<EmptyState title="No differences." />}>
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
            onLeaveSettled={() => {
              if (popup()?.settled === true) closeSoon();
            }}
            onHoverSettled={(bookId, unit, at) => {
              const found = itemOf(itemKey(bookId, unit.id));
              if (found === undefined || outcomeOf(found) === undefined) return;
              clearTimeout(closing);
              if (popup()?.key === found.key) return;
              setPopup({ ...at, key: found.key, settled: true });
            }}
          >
            <Show when={popupItem()}>
              {(item) => (
                <div
                  class="absolute z-10 flex -translate-y-full gap-1 rounded-xl bg-[var(--neutral-10)] p-1 font-[family-name:var(--font-ui)] text-[14px] text-white shadow-medium"
                  style={{
                    left: `clamp(8px, ${popup()?.x ?? 0}px - 4rem, 100% - 15rem)`,
                    top: `${(popup()?.y ?? 0) - 6}px`,
                  }}
                  data-inline-popup
                  onMouseEnter={() => clearTimeout(closing)}
                  onMouseLeave={() => {
                    if (popup()?.settled === true) closeSoon();
                  }}
                >
                  <Show
                    when={popup()?.settled !== true}
                    fallback={
                      <>
                        <span class="flex items-center gap-2 ps-3 pe-1 whitespace-nowrap text-white/80">
                          <Show
                            when={outcomeOf(item()) === "accepted"}
                            fallback={<X size={20} aria-hidden="true" />}
                          >
                            <Check size={20} aria-hidden="true" />
                          </Show>
                          {outcomeOf(item()) === "accepted" ? "Accepted" : "Rejected"} {item().from}
                          's change
                        </span>
                        <PopupChoice
                          icon={<Undo2 size={20} aria-hidden="true" />}
                          onClick={() => decide(item(), undefined)}
                        >
                          Undo
                        </PopupChoice>
                      </>
                    }
                  >
                    <PopupChoice
                      icon={<Check size={20} aria-hidden="true" />}
                      onClick={() => decide(item(), "accepted")}
                    >
                      Accept
                    </PopupChoice>
                    <PopupChoice
                      icon={<X size={20} aria-hidden="true" />}
                      onClick={() => decide(item(), "rejected")}
                    >
                      Reject
                    </PopupChoice>
                  </Show>
                </div>
              )}
            </Show>
          </TextPanel>

          {/* The title, Save and Cancel stay at the top; only the cards scroll. */}
          <aside class="-mx-2 flex min-h-0 w-[calc(min(380px,40vw)+1rem)] shrink-0 flex-col">
            <div class="flex flex-col gap-3 bg-surface-canvas px-3 pt-3 pb-2 [&_.ms-auto]:ms-0">
              {panel.header("title")}
              <div class="flex flex-wrap items-center gap-2 [&>div]:ms-0">
                {panel.header("actions", () => pending().length === 0)}
                <button
                  type="button"
                  aria-pressed={final() ? "true" : "false"}
                  title="Show the text as it would end up: each verse as decided, or as its default"
                  class="flex h-12 cursor-pointer items-center gap-2 rounded-lg px-3 text-[14px] font-medium whitespace-nowrap text-on-surface-secondary hover:bg-surface-primary aria-pressed:bg-surface-primary aria-pressed:text-on-surface-primary"
                  data-inline-final
                  onClick={() => setFinal((was) => !was)}
                >
                  <Eye size={20} aria-hidden="true" />
                  Show final
                </button>
                <button
                  type="button"
                  aria-pressed={hideDecided() ? "true" : "false"}
                  class="ms-auto flex h-12 cursor-pointer items-center gap-2 rounded-lg px-3 text-[14px] font-medium whitespace-nowrap text-on-surface-secondary hover:bg-surface-primary aria-pressed:bg-surface-primary aria-pressed:text-on-surface-primary"
                  data-inline-hide-decided
                  onClick={() => setHideDecided((was) => !was)}
                >
                  <EyeOff size={20} aria-hidden="true" />
                  Hide decided
                  <span class="text-on-surface-secondary tabular-nums">
                    {done().length} / {items().length}
                  </span>
                </button>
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
                          Every change in {book()?.name ?? ""} is decided.
                        </p>
                        <Button
                          size="md"
                          variant="primary"
                          data-inline-next-book
                          onClick={() => pick(next().key)}
                        >
                          Next book: {next().book.name}
                        </Button>
                      </div>
                    )}
                  </Show>
                ) : key === ALL_DONE ? (
                  <p class="px-4 pt-9 pb-6 text-center text-small text-on-surface-secondary">
                    Every change is decided. Save to keep them as a version.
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
