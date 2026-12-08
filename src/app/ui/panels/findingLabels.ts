import type { DiagnosticName } from "@wycliffeassociates/scripture-kitchen/reader";
import type { SousCode } from "@wycliffeassociates/scripture-kitchen/sous-reader";

import { m } from "#app/paraglide/messages";

import type { Message } from "../../i18n";

const ONION = {
  "unclosed-note": m.finding_unclosed_note,
  "unclosed-char": m.finding_unclosed_char,
  "unclosed-at-eof": m.finding_unclosed_at_eof,
  "unterminated-container": m.finding_unterminated_container,
  "unterminated-milestone": m.finding_unterminated_milestone,
  "orphan-closer": m.finding_orphan_closer,
  "orphan-terminator": m.finding_orphan_terminator,
  "orphan-container-end": m.finding_orphan_container_end,
  "content-outside-sidebar-rule": m.finding_content_outside_sidebar_rule,
  "unknown-marker": m.finding_unknown_marker,
  "nested-spelling-misuse": m.finding_nested_spelling_misuse,
  "missing-paragraph": m.finding_missing_paragraph,
  "designator-malformed": m.finding_designator_malformed,
  "chapter-duplicate": m.finding_chapter_duplicate,
  "chapter-out-of-order": m.finding_chapter_out_of_order,
  "chapter-gap": m.finding_chapter_gap,
  "verse-duplicate": m.finding_verse_duplicate,
  "verse-out-of-order": m.finding_verse_out_of_order,
  "verse-gap": m.finding_verse_gap,
  "missing-verse-one": m.finding_missing_verse_one,
  "chapter-ends-early": m.finding_chapter_ends_early,
  "verse-beyond-scheme": m.finding_verse_beyond_scheme,
  "verse-before-first-chapter": m.finding_verse_before_first_chapter,
  "missing-chapter": m.finding_missing_chapter,
  "missing-id": m.finding_missing_id,
  "book-code-unknown": m.finding_book_code_unknown,
  "book-code-not-uppercase": m.finding_book_code_not_uppercase,
  "chapter-without-designator": m.finding_chapter_without_designator,
  "verse-without-designator": m.finding_verse_without_designator,
  "ca-cp-placement": m.finding_ca_cp_placement,
  "va-vp-placement": m.finding_va_vp_placement,
  "caller-shape": m.finding_caller_shape,
  "numbering-mix": m.finding_numbering_mix,
  "marker-not-ws-preceded": m.finding_marker_not_ws_preceded,
  "delimiter-shape": m.finding_delimiter_shape,
  "empty-paragraph": m.finding_empty_paragraph,
  "attr-trailing-form-deprecated": m.finding_attr_trailing_form_deprecated,
  "attr-both-lists": m.finding_attr_both_lists,
  "attr-terminator-mismatch": m.finding_attr_terminator_mismatch,
  "attr-pipe-hint": m.finding_attr_pipe_hint,
  "attr-unknown-name": m.finding_attr_unknown_name,
  "attr-malformed": m.finding_attr_malformed,
  "attr-required-if": m.finding_attr_required_if,
  "deprecated-marker": m.finding_deprecated_marker,
  "deprecated-attribute": m.finding_deprecated_attribute,
  "marker-out-of-band": m.finding_marker_out_of_band,
  "duplicate-id": m.finding_duplicate_id,
  "paragraph-before-first-chapter": m.finding_paragraph_before_first_chapter,
  "delimiter-surplus": m.finding_delimiter_surplus,
  "duplicate-usfm": m.finding_duplicate_usfm,
  "remove-marker": m.finding_remove_marker,
  "bridge-empty-verses": m.finding_bridge_empty_verses,
  "dedupe-verse-number": m.finding_dedupe_verse_number,
  "block-marker-own-line": m.finding_block_marker_own_line,
  "char-marker-line-join": m.finding_char_marker_line_join,
  "collapse-blank-lines": m.finding_collapse_blank_lines,
  "normalize-newlines": m.finding_normalize_newlines,
  "trim-text-edges": m.finding_trim_text_edges,
  "delimiter-single": m.finding_delimiter_single,
  "designator-ws-single": m.finding_designator_ws_single,
  "marker-ws-at-line-start": m.finding_marker_ws_at_line_start,
} satisfies Record<DiagnosticName, Message>;

