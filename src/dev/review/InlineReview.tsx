import type { JSX } from "@solidjs/web";
import { Category, MARKERS } from "@wycliffeassociates/scripture-kitchen/reader";
import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { Result } from "effect";
import Braces from "lucide-solid/icons/braces";
import Check from "lucide-solid/icons/check";
import ChevronDown from "lucide-solid/icons/chevron-down";
import Columns3 from "lucide-solid/icons/columns-3";
import Eye from "lucide-solid/icons/eye";
import EyeOff from "lucide-solid/icons/eye-off";
import Pencil from "lucide-solid/icons/pencil";
import Undo2 from "lucide-solid/icons/undo-2";
import Users from "lucide-solid/icons/users";
import X from "lucide-solid/icons/x";
import { For, Show, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";

import { designStandIn, type PoolSourceStandIn } from "#app/designStandIn";
import { BookDiff, changed, replacements, type BookDiffApi } from "#app/ui/diff";
import { createCardViews } from "#app/ui/multibuffer/cardViews";
import { Button, Dialog, EmptyState, cx } from "#app/ui/primitives";
import { keyOf } from "#app/ui/review/panel/helpers";
import { createPrepared } from "#app/ui/review/reader/createPrepared";
import { createSeats } from "#app/ui/review/reader/createSeats";
import type { ReviewBook } from "#app/ui/review/reader/types";
import type { PanelModel } from "#app/ui/review/ReviewPanel";
import { nameBlock } from "#app/ui/workspace/blockNames";
import { diffSkeleton } from "#core/diff/skeleton";
import type { Analysis, DecisionUnit, MergeSide, TextRun } from "#core/galley";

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
  /** Merging a pool of drafts: who among them changed this verse, and how. */
  readonly pool?: PoolVerse;
}

/** A run of a reading's words, marked where it differs. */
interface Excerpt {
  readonly text: string;
  readonly differs: boolean;
}

/** One way a verse reads in the pool, and every copy that reads it so. */
interface PoolReading {
  readonly key: string;
  /** The verse as this reading has it, whitespace folded: what the editor's verse is matched against. */
  readonly verse: string;
  readonly text: string;
  /** Its words around where it differs from yours. */
  readonly excerpt: readonly Excerpt[];
  /** The whole verse, its differences marked: for Compare whole verses. */
  readonly whole: readonly Excerpt[];
  readonly sources: readonly PoolSourceStandIn[];
}

/**
 * A verse the copies do not all read as you do: no direction, no votes, just
 * the readings. Each one lists every copy that has it; yours is a row too.
 */
interface PoolVerse {
  /** Every copy whose verse differs from yours. */
  readonly differ: readonly PoolSourceStandIn[];
  /** Every copy that reads the verse as you do: its chips sit on your row. */
  readonly same: readonly PoolSourceStandIn[];
  readonly readings: readonly PoolReading[];
  /** Your verse when Review opened, and its words around where the others differ. */
  readonly yours: string;
  /** Where in your text, as Review opened, some copy reads differently. */
  readonly marked: readonly { readonly from: number; readonly to: number }[];
  readonly yoursExcerpt: readonly Excerpt[];
  readonly yoursWhole: readonly Excerpt[];
}

type Outcome = "accepted" | "rejected" | undefined;

interface Point {
  readonly x: number;
  readonly y: number;
}

const other = (side: MergeSide): MergeSide => (side === "current" ? "baseline" : "current");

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
  item: {
    readonly book: Pick<ReviewBook, "currentText" | "baselineText">;
    readonly unit: DecisionUnit;
  },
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

const folded = (text: string): string => text.replace(/\s+/gu, " ").trim();

/**
 * A verse's words between `from` and `to`, USFM markers out, the `marked`
 * ranges flagged, cut to a few words either side of them: enough to read the
 * difference in place without the whole verse on the card.
 */
const excerptOf = (
  text: string,
  from: number,
  to: number,
  marked: readonly { readonly from: number; readonly to: number }[],
  /** Words either side of the difference; the whole verse when Infinity. */
  context = 5,
): readonly Excerpt[] => {
  const cuts = [
    ...new Set([
      from,
      to,
      ...marked.flatMap((run) => [run.from, run.to]).filter((at) => at > from && at < to),
    ]),
  ].toSorted((a, b) => a - b);
  const tokens: Excerpt[] = [];
  cuts.slice(0, -1).forEach((at, index) => {
    const next = cuts[index + 1] ?? to;
    const differs = marked.some((run) => run.from <= at && run.to >= next);
    const clean = text
      .slice(at, next)
      .replace(/\\v\s+\d+\S*\s?/gu, "")
      .replace(/\\[a-z0-9-]+\*?\s?/giu, " ")
      .replace(/\s+/gu, " ");
    for (const piece of clean.split(/(\s)/u))
      if (piece !== "") tokens.push({ text: piece, differs });
  });
  while (tokens[0]?.text === " ") tokens.shift();
  while (tokens.at(-1)?.text === " ") tokens.pop();
  const first = tokens.findIndex((token) => token.differs && token.text !== " ");
  const last = tokens.findLastIndex((token) => token.differs && token.text !== " ");
  // Five words of context a side (a word and its space are two tokens).
  const begin = first === -1 ? 0 : Math.max(0, first - context * 2);
  const stop =
    first === -1
      ? Math.min(tokens.length, context * 5)
      : Math.min(tokens.length, last + context * 2 + 1);
  const kept = tokens.slice(begin, stop);
  const merged: Excerpt[] = [];
  if (begin > 0) merged.push({ text: "… ", differs: false });
  for (const token of kept) {
    const held = merged.at(-1);
    if (held !== undefined && held.differs === token.differs)
      merged.splice(-1, 1, { ...held, text: held.text + token.text });
    else merged.push(token);
  }
  if (stop < tokens.length) merged.push({ text: " …", differs: false });
  return merged;
};

/**
 * DESIGN EXPLORATION: a pool of copies merged at once. Every copy is diffed
 * two-way against your text as it was when Review opened (the autosave
 * flushed), and the verses are matched up by their ids: no base, no history,
 * no direction. A verse reads one way in some copies and another in others.
 */
