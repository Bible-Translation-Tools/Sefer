import type { ProofClass, ProofMark, Proofreading } from "@wycliffeassociates/sefer-editor";

import { m } from "#app/paraglide/messages";
import type { Finding } from "#core/findings/finding";
import {
  PROOF_GROUPS,
  proofCheckOf,
  type ProofCheck,
  type ProofGroup,
} from "#core/findings/proofreading";

/** A group's name, as the popup's header says it. */
export const groupName = (group: ProofGroup): string =>
  ({
    verses: m.proof_group_verses,
    usfm: m.proof_group_usfm,
    completeness: m.proof_group_completeness,
    characters: m.proof_group_characters,
    punctuation: m.proof_group_punctuation,
    words: m.proof_group_words,
    numbers: m.proof_group_numbers,
    titles: m.proof_group_titles,
  })[group]();

const CHECK_TEXT: Readonly<Record<string, () => string>> = {
  verse_missing: m.proof_check_verse_missing,
  verse_missing_source: m.proof_check_verse_missing_source,
  verse_extra_source: m.proof_check_verse_extra_source,
  verse_extra: m.proof_check_verse_extra,
  verse_empty: m.proof_check_verse_empty,
  verse_repeated: m.proof_check_verse_repeated,
  chapter_repeated: m.proof_check_chapter_repeated,
  verse_order: m.proof_check_verse_order,
  chapter_order: m.proof_check_chapter_order,
  chapter_missing: m.proof_check_chapter_missing,
  verse_number: m.proof_check_verse_number,
  usfm: m.proof_check_usfm,
  title: m.proof_check_title,
  verse_length: m.proof_check_verse_length,
  source_copy: m.proof_check_source_copy,
  conflict: m.proof_check_conflict,
  backslash: m.proof_check_backslash,
  lost_character: m.proof_check_lost_character,
  hidden_character: m.proof_check_hidden_character,
  rare_character: m.proof_check_rare_character,
  mark_neighbour: m.proof_check_mark_neighbour,
  mark_group: m.proof_check_mark_group,
  mark_place: m.proof_check_mark_place,
  casing: m.proof_check_casing,
  sentence_start: m.proof_check_sentence_start,
  long_word: m.proof_check_long_word,
  doubled: m.proof_check_doubled,
  letter_run: m.proof_check_letter_run,
  digit: m.proof_check_digit,
};

/** The popup's short why-and-what for a check. */
export const checkText = (check: ProofCheck): string =>
  (CHECK_TEXT[check.check] ?? m.proof_check_usfm)();

/** The check behind a drawn mark: a host finding by its id, an engine one by its source. */
export const checkOfMark = (
  mark: { readonly source: string; readonly id?: string },
  findingOf: (id: string) => Finding | undefined,
): ProofCheck | undefined => {
  const finding = mark.id === undefined ? undefined : findingOf(mark.id);
  if (finding !== undefined)
    return proofCheckOf(finding.producer, finding.code, finding.described?.id);
  const slash = mark.source.indexOf("/");
  return slash < 0
    ? undefined
    : proofCheckOf(mark.source.slice(0, slash), mark.source.slice(slash + 1));
};

export interface ProofView {
  /** The menu's Proofreading switch. */
  readonly on: boolean;
  /** USFM mode: the markup's own errors show there, and only there. */
  readonly usfm: boolean;
  /** The groups hidden in this project. */
  readonly hidden: ReadonlySet<string>;
  /** Engine marks Ignored this session (`ignoreKey`): they have no stored "fine here". */
  readonly ignored: ReadonlySet<string>;
}

/** An engine mark's place, for an Ignore that lasts the session. */
export const ignoreKey = (mark: { readonly source: string; readonly from: number }): string =>
  `${mark.source}@${mark.from}`;

/** What the editor needs to sort its marks: the group of each, or nothing to leave it out. */
export const proofreadingFor = (
  view: ProofView,
  findingOf: (id: string) => Finding | undefined,
): Proofreading => ({
  classify: (mark): ProofClass | undefined => {
    const check = checkOfMark(mark, findingOf);
    if (check === undefined || view.ignored.has(ignoreKey(mark))) return undefined;
    // Markup errors are USFM's business: shown in USFM mode whatever the switch says.
    if (check.group === "usfm" ? !view.usfm : !view.on || view.hidden.has(check.group))
      return undefined;
    return {
      group: check.group,
      breadth: check.breadth,
      rank: PROOF_GROUPS.indexOf(check.group),
      markClass: `proof-${check.group}`,
      ...(check.widen === undefined ? {} : { widen: check.widen }),
    };
  },
});

export type { ProofMark };
