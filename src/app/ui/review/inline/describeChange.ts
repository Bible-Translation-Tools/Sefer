import { Category, MARKERS } from "@wycliffeassociates/scripture-kitchen/reader";

import { uiLocale } from "#app/locale";
import { m } from "#app/paraglide/messages";
import type { DecisionUnit, MergeSide } from "#core/galley";

import { replacements } from "../../diff";
import { nameBlock } from "../../workspace/blockNames";

/**
 * What an inline review card says a change does: Add, Delete, Replace, or a
 * markup-only change in words ("Removed Poetry 2 (\\q2)"), every word a
 * Paraglide message.
 */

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

export interface Part {
  readonly removed: string;
  readonly added: string;
}

/** The USFM markers a markup-only change took out and put in, for its label. */
interface Markers {
  readonly removed: readonly string[];
  readonly added: readonly string[];
  readonly spacing: boolean;
}

export interface What extends Part {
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
export const markupLabel = (markers: Markers): string => {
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

export const partVerb = (part: Part): "Add" | "Delete" | "Replace" =>
  part.removed === "" ? "Add" : part.added === "" ? "Delete" : "Replace";

/** Taking the other person's words turns the diff around: theirs come in, the editor's go. */
export const whatOf = (item: { readonly editor: What; readonly accept: MergeSide }): What => {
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

export const editorWhat = (unit: DecisionUnit, book: Texts, usfm: boolean): What => {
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