function createPool(panel: PanelModel) {
  return createMemo(
    (): ReadonlyMap<string, PoolVerse> => {
      const pool = designStandIn().pool;
      const out = new Map<string, PoolVerse>();
      if (pool === undefined) return out;
      const found = new Map<
        string,
        {
          mine: string;
          from: number;
          to: number;
          marked: { from: number; to: number }[];
          by: {
            source: PoolSourceStandIn;
            text: string;
            excerpt: readonly Excerpt[];
            whole: readonly Excerpt[];
          }[];
        }
      >();
      const differing = (runs: readonly TextRun[] | undefined, kind: "added" | "removed") =>
        (runs ?? []).filter((run) => run.kind === kind && run.what !== "whitespace");
      for (const source of pool.sources) {
        for (const [bookId, mine] of pool.base) {
          const text = source.texts.get(bookId);
          if (text === undefined || text === mine) continue;
          const diffed = diffSkeleton(panel.shell.services.galley, bookId, mine, text);
          if (Result.isFailure(diffed)) continue;
          for (const unit of diffed.success.units) {
            if (!changed(unit) || unit.current === undefined || unit.baseline === undefined)
              continue;
            const key = `${bookId} ${unit.id}`;
            const held = found.get(key) ?? {
              mine,
              from: unit.baseline.from,
              to: unit.baseline.to,
              marked: [],
              by: [],
            };
            held.marked.push(...differing(unit.text?.baseline, "removed"));
            held.by.push({
              source,
              text: text.slice(unit.current.from, unit.current.to),
              excerpt: excerptOf(
                text,
                unit.current.from,
                unit.current.to,
                differing(unit.text?.current, "added"),
              ),
              whole: excerptOf(
                text,
                unit.current.from,
                unit.current.to,
                differing(unit.text?.current, "added"),
                Infinity,
              ),
            });
            found.set(key, held);
          }
        }
      }
      for (const [key, held] of found) {
        const readings: PoolReading[] = [];
        for (const each of held.by) {
          const verse = folded(each.text);
          const same = readings.find((reading) => reading.verse === verse);
          if (same === undefined)
            readings.push({
              key: `${key} ${each.source.id}`,
              verse,
              text: each.text,
              excerpt: each.excerpt,
              whole: each.whole,
              sources: [each.source],
            });
          else
            readings.splice(readings.indexOf(same), 1, {
              ...same,
              sources: [...same.sources, each.source],
            });
        }
        const differ = held.by.map((each) => each.source);
        out.set(key, {
          differ,
          same: pool.sources.filter((source) => !differ.includes(source)),
          readings,
          yours: held.mine.slice(held.from, held.to),
          marked: held.marked,
          yoursExcerpt: excerptOf(held.mine, held.from, held.to, held.marked),
          yoursWhole: excerptOf(held.mine, held.from, held.to, held.marked, Infinity),
        });
      }
      return out;
    },
    { name: "inlinePool" },
  );
}

const namesOf = (sources: readonly PoolSourceStandIn[]): string => {
  const names = sources.map((source) => source.name);
  return names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
};

