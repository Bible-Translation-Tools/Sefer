import type { JSX } from "@solidjs/web";
import SearchIcon from "lucide-solid/icons/search";
import { For, Show, createMemo, createSignal } from "solid-js";

import { m } from "../../paraglide/messages";
import { useShell } from "../../ProjectContext";
import { Input } from "../primitives";
import { BookChaptersRow, type ChapterTile } from "./BookChapters";
import { bookName, testamentOf, type Testament } from "./books";
import { chapterOf } from "./typedPlace";

interface Row {
  readonly id: string;
  readonly name: string;
  readonly testament: Testament;
}

/**
 * The project's books as the sidebar lists them: an always-open search, both
 * testaments under their headings, each book named the way the project names
 * it and folding open to its chapter tiles. Which books, which tiles, what a
 * tile press does and what count a row wears are the caller's: the project
 * sidebar lists every book and goes there, Findings lists the books with
 * findings and scrolls to them.
 */
export interface BookPickerProps {
  /** The books to list, in project order. */
  readonly books: readonly string[];
  /** A book's chapter tiles, asked only while it is open. */
  readonly chapters: (id: string) => readonly ChapterTile[];
  /** Open when the reader has not folded anything yet. */
  readonly openByDefault: (id: string) => boolean;
  /** The book in play, drawn in the brand colour. */
  readonly marked: (id: string) => boolean;
  readonly chosen: (id: string, chapter: ChapterTile) => boolean;
  readonly onChapter: (id: string, chapter: ChapterTile) => void;
  /** Beside the fold: what pressing a book's row does as well. */
  readonly onBook?: (id: string) => void;
  /** Enter in the search box, with the first book still listed. */
  readonly onTake?: (query: string, first: string | undefined) => boolean;
  readonly count?: (id: string) => number | undefined;
  readonly chapterCount?: (id: string, chapter: ChapterTile) => number | undefined;
  /** When there are no books at all. */
  readonly emptyNote?: string;
  readonly bookTestId?: (id: string) => string;
  readonly chapterTestId?: (chapter: ChapterTile) => string;
  readonly listRef?: (element: HTMLElement) => void;
  readonly children?: JSX.Element;
}

export function BookPicker(props: BookPickerProps) {
  const shell = useShell();
  const [query, setQuery] = createSignal("", { name: "pickerQuery" });
  const [opened, setOpened] = createSignal<string | null | undefined>(undefined, {
    name: "pickerOpened",
  });

  const rows = createMemo(
    (): readonly Row[] => {
      const metadata = shell.metadata();
      return props.books.map((id) => ({
        id,
        name: bookName(id, metadata),
        testament: testamentOf(id),
      }));
    },
    { name: "pickerBooks" },
  );

  const search = createMemo(
    () => {
      const text = query().trim();
      if (text === "") return undefined;
      const citation = shell.location.read(text);
      const chapter = chapterOf(citation.ok ? citation.addresses[0] : undefined);
      return {
        books: new Set(shell.location.books(text)),
        chapter: chapter === undefined ? "" : String(chapter),
      };
    },
    { name: "pickerSearch" },
  );

  const shown = createMemo(
    (): readonly Row[] => {
      const found = search();
      if (found === undefined) return rows();
      return rows().filter((row) => found.books.has(row.id));
    },
    { name: "pickerShown" },
  );

  const emptyNote = (): string => {
    if (rows().length === 0) return props.emptyNote ?? m.common_this_project_has_no_books();
    if (search() !== undefined) return m.workspace_no_book_matches_query({ query: query().trim() });
    return m.workspace_no_books_in_this_testament();
  };

  const wanted = (): string => search()?.chapter ?? "";

  const isOpen = (id: string): boolean => {
    if (wanted() !== "") return true;
    const choice = opened();
    return choice === undefined ? props.openByDefault(id) : choice === id;
  };

  // A book's row only folds its chapter list open or shut; a chapter tile is what navigates.
  const toggle = (id: string): void => {
    setOpened(isOpen(id) ? null : id);
    props.onBook?.(id);
  };

  const take = (): void => {
    if (props.onTake?.(query(), shown()[0]?.id) === true) setQuery("");
  };

  const bookRow = (row: Row) => {
    const chapters = createMemo(
      (): readonly ChapterTile[] => {
        if (!isOpen(row.id)) return [];
        const all = props.chapters(row.id);
        const prefix = wanted();
        return prefix === "" ? all : all.filter((chapter) => chapter.label.startsWith(prefix));
      },
      { name: "pickerChapters" },
    );
    return (
      <BookChaptersRow
        id={row.id}
        name={row.name}
        open={isOpen(row.id)}
        marked={props.marked(row.id)}
        chapters={chapters()}
        chosen={(chapter) => props.chosen(row.id, chapter)}
        onToggle={() => toggle(row.id)}
        onChapter={(chapter) => props.onChapter(row.id, chapter)}
        count={props.count?.(row.id)}
        chapterCount={
          props.chapterCount === undefined
            ? undefined
            : (chapter) => props.chapterCount?.(row.id, chapter)
        }
        bookTestId={props.bookTestId?.(row.id)}
        chapterTestId={props.chapterTestId}
      />
    );
  };

  return (
    <>
      {/* Always open, pinned above the list: the list scrolls under it. */}
      <div class="flex items-center gap-controls px-4 py-2">
        <Input
          wrapperClass="min-w-0 flex-1"
          type="search"
          data-testid="sidebar-search"
          icon={<SearchIcon />}
          aria-label={m.sidebar_search_label()}
          placeholder={m.common_search()}
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setQuery("");
            if (event.key === "Enter") take();
          }}
        />
      </div>

      <nav
        ref={(element) => props.listRef?.(element)}
        aria-label={m.common_books()}
        class="min-h-0 flex-1 overflow-y-auto px-4 pb-4"
      >
        <Show
          when={shown().length > 0}
          fallback={<p class="px-2 py-4 text-small text-on-surface-tertiary">{emptyNote()}</p>}
        >
          {/* Both testaments, each under its heading, 24px apart. */}
          <div class="flex flex-col gap-6">
            <For
              each={
                [
                  { testament: "ot", label: m.common_old_testament() },
                  { testament: "nt", label: m.common_new_testament() },
                ] as const
              }
            >
              {(section) => (
                <Show when={shown().some((row) => row.testament === section.testament)}>
                  <section data-testid={`sidebar-testament-${section.testament}`}>
                    <h3 class="flex h-12 items-center px-3 text-small font-semibold text-on-surface-secondary">
                      {section.label}
                    </h3>
                    <ul>
                      <For each={shown().filter((row) => row.testament === section.testament)}>
                        {(row) => bookRow(row)}
                      </For>
                    </ul>
                  </section>
                </Show>
              )}
            </For>
          </div>
        </Show>

        {props.children}
      </nav>
    </>
  );
}
