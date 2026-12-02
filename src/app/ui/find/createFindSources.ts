import type { Address } from "@wycliffeassociates/sefer-text/location/address";
import { Option } from "effect";
import { createEffect, createSignal } from "solid-js";

import type { useShell } from "#app/ProjectContext";
import { readBooks } from "#app/ui/excerpts";
import { createFindSource } from "#app/ui/search/findSource";
import * as Workflows from "#app/workflows/references";
import { refOccurrences, type Occurrence } from "#core/excerpts/excerpts";
import type { Analysis } from "#core/galley";

type Shell = ReturnType<typeof useShell>;

function createAnalysisOf(shell: Shell) {
  const referenceParses = new Map<string, Analysis>();
  return (id: string): Analysis | undefined => {
    const held = Option.getOrUndefined(shell.services.projectAnalysis.analysis(id));
    if (held !== undefined) return held.analysis;
    const text = shell.services.projectAnalysis.referenceText(id);
    if (text === undefined) return undefined;
    const parsed = referenceParses.get(id);
    if (parsed !== undefined && parsed.text === text) return parsed;
    const fresh = shell.services.galley.analyzeText(text, "find.reference");
    referenceParses.set(id, fresh);
    return fresh;
  };
}

export function createFindSources(shell: Shell) {
  const analyze = shell.services.galley.memoize();

  const analysisOf = createAnalysisOf(shell);

  const occurrencesAt = (addresses: readonly Address[]): readonly Occurrence[] => {
    const books = readBooks(shell, new Set(addresses.map((address) => address.book)), analyze);
    return books.flatMap((book) => refOccurrences(book, addresses));
  };

  const [bound, setBound] = createSignal(Workflows.EMPTY, { name: "boundReferences" });
  const [rebound, setRebound] = createSignal(0, { name: "findRebound" });
  const source = createFindSource(() => setRebound((held) => held + 1));

  createEffect(
    () => ({ id: shell.project()?.root, tick: rebound() }),
    ({ id }) => {
      if (id === undefined) {
        setBound(Workflows.EMPTY);
        return;
      }
      void shell.services.run(Workflows.bindReferences(id)).then(setBound);
    },
  );

  const hasReference = (): boolean => bound().ids.length > 0;

  return {
    analyze,
    analysisOf,
    occurrencesAt,
    bound,
    source,
    hasReference,
  };
}

export type FindSources = ReturnType<typeof createFindSources>;