const SOUS = {
  "hygiene.C0Control": m.finding_hygiene_c0control,
  "hygiene.Delete": m.finding_hygiene_delete,
  "hygiene.C1Control": m.finding_hygiene_c0control,
  "hygiene.ReplacementChar": m.finding_hygiene_replacementchar,
  "hygiene.StrayCarriageReturn": m.finding_hygiene_straycarriagereturn,
  "hygiene.StrandedBackslash": m.finding_hygiene_strandedbackslash,
  "hygiene.ConflictMarker": m.finding_hygiene_conflictmarker,
  "hygiene.FreeCombiningMark": m.finding_hygiene_freecombiningmark,
  "hygiene.MisplacedFormat": m.finding_hygiene_misplacedformat,
  "hygiene.NoBreakSpace": m.finding_hygiene_nobreakspace,
  "hygiene.DoubleSpace": m.finding_hygiene_doublespace,
  "hygiene.DoubleSpaceAfterSentence": m.finding_hygiene_doublespaceaftersentence,
  "hygiene.DigitInWord": m.finding_hygiene_digitinword,
  "hygiene.DigitBeforeCapital": m.finding_hygiene_digitbeforecapital,
  "hygiene.SpaceInNumber": m.finding_hygiene_spaceinnumber,
  "hygiene.HeldShift": m.finding_hygiene_heldshift,
  "hygiene.UnclosedBracket": m.finding_hygiene_unclosedbracket,
  "hygiene.UnopenedBracket": m.finding_hygiene_unopenedbracket,
  "hygiene.Noncharacter": m.finding_hygiene_noncharacter,
  "presence.Missing": m.finding_presence_missing,
  "presence.Extra": m.finding_presence_extra,
  "presence.Empty": m.finding_presence_empty,
  "convention.ExactNeighbor": m.finding_convention_exactneighbor,
  "convention.PooledNeighbor": m.finding_convention_pooledneighbor,
  "convention.RunShape": m.finding_convention_runshape,
  "convention.Placement": m.finding_convention_placement,
  "convention.Rarity": m.finding_convention_rarity,
  "convention.Casing": m.finding_convention_casing,
  "convention.WordLength": m.finding_convention_wordlength,
  "convention.Doubled": m.finding_convention_doubled,
  "convention.LetterRun": m.finding_convention_letterrun,
  "convention.SentenceStart": m.finding_convention_sentencestart,
  "convention.BookRate": m.finding_convention_bookrate,
  sourceCopy: m.finding_sourcecopy,
  lengthProportionality: m.finding_lengthproportionality,
} satisfies Record<SousCode, Message>;

/** Sefer's own project checks (`producer: "project"`, core/analysis/projectAnalysis.ts). */
const PROJECT: Readonly<Record<string, Message>> = {
  "chapterLabel.word": m.chapter_labels_title,
  "chapterLabel.number": m.chapter_labels_title,
  "chapterLabels.differ": m.chapter_labels_title,
  "bookName.manifest": m.book_names_title,
  "bookName.missing": m.book_names_title,
  "bookNames.differ": m.book_names_title,
};

const lookup = (table: Readonly<Record<string, Message>>, key: string): Message | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined;

const SOUS_SPELLING: Readonly<Record<string, string>> = {
  "source-copy": "sourceCopy",
  "length-proportionality": "lengthProportionality",
};

export const codeLabel = (code: string): string => {
  const sous = code.startsWith("sous.") ? code.slice("sous.".length) : undefined;
  const label =
    sous === undefined
      ? (lookup(ONION, code) ?? lookup(PROJECT, code))
      : lookup(SOUS, SOUS_SPELLING[sous] ?? sous);
  return label === undefined ? code : label();
};