/** `remembered`: a card whose decision Undo took back stays listed, so Redo can find it. */
function createItems(
  panel: PanelModel,
  remembered: (key: string) => boolean,
  poolOf: (key: string) => PoolVerse | undefined,
) {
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
          if (!changed(unit) && decided === undefined && !remembered(`${book.bookId} ${unit.id}`))
            continue;
          const reference = referenceOf(book, unit);
          const origin = panel.units.originOf(book.bookId, [unit]);
          const key = `${book.bookId} ${unit.id}`;
          const pool = poolOf(key);
          const base = {
            book,
            unit,
            reference,
            key,
            pool,
            ...describe(key, { book, unit }, decided !== undefined),
          };
          if (pool !== undefined) {
            out.push({
              ...base,
              accept: "baseline",
              from: namesOf(pool.differ),
              both: origin === "both",
            });
            continue;
          }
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

/** Each draft's person as a coloured initial, overlapping when there are several. */
function SourceChips(props: {
  readonly sources: readonly PoolSourceStandIn[];
  readonly size?: "sm" | "md";
}) {
  return (
    <span class="flex shrink-0 items-center" aria-hidden="true">
      <For each={props.sources}>
        {(source, at) => (
          <span
            title={`${source.name} · ${source.role}`}
            class={cx(
              "grid shrink-0 place-items-center rounded-full font-semibold text-white uppercase ring-2 ring-surface-primary",
              props.size === "sm" ? "size-6 text-[11px]" : "size-8 text-smallest",
              at() > 0 && (props.size === "sm" ? "-ms-2" : "-ms-3"),
            )}
            style={{ "background-color": source.tone }}
          >
            {source.name.slice(0, 1)}
          </span>
        )}
      </For>
    </span>
  );
}

/**
 * Typed into since Review opened, your verse no longer reads as the copies
 * that matched it: they become a reading of their own, the words you opened with.
 */
const asOpened = (pool: PoolVerse): readonly PoolReading[] => {
  const [first] = pool.same;
  if (first === undefined) return [];
  return [
    {
      key: `${first.id} opened`,
      verse: folded(pool.yours),
      text: pool.yours,
      excerpt: pool.yoursExcerpt,
      whole: pool.yoursWhole,
      sources: pool.same,
    },
  ];
};

/** What the card's head calls a pool verse: how many ways it reads, yours included. */
const poolTitle = (pool: PoolVerse): string => `${pool.readings.length + 1} readings`;

/** A reading's words, the ones that differ from yours drawn as the text draws an arrival. */
function ExcerptText(props: { readonly excerpt: readonly Excerpt[] }) {
  return (
    <p class="text-small text-on-surface-secondary">
      <For each={props.excerpt}>
        {(part) =>
          part.differs ? (
            <span class="font-medium text-brand underline decoration-dotted underline-offset-4">
              {part.text}
            </span>
          ) : (
            part.text
          )
        }
      </For>
    </p>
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
      <Show
        when={props.item.pool}
        fallback={
          <>
            <span
              aria-hidden="true"
              class="grid size-8 shrink-0 place-items-center rounded-full bg-surface-secondary text-smallest font-semibold text-on-surface-secondary uppercase"
            >
              {props.item.from.slice(0, 1)}
            </span>
            <span class="min-w-0 truncate text-small font-semibold text-on-surface-primary">
              {props.item.from}
            </span>
          </>
        }
      >
        {(pool) => (
          <>
            <SourceChips sources={pool().differ} />
            <span
              class="min-w-0 truncate text-small font-semibold text-on-surface-primary"
              title={pool()
                .differ.map((source) => `${source.name} · ${source.role}`)
                .join("\n")}
              data-inline-pool-kind={pool().readings.length > 1 ? "several" : "one"}
            >
              {poolTitle(pool())}
            </span>
          </>
        )}
      </Show>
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
  /** A decided card in Completed: marked, with Undo in place of the choices. */
  readonly outcome?: Outcome;
  readonly onUndo?: () => void;
  /** Decided, then edited by hand: the verse is neither side's text any more. */
  readonly custom?: boolean;
  /** Pick a side again over custom edits: that side's text comes back. */
  readonly onRepick?: (outcome: "accepted" | "rejected") => void;
  /**
   * Decided cards stay in the list: Accept and Reject stay too, the chosen one
   * marked. The other switches sides; the chosen one again takes it back.
   */
  readonly inPlace?: boolean;
  readonly usfm: boolean;
  readonly onToggleUsfm: () => void;
  /** A pool verse drafted differently: which reading the verse holds now, "original" for none. */
  readonly chosen?: string;
  readonly onChoose?: (reading: PoolReading | undefined) => void;
  /** Every version of the verse side by side, to pick from. */
  readonly onCompare?: () => void;
  /** A pool verse typed into since Review opened: the editor's words now. */
  readonly edited?: string;
}) {
  const decided = (): boolean => props.outcome !== undefined;
  const conflict = (): PoolVerse | undefined => props.item.pool;
  /** A verse drafted differently says whose reading it took, not just "Accepted". */
  const conflictLabel = (): string | undefined => {
    const pool = conflict();
    if (pool === undefined || props.chosen === undefined) return undefined;
    if (props.chosen === "original") return "Kept local";
    const reading = pool.readings.find((each) => each.key === props.chosen);
    return reading === undefined ? undefined : `${namesOf(reading.sources)}'s`;
  };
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
                {conflictLabel() ?? (outcome() === "accepted" ? "Accepted" : "Rejected")}
              </span>
            )}
          </Show>
        }
      />
      <Show
        when={conflict()}
        fallback={
          <>
            <WhatHappened what={props.what} />
          </>
        }
      >
        {(pool) => (
          <ConflictChoices
            pool={pool()}
            edited={props.edited}
            chosen={props.chosen}
            enabled={props.editable}
            onChoose={(reading) => {
              props.onActivate();
              if (props.chosen === (reading?.key ?? "original")) props.onUndo?.();
              else props.onChoose?.(reading);
            }}
            onCompare={() => props.onCompare?.()}
          />
        )}
      </Show>
      <Show when={props.item.both && conflict() === undefined}>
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
      <Show
        when={
          props.inPlace === true &&
          props.custom !== true &&
          props.active &&
          props.editable &&
          conflict() === undefined
        }
      >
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
      <Show
        when={
          props.inPlace !== true &&
          decided() &&
          props.active &&
          props.editable &&
          conflict() === undefined
        }
      >
        <Button
          size="md"
          variant="secondary"
          icon={<Undo2 />}
          class="w-full"
          data-inline-undo
          onClick={(event: MouseEvent) => {
            event.stopPropagation();
            props.onUndo?.();
          }}
        >
          Undo
        </Button>
      </Show>
      <Show
        when={
          props.inPlace !== true &&
          !decided() &&
          props.active &&
          props.editable &&
          conflict() === undefined
        }
      >
        <div class="grid grid-cols-2 gap-2">
          <Button
            size="md"
            variant="secondary"
            icon={<Check />}
            data-inline-accept
            onClick={(event: MouseEvent) => {
              event.stopPropagation();
              props.onDecide("accepted");
            }}
          >
            Accept
          </Button>
          <Button
            size="md"
            variant="secondary"
            icon={<X />}
            data-inline-reject
            onClick={(event: MouseEvent) => {
              event.stopPropagation();
              props.onDecide("rejected");
            }}
          >
            Reject
          </Button>
        </div>
      </Show>
    </div>
  );
}

/**
 * A verse the copies do not all read as you do: one row per reading, stacked,
 * so eight still fit the card's width, each with the chips of every copy that
 * reads so. Your local version is the first row, as the editor holds it now:
 * typing in the verse shows there, never on someone else's. Picking a row puts that reading in the
 * text; picking it again takes it back.
 */
function ConflictChoices(props: {
  readonly pool: PoolVerse;
  /** The verse as the editor holds it, when edited since Review opened into something no copy reads. */
  readonly edited: string | undefined;
  readonly chosen: string | undefined;
  readonly enabled: boolean;
  readonly onChoose: (reading: PoolReading | undefined) => void;
  readonly onCompare: () => void;
}) {
  // The playground's Accept and Reject, one per reading: outlined when chosen.
  const row =
    "flex w-full cursor-pointer flex-col gap-2 rounded-lg bg-surface-secondary p-3 text-start hover:bg-surface-tertiary disabled:cursor-default aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-brand";
  const you = (): string => designStandIn().editor ?? "You";
  return (
    <div class="flex flex-col gap-2" data-inline-conflict>
      <button
        type="button"
        class={row}
        disabled={!props.enabled}
        aria-pressed={props.chosen === "original" ? "true" : "false"}
        data-inline-reading="original"
        onClick={(event: MouseEvent) => {
          event.stopPropagation();
          props.onChoose(undefined);
        }}
      >
        <span class="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            class="grid size-6 shrink-0 place-items-center rounded-full bg-surface-tertiary text-[11px] font-semibold text-on-surface-secondary uppercase"
          >
            {you().slice(0, 1)}
          </span>
          <Show when={props.pool.same.length > 0 && props.edited === undefined}>
            <SourceChips sources={props.pool.same} size="sm" />
          </Show>
          <span class="min-w-0 flex-1 truncate text-smallest font-semibold text-on-surface-primary">
            {props.pool.same.length > 0 && props.edited === undefined
              ? `Your local version, and ${namesOf(props.pool.same)}`
              : "Your local version"}
          </span>
          <Show when={props.chosen === "original"}>
            <Check size={16} class="shrink-0 text-brand" aria-hidden="true" />
          </Show>
        </span>
        <Show when={props.edited} fallback={<ExcerptText excerpt={props.pool.yoursExcerpt} />}>
          {(edited) => (
            <>
              <span class="text-smallest text-on-surface-tertiary" data-inline-edited>
                Edited since you opened Review
              </span>
              <ExcerptText excerpt={excerptOf(edited(), 0, edited().length, [], 12)} />
            </>
          )}
        </Show>
      </button>
      <For
        each={[...(props.edited === undefined ? [] : asOpened(props.pool)), ...props.pool.readings]}
      >
        {(reading) => (
          <button
            type="button"
            class={row}
            disabled={!props.enabled}
            aria-pressed={props.chosen === reading.key ? "true" : "false"}
            data-inline-reading={reading.sources.map((source) => source.id).join(" ")}
            onClick={(event: MouseEvent) => {
              event.stopPropagation();
              props.onChoose(reading);
            }}
          >
            <span class="flex min-w-0 items-center gap-2">
              <SourceChips sources={reading.sources} size="sm" />
              <span class="min-w-0 flex-1 truncate text-smallest font-semibold text-on-surface-primary">
                {namesOf(reading.sources)}
              </span>
              <Show when={props.chosen === reading.key}>
                <Check size={16} class="shrink-0 text-brand" aria-hidden="true" />
              </Show>
            </span>
            <ExcerptText excerpt={reading.excerpt} />
          </button>
        )}
      </For>
      <button
        type="button"
        class="flex cursor-pointer items-center gap-2 self-start rounded-md px-1 py-1 text-smallest font-medium text-on-surface-secondary hover:text-on-surface-primary"
        data-inline-compare
        onClick={(event: MouseEvent) => {
          event.stopPropagation();
          props.onCompare();
        }}
      >
        <Columns3 size={16} aria-hidden="true" />
        Compare whole verses
      </button>
    </div>
  );
}

