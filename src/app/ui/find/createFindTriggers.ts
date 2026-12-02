import { createEffect, untrack } from "solid-js";

import type { FindBooks } from "./createFindBooks";
import type { FindQuery } from "./createFindQuery";
import type { createFindSources } from "./createFindSources";
import type { FindSearch, Over, Scope } from "./helpers";

export interface TriggersInputs {
  readonly asked: () => string;
  readonly scope: () => Scope;
  readonly query: FindQuery;
  readonly books: FindBooks;
  readonly sources: ReturnType<typeof createFindSources>;
  readonly run: (over?: Over) => Promise<void>;
  readonly updateSearch: (next: FindSearch) => void;
}

export function createFindTriggers(inputs: TriggersInputs) {
  const { asked, scope, run, updateSearch } = inputs;
  const { text, setText, matchCase, matchAccents, wholeWord, regex, markup } = inputs.query;
  const { custom } = inputs.books;
  const { bound } = inputs.sources;

  const commit = (): void => {
    if (asked() === text()) void run({ text: text() });
    else updateSearch({ q: text() });
  };

  let lastAsked: { readonly q: string; readonly scope: string } | undefined;
  createEffect(
    () => ({
      q: asked(),
      scope: scope(),
      references: scope() === "reference" ? bound().ids.join("\n") : "",
    }),
    (now) => {
      if (lastAsked?.q !== now.q || lastAsked.scope !== now.scope) setText(now.q);
      lastAsked = { q: now.q, scope: now.scope };
      untrack(() => {
        void run({ scope: now.scope, text: now.q });
      });
    },
  );

  // A string, and nothing read off the URL: an array is new on every run, and
  // reading `scope()` re-ran this on every navigation. Then `commit` read the
  // box's text before the effect above had set it to the new `q`, sent the old
  // one back to the URL, and the two `q`s chased each other forever.
  let toggled = false;
  createEffect(
    () => JSON.stringify([matchCase(), matchAccents(), wholeWord(), regex(), markup(), custom()]),
    () => {
      if (!toggled) {
        toggled = true;
        return;
      }
      untrack(commit);
    },
  );

  return { commit };
}