/** What each check looks for, said plainly (about a 5th-grade reading level), with an example where one helps. */
const ONION_HELP = {
  "unclosed-note": m.finding_unclosed_note_help,
  "unclosed-char": m.finding_unclosed_char_help,
  "unclosed-at-eof": m.finding_unclosed_at_eof_help,
  "unterminated-container": m.finding_unterminated_container_help,
  "unterminated-milestone": m.finding_unterminated_milestone_help,
  "orphan-closer": m.finding_orphan_closer_help,
  "orphan-terminator": m.finding_orphan_terminator_help,
  "orphan-container-end": m.finding_orphan_container_end_help,
  "content-outside-sidebar-rule": m.finding_content_outside_sidebar_rule_help,
  "unknown-marker": m.finding_unknown_marker_help,
  "nested-spelling-misuse": m.finding_nested_spelling_misuse_help,
  "missing-paragraph": m.finding_missing_paragraph_help,
  "designator-malformed": m.finding_designator_malformed_help,
  "chapter-duplicate": m.finding_chapter_duplicate_help,
  "chapter-out-of-order": m.finding_chapter_out_of_order_help,
  "chapter-gap": m.finding_chapter_gap_help,
  "verse-duplicate": m.finding_verse_duplicate_help,
  "verse-out-of-order": m.finding_verse_out_of_order_help,
  "verse-gap": m.finding_verse_gap_help,
  "missing-verse-one": m.finding_missing_verse_one_help,
  "chapter-ends-early": m.finding_chapter_ends_early_help,
  "verse-beyond-scheme": m.finding_verse_beyond_scheme_help,
  "verse-before-first-chapter": m.finding_verse_before_first_chapter_help,
  "missing-chapter": m.finding_missing_chapter_help,
  "missing-id": m.finding_missing_id_help,
  "book-code-unknown": m.finding_book_code_unknown_help,
  "book-code-not-uppercase": m.finding_book_code_not_uppercase_help,
  "chapter-without-designator": m.finding_chapter_without_designator_help,
  "verse-without-designator": m.finding_verse_without_designator_help,
  "ca-cp-placement": m.finding_ca_cp_placement_help,
  "va-vp-placement": m.finding_va_vp_placement_help,
  "caller-shape": m.finding_caller_shape_help,
  "numbering-mix": m.finding_numbering_mix_help,
  "marker-not-ws-preceded": m.finding_marker_not_ws_preceded_help,
  "delimiter-shape": m.finding_delimiter_shape_help,
  "empty-paragraph": m.finding_empty_paragraph_help,
  "attr-trailing-form-deprecated": m.finding_attr_trailing_form_deprecated_help,
  "attr-both-lists": m.finding_attr_both_lists_help,
  "attr-terminator-mismatch": m.finding_attr_terminator_mismatch_help,
  "attr-pipe-hint": m.finding_attr_pipe_hint_help,
  "attr-unknown-name": m.finding_attr_unknown_name_help,
  "attr-malformed": m.finding_attr_malformed_help,
  "attr-required-if": m.finding_attr_required_if_help,
  "deprecated-marker": m.finding_deprecated_marker_help,
  "deprecated-attribute": m.finding_deprecated_attribute_help,
  "marker-out-of-band": m.finding_marker_out_of_band_help,
  "duplicate-id": m.finding_duplicate_id_help,
  "paragraph-before-first-chapter": m.finding_paragraph_before_first_chapter_help,
  "delimiter-surplus": m.finding_delimiter_surplus_help,
  "duplicate-usfm": m.finding_duplicate_usfm_help,
  "remove-marker": m.finding_remove_marker_help,
  "bridge-empty-verses": m.finding_bridge_empty_verses_help,
  "dedupe-verse-number": m.finding_dedupe_verse_number_help,
  "block-marker-own-line": m.finding_block_marker_own_line_help,
  "char-marker-line-join": m.finding_char_marker_line_join_help,
  "collapse-blank-lines": m.finding_collapse_blank_lines_help,
  "normalize-newlines": m.finding_normalize_newlines_help,
  "trim-text-edges": m.finding_trim_text_edges_help,
  "delimiter-single": m.finding_delimiter_single_help,
  "designator-ws-single": m.finding_designator_ws_single_help,
  "marker-ws-at-line-start": m.finding_marker_ws_at_line_start_help,
} satisfies Record<DiagnosticName, Message>;

