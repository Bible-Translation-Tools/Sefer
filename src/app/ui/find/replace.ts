import * as TextResult from "@wycliffeassociates/sefer-text/result";

import { m } from "#app/paraglide/messages";
import type { useShell } from "#app/ProjectContext";
import * as Search from "#core/search/search";

import { toasts } from "../primitives";

/**
 * Replaces these matches, all in one book, with `insert`: the one replace
 * Find has, for the Cmd+F box's current match and a Find result card alike.
 * Never more than the person clicked on (the product owner's rule: no
 * Replace all). False, with a toast, when a match runs across markup or the
 * book moved under it.
 */
export const replaceMatches = (
  shell: ReturnType<typeof useShell>,
  hits: readonly Search.Hit[],
  insert: string,
): boolean => {
  const bookId = hits[0]?.bookId;
  const book = bookId === undefined ? undefined : shell.project()?.book(bookId);
  if (bookId === undefined || book === undefined) return false;
  const done = Search.replaceInBook(book, hits, insert);
  if (TextResult.isFailure(done)) {
    toasts.error({ title: m.find_box_replace_refused() });
    return false;
  }
  shell.changed({ kind: "book.apply", books: [bookId] });
  return true;
};
