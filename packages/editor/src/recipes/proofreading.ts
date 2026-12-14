import { type Diagnostic as CmDiagnostic, forEachDiagnostic } from "@codemirror/lint";
import { StateEffect, StateField, type EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { structureAt } from "../core/model/docStructure";
import { verseIndexAt } from "../core/verseLines";

/**
 * Proofreading: the host's way of looking at the linter's marks.
 *
 * Without it (the bench, a card, a reader) the linter draws every finding by
 * severity, as it always has. With it, the host says which group each mark
 * belongs to, the editor keeps only the broadest issue at any place, and the
 * popup is the host's own, opened on a click (`proofAt` says what is there):
 * CodeMirror's hover tooltip is not shown, because it closes the moment the
 * pointer leaves it for the popup's own menu. The editor decides nothing about the groups:
 * it only knows that a `chapter` issue hides everything narrower in its
 * chapter, a `verse` issue everything narrower in its verse, and that two
 * `span` issues never share a character.
 */

export type ProofBreadth = "chapter" | "verse" | "span";

export interface ProofClass {
  readonly group: string;
  readonly breadth: ProofBreadth;
  /** Lower is shown first when two issues of the same breadth meet. */
  readonly rank: number;
  /** The squiggle's class: the group's colour. */
  readonly markClass: string;
  /**
   * Widen a mark that sits on a verse's number to text a reader can see:
   * `verse`, the verse's own text; `before`, the verse before it, where the
   * text of a missing verse usually is (a gap is reported on the number after it).
   */
  readonly widen?: "verse" | "before";
}

/** One mark, as the host draws its popup. */
export interface ProofMark {
  /** The host's group for it, as `classify` answered. */
  readonly group: string;
  /** `onion/<name>` or `<producer>/<code>`: who found it. */
  readonly source: string;
  /** The host's own tag for a host finding (the finding's id); absent for the engine's. */
  readonly id?: string;
  readonly message: string;
  readonly renderMessage?: (view: EditorView) => Node;
  readonly from: number;
  readonly to: number;
  /** The mark's buttons: an engine fix, the host's own answers. */
  readonly actions: readonly { readonly name: string; readonly run: () => void }[];
  /**
   * OK here, for a mark the host has nowhere to store an answer for (the engine's
   * own): hidden while this editor lives, its place following the text through edits.
   */
  readonly dismiss: () => void;
}

export interface Proofreading {
  /** The mark's group, or `undefined` to leave it out while proofreading. */
  classify(mark: {
    readonly source: string;
    readonly id?: string;
    readonly from: number;
    readonly to: number;
  }): ProofClass | undefined;
}

export const setProofreading = StateEffect.define<Proofreading | null>();

export const proofField = StateField.define<Proofreading | null>({
  create: () => null,
  update(held, tr) {
    for (const effect of tr.effects) if (effect.is(setProofreading)) return effect.value;
    return held;
  },
});

/** Where a dismissed mark was found (before any widening), and by whom. */
interface Dismissed {
  readonly source: string;
  readonly from: number;
  readonly to: number;
}

const dismissProof = StateEffect.define<Dismissed>();

/** The marks dismissed with OK here, mapped through every edit so they stay on their text. */
const dismissedField = StateField.define<readonly Dismissed[]>({
  create: () => [],
  update(held, tr) {
    let next =
      tr.docChanged && held.length > 0
        ? held.map((each) => ({
            source: each.source,
            from: tr.changes.mapPos(each.from, 1),
            to: Math.max(tr.changes.mapPos(each.from, 1), tr.changes.mapPos(each.to, -1)),
          }))
        : held;
    for (const effect of tr.effects) if (effect.is(dismissProof)) next = [...next, effect.value];
    return next;
  },
});

/** The proofreading state the editor carries: the host's grouping and the marks dismissed. */
export const proofreadingState = [proofField, dismissedField];

/** Whether proofreading changed in a way the linter must redraw for: a new grouping, a dismissal. */
export const proofreadingChanged = (before: EditorState, after: EditorState): boolean =>
  after.field(proofField, false) !== before.field(proofField, false) ||
  after.field(dismissedField, false) !== before.field(dismissedField, false);

/** A host finding's id, carried beside the CodeMirror diagnostic built from it. */
export const hostIdOf = new WeakMap<CmDiagnostic, string>();

/** What proofreading made of a drawn mark, for the host's popup (`proofAt`). */
const proofOf = new WeakMap<
  CmDiagnostic,
  Omit<ProofMark, "actions" | "dismiss"> & { readonly found: Dismissed }
>();

/**
 * The proofreading mark at `at`, the narrowest when marks nest, with its
 * buttons bound to `view`; `undefined` where there is none.
 */
export function proofAt(view: EditorView, at: number): ProofMark | undefined {
  let best: { mark: CmDiagnostic; from: number; to: number } | undefined;
  forEachDiagnostic(view.state, (mark, from, to) => {
    if (!proofOf.has(mark) || at < from || at > to) return;
    if (best === undefined || to - from < best.to - best.from) best = { mark, from, to };
  });
  if (best === undefined) return undefined;
  const { mark, from, to } = best;
  const held = proofOf.get(mark);
  if (held === undefined) return undefined;
  const { found, ...shown } = held;
  return {
    ...shown,
    from,
    to,
    dismiss: () => view.dispatch({ effects: dismissProof.of(found) }),
    actions: (mark.actions ?? []).map((action) => ({
      name: action.name,
      run: () => action.apply(view, from, to),
    })),
  };
}

/** The text of verse `k`: after its number, up to the next verse's marker or the chapter's end. */
const verseText = (
  state: EditorState,
  k: number,
): { readonly from: number; readonly to: number } | undefined => {
  const structure = structureAt(state);
  const verse = structure.verses[k];
  if (verse === undefined) return undefined;
  const chapter = structure.chapters.find(
    (row) => verse.markerFrom >= row.from && verse.markerFrom <= row.to,
  );
  const next = structure.verses[k + 1];
  let to = next !== undefined ? next.markerFrom : (chapter?.to ?? state.doc.length);
  if (chapter !== undefined) to = Math.min(to, chapter.to);
  const text = state.doc.sliceString(verse.contentFrom, to);
  const trimmed = text.trimEnd();
  return trimmed === ""
    ? undefined
    : { from: verse.contentFrom, to: verse.contentFrom + trimmed.length };
};

const BREADTH: Readonly<Record<ProofBreadth, number>> = { chapter: 0, verse: 1, span: 2 };

/**
 * The marks as proofreading shows them, or the marks untouched when the host
 * has not turned proofreading on.
 */
export function proofread(state: EditorState, marks: CmDiagnostic[]): CmDiagnostic[] {
  const config = state.field(proofField, false) ?? null;
  if (config === null) return marks;
  const structure = structureAt(state);
  const chapterOf = (at: number): number =>
    structure.chapters.findIndex((row) => at >= row.from && at <= row.to);
  const verseOf = (at: number): number => verseIndexAt(structure, at);
  const dismissed = state.field(dismissedField, false) ?? [];
  const isDismissed = (mark: CmDiagnostic): boolean =>
    dismissed.some(
      (each) => each.source === (mark.source ?? "") && mark.from <= each.to && mark.to >= each.from,
    );

  const widened = (mark: CmDiagnostic, how: ProofClass["widen"]): CmDiagnostic => {
    if (how === undefined) return mark;
    const k = structure.verses.findIndex(
      (row) => mark.from >= row.markerFrom && mark.from <= Math.max(row.numTo, row.contentFrom),
    );
    if (k < 0) return mark;
    const span = verseText(state, how === "before" ? k - 1 : k) ?? verseText(state, k);
    return span === undefined ? mark : { ...mark, from: span.from, to: span.to };
  };

  const classed = marks.flatMap((mark) => {
    if (isDismissed(mark)) return [];
    const found: Dismissed = { source: mark.source ?? "", from: mark.from, to: mark.to };
    const id = hostIdOf.get(mark);
    const kind = config.classify({
      source: mark.source ?? "",
      ...(id === undefined ? {} : { id }),
      from: mark.from,
      to: mark.to,
    });
    return kind === undefined ? [] : [{ mark: widened(mark, kind.widen), kind, id, found }];
  });
  classed.sort(
    (a, b) =>
      BREADTH[a.kind.breadth] - BREADTH[b.kind.breadth] ||
      a.kind.rank - b.kind.rank ||
      a.mark.from - b.mark.from,
  );

  const chapters = new Set<number>();
  const verses = new Set<number>();
  // The spans shown so far, by `from`; they never overlap, so `to` is in order too.
  const spans: { from: number; to: number }[] = [];
  const spanSlot = (from: number): number => {
    let low = 0;
    let high = spans.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (spans[mid].from < from) low = mid + 1;
      else high = mid;
    }
    return low;
  };
  const overlapsSpan = (from: number, to: number): boolean => {
    const slot = spanSlot(from);
    return (
      (slot > 0 && spans[slot - 1].to > from) || (slot < spans.length && spans[slot].from < to)
    );
  };
  const out: CmDiagnostic[] = [];
  for (const { mark, kind, id, found } of classed) {
    const chapter = chapterOf(mark.from);
    const verse = verseOf(mark.from);
    if (kind.breadth !== "chapter" && chapters.has(chapter)) continue;
    if (kind.breadth === "span" && verses.has(verse)) continue;
    if (kind.breadth === "span" && overlapsSpan(mark.from, mark.to)) continue;
    if (kind.breadth === "chapter") chapters.add(chapter);
    if (kind.breadth === "verse") verses.add(verse);
    if (kind.breadth === "span")
      spans.splice(spanSlot(mark.from), 0, { from: mark.from, to: mark.to });
    const shown: CmDiagnostic = { ...mark, markClass: `proof-mark ${kind.markClass}` };
    proofOf.set(shown, {
      group: kind.group,
      source: mark.source ?? "",
      ...(id === undefined ? {} : { id }),
      message: mark.message,
      ...(mark.renderMessage === undefined ? {} : { renderMessage: mark.renderMessage }),
      from: mark.from,
      to: mark.to,
      found,
    });
    if (id !== undefined) hostIdOf.set(shown, id);
    out.push(shown);
  }
  return out;
}
