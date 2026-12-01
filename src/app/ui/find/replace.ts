import * as TextResult from "@wycliffeassociates/sefer-text/result";

import { m } from "#app/paraglide/messages";
import type { useShell } from "#app/ProjectContext";
import * as Search from "#core/search/search";

import { toasts } from "../primitives";

/**
 * Replaces one match with `insert`: the one replace Find has, for the Cmd+F
 * box's current match and a Find result card alike. One match per click,
 * never more (the product owner's rule: no Replace all, and a card with two
 * matches takes two clicks). False, with a toast, when the match runs
 * across markup or the book moved under it.
 */
export const replaceMatch = (
  shell: ReturnType<typeof useShell>,
  hit: Search.Hit,
  insert: string,
): boolean => {
  const book = shell.project()?.book(hit.bookId);
  if (book === undefined) return false;
  const done = Search.replaceInBook(book, [hit], insert);
  if (TextResult.isFailure(done)) {
    toasts.error({ title: m.find_box_replace_refused() });
    return false;
  }
  shell.changed({ kind: "book.apply", books: [hit.bookId] });
  return true;
};