/** The magnifier for one hard verse: every version of it in full, side by side, to pick from. */
function CompareVerses(props: {
  readonly item: Item | undefined;
  readonly chosen: string | undefined;
  readonly onChoose: (reading: PoolReading | undefined) => void;
  readonly onClose: () => void;
}) {
  const columns = () => {
    const pool = props.item?.pool;
    if (pool === undefined) return [];
    return [
      {
        key: "original",
        label:
          pool.same.length > 0
            ? `Your local version, and ${namesOf(pool.same)}`
            : "Your local version",
        sources: pool.same,
        text: pool.yoursWhole,
        reading: undefined,
      },
      ...pool.readings.map((reading) => ({
        key: reading.key,
        label: namesOf(reading.sources),
        sources: reading.sources,
        text: reading.whole,
        reading,
      })),
    ];
  };
  return (
    <Dialog
      open={props.item !== undefined}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      title={`${props.item?.reference ?? ""}: every version`}
      class="w-[min(72rem,94vw)]"
    >
      <div
        class="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-3"
        data-inline-compare-verses
      >
        <For each={columns()}>
          {(column) => (
            <div
              class={cx(
                "flex flex-col gap-3 rounded-lg bg-surface-secondary p-3",
                props.chosen === column.key && "ring-2 ring-brand ring-inset",
              )}
            >
              <span class="flex min-w-0 items-center gap-2">
                <Show when={column.sources.length > 0}>
                  <SourceChips sources={column.sources} size="sm" />
                </Show>
                <span class="min-w-0 truncate text-smallest font-semibold">{column.label}</span>
              </span>
              <p class="flex-1 font-[family-name:var(--font-scripture)] text-[16px] leading-relaxed">
                <For each={column.text}>
                  {(part) =>
                    part.differs ? (
                      <span class="text-brand underline decoration-dotted underline-offset-4">
                        {part.text}
                      </span>
                    ) : (
                      part.text
                    )
                  }
                </For>
              </p>
              <Button
                size="md"
                variant={props.chosen === column.key ? "primary" : "secondary"}
                icon={<Check />}
                onClick={() => {
                  props.onChoose(column.reading);
                  props.onClose();
                }}
              >
                {props.chosen === column.key ? "In the text" : "Use this"}
              </Button>
            </div>
          )}
        </For>
      </div>
    </Dialog>
  );
}

/** Decided cards, folded away at the end of the list: the same cards, marked. */
/** The Completed toggle beside Save and Cancel: decided cards fly into it. */
function CompletedToggle(props: {
  readonly count: number;
  readonly total: number;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={props.open ? "true" : "false"}
      class="ms-auto flex h-12 cursor-pointer items-center gap-2 rounded-lg px-3 text-[14px] font-medium whitespace-nowrap text-on-surface-primary hover:bg-surface-primary"
      data-inline-completed-toggle
      onClick={() => props.onToggle()}
    >
      Completed
      <span class="text-on-surface-secondary tabular-nums" data-inline-completed-count>
        {props.count} / {props.total}
      </span>
      <ChevronDown
        size={20}
        aria-hidden="true"
        class={cx("text-on-surface-secondary transition-transform", props.open && "rotate-180")}
      />
    </button>
  );
}

