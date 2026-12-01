import { createSignal } from "solid-js";

import type * as Search from "#core/search/search";

export function createFindResults() {
  const [hits, setHits] = createSignal<readonly Search.Hit[]>([], { name: "hits" });
  const [referenceHits, setReferenceHits] = createSignal<readonly Search.ReferenceHit[]>([], {
    name: "referenceHits",
  });
  const [problem, setProblem] = createSignal("", { name: "problem" });
  const [cursor, setCursor] = createSignal(0, { name: "cursor" });
  const [searched, setSearched] = createSignal("", { name: "searched" });

  return {
    hits,
    setHits,
    referenceHits,
    setReferenceHits,
    problem,
    setProblem,
    cursor,
    setCursor,
    searched,
    setSearched,
  };
}

export type FindResults = ReturnType<typeof createFindResults>;
