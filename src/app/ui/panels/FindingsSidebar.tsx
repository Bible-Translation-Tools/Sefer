import { createMemo } from "solid-js";

import type { Excerpt } from "#core/excerpts/excerpts";

import { useShell } from "../../ProjectContext";
import { chaptersOf, type ChapterTile } from "../workspace/BookChapters";
import { BookPicker } from "../workspace/BookPicker";
import { currentChapter, openChapter } from "../workspace/ProjectSidebar";
import type { FindingsRow } from "./findingsFeed";

interface Place {
  /** The first issue there, in the list's own order. */
  readonly first: string;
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

/** Where the shown issues are: per book and per chapter, the first one there. */
const placesOf = (rows: readonly FindingsRow[]): ReadonlyMap<string, BookPlaces> => {
  const out = new Map<string, BookPlaces>();
  for (const row of rows) {
    const bookId = row.excerpt.bookId;
    let book = out.get(bookId);
    if (book === undefined) {
      book = { first: row.key, chapters: new Map() };
      out.set(bookId, book);
    }
    const index = chapterIndexOf(row.excerpt);
    if (index === undefined) continue;
    const chapter = book.chapters.get(index);
    if (chapter === undefined) book.chapters.set(index, { first: row.key });
  }
  return out;
};

/**
 * The Findings sidebar: the project sidebar's book picker, every book and
 * chapter as in Refine, A chapter with one
 * picks its first issue; any other opens there in the editor beside the list.
 */
export function FindingsSidebar(props: {
  readonly rows: readonly FindingsRow[];
  readonly onGo: (key: string) => void;
}) {
  const shell = useShell();
  const places = createMemo(() => placesOf(props.rows), { name: "findingsPlaces" });
  const books = (): readonly string[] => (shell.project()?.books ?? []).map((book) => book.id);
  const focused = (id: string): boolean => shell.focused()?.id === id;
  const chapters = (id: string): readonly ChapterTile[] =>
    chaptersOf(shell, id).filter(
      (chapter) => !chapter.intro || places().get(id)?.chapters.has(0) === true,
    );

  return (
    <div
      class="flex h-full flex-col border-e border-sidebar-border bg-surface-primary pt-2"
      data-testid="sidebar"
      data-sidebar="findings"
    >
      <BookPicker
        books={books()}
        chapters={chapters}
        openByDefault={focused}
        marked={focused}
        chosen={(id, chapter) => focused(id) && currentChapter(shell) === chapter.index}
        onBook={(id) => {
          const first = places().get(id)?.first;
          if (first !== undefined) props.onGo(first);
          else void shell.focus(id);
        }}
        onChapter={(id, chapter) => {
          const first = places().get(id)?.chapters.get(chapter.index)?.first;
          if (first !== undefined) props.onGo(first);
          else openChapter(shell, id, chapter);
        }}
        onTake={(_query, first) => {
          if (first === undefined) return false;
          const key = places().get(first)?.first;
          if (key !== undefined) props.onGo(key);
          else void shell.focus(first);
          return true;
        }}
        bookTestId={(id) => `findings-book-${id}`}
        chapterTestId={(chapter) => `findings-chapter-${chapter.intro ? "intro" : chapter.label}`}
      />
    </div>
  );
}
