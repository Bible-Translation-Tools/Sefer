import { createMemo, createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";
import type { Excerpt } from "#core/excerpts/excerpts";

import { useShell } from "../../ProjectContext";
import type { ChapterTile } from "../workspace/BookChapters";
import { BookPicker } from "../workspace/BookPicker";
import type { FindingsRow } from "./findingsFeed";

interface Place {
  /** The first card there, in the list's own order. */
  readonly first: string;
  count: number;
}

interface BookPlaces extends Place {
  readonly chapters: Map<number, Place>;
}

/** The chapter a card sits in, 0 for the front matter; undefined when it has none. */
const chapterIndexOf = (excerpt: Excerpt): number | undefined => {
  const address = excerpt.address;
  if (address.kind === "verses") return address.from.chapter;
  if (address.kind === "chapters") return address.from;
  if (address.kind === "intro") return 0;
  return undefined;
};

/** Where the shown findings are: per book and per chapter, the count and the first card. */
const placesOf = (rows: readonly FindingsRow[]): ReadonlyMap<string, BookPlaces> => {
  const out = new Map<string, BookPlaces>();
  for (const row of rows) {
    const bookId = row.excerpt.bookId;
    const count = row.findings.length;
    let book = out.get(bookId);
    if (book === undefined) {
      book = { first: row.key, count: 0, chapters: new Map() };
      out.set(bookId, book);
    }
    book.count += count;
    const index = chapterIndexOf(row.excerpt);
    if (index === undefined) continue;
    const chapter = book.chapters.get(index);
    if (chapter === undefined) book.chapters.set(index, { first: row.key, count });
    else chapter.count += count;
  }
  return out;
};

/**
 * The Findings sidebar: the project sidebar's own book picker, listing only the
 * books and chapters that hold a finding the page shows, each wearing its
 * count. A tile scrolls the list to that chapter's first card rather than
 * opening the editor.
 */
export function FindingsSidebar(props: {
  readonly rows: readonly FindingsRow[];
  readonly onGo: (key: string) => void;
}) {
  const shell = useShell();
  const places = createMemo(() => placesOf(props.rows), { name: "findingsPlaces" });
  const [active, setActive] = createSignal<string | undefined>(undefined, {
    name: "findingsSidebarBook",
  });
  const [chosen, setChosen] = createSignal<string | undefined>(undefined, {
    name: "findingsSidebarChapter",
  });

  // The same list while the same books hold findings: a count that moves must not redraw every row.
  const books = createMemo(
    (): readonly string[] =>
      (shell.project()?.books ?? []).map((book) => book.id).filter((id) => places().has(id)),
    {
      name: "findingsBooks",
      equals: (a, b) => a.length === b.length && a.every((id, at) => id === b[at]),
    },
  );
  const current = (): string | undefined => {
    const held = active();
    return held !== undefined && places().has(held) ? held : books()[0];
  };

  // One tile per chapter for the sidebar's life, so a recount hands the open book the same tiles.
  const tiles = new Map<number, ChapterTile>();
  const tileOf = (index: number): ChapterTile => {
    let tile = tiles.get(index);
    if (tile === undefined) {
      tile =
        index === 0
          ? { index, label: m.common_intro(), intro: true }
          : { index, label: String(index), intro: false };
      tiles.set(index, tile);
    }
    return tile;
  };
  const chapters = (id: string): readonly ChapterTile[] =>
    [...(places().get(id)?.chapters.keys() ?? [])].sort((a, b) => a - b).map(tileOf);

  const total = createMemo(
    () => [...places().values()].reduce((sum, place) => sum + place.count, 0),
    { name: "findingsSidebarTotal" },
  );

  return (
    <div
      class="flex h-full flex-col border-e border-sidebar-border bg-surface-primary"
      data-testid="sidebar"
      data-sidebar="findings"
    >
      <div class="px-4 pt-4">
        <p class="px-2 text-smallest font-semibold tracking-wide text-on-surface-tertiary uppercase">
          {m.findings_books_with_findings()}
        </p>
        <p class="px-2 text-small text-on-surface-secondary">
          {m.findings_count_findings({ count: total() })}
        </p>
      </div>
      <BookPicker
        books={books()}
        chapters={chapters}
        openByDefault={(id) => id === current()}
        marked={(id) => id === current()}
        chosen={(id, chapter) => chosen() === `${id}|${chapter.index}`}
        onBook={(id) => {
          setActive(id);
          setChosen(undefined);
          const first = places().get(id)?.first;
          if (first !== undefined) props.onGo(first);
        }}
        onChapter={(id, chapter) => {
          setActive(id);
          setChosen(`${id}|${chapter.index}`);
          const first = places().get(id)?.chapters.get(chapter.index)?.first;
          if (first !== undefined) props.onGo(first);
        }}
        onTake={(_query, first) => {
          const key = first === undefined ? undefined : places().get(first)?.first;
          if (first === undefined || key === undefined) return false;
          setActive(first);
          props.onGo(key);
          return true;
        }}
        count={(id) => places().get(id)?.count}
        chapterCount={(id, chapter) => places().get(id)?.chapters.get(chapter.index)?.count}
        emptyNote={m.findings_nothing_to_report_in_the()}
        bookTestId={(id) => `findings-book-${id}`}
        chapterTestId={(chapter) => `findings-chapter-${chapter.intro ? "intro" : chapter.label}`}
      />
    </div>
  );
}