const SOUS_HELP = {
  "hygiene.C0Control": m.finding_hygiene_c0control_help,
  "hygiene.Delete": m.finding_hygiene_delete_help,
  "hygiene.C1Control": m.finding_hygiene_c0control_help,
  "hygiene.ReplacementChar": m.finding_hygiene_replacementchar_help,
  "hygiene.StrayCarriageReturn": m.finding_hygiene_straycarriagereturn_help,
  "hygiene.StrandedBackslash": m.finding_hygiene_strandedbackslash_help,
  "hygiene.ConflictMarker": m.finding_hygiene_conflictmarker_help,
  "hygiene.FreeCombiningMark": m.finding_hygiene_freecombiningmark_help,
  "hygiene.MisplacedFormat": m.finding_hygiene_misplacedformat_help,
  "hygiene.NoBreakSpace": m.finding_hygiene_nobreakspace_help,
  "hygiene.DoubleSpace": m.finding_hygiene_doublespace_help,
  "hygiene.DoubleSpaceAfterSentence": m.finding_hygiene_doublespaceaftersentence_help,
  "hygiene.DigitInWord": m.finding_hygiene_digitinword_help,
  "hygiene.DigitBeforeCapital": m.finding_hygiene_digitbeforecapital_help,
  "hygiene.SpaceInNumber": m.finding_hygiene_spaceinnumber_help,
  "hygiene.HeldShift": m.finding_hygiene_heldshift_help,
  "hygiene.UnclosedBracket": m.finding_hygiene_unclosedbracket_help,
  "hygiene.UnopenedBracket": m.finding_hygiene_unopenedbracket_help,
  "hygiene.Noncharacter": m.finding_hygiene_noncharacter_help,
  "presence.Missing": m.finding_presence_missing_help,
  "presence.Extra": m.finding_presence_extra_help,
  "presence.Empty": m.finding_presence_empty_help,
  "convention.ExactNeighbor": m.finding_convention_exactneighbor_help,
  "convention.PooledNeighbor": m.finding_convention_pooledneighbor_help,
  "convention.RunShape": m.finding_convention_runshape_help,
  "convention.Placement": m.finding_convention_placement_help,
  "convention.Rarity": m.finding_convention_rarity_help,
  "convention.Casing": m.finding_convention_casing_help,
  "convention.WordLength": m.finding_convention_wordlength_help,
  "convention.Doubled": m.finding_convention_doubled_help,
  "convention.LetterRun": m.finding_convention_letterrun_help,
  "convention.SentenceStart": m.finding_convention_sentencestart_help,
  "convention.BookRate": m.finding_convention_bookrate_help,
  sourceCopy: m.finding_sourcecopy_help,
  lengthProportionality: m.finding_lengthproportionality_help,
} satisfies Record<SousCode, Message>;

const PROJECT_HELP: Readonly<Record<string, Message>> = {
  "chapterLabel.word": m.chapter_labels_help,
  "chapterLabel.number": m.chapter_labels_help,
  "chapterLabels.differ": m.chapter_labels_help,
  "bookName.manifest": m.book_names_help,
  "bookName.missing": m.book_names_help,
  "bookNames.differ": m.book_names_help,
};

/** The plain explanation of a check, or undefined when there is none. */
export const codeHelp = (code: string): string | undefined => {
  const sous = code.startsWith("sous.") ? code.slice("sous.".length) : undefined;
  const help =
    sous === undefined
      ? (lookup(ONION_HELP, code) ?? lookup(PROJECT_HELP, code))
      : lookup(SOUS_HELP, SOUS_SPELLING[sous] ?? sous);
  return help?.();
};
