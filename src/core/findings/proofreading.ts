/**
 * Proofreading groups: every check Sefer runs, sorted into the eight groups a
 * translator reads them by, and how broad each one is.
 *
 * Breadth is what decides which squiggle shows when several land on the same
 * text (Thomas, 2026-12-08): the broadest issue first, and the narrower ones
 * only once it is dealt with.
 *
 * - `chapter`: a verse is missing, repeated or out of order, or the markup is
 *   broken. Nothing else in that chapter is worth reading until it is mended,
 *   because every other check measures verses that are not where they should be.
 * - `verse`: the whole verse is in question (too long or short against the
 *   source, copied from it). Nothing narrower in that verse shows until then.
 * - `span`: one word, mark or character. Only one per place.
 */

export const PROOF_GROUPS = [
  "verses",
  "usfm",
  "completeness",
  "characters",
  "punctuation",
  "words",
  "numbers",
  "titles",
] as const;

export type ProofGroup = (typeof PROOF_GROUPS)[number];

export type ProofBreadth = "chapter" | "verse" | "span";

export interface ProofCheck {
  readonly group: ProofGroup;
  readonly breadth: ProofBreadth;
  /** The check's short why-and-what, as a message id the app owns (`proof_<check>`). */
  readonly check: string;
  /** Where a mark on a verse number is drawn instead: its verse, or the verse before. */
  readonly widen?: "verse" | "before";
}

/** Onion's ordering codes: the verse and chapter numbering. Every other Onion code is markup. */
const ORDERING = new Set([
  "designator-malformed",
  "chapter-duplicate",
  "chapter-out-of-order",
  "chapter-gap",
  "verse-duplicate",
  "verse-out-of-order",
  "verse-gap",
  "missing-verse-one",
  "verse-before-first-chapter",
  "missing-chapter",
  "chapter-ends-early",
  "verse-beyond-scheme",
]);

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

/** The Sous convention channels, by the group a translator would look for them in. */
const CHANNEL: Readonly<Record<string, { group: ProofGroup; check: string }>> = {
  Rarity: { group: "characters", check: "rare_character" },
  ExactNeighbor: { group: "punctuation", check: "mark_neighbour" },
  PooledNeighbor: { group: "punctuation", check: "mark_neighbour" },
  RunShape: { group: "punctuation", check: "mark_group" },
  Placement: { group: "punctuation", check: "mark_place" },
  PlacementAfter: { group: "punctuation", check: "mark_place" },
  PlacementBefore: { group: "punctuation", check: "mark_place" },
  BookRate: { group: "punctuation", check: "mark_place" },
  Casing: { group: "words", check: "casing" },
  SentenceStart: { group: "words", check: "sentence_start" },
  WordLength: { group: "words", check: "long_word" },
  Doubled: { group: "words", check: "doubled" },
  DoubledBare: { group: "words", check: "doubled" },
  DoubledSeparated: { group: "words", check: "doubled" },
  LetterRun: { group: "words", check: "letter_run" },
};

const HYGIENE_CHECK: Readonly<Record<string, string>> = {
  conflict: "conflict",
  backslash: "backslash",
  replacement: "lost_character",
};

/**
 * Which group a finding belongs to and how broad it is; `undefined` for a code
 * no group claims (it is not shown while proofreading).
 *
 * `code` is the Finding's (`onion` names, `sous.<lane>…`, the host's
 * `chapterLabel.*` and `bookName.*`); `messageId` is kitchen's message id when
 * there is one, which tells a digit's placement from a mark's.
 */
export const proofCheckOf = (
  producer: string,
  code: string,
  messageId?: string,
): ProofCheck | undefined => {
  if (producer === "onion") {
    if (ORDERING.has(code))
      return {
        group: "verses",
        breadth: "chapter",
        check: ONION_CHECK[code] ?? "verse_number",
        // A gap is reported on the number after it; the missing text is usually in the verse before.
        widen: code === "verse-gap" ? "before" : "verse",
      };
    return { group: "usfm", breadth: "chapter", check: "usfm" };
  }
  if (code.startsWith("chapterLabel.") || code.startsWith("bookName."))
    return { group: "titles", breadth: "span", check: "title" };
  if (code === "sous.presence.Missing")
    return { group: "verses", breadth: "chapter", check: "verse_missing_source" };
  if (code === "sous.presence.Extra")
    return { group: "verses", breadth: "chapter", check: "verse_extra_source" };
  if (code === "sous.presence.Empty")
    return { group: "verses", breadth: "chapter", check: "verse_empty" };
  if (code === "sous.length-proportionality")
    return { group: "completeness", breadth: "verse", check: "verse_length" };
  if (code === "sous.source-copy")
    return { group: "completeness", breadth: "verse", check: "source_copy" };
  if (code.startsWith("sous.hygiene.")) {
    const kind = messageId?.startsWith("hygiene.") === true ? messageId.slice(8) : "";
    return {
      group: "characters",
      breadth: "span",
      check: HYGIENE_CHECK[kind] ?? "hidden_character",
    };
  }
  if (code.startsWith("sous.convention.")) {
    const channel = CHANNEL[code.slice("sous.convention.".length)];
    if (channel === undefined) return undefined;
    // A digit where the project does not write one is a number question, not a mark's.
    if (messageId?.includes("digit") === true || messageId === "convention.placement.inside")
      return { group: "numbers", breadth: "span", check: "digit" };
    return { ...channel, breadth: "span" };
  }
  return undefined;
};
