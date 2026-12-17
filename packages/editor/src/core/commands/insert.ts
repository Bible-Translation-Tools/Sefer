import type { StateCommand, TransactionSpec } from "@codemirror/state";
import { EditorState } from "@codemirror/state";

import { chapterContaining } from "../guards/clip";
import { note } from "../instrument/trace";
import { blockAt, nl, type GetStructure } from "../kernel";
import { opensAParagraph, type DocStructure } from "../model/docStructure";

/**
 * The named gestures the shell may ask a book to perform. Strings rather than
 * `StateCommand`s because this crosses `@wycliffeassociates/sefer-editor`'s front door, and nothing
 * above it imports CodeMirror.
 */
export type EditorAction =
  | "insert.verse"
  | "insert.paragraph"
  | "insert.margin"
  | "insert.lineBreak"
  | "insert.poetry"
  | "insert.poetry1"
  | "insert.poetry2"
  | "insert.footnote"
  | "frontmatter.edit"
  | "table.rowAbove"
  | "table.rowBelow"
  | "table.deleteRow"
  | "table.columnBefore"
  | "table.columnAfter"
  | "table.deleteColumn";

const WORD = /[\p{L}\p{N}'’‐-]/u;

const isWordChar = (state: EditorState, at: number): boolean =>
  at >= 0 && at < state.doc.length && WORD.test(state.doc.sliceString(at, at + 1));

export function wordBoundaryAt(state: EditorState, structure: DocStructure, pos: number): number {
  const line = structure.lines.maybe(state.doc.lineAt(pos).number - 1);
  const wrapper = line?.words.find((w) => pos > w.from && pos < w.to);
  if (wrapper) return wrapper.to;
  if (!isWordChar(state, pos - 1) || !isWordChar(state, pos)) return pos;
  const end = state.doc.lineAt(pos).to;
  let at = pos;
  while (at < end && isWordChar(state, at)) at++;
  return at;
}

function nextVerseNumber(structure: DocStructure, pos: number): string {
  const chapter = chapterContaining(structure.chapters, pos);
  const floor = chapter === null ? 0 : chapter.from;
  let last = 0;
  for (const v of structure.verses) {
    if (v.markerFrom > pos) break;
    if (v.markerFrom < floor || v.num === null) continue;
    const digits = /(\d+)\D*$/.exec(v.num);
    if (digits) last = Math.max(last, Number(digits[1]));
  }
  return String(last + 1);
}

/**
 * `\v N ` at the caret, with `N` SELECTED so the first keystroke replaces it.
 *
 * A leading space is supplied when the caret is hard against a glyph: the
 * number is the address of everything after it, and `word\v 5 ` would leave
 * the address welded to the previous word in the source.
 */
export function insertVerse(structureAt: GetStructure): StateCommand {
  return ({ state, dispatch }) => {
    const structure = structureAt(state);
    const sel = state.selection.main;
    const at = sel.empty ? wordBoundaryAt(state, structure, sel.from) : sel.to;
    const num = nextVerseNumber(structure, at);
    const pad = at > 0 && !/\s/.test(state.doc.sliceString(at - 1, at)) ? " " : "";
    const insert = `${pad}\\v ${num} `;
    const numFrom = at + pad.length + 3;
    note(state, {
      rule: "insertVerse",
      verdict: "rewrote",
      detail: `\\v ${num} at ${at}${at === sel.from ? "" : ` (from ${sel.from}, past a word)`}`,
    });
    dispatch(
      state.update({
        changes: { from: at, insert },
        selection: { anchor: numFrom, head: numFrom + num.length },
        userEvent: "input.usfm.verse",
        scrollIntoView: true,
      }),
    );
    return true;
  };
}

function insertBlock(
  structureAt: GetStructure,
  event: string,
  pick: (current: string | null) => string,
): StateCommand {
  return ({ state, dispatch }) => {
    const structure = structureAt(state);
    const sel = state.selection.main;
    const block = blockAt(structure, sel.from);
    const marker = pick(block === null ? null : block.kind);
    const nlch = nl(state);

    if (block !== null && sel.empty && sel.from === block.contentFrom) {
      const head = block.lines[0];
      const changes = opensAParagraph(head)
        ? { from: head.from, to: head.contentFrom, insert: `\\${marker} ` }
        : { from: head.from, to: head.from, insert: `\\${marker}${nlch}` };
      note(state, {
        rule: "insertBlock",
        verdict: "rewrote",
        detail: `converted ${block.kind} → ${marker} at ${head.from}`,
      });
      dispatch(state.update({ changes, userEvent: "input.usfm.reparent", scrollIntoView: true }));
      return true;
    }

    const insert = `${nlch}\\${marker} `;
    note(state, {
      rule: "insertBlock",
      verdict: "rewrote",
      detail: `split at ${sel.from} and opened \\${marker}`,
    });
    dispatch(
      state.update({
        changes: { from: sel.from, to: sel.to, insert },
        selection: { anchor: sel.from + insert.length },
        userEvent: `input.usfm.${event}`,
        scrollIntoView: true,
      }),
    );
    return true;
  };
}

const POETRY_LEVELS = ["q1", "q2"];

const nextPoetryLevel = (current: string | null): string => {
  const level = current === "q" ? "q1" : current;
  const at = level === null ? -1 : POETRY_LEVELS.indexOf(level);
  return POETRY_LEVELS[(at + 1) % POETRY_LEVELS.length] ?? "q1";
};

export const insertParagraph = (structureAt: GetStructure): StateCommand =>
  insertBlock(structureAt, "paragraph", () => "p");

/** A new margin line (`\\m`): a paragraph's words carried on flush, without its indent. */
export const insertMargin = (structureAt: GetStructure): StateCommand =>
  insertBlock(structureAt, "paragraph", () => "m");

export const insertPoetry = (structureAt: GetStructure, level?: 1 | 2): StateCommand =>
  insertBlock(structureAt, "poetry", (current) =>
    level === undefined ? nextPoetryLevel(current) : `q${level}`,
  );

const NOTE_OPEN = "\\f + \\ft ";
const NOTE_CLOSE = "\\f*";

const wrappable = (body: string): boolean => !body.includes("\n") && !body.includes("\\");

/**
 * A footnote reading `text`: the right-click menu's footnote field. Over a
 * selection, straight after it, which stays as it is; otherwise at `at`, the
 * press, past the word it landed in, as a typed verse goes (a right-click does
 * not move the caret, so the caret is not where the menu was asked for).
 * Empty `text` writes an empty note. Line breaks and backslashes are left out,
 * so what was typed cannot open markup.
 */
/**
 * The selection's end, back over any whitespace it ends in: a note follows the
 * last word selected, never the space after it. Safari selects what a
 * right-click lands on, and at the end of a word that is the space after it.
 */
function endOfWords(state: EditorState): number {
  const { from, to } = state.selection.main;
  let at = to;
  while (at > from && /\s/.test(state.doc.sliceString(at - 1, at))) at--;
  return at;
}

export function footnoteWithText(
  state: EditorState,
  structure: DocStructure,
  text: string,
  at?: number,
): TransactionSpec {
  const where = at === undefined ? endOfWords(state) : wordBoundaryAt(state, structure, at);
  const body = text.replaceAll(/[\\\r\n]+/g, " ").trim();
  return {
    changes: { from: where, insert: `${NOTE_OPEN}${body}${NOTE_CLOSE}` },
    // Not `input.usfm.footnote`, which opens the new note's row for typing
    // and scrolls to it: this note's words are already written.
    userEvent: "input.usfm.footnoteWritten",
    // The page stays where the reader left it: the note is added where they
    // pointed, already on screen (Thomas, 2026-11-13).
  };
}

/**
 * `\f + \ft …\f*` around the selection, or empty at the caret, with the caret
 * left at the end of the `\ft` content.
 *
 * Where the caret ENDS UP is settlement's call, not this command's. In regular
 * mode `note.markup` and `note.body` are elided, so the note collapses to its
 * caller the instant it parses and the caret is pushed out to the nearest
 * legal stop beside it; in USFM mode the caret stays inside the `\ft`. Both
 * are correct, and neither is special-cased here — the projection decides what
 * a note looks like, and the caret rules follow the projection.
 */
export function insertFootnote(): StateCommand {
  return ({ state, dispatch }) => {
    const sel = state.selection.main;
    const selected = state.doc.sliceString(sel.from, sel.to);
    const wraps = wrappable(selected);
    const body = wraps ? selected : "";
    const to = wraps ? sel.to : sel.from;
    const insert = `${NOTE_OPEN}${body}${NOTE_CLOSE}`;
    const caret = sel.from + NOTE_OPEN.length + body.length;
    note(state, {
      rule: "insertFootnote",
      verdict: "rewrote",
      detail: wraps
        ? `note over [${sel.from},${sel.to}) — ${body.length} char(s) of body`
        : `empty note at ${sel.from} — the selection crosses markup, so it is not wrapped`,
    });
    dispatch(
      state.update({
        changes: { from: sel.from, to, insert },
        selection: { anchor: caret },
        userEvent: "input.usfm.footnote",
        scrollIntoView: true,
      }),
    );
    return true;
  };
}
