import { chapters } from "@wycliffeassociates/scripture-kitchen/canon";

/**
 * How many chapters a whole book has, from the kitchen's versification
 * tables: the ULB's numbering, which Sefer's texts follow, else the English
 * tradition's; `undefined` for a book neither numbers.
 */
const canonChapters = (bookId: string): number | undefined =>
  chapters("ulb", bookId) ?? chapters("eng", bookId);

/** A chapter a text has: where its `\c` is, and whether any verse follows it. */
interface ChapterHeld {
  readonly chapter: number;
  readonly at: number;
  readonly filled: boolean;
}

/** A run of chapters a text lacks or leaves empty, and where a note about it sits. */
interface ChapterGap {
  readonly from: number;
  readonly to: number;
  /** Before the next chapter there is, or `end` when the run reaches the book's end. */
  readonly at: number;
}

/**
 * Every run of chapters missing from a book, measured against the canon's
 * count (or the highest chapter the text has, when that is more or the canon
 * has none): one gap per run, "4–150", not one per chapter.
 */
export const chapterGaps = (
  bookId: string,
  held: readonly ChapterHeld[],
  end: number,
): readonly ChapterGap[] => {
  const starts = new Map<number, number>();
  const filled = new Set<number>();
  for (const row of held) {
    if (!starts.has(row.chapter)) starts.set(row.chapter, row.at);
    if (row.filled) filled.add(row.chapter);
  }
  const last = Math.max(canonChapters(bookId) ?? 0, ...starts.keys());
  const gaps: ChapterGap[] = [];
  let run: number | undefined;
  for (let chapter = 1; chapter <= last + 1; chapter++) {
    if (chapter <= last && !filled.has(chapter)) {
      run ??= chapter;
      continue;
    }
    if (run === undefined) continue;
    gaps.push({
      from: run,
      to: chapter - 1,
      at: chapter <= last ? (starts.get(chapter) ?? end) : end,
    });
    run = undefined;
  }
  return gaps;
};
