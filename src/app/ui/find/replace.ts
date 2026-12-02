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
 *
 * `undone`, when given, offers Undo on a toast: a Find card's book is often
 * not the one the editor holds, so the editor's Undo can't reach it. Undo
 * puts the old words back only while the book is still as the replace left
 * it, and then calls `undone` so the caller can search again.
 */
export const replaceMatch = (
  shell: ReturnType<typeof useShell>,
  hit: Search.Hit,
  insert: string,
  undone?: () => void,
): boolean => {
  const book = shell.project()?.book(hit.bookId);
  if (book === undefined) return false;
  const before = book.source().text.slice(hit.from, hit.to);
  const done = Search.replaceInBook(book, [hit], insert);
  if (TextResult.isFailure(done)) {
    toasts.error({ title: m.find_box_replace_refused() });
    return false;
  }
  shell.changed({ kind: "book.apply", books: [hit.bookId] });
  if (undone === undefined) return true;
  const after = done.success.after;
  const toast = toasts.success({
    title: m.find_replaced_one(),
    action: {
      label: m.common_undo(),
      onPress: () => {
        toasts.dismiss(toast);
        const now = book.source().stamp;
        const back =
          now.revision === after.revision && now.length === after.length
            ? book.apply({ from: hit.from, to: hit.from + insert.length, insert: before }, "revert")
            : undefined;
        if (back === undefined || TextResult.isFailure(back)) {
          toasts.error({ title: m.find_replace_undo_refused() });
          return;
        }
        shell.changed({ kind: "book.apply", books: [hit.bookId] });
        undone();
      },
    },
  });
  return true;
};
