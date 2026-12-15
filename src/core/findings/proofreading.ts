/**
 * Proofreading groups: which of the eight groups a translator reads a finding
 * by, how broad it is, and which of Sefer's short why-and-what lines the popup
 * says for it.
 *
 * The group and the scope are kitchen's (`classifyFinding` for a Sous finding,
 * `classifyDiagnostic` for Onion's own), so the two cannot drift; `titles` is
 * Sefer's own book-name and chapter-label checks. Scope is a fact about the
 * finding; what hides what is Sefer's policy, built on it as breadth
 * (Thomas, 2026-12-08: the broadest issue first, the narrower ones once it is
 * dealt with):
 *
 * - `chapter`: a chapter missing, repeated or out of order. Nothing else in
 *   that chapter shows until it is mended.
 * - `verse`: the whole verse is in question (missing or extra against the
 *   source, too long or short, copied, misnumbered). Nothing narrower in that
 *   verse shows until then.
 * - `span`: one word, mark or character. Only one per place. A project- or
 *   book-wide finding is drawn at one place, so it is a span here.
 */

import {
  classifyDiagnostic,
  classifyFinding,
  type FindingGroup,
  type FindingMessage,
  type FindingScope,
} from "#core/galley/galley";

export const PROOF_GROUPS: readonly FindingGroup[] = [
  "verses",
  "usfm",
  "completeness",
  "characters",
  "punctuation",
  "words",
  "numbers",
  "titles",
];

export type ProofGroup = FindingGroup;

export type ProofBreadth = "chapter" | "verse" | "span";

export interface ProofCheck {
  readonly group: ProofGroup;
  readonly breadth: ProofBreadth;
  /**
   * The check's short why-and-what, as a message id the app owns
   * (`proof_check_<check>`); absent where the finding's own help says it
   * better (each markup error, each hygiene class).
   */
  readonly check?: string;
  /** The finding's code, for that help. */
  readonly code: string;
  /** Where a mark on a verse number is drawn instead: its verse, or the verse before. */
  readonly widen?: "verse" | "before";
}

const BREADTH: Readonly<Record<FindingScope, ProofBreadth>> = {
  project: "span",
  book: "span",
  chapter: "chapter",
  verse: "verse",
  span: "span",
};

const ONION_CHECK: Readonly<Record<string, string>> = {
  "verse-gap": "verse_missing",
  "missing-verse-one": "verse_missing",
  "chapter-ends-early": "verse_missing",
  "verse-duplicate": "verse_repeated",
  "chapter-duplicate": "chapter_repeated",
  "verse-out-of-order": "verse_order",
  "chapter-out-of-order": "chapter_order",
  "chapter-gap": "chapter_missing",
  "missing-chapter": "chapter_missing",
  "verse-beyond-scheme": "verse_extra",
};

/** Sefer's line for a Sous finding, by its code (`sous.<lane>…`). */
const SOUS_CHECK: Readonly<Record<string, string>> = {
  "sous.presence.Missing": "verse_missing_source",
  "sous.presence.Extra": "verse_extra_source",
  "sous.presence.Empty": "verse_empty",
  "sous.length-proportionality": "verse_length",
  "sous.source-copy": "source_copy",
  "sous.hygiene.ConflictMarker": "conflict",
  "sous.hygiene.StrandedBackslash": "backslash",
  "sous.hygiene.ReplacementChar": "lost_character",
  "sous.convention.Rarity": "rare_character",
  "sous.convention.ExactNeighbor": "mark_neighbour",
  "sous.convention.PooledNeighbor": "mark_neighbour",
  "sous.convention.RunShape": "mark_group",
  "sous.convention.Placement": "mark_place",
  "sous.convention.PlacementAfter": "mark_place",
  "sous.convention.PlacementBefore": "mark_place",
  "sous.convention.BookRate": "mark_place",
  "sous.convention.Casing": "casing",
  "sous.convention.SentenceStart": "sentence_start",
  "sous.convention.WordLength": "long_word",
  "sous.convention.Doubled": "doubled",
  "sous.convention.DoubledBare": "doubled",
  "sous.convention.DoubledSeparated": "doubled",
  "sous.convention.LetterRun": "letter_run",
};

/** Kitchen's answer, or `undefined` for an id it does not know (it throws on one). */
const classified = (
  run: () => { readonly group: FindingGroup; readonly scope: FindingScope },
): { readonly group: FindingGroup; readonly scope: FindingScope } | undefined => {
  try {
    return run();
  } catch {
    return undefined;
  }
};

/**
 * Which group a finding belongs to and how broad it is; `undefined` for one no
 * group claims (it is not shown while proofreading).
 *
 * `code` is the Finding's (`onion` names, `sous.<lane>…`, `project.*`, the
 * host's `chapterLabel.*` and `bookName.*`); `described` is kitchen's message
 * for a Sous finding, which is what kitchen classifies.
 */
export const proofCheckOf = (
  producer: string,
  code: string,
  described?: FindingMessage,
): ProofCheck | undefined => {
  if (code.startsWith("chapterLabel.") || code.startsWith("bookName."))
    return { group: "titles", breadth: "span", check: "title", code };
  if (producer === "onion") {
    const kind = classified(() =>
      // SAFETY: an onion Finding's code is its diagnostic's name; a name kitchen does not
      // know makes classifyDiagnostic throw, and classified turns that into undefined.
      classifyDiagnostic(code as Parameters<typeof classifyDiagnostic>[0]),
    );
    if (kind === undefined) return undefined;
    if (kind.group !== "verses") return { group: kind.group, breadth: BREADTH[kind.scope], code };
    return {
      group: "verses",
      breadth: BREADTH[kind.scope],
      check: ONION_CHECK[code] ?? "verse_number",
      code,
      // A gap is reported on the number after it; the missing text is usually in the verse before.
      widen: code === "verse-gap" ? "before" : "verse",
    };
  }
  if (described === undefined) return undefined;
  const kind = classified(() => classifyFinding(described));
  if (kind === undefined) return undefined;
  // A digit where the project does not write one is a number question, not a mark's.
  const check =
    kind.group === "numbers" && code.startsWith("sous.convention.") ? "digit" : SOUS_CHECK[code];
  return {
    group: kind.group,
    breadth: BREADTH[kind.scope],
    ...(check === undefined ? {} : { check }),
    code,
  };
};