/** Decided cards, shown under the toggle while it is open: the same cards, marked. */
function Completed(props: {
  readonly open: boolean;
  readonly done: readonly Item[];
  readonly outcomeOf: (item: Item) => Outcome;
  readonly activeKey: string | undefined;
  readonly editable: boolean;
  readonly onActivate: (item: Item) => void;
  readonly onUndo: (item: Item) => void;
  readonly customOf: (item: Item) => boolean;
  readonly onRepick: (item: Item, outcome: "accepted" | "rejected") => void;
  readonly usfm: boolean;
  readonly onToggleUsfm: () => void;
}) {
  return (
    <div class="flex flex-col gap-3 empty:hidden" data-inline-completed>
      <Show when={props.open}>
        <For each={props.done}>
          {(item) => (
            <PendingCard
              item={item}
              what={whatOf(item)}
              usfm={props.usfm}
              onToggleUsfm={props.onToggleUsfm}
              active={props.activeKey === item.key}
              editable={props.editable}
              outcome={props.outcomeOf(item)}
              onActivate={() => props.onActivate(item)}
              onDecide={() => {}}
              onUndo={() => props.onUndo(item)}
              custom={props.customOf(item)}
              onRepick={(outcome) => props.onRepick(item, outcome)}
            />
          )}
        </For>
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
  /** A change filtered out of the list leaves the text too, as if not yet in. */
  readonly hidden?: (bookId: BookId, unit: DecisionUnit) => boolean;
  /** A pool of copies: their readings of a verse, by `book unit` key. */
  readonly poolOf?: (key: string) => PoolVerse | undefined;
  /** Sources filters every copy that differs on this verse out of view. */
  readonly poolHidden?: (pool: PoolVerse) => boolean;
}) {
  const panel = untrack(() => props.panel);
  const analysisOf = createAnalysisOf(panel);
  /**
   * Merging a pool, the text holds only what is in your file: it is compared
   * with your text as Review opened, so every mark is a change you made here,
   * typed or picked. Where copies read differently is a neutral mark of its
   * own (`differs`); their wordings stay on the cards.
   */
  const opened = (): string | undefined => {
    const bookId = props.book?.bookId;
    return bookId === undefined ? undefined : designStandIn().pool?.base.get(bookId);
  };
  const pooled = (): boolean => opened() !== undefined;
  const shown = createMemo(
    (): ReviewBook | undefined => {
      const book = props.book;
      const base = opened();
      if (book === undefined || base === undefined) return book;
      // Every verse, unchanged ones too: they carry the "copies differ" marks and the band.
      const found = diffSkeleton(panel.shell.services.galley, book.bookId, base, book.currentText, {
        unchanged: true,
      });
      if (Result.isFailure(found)) return book;
      return {
        bookId: book.bookId,
        name: book.name,
        currentText: book.currentText,
        baselineText: base,
        skeleton: found.success,
      };
    },
    { name: "inlinePoolText" },
  );
  /** Your words some copy reads differently, where you have not typed or decided. */
  const differs = (
    text: string,
  ): readonly { readonly from: number; readonly to: number; readonly class: string }[] => {
    const book = shown();
    if (book === undefined || !pooled()) return [];
    const out = new Map<string, { from: number; to: number; class: string }>();
    for (const unit of book.skeleton.units) {
      if (changed(unit) || unit.current === undefined || unit.baseline === undefined) continue;
      // The paint bands only verses it marks; an untouched active verse needs its own.
      if (props.active?.unit.id === unit.id && unit.current.to > unit.current.from)
        out.set("verse", {
          from: unit.current.from,
          to: Math.min(unit.current.to, text.length),
          class: "cm-diff-active-verse",
        });
      const pool = props.poolOf?.(`${book.bookId} ${unit.id}`);
      if (pool === undefined || props.poolHidden?.(pool) === true) continue;
      if (panel.decisions.decisionFor(book.bookId, unit.id) !== undefined) continue;
      const delta = unit.current.from - unit.baseline.from;
      const kind =
        props.active?.unit.id === unit.id
          ? "cm-diff-differs cm-diff-differs-active"
          : "cm-diff-differs";
      for (const run of pool.marked) {
        const from = run.from + delta;
        const to = run.to + delta;
        if (to <= from || from < unit.current.from || to > unit.current.to || to > text.length)
          continue;
        out.set(`${from} ${to}`, { from, to, class: kind });
      }
    }
    return [...out.values()];
  };
  const prepared = createPrepared({
    books: () => {
      const book = shown();
      return book === undefined ? [] : [book];
    },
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
              // Merging a pool: where copies read your words differently, a neutral dotted underline.
              "[&_.cm-diff-differs]:underline [&_.cm-diff-differs]:decoration-on-surface-tertiary [&_.cm-diff-differs]:decoration-dotted [&_.cm-diff-differs]:underline-offset-4 [&_.cm-diff-differs-active]:rounded-sm [&_.cm-diff-differs-active]:decoration-brand [&_.cm-diff-differs-active]:bg-[color-mix(in_oklch,var(--brand-50)_20%,transparent)] data-final:[&_.cm-diff-differs]:no-underline data-final:[&_.cm-diff-differs-active]:bg-transparent",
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
              units={
                pooled()
                  ? held().units
                  : withPassedOver(
                      held().units.filter(
                        (unit) =>
                          props.book === undefined ||
                          props.hidden?.(props.book.bookId, unit) !== true,
                      ),
                    )
              }
              marks={differs}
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
              notes={(text) => (props.book === undefined ? [] : missingChapters(props.book, text))}
              settled={(unit) => {
                if (props.book === undefined) return false;
                if (panel.decisions.decisionFor(props.book.bookId, unit.id) !== undefined)
                  return true;
                if (pooled()) return false;
                // Final: a verse not yet decided reads as its default. Only one that
                // defaults to the other side's words keeps marks, which the CSS
                // above turns into plain text.
                return (
                  props.final && panel.units.effectiveFor(props.book.bookId, unit.id) !== "baseline"
                );
              }}
              incoming={(unit) => {
                // Merging a pool, every mark is yours: nothing arrives in the text.
                if (props.book === undefined || pooled()) return false;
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
function missingChapters(
  book: ReviewBook,
  text: string,
): readonly { readonly at: number; readonly text: string }[] {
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
  const pool = createPool(panel);
  const items = createItems(
    panel,
    (key) => undone.has(key),
    (key) => pool().get(key),
  );
  // Drawn inline, a deleted word must turn into its ghost as it goes: this
  // screen asks for a one-book diff on every edit, not the typing pause.
  panel.compare.patchWhileTyping(true);
  onCleanup(() => panel.compare.patchWhileTyping(false));

  const outcomeOf = (item: Item): Outcome => {
    // Only an explicit choice counts: the engine's presets still wait for one here.
    const decided = panel.decisions.decisionFor(item.book.bookId, item.unit.id);
    if (decided === undefined) return undefined;
    return decided === item.accept ? "accepted" : "rejected";
  };
  const pending = (): readonly Item[] => items().filter((item) => outcomeOf(item) === undefined);
  const done = (): readonly Item[] => items().filter((item) => outcomeOf(item) !== undefined);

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
  /**
   * A pool verse drafted differently: the reading the text holds now, matched
   * by its words, or "original" when the decision kept what was sent out.
   */
  const chosenOf = (item: Item): string | undefined => {
    const outcome = outcomeOf(item);
    if (outcome === undefined || item.pool === undefined) return undefined;
    if (outcome === "rejected") return "original";
    const verse = folded(verseOf(item));
    if (verse === folded(item.pool.yours)) return "original";
    return item.pool.readings.find((reading) => reading.verse === verse)?.key;
  };
  /**
   * Put one draft's reading of the verse in the text, as a decision: the same
   * write and bookkeeping as Accept, from that draft's book instead of the
   * merged one. Undefined keeps what was sent out, which is Reject.
   */
  const choose = (item: Item, reading: PoolReading | undefined): void => {
    const source = reading?.sources[0];
    if (source === undefined) {
      decide(item, "rejected");
      return;
    }
    const { bookId } = item.book;
    const from = source.texts.get(bookId);
    const live = untrack(() => panel.shell.project()?.book(bookId)?.source().text);
    if (from === undefined || live === undefined || !panel.writes.editable()) return;
    if (outcomeOf(item) === undefined) beforeDecision.set(item.key, verseOf(item));
    undone.delete(item.key);
    settledAs.delete(item.key);
    panel.decisions.held.delete(keyOf(bookId, item.unit.id));
    setPopup(undefined);
    if (!panel.decisions.originals.has(bookId)) panel.decisions.originals.set(bookId, live);
    panel.decisions.decide(bookId, [item.unit], "baseline");
    panel.writes.restore(bookId, [item.unit], from);
    setActiveKey(item.key);
  };
  /** A pool verse as the editor holds it, when typing has made it read like no row. */
  const editedOf = (item: Item): string | undefined => {
    if (item.pool === undefined) return undefined;
    const verse = verseOf(item);
    const now = folded(verse);
    if (now === folded(item.pool.yours)) return undefined;
    if (item.pool.readings.some((reading) => reading.verse === now)) return undefined;
    return verse;
  };
  const [comparing, setComparing] = createSignal<string | undefined>(undefined, {
    name: "inlineComparing",
  });
  /** Pool sources whose changes are out of the list for now: a filter, kept behind Sources. */
  const [hiddenSources, setHiddenSources] = createSignal<ReadonlySet<string>>(new Set(), {
    name: "inlineHiddenSources",
  });
  const [sourcesOpen, setSourcesOpen] = createSignal(false, { name: "inlineSourcesOpen" });
  const shownByFilter = (item: Item): boolean =>
    item.pool === undefined || item.pool.differ.some((source) => !hiddenSources().has(source.id));

  /** Decided, then edited in the text: "Custom edits for this verse", as Spiritual terms says it. */
  const customOf = (item: Item): boolean => {
    if (outcomeOf(item) === undefined) return false;
    // A pool verse holding one of its drafts' readings is a choice, not a hand edit.
    if (item.pool !== undefined && chosenOf(item) !== undefined) return false;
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
  // A card just decided stays in the list a moment longer, folding shut, so the
  // list closes up under the reader instead of jumping.
  const [folding, setFolding] = createSignal<ReadonlySet<string>>(new Set(), {
    name: "inlineClosing",
  });
  const [completedOpen, setCompletedOpen] = createSignal(false, { name: "inlineCompletedOpen" });
  /**
   * What a decision does to its card, a design tweak (`review.decided`):
   * "stay" (the default) keeps it where it is, marked, so Accept and Reject
   * can be flipped to compare; "fly" folds it away into Completed and moves on.
   */
  const [decidedMode, setDecidedMode] = createSignal<"stay" | "fly">("stay", {
    name: "inlineDecidedMode",
    ownedWrite: true,
  });
  const inPlace = (): boolean => decidedMode() === "stay";
  /** Tuning the active highlight (`review.band`): the verse's lines banded as well as its words tinted. */
  const [band, setBand] = createSignal(true, { name: "inlineBand", ownedWrite: true });
  registerDecidedTweak(setDecidedMode, setBand);
  /** "stay" only: decided cards leave the list while this is on. */
  const [hideDecided, setHideDecided] = createSignal(false, { name: "inlineHideDecided" });
  /** A decided card's ghost flies up into the Completed toggle while the card folds shut. */
  const flyToCompleted = (key: string): void => {
    const card = document.querySelector<HTMLElement>(`[data-inline-card="${CSS.escape(key)}"]`);
    const target = document.querySelector<HTMLElement>("[data-inline-completed-toggle]");
    if (card === null || target === null) return;
    const from = card.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    const ghost = card.cloneNode(true);
    if (!(ghost instanceof HTMLElement)) return;
    ghost.removeAttribute("data-inline-card");
    Object.assign(ghost.style, {
      position: "fixed",
      left: `${from.left}px`,
      top: `${from.top}px`,
      width: `${from.width}px`,
      margin: "0",
      zIndex: "50",
      pointerEvents: "none",
      transformOrigin: "top left",
    });
    document.body.append(ghost);
    const dx = to.left + to.width / 2 - from.left - (from.width * 0.15) / 2;
    const dy = to.top + to.height / 2 - from.top - (from.height * 0.15) / 2;
    const flight = ghost.animate(
      [
        { transform: "translate(0, 0) scale(1)", opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.15)`, opacity: 0 },
      ],
      { duration: 380, easing: "cubic-bezier(0.4, 0, 0.2, 1)" },
    );
    flight.onfinish = () => {
      ghost.remove();
      target
        .querySelector("[data-inline-completed-count]")
        ?.animate([{ transform: "scale(1.4)" }, { transform: "scale(1)" }], { duration: 200 });
    };
  };
  const listed = (): readonly Item[] =>
    items().filter(
      (item) =>
        shownByFilter(item) &&
        (outcomeOf(item) === undefined || folding().has(item.key) || (inPlace() && !hideDecided())),
    );
  const close = (key: string): void => {
    setFolding((was) => new Set(was).add(key));
    setTimeout(() => {
      setFolding((was) => {
        const next = new Set(was);
        next.delete(key);
        return next;
      });
    }, 220);
  };

  const [activeKey, setActiveKey] = createSignal<string | undefined>(undefined, {
    name: "inlineActive",
  });
  const [reveal, setReveal] = createSignal(0, { name: "inlineReveal" });
  /** Make a card active and bring its verse into view in the text. */
  // Scroll the list itself: `scrollIntoView` here would be cancelled by the
  // text's own scroll to the change, which runs in the same frame.
  const showCard = (key: string, wait = 0): void => {
    // After the picked card has rendered as active (it grows its buttons).
    setTimeout(() => {
      const card = document.querySelector<HTMLElement>(`[data-inline-card="${CSS.escape(key)}"]`);
      const list = card?.closest("aside");
      if (card === null || card === undefined || list === null || list === undefined) return;
      const box = list.getBoundingClientRect();
      const at = card.getBoundingClientRect();
      if (at.top >= box.top && at.bottom <= box.bottom) return;
      const delta = at.top < box.top ? at.top - box.top - 16 : at.bottom - box.bottom + 16;
      list.scrollBy({ top: delta, behavior: "smooth" });
    }, wait);
  };
  /** `wait`: let a decided card fold shut first, so the next one is measured where it lands. */
  const pick = (key: string | undefined, wait = 0): void => {
    const picked = items().find((item) => item.key === key);
    if (picked !== undefined) setShownBook(picked.book.bookId);
    setActiveKey(key);
    setReveal((count) => count + 1);
    if (key !== undefined) showCard(key, wait);
  };
  /** The book on show: it changes only when the person picks a card in another book or Next book. */
  const [shownBook, setShownBook] = createSignal<BookId | undefined>(undefined, {
    name: "inlineBook",
  });
  const bookId = (): BookId | undefined =>
    shownBook() ?? pending()[0]?.book.bookId ?? panel.units.readerBooks()[0]?.bookId;
  const pendingHere = (): readonly Item[] =>
    pending().filter((item) => item.book.bookId === bookId());
  const active = (): Item | undefined => {
    const key = activeKey();
    return items().find((item) => item.key === key) ?? pendingHere()[0];
  };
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

  // The text stays in the mode the person chose: deciding never switches it. A
  // markup-only card's badge shows USFM on request, and leaving Review puts the
  // mode back as it was.
  const modeBefore = untrack(() => panel.shell.mode());
  const usfm = (): boolean => panel.shell.mode() === "usfm";
  const toggleUsfm = (): void => panel.shell.setMode(usfm() ? "default" : "usfm");
  onCleanup(() => panel.shell.setMode(modeBefore));

  /** `stay`: decided from the text itself, so the text keeps its place; only the card list moves. */
  const decide = (item: Item, outcome: "accepted" | "rejected" | undefined, stay = false): void => {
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
    // The next undecided card in this book becomes the active one, as a
    // suggestion list moves on; another book waits for "Next book".
    const after = pending().filter((each) => each.book.bookId === item.book.bookId);
    const at = after.findIndex((each) => each.key === item.key);
    setPopup(undefined);
    if (inPlace()) {
      // The card stays, marked, and stays the active one: flipping between
      // Accept and Reject shows each in the text. Moving on is the person's.
      panel.writes.decideAny(item.book.bookId, [item.unit], side);
      setActiveKey(item.key);
      return;
    }
    if (outcome !== undefined) {
      flyToCompleted(item.key);
      close(item.key);
    }
    panel.writes.decideAny(item.book.bookId, [item.unit], side);
    const next = outcome !== undefined ? (after[at + 1]?.key ?? after[at - 1]?.key) : item.key;
    const wait = outcome === undefined ? 0 : 240;
    if (!stay) {
      pick(next, wait);
      return;
    }
    setActiveKey(next);
    if (next !== undefined) showCard(next, wait);
  };

  const [popup, setPopup] = createSignal<
    (Point & { readonly key: string; readonly settled?: boolean }) | undefined
  >(undefined, { name: "inlinePopup" });
  const popupItem = (): Item | undefined => {
    const held = popup();
    return held === undefined ? undefined : items().find((item) => item.key === held.key);
  };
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
    // A decided change stays as the text it settled on: clicking it in the text
    // does nothing; only its card in Completed shows the change again.
    const found = (inPlace() ? items() : pending()).find(
      (item) => item.book.bookId === bookId && item.unit.id === unit.id,
    );
    if (found === undefined) return;
    setActiveKey(found.key);
    showCard(found.key);
    // A verse drafted differently has no one Accept: its card holds the versions.
    setPopup(
      onChange &&
        found.pool === undefined &&
        outcomeOf(found) === undefined &&
        panel.writes.editable()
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
            poolOf={(key) => pool().get(key)}
            poolHidden={(held) => !held.differ.some((source) => !hiddenSources().has(source.id))}
            hidden={(bookId, unit) => {
              const found = items().find(
                (item) => item.book.bookId === bookId && item.unit.id === unit.id,
              );
              return found !== undefined && !shownByFilter(found);
            }}
            onScroll={() => setPopup(undefined)}
            onLeaveSettled={() => {
              if (popup()?.settled === true) closeSoon();
            }}
            onHoverSettled={(bookId, unit, at) => {
              const found = done().find(
                (item) => item.book.bookId === bookId && item.unit.id === unit.id,
              );
              if (found === undefined) return;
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
                          onClick={() => decide(item(), undefined, true)}
                        >
                          Undo
                        </PopupChoice>
                      </>
                    }
                  >
                    <PopupChoice
                      icon={<Check size={20} aria-hidden="true" />}
                      onClick={() => decide(item(), "accepted", true)}
                    >
                      Accept
                    </PopupChoice>
                    <PopupChoice
                      icon={<X size={20} aria-hidden="true" />}
                      onClick={() => decide(item(), "rejected", true)}
                    >
                      Reject
                    </PopupChoice>
                  </Show>
                </div>
              )}
            </Show>
          </TextPanel>

          {/* The scroller clips what overflows it, the cards' shadows too: 8px of room each side
              (and 4px on top), taken back with a negative margin so the cards stay put.
              The title, Save and Cancel stay at the top as the cards scroll. */}
          <aside class="-mx-2 flex min-h-0 w-[calc(min(380px,40vw)+1rem)] shrink-0 flex-col gap-3 overflow-y-auto px-2 pt-1 pb-4">
            {/* Sticky, so Save and Cancel are always in reach; the canvas behind it hides the cards passing under. */}
            <div class="sticky -top-1 z-10 -mx-2 -mt-1 flex flex-col gap-3 bg-surface-canvas px-3 pt-3 pb-2 [&_.ms-auto]:ms-0">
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
                <Show when={designStandIn().pool}>
                  <button
                    type="button"
                    aria-pressed={sourcesOpen() ? "true" : "false"}
                    aria-expanded={sourcesOpen() ? "true" : "false"}
                    class="flex h-12 cursor-pointer items-center gap-2 rounded-lg px-3 text-[14px] font-medium whitespace-nowrap text-on-surface-secondary hover:bg-surface-primary aria-pressed:bg-surface-primary aria-pressed:text-on-surface-primary"
                    data-inline-sources-toggle
                    onClick={() => setSourcesOpen((was) => !was)}
                  >
                    <Users size={20} aria-hidden="true" />
                    Sources
                    <Show when={hiddenSources().size > 0}>
                      <span class="text-on-surface-secondary tabular-nums">
                        {(designStandIn().pool?.sources.length ?? 0) - hiddenSources().size} /{" "}
                        {designStandIn().pool?.sources.length ?? 0}
                      </span>
                    </Show>
                  </button>
                </Show>
                <Show
                  when={inPlace()}
                  fallback={
                    <CompletedToggle
                      count={done().length}
                      total={items().length}
                      open={completedOpen()}
                      onToggle={() => setCompletedOpen((was) => !was)}
                    />
                  }
                >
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
                </Show>
              </div>
              <Show when={sourcesOpen() ? designStandIn().pool : undefined}>
                {(held) => (
                  <div
                    class="flex flex-col gap-1 rounded-xl bg-surface-primary p-3"
                    data-inline-sources
                  >
                    <p class="px-1 text-smallest text-on-surface-secondary">
                      Each copy is compared with{" "}
                      <span class="font-semibold text-on-surface-primary">{held().baseLabel}</span>.
                    </p>
                    <For each={held().sources}>
                      {(source) => {
                        const count = (): number =>
                          items().filter((item) =>
                            item.pool?.differ.some((each) => each.id === source.id),
                          ).length;
                        return (
                          <label class="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-2 hover:bg-surface-secondary">
                            <input
                              type="checkbox"
                              class="size-4 accent-[var(--brand-50)]"
                              checked={!hiddenSources().has(source.id)}
                              data-inline-source={source.id}
                              onChange={(event) => {
                                const shown = event.currentTarget.checked;
                                setHiddenSources((was) => {
                                  const next = new Set(was);
                                  if (shown) next.delete(source.id);
                                  else next.add(source.id);
                                  return next;
                                });
                              }}
                            />
                            <SourceChips sources={[source]} size="sm" />
                            <span class="flex min-w-0 flex-1 flex-col">
                              <span class="truncate text-small font-semibold text-on-surface-primary">
                                {source.name} · {source.role}
                              </span>
                              <span class="truncate text-smallest text-on-surface-secondary">
                                {source.origin}
                              </span>
                            </span>
                            <span class="text-smallest text-on-surface-secondary tabular-nums">
                              {count()}
                            </span>
                          </label>
                        );
                      }}
                    </For>
                  </div>
                )}
              </Show>
            </div>
            <Completed
              open={!inPlace() && completedOpen()}
              done={done()}
              outcomeOf={outcomeOf}
              activeKey={activeKey()}
              editable={panel.writes.editable()}
              onActivate={(item) => pick(item.key)}
              onUndo={(item) => decide(item, undefined)}
              customOf={customOf}
              onRepick={repick}
              usfm={usfm()}
              onToggleUsfm={toggleUsfm}
            />
            {/* Keyed by card, so a decision does not remake every card (and lose the list's place). */}
            <For each={listed()} keyed={(item: Item) => item.key}>
              {(item) => (
                <div
                  class={cx(
                    "grid transition-[grid-template-rows,opacity,margin] duration-200 ease-out",
                    folding().has(item().key)
                      ? "-mb-3 grid-rows-[0fr] opacity-0"
                      : "grid-rows-[1fr]",
                  )}
                >
                  <div class={cx("min-h-0", folding().has(item().key) && "overflow-hidden")}>
                    <PendingCard
                      item={item()}
                      what={whatOf(item())}
                      usfm={usfm()}
                      onToggleUsfm={toggleUsfm}
                      active={!folding().has(item().key) && active()?.key === item().key}
                      editable={panel.writes.editable()}
                      onActivate={() => pick(item().key)}
                      onDecide={(outcome) => decide(item(), outcome)}
                      inPlace={inPlace()}
                      outcome={inPlace() ? outcomeOf(item()) : undefined}
                      onUndo={() => decide(item(), undefined)}
                      custom={inPlace() && customOf(item())}
                      onRepick={(outcome) => repick(item(), outcome)}
                      chosen={chosenOf(item())}
                      onChoose={(reading) => choose(item(), reading)}
                      onCompare={() => setComparing(item().key)}
                      edited={editedOf(item())}
                    />
                  </div>
                </div>
              )}
            </For>
            <Show
              when={pendingHere().length === 0 && pending().length > 0 ? nextBook() : undefined}
            >
              {(next) => (
                <div
                  class="flex flex-col items-center gap-3 px-4 py-6 text-center"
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
            <Show when={pending().length === 0}>
              <p class="px-4 py-6 text-center text-small text-on-surface-secondary">
                Every change is decided. Save to keep them as a version.
              </p>
            </Show>
          </aside>
          <CompareVerses
            item={items().find((item) => item.key === comparing())}
            chosen={(() => {
              const item = items().find((each) => each.key === comparing());
              return item === undefined ? undefined : chosenOf(item);
            })()}
            onChoose={(reading) => {
              const item = items().find((each) => each.key === comparing());
              if (item !== undefined) choose(item, reading);
            }}
            onClose={() => setComparing(undefined)}
          />
        </div>
      </Show>
    </Show>
  );
}

/**
 * DESIGN SCAFFOLDING: the `review.decided` and `review.band` tweaks, beside Review's own state
 * and layout tweaks (`designStates.ts`). The design surface installs
 * `register` a moment after boot, so this waits for it.
 */
function registerDecidedTweak(
  set: (mode: "stay" | "fly") => void,
  setBand: (band: boolean) => void,
): void {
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
      tweaks: [
        { key: "decided", label: "Decided cards", kind: "choice", options: ["stay", "fly"] },
        { key: "band", label: "Active verse band", kind: "choice", options: ["on", "off"] },
      ],
      onChange: (values) => {
        set(values["review.decided"] === "fly" ? "fly" : "stay");
        setBand(values["review.band"] !== "off");
      },
    });
  };
  // Out of the mount: registering notifies every screen's tweaks, and none may write mid-render.
  timer = setTimeout(attempt, 0);
  onCleanup(() => {
    if (timer !== undefined) clearTimeout(timer);
    release?.();
  });
}
