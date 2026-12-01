import type { Address } from "@wycliffeassociates/sefer-text/location/address";

import type { BookScopeKind } from "#app/ui/primitives";

export type Scope = BookScopeKind | "reference";

export type Expected = "without" | "with" | "all";

export interface FindSearch {
  readonly q?: string;
  readonly scope?: Scope;
  readonly expect?: string;
  readonly show?: Expected;
}

export interface Over {
  readonly scope?: Scope;
  readonly text?: string;
}

export const fileName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

export const verseKeys = (address: Address): readonly string[] => {
  if (address.kind !== "verses") return [];
  const { book, from, to } = address;
  if (from.chapter !== to.chapter)
    return [`${book} ${from.chapter}:${from.verse}`, `${book} ${to.chapter}:${to.verse}`];
  const keys: string[] = [];
  for (let verse = from.verse; verse <= to.verse; verse += 1)
    keys.push(`${book} ${from.chapter}:${verse}`);
  return keys;
};
