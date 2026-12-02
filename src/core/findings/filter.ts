import type { BookId } from "@wycliffeassociates/sefer-text/book";

import type { Finding, Producer, Severity } from "./finding";

export interface FindingsFilter {
  readonly severities: readonly Severity[];
  readonly producers: readonly Producer[];
  readonly books: readonly BookId[] | null;
  readonly codes: readonly string[] | null;
  readonly hideStale: boolean;
  readonly text: string;
}

export const SEVERITIES: readonly Severity[] = ["error", "warning", "info"];
export const PRODUCERS: readonly Producer[] = ["onion", "sous", "project"];

export const DEFAULT_FILTER: FindingsFilter = {
  severities: SEVERITIES,
  producers: PRODUCERS,
  books: null,
  codes: null,
  hideStale: false,
  text: "",
};

const matchesText = (finding: Finding, needle: string): boolean =>
  finding.message.toLowerCase().includes(needle) ||
  finding.code.toLowerCase().includes(needle) ||
  finding.bookId.toLowerCase().includes(needle);

export const applyFilter = (
  findings: readonly Finding[],
  filter: FindingsFilter,
  isStale?: (finding: Finding) => boolean,
): readonly Finding[] => {
  const needle = filter.text.trim().toLowerCase();
  return findings.filter((finding) => passes(finding, filter, needle, isStale));
};

export interface Facet<T> {
  readonly value: T;
  readonly count: number;
}

export interface Facets {
  readonly total: number;
  readonly severities: readonly Facet<Severity>[];
  readonly producers: readonly Facet<Producer>[];
  readonly books: readonly Facet<BookId>[];
  readonly codes: readonly Facet<string>[];
}

const fixed = <T>(order: readonly T[], counts: Map<T, number>): readonly Facet<T>[] =>
  order.map((value) => ({ value, count: counts.get(value) ?? 0 }));

/** A filter's facets: each one's counts leave out its own choice and keep every other. */
type Dimension = "severities" | "producers" | "books" | "codes";

const passes = (
  finding: Finding,
  filter: FindingsFilter,
  needle: string,
  isStale?: (finding: Finding) => boolean,
  ignoring?: Dimension,
): boolean => {
  if (ignoring !== "severities" && !filter.severities.includes(finding.severity)) return false;
  if (ignoring !== "producers" && !filter.producers.includes(finding.producer)) return false;
  if (ignoring !== "books" && filter.books !== null && !filter.books.includes(finding.bookId))
    return false;
  if (ignoring !== "codes" && filter.codes !== null && !filter.codes.includes(finding.code))
    return false;
  if (needle !== "" && !matchesText(finding, needle)) return false;
  if (filter.hideStale && isStale !== undefined && isStale(finding)) return false;
  return true;
};

const facetsOf = (
  total: number,
  severities: Map<Severity, number>,
  producers: Map<Producer, number>,
  books: Map<BookId, number>,
  codes: Map<string, number>,
): Facets => ({
  total,
  severities: fixed(SEVERITIES, severities),
  producers: fixed(PRODUCERS, producers),
  books: [...books].map(([value, count]) => ({ value, count })),
  codes: [...codes]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : 1)),
});

export const summarise = (
  findings: Iterable<Finding>,
  filter: FindingsFilter,
  isStale?: (finding: Finding) => boolean,
): { readonly total: number; readonly shown: number; readonly facets: Facets } => {
  const needle = filter.text.trim().toLowerCase();
  const severities = new Map<Severity, number>();
  const producers = new Map<Producer, number>();
  const books = new Map<BookId, number>();
  const codes = new Map<string, number>();
  let total = 0;
  let shown = 0;
  // Each facet counts what the other choices let through, so picking a
  // producer recounts the severities and lists only its codes, and the other
  // way round; a facet's own choice never empties its own list.
  const count = <T>(into: Map<T, number>, value: T, dimension: Dimension, finding: Finding) => {
    if (passes(finding, filter, needle, isStale, dimension))
      into.set(value, (into.get(value) ?? 0) + 1);
  };
  for (const finding of findings) {
    total += 1;
    count(severities, finding.severity, "severities", finding);
    count(producers, finding.producer, "producers", finding);
    count(books, finding.bookId, "books", finding);
    count(codes, finding.code, "codes", finding);
    if (passes(finding, filter, needle, isStale)) shown += 1;
  }
  return { total, shown, facets: facetsOf(total, severities, producers, books, codes) };
};

export type GroupKind = "book" | "code" | "severity";
