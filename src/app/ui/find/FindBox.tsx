import { useNavigate } from "@tanstack/solid-router";
import type { BookEditorMount, EditorBook } from "@wycliffeassociates/sefer-editor";
import { identifyBook, type BookId } from "@wycliffeassociates/sefer-text/book";
import {
  chaptersAddress,
  versesAddress,
  type Address,
} from "@wycliffeassociates/sefer-text/location/address";
import { Result } from "effect";
import ChevronDown from "lucide-solid/icons/chevron-down";
import ChevronUp from "lucide-solid/icons/chevron-up";
import MoreVertical from "lucide-solid/icons/more-vertical";
import X from "lucide-solid/icons/x";
import { Show, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";

import { m } from "#app/paraglide/messages";
import { useShell } from "#app/ProjectContext";
import { createReadings, type Readings } from "#core/search/reading";
import * as Search from "#core/search/search";

import { Button, IconButton, Input } from "../primitives";
import { bookName } from "../workspace/books";
import { metadataOf } from "../workspace/project";
import { findBox } from "./findState";
import { replaceMatch } from "./replace";

const WIDTH = 360;
const MARGIN = 16;

/** A USFM marker in the query: then the search reads the markup, and the editor shows it. */
const asksForUsfm = (text: string): boolean => /\\\+?[a-z]/i.test(text);

/** One entry in Find's list: a match in a book, in an open source text, or a replacement kept for review. */
interface Item {
  readonly bookId: BookId;
  readonly from: number;
  readonly to: number;
  /** The search hit, for Replace; absent on a kept replacement and in a source text. */
  readonly hit?: Search.Hit;
  /** The source pane's resource, when the match is in its text. */
  readonly source?: string;
  readonly replaced?: boolean;
  /** Chapter × 1000 + verse, for reading order. */
  readonly verse: number;
}

/** Where a match falls in reading order: book, verse, source before translation, offset. */
const rank = (
  item: {
    readonly bookId: BookId;
    readonly verse: number;
    readonly source?: string;
    readonly from: number;
  },
  turns: ReadonlyMap<BookId, number>,
): readonly number[] => [
  turns.get(item.bookId) ?? 0,
  item.verse,
  item.source === undefined ? 1 : 0,
  item.from,
];

const compare = (a: readonly number[], b: readonly number[]): number => {
  for (let at = 0; at < a.length; at += 1) {
    const step = (a[at] ?? 0) - (b[at] ?? 0);
    if (step !== 0) return step;
  }
  return 0;
};

/** Offset → chapter × 1000 + verse, from the text's \\c and \\v markers. */
const verseIndex = (text: string): ((offset: number) => number) => {
  const starts: number[] = [];
  const keys: number[] = [];
  let chapter = 0;
  for (const found of text.matchAll(/\\([cv])\s+(\d+)/g)) {
    const number = Number(found[2]);
    if (found[1] === "c") chapter = number;
    starts.push(found.index);
    keys.push(found[1] === "c" ? chapter * 1000 : chapter * 1000 + number);
  }
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    let key = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if ((starts[mid] ?? 0) <= offset) {
        key = keys[mid] ?? 0;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return key;
  };
};

/** Where verse `key` (chapter × 1000 + verse) starts in `text`; its chapter's start when the verse is missing. */
const verseStart = (text: string, key: number): number => {
  const want = Math.floor(key / 1000);
  let chapter = 0;
  let chapterAt: number | undefined;
  for (const found of text.matchAll(/\\([cv])\s+(\d+)/g)) {
    const number = Number(found[2]);
    if (found[1] === "c") {
      chapter = number;
      if (chapter === want) chapterAt = found.index;
      else if (chapterAt !== undefined) break;
      if (key === chapter * 1000) return found.index;
      continue;
    }
    if (chapter * 1000 + number === key) return found.index;
  }
  return chapterAt ?? 0;
};

/** The markup itself, for a query that asks for USFM: no masking, offsets as they are. */
const RAW: Readings = {
  of: ({ id, text, stamp }) => ({
    bookId: id,
    stamp,
    text,
    toSource: (at) => at,
    pieces: (from, to) => [{ from, to }],
  }),
  forget: () => undefined,
  size: () => 0,
};

const queryOf = (text: string): Search.Query => ({
  text,
  caseSensitive: false,
  ignoreAccents: true,
});

/** A book name that shrinks to an ellipsis beside a chapter and verse that never do. */
function ButtonPlace(props: { readonly name: string; readonly place: string }) {
  return (
    <span class="flex min-w-0 items-baseline gap-1">
      <Show when={props.name !== ""}>
        <span class="min-w-0 truncate">{props.name}</span>
      </Show>
      <span class="shrink-0 tabular-nums">{props.place}</span>
    </span>
  );
}

/**
 * Find, the Google Docs way: a small box floating over the editor, every
 * match in the project highlighted where it stands, the current one darker.
 * Project-wide whatever the chapter view, starting from the reader's place.
 * With a source text open beside the book, its matches are searched project-wide
 * too (every book of it the project has, as /find reads them) and interleaved in
 * reading order, so the count does not change from book to book.
 * Replace is one match at a time, never all (the product owner's rule).
 */
export function FindBox(props: {
  readonly editor: BookEditorMount;
  readonly book: EditorBook;
  readonly host: HTMLElement;
}) {
  const shell = useShell();
  const navigate = useNavigate();
  const bookId: BookId = untrack(() => props.book.id);
  const readings = createReadings(shell.services.galley);

  // Every edit to this book re-runs the search, so a fixed spelling drops out of the count.
  const [version, setVersion] = createSignal(0, { name: "findBoxVersion" });
  onCleanup(untrack(() => props.book.changes(() => setVersion((held) => held + 1))));

  const order = createMemo(
    () => new Map((shell.project()?.books ?? []).map((book, at) => [book.id, at])),
    { name: "findBoxOrder" },
  );

  const hits = createMemo(
    () => {
      version();
      const project = shell.project();
      const text = findBox.text();
      if (project === undefined || !Search.longEnough(text)) return [];
      const query = queryOf(text);
      const found = asksForUsfm(text)
        ? Search.find(project.books, query)
        : Search.findInReading(readings, project.books, query);
      return Result.isSuccess(found) ? found.success : [];
    },
    { name: "findBoxHits" },
  );

  /** The open source text for this book: an English one when there are several. */
  const source = createMemo(
    () => {
      const open = findBox.sources().filter((one) => one.bookId === bookId);
      return open.find((one) => one.language?.toLowerCase().startsWith("en") === true) ?? open[0];
    },
    { name: "findBoxSource" },
  );

  /** Where each library resource lives: a bound reference's books are the files under it. */
  const [roots, setRoots] = createSignal<ReadonlyMap<string, string>>(new Map(), {
    name: "findBoxRoots",
  });
  void shell.services
    .run(shell.services.library.resources())
    .then((list) => setRoots(new Map(list.map((one) => [one.id, one.root]))));

  /** The open source text's books that the project has too, as the project bound them (/find's texts). */
  const referenceBooks = createMemo(
    (): ReadonlyMap<BookId, Search.BoundReference> => {
      const root = roots().get(source()?.resourceId ?? "");
      const turns = order();
      const out = new Map<BookId, Search.BoundReference>();
      if (root === undefined) return out;
      const prefix = root.endsWith("/") ? root : `${root}/`;
      const analysis = shell.services.projectAnalysis;
      for (const id of analysis.references()) {
        if (!id.startsWith(prefix)) continue;
        const text = analysis.referenceText(id);
        if (text === undefined) continue;
        const book = identifyBook(text, id);
        if (turns.has(book) && !out.has(book)) out.set(book, { id, text });
      }
      return out;
    },
    { name: "findBoxReferenceBooks" },
  );

  const sourceHits = createMemo(
    (): readonly { bookId: BookId; from: number; to: number }[] => {
      const text = findBox.text();
      const books = referenceBooks();
      if (books.size === 0 || !Search.longEnough(text)) return [];
      const bookOf = new Map([...books].map(([book, reference]) => [reference.id, book]));
      const found = Search.findInReferences(
        asksForUsfm(text) ? RAW : readings,
        [...books.values()],
        queryOf(text),
      );
      if (Result.isFailure(found)) return [];
      return found.success.flatMap((hit) => {
        const book = bookOf.get(hit.source);
        return book === undefined ? [] : [{ bookId: book, from: hit.from, to: hit.to }];
      });
    },
    { name: "findBoxSourceHits" },
  );

  /** The verse each offset sits in, per text, for ordering source and target together. */
  const verses = new Map<string, (offset: number) => number>();
  const verseOf = (text: string, offset: number): number => {
    let lookup = verses.get(text);
    if (lookup === undefined) {
      lookup = verseIndex(text);
      // Both texts of every book in a Bible, with room to spare.
      if (verses.size > 300) verses.clear();
      verses.set(text, lookup);
    }
    return lookup(offset);
  };
  const textOf = (id: BookId): string => shell.project()?.book(id)?.source().text ?? "";
  /** The text an offset of this match counts in: the book's, or the source text's book. */
  const textFor = (item: { readonly bookId: BookId; readonly source?: string }): string =>
    item.source === undefined
      ? textOf(item.bookId)
      : (referenceBooks().get(item.bookId)?.text ?? "");

  /**
   * Every match, in reading order: book by book, verse by verse, the source text's match before the translation's (left
   * to right). Replaced matches stay until the box closes.
   */
  const items = createMemo(
    (): readonly Item[] => {
      version();
      const kept = findBox.replaced();
      const isKept = (bookAt: BookId, from: number): boolean =>
        kept.some((one) => one.bookId === bookAt && one.from === from);
      const found: Item[] = hits()
        .filter((hit) => !isKept(hit.bookId, hit.from))
        .map((hit) => ({ bookId: hit.bookId, from: hit.from, to: hit.to, hit, verse: 0 }));
      for (const one of kept)
        found.push({ bookId: one.bookId, from: one.from, to: one.to, replaced: true, verse: 0 });
      const held = source();
      if (held !== undefined)
        for (const range of sourceHits())
          found.push({ ...range, source: held.resourceId, verse: 0 });
      const keyed = found.map((item) => ({ ...item, verse: verseOf(textFor(item), item.from) }));
      const turns = order();
      return keyed.sort((a, b) => compare(rank(a, turns), rank(b, turns)));
    },
    { name: "findBoxItems" },
  );

  /** The current match: the first at or after the place the reader is on. */
  const index = createMemo(
    () => {
      const list = items();
      if (list.length === 0) return -1;
      const at = findBox.at();
      if (at === undefined) return 0;
      const here = rank({ ...at, verse: verseOf(textFor(at), at.from) }, order());
      const turns = order();
      const found = list.findIndex((item) => compare(rank(item, turns), here) >= 0);
      return found < 0 ? 0 : found;
    },
    { name: "findBoxIndex" },
  );

  createEffect(
    () => ({ list: items(), at: index() }),
    ({ list, at }) => {
      const current = list[at];
      const mine = list.filter((item) => item.bookId === bookId && item.source === undefined);
      // The current match's verse stays bright in BOTH texts (only in this book).
      const verse = current?.bookId === bookId ? current.verse : undefined;
      props.editor.setFindMarks({
        ranges: mine,
        active: current === undefined ? -1 : mine.indexOf(current),
        ...(verse === undefined ? {} : { verse }),
      });
      const held = untrack(source);
      if (held === undefined) return;
      const theirs = list.filter(
        (item) => item.source === held.resourceId && item.bookId === bookId,
      );
      held.mount.setFindMarks({
        ranges: theirs,
        active: current === undefined ? -1 : theirs.indexOf(current),
        ...(verse === undefined ? {} : { verse }),
      });
    },
  );
  onCleanup(() => {
    props.editor.setFindMarks(null);
    untrack(source)?.mount.setFindMarks(null);
  });

  // Typing: the first match after the reader's place comes into view, in this book only.
  createEffect(
    () => findBox.text(),
    () => {
      const current = untrack(() => items()[index()]);
      if (current?.bookId === bookId && current.source === undefined)
        props.editor.showRange(current.from, current.to);
    },
  );

  // `\p` and the like: the markers are only visible in USFM.
  createEffect(
    () => asksForUsfm(findBox.text()),
    (usfm) => {
      if (usfm && untrack(shell.mode) !== "usfm") shell.setMode("usfm");
    },
  );

  /**
   * In chapter view, brings up the chapter `offset` (in this book's text) is
   * in. Answers whether it had to, so the caller scrolls a frame later, once
   * the editor and the source pane hold that chapter.
   */
  const showChapterOf = (offset: number): boolean => {
    const shown = untrack(shell.chapter);
    if (shown === null) return false;
    const at = props.book
      .structure()
      .chapters.findIndex((chapter) => chapter.from <= offset && offset < chapter.to);
    if (at < 0 || at === shown) return false;
    shell.showChapter(at);
    return true;
  };

  const goTo = (item: Item): void => {
    findBox.setAt({
      bookId: item.bookId,
      from: item.from,
      ...(item.source === undefined ? {} : { source: item.source }),
    });
    // A source text's match: its verse in the translation is where the reader goes.
    const target =
      item.source === undefined ? item.from : verseStart(textOf(item.bookId), item.verse);
    if (item.bookId !== bookId) {
      shell.aim(item.bookId, target, item.source === undefined ? item.to : undefined, "centre");
      void navigate({
        to: "/project/$slug/book/$book",
        params: { slug: shell.slug(), book: encodeURIComponent(item.bookId) },
      });
      return;
    }
    const show = (): void => {
      if (item.source === undefined) props.editor.showRange(item.from, item.to);
      else source()?.mount.showRange(item.from, item.to);
    };
    if (showChapterOf(target)) requestAnimationFrame(show);
    else show();
  };

  const step = (delta: 1 | -1): void => {
    const list = items();
    if (list.length === 0) return;
    const next = list[(index() + delta + list.length) % list.length];
    if (next !== undefined) goTo(next);
  };

  /** Whether Replace can act on the current match: the book's own, not yet replaced. */
  const replaceable = (): boolean => {
    const current = items()[index()];
    return current?.hit !== undefined;
  };

  const replace = (): void => {
    const current = items()[index()];
    const hit = current?.hit;
    if (current === undefined) return;
    if (hit === undefined) {
      step(1);
      return;
    }
    if (hit.bookId !== bookId) {
      goTo(current);
      return;
    }
    const insert = findBox.replacement();
    if (!replaceMatch(shell, hit, insert)) return;
    // The new words stay in the list, highlighted, so going back shows what changed.
    const shift = insert.length - (hit.to - hit.from);
    findBox.setReplaced((held) => [
      ...held.map((one) =>
        one.bookId === hit.bookId && one.from >= hit.to
          ? { ...one, from: one.from + shift, to: one.to + shift }
          : one,
      ),
      { bookId: hit.bookId, from: hit.from, to: hit.from + insert.length },
    ]);
    // Past the new words, so the next match becomes the current one.
    findBox.setAt({ bookId: hit.bookId, from: hit.from + Math.max(insert.length, 1) });
    // A frame later: the search re-runs on the book's change, not inside this handler.
    requestAnimationFrame(() => {
      const next = untrack(() => items()[index()]);
      if (next !== undefined) goTo(next);
    });
  };

  /**
   * Closing leaves the reader where Find took them (Will, 2026-11-17): the
   * caret goes after the current match in this book, as in Google Docs. With
   * no match to stand on, they go back to where they opened the box.
   */
  const close = (): void => {
    const current = untrack(() => items()[index()]);
    const origin = findBox.origin();
    findBox.setOpen(false);
    findBox.setAt(undefined);
    findBox.setReplacing(false);
    findBox.setReplaced([]);
    props.editor.setFindMarks(null);
    source()?.mount.setFindMarks(null);
    if (current !== undefined) {
      if (current.source === undefined && current.bookId === bookId) {
        props.editor.placeCaret(current.to);
        props.editor.focus();
      }
      return;
    }
    if (origin === undefined) return;
    if (origin.bookId === bookId) {
      props.editor.placeCaret(origin.offset);
      props.editor.showRange(origin.offset, origin.offset);
      props.editor.focus();
      return;
    }
    shell.aim(origin.bookId, origin.offset, undefined, "centre");
    void navigate({
      to: "/project/$slug/book/$book",
      params: { slug: shell.slug(), book: encodeURIComponent(origin.bookId) },
    });
  };

  /** The /find page, with what was typed: its scopes, switches and result cards. The box closes. */
  const advanced = (): void => {
    const text = findBox.text();
    findBox.setOpen(false);
    findBox.setAt(undefined);
    findBox.setReplacing(false);
    findBox.setReplaced([]);
    props.editor.setFindMarks(null);
    source()?.mount.setFindMarks(null);
    void navigate({
      to: "/project/$slug/find",
      params: { slug: shell.slug() },
      search: text === "" ? {} : { q: text },
    });
  };

  // Where the box floats: the editor's top-right, until the reader drags it.
  const place = (): { x: number; y: number } => {
    const held = findBox.place();
    if (held !== undefined) return held;
    const rect = props.host.getBoundingClientRect();
    return {
      x: Math.max(MARGIN, Math.min(rect.right, window.innerWidth) - WIDTH - MARGIN),
      y: Math.max(MARGIN, rect.top + MARGIN),
    };
  };

  const drag = (event: PointerEvent): void => {
    const target = event.target;
    if (event.button !== 0 || (target instanceof Element && target.closest("button") !== null))
      return;
    const start = place();
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const header = event.currentTarget;
    if (!(header instanceof HTMLElement)) return;
    header.setPointerCapture(event.pointerId);
    const move = (moved: PointerEvent): void => {
      findBox.setPlace({
        x: Math.max(0, Math.min(window.innerWidth - WIDTH, moved.clientX - dx)),
        y: Math.max(0, Math.min(window.innerHeight - 64, moved.clientY - dy)),
      });
    };
    const up = (): void => {
      header.removeEventListener("pointermove", move);
      header.removeEventListener("pointerup", up);
    };
    header.addEventListener("pointermove", move);
    header.addEventListener("pointerup", up);
  };

  const [input, setInput] = createSignal<HTMLInputElement | undefined>(undefined, {
    name: "findBoxInput",
  });
  createEffect(
    () => ({ field: input(), opened: findBox.opened() }),
    ({ field }) => {
      if (field === undefined) return;
      // At once, so keys typed straight after Cmd+F land here, not in the editor.
      field.focus();
      field.select();
    },
  );

  const count = (): string =>
    items().length === 0 ? "" : m.find_box_count({ at: index() + 1, total: items().length });

  /** Where a match is, in the project's own book names: "Matayo 5:3". */
  const placeOf = (item: Item | undefined): string => {
    if (item === undefined) return "";
    const chapter = Math.floor(item.verse / 1000);
    const verse = item.verse % 1000;
    const address: Address =
      chapter === 0
        ? { kind: "book", book: item.bookId }
        : verse === 0
          ? chaptersAddress(item.bookId, chapter)
          : versesAddress(item.bookId, { chapter, verse });
    return shell.location.label(address);
  };

  /**
   * A Previous or Next button's words: the book's name only when the match is
   * in another book than the current one ("Marko 1:1"), else the chapter and
   * verse alone ("5:4"). The name gives way to an ellipsis, never the verse.
   */
  const buttonPlace = (item: Item | undefined): { name: string; place: string } => {
    const label = placeOf(item);
    if (item === undefined) return { name: "", place: "" };
    const name = bookName(item.bookId, metadataOf(shell.project()));
    if (!label.startsWith(name)) return { name: "", place: label };
    const place = label.slice(name.length).trim();
    if (place === "") return { name, place: "" };
    const current = items()[index()];
    return { name: current?.bookId === item.bookId ? "" : name, place };
  };
  const neighbour = (delta: 1 | -1): Item | undefined => {
    const list = items();
    if (list.length === 0) return undefined;
    return list[(index() + delta + list.length) % list.length];
  };

  const onKeys = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  };

  return (
    <div
      role="dialog"
      aria-label={findBox.replacing() ? m.find_box_replace_title() : m.find_box_title()}
      data-testid="find-box"
      class="fixed z-40 space-y-3 rounded-[12px] border border-surface-border bg-surface-primary p-4 text-small text-on-surface-primary shadow-large"
      style={{ left: `${place().x}px`, top: `${place().y}px`, width: `${WIDTH}px` }}
      onKeyDown={onKeys}
    >
      <div
        class="-mx-4 -mt-4 flex cursor-grab items-center justify-between px-4 pt-2 active:cursor-grabbing"
        onPointerDown={drag}
      >
        <h2 class="text-h4 font-semibold select-none">
          {findBox.replacing() ? m.find_box_replace_title() : m.find_box_title()}
        </h2>
        <IconButton label={m.find_box_close()} icon={<X />} onClick={close} />
      </div>

      <div class="flex items-center gap-1">
        <div class="relative min-w-0 flex-1">
          <Input
            ref={setInput}
            data-testid="find-box-input"
            wrapperClass="w-full"
            class="pe-20"
            aria-label={m.find_box_title()}
            placeholder={m.find_box_placeholder()}
            value={findBox.text()}
            onInput={(event) => findBox.setText(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              step(event.shiftKey ? -1 : 1);
            }}
          />
          <span
            data-testid="find-box-count"
            class="pointer-events-none absolute inset-y-0 end-3 flex items-center text-small text-on-surface-secondary tabular-nums"
          >
            {count()}
          </span>
        </div>
        <Show when={!findBox.replacing()}>
          <IconButton
            label={m.find_box_replace_title()}
            icon={<MoreVertical />}
            onClick={() => findBox.setReplacing(true)}
          />
        </Show>
      </div>

      {/* Where Previous and Next go, by name: they get their own row, as a place can be long. */}
      <Show when={!findBox.replacing() && items().length > 0}>
        <div class="grid grid-cols-2 gap-2">
          <Button
            variant="accent"
            data-testid="find-box-previous"
            aria-label={`${m.find_box_previous()}: ${placeOf(neighbour(-1))}`}
            icon={<ChevronUp />}
            onClick={() => step(-1)}
          >
            <ButtonPlace
              name={buttonPlace(neighbour(-1)).name}
              place={buttonPlace(neighbour(-1)).place}
            />
          </Button>
          <Button
            variant="accent"
            data-testid="find-box-next"
            aria-label={`${m.find_box_next()}: ${placeOf(neighbour(1))}`}
            icon={<ChevronDown />}
            onClick={() => step(1)}
          >
            <ButtonPlace
              name={buttonPlace(neighbour(1)).name}
              place={buttonPlace(neighbour(1)).place}
            />
          </Button>
        </div>
      </Show>

      <Show when={findBox.replacing()}>
        <label class="flex items-center gap-3">
          <span class="shrink-0 font-semibold">{m.find_box_replace_with()}</span>
          <Input
            data-testid="find-box-replacement"
            wrapperClass="min-w-0 flex-1"
            value={findBox.replacement()}
            onInput={(event) => findBox.setReplacement(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              replace();
            }}
          />
        </label>
        <div class="grid grid-cols-3 gap-2">
          <Button variant="accent" disabled={!replaceable()} onClick={replace}>
            {m.find_box_replace()}
          </Button>
          <Button variant="accent" icon={<ChevronUp />} onClick={() => step(-1)}>
            {m.find_box_previous()}
          </Button>
          <Button variant="primary" icon={<ChevronDown />} onClick={() => step(1)}>
            {m.find_box_next()}
          </Button>
        </div>
        <Button
          variant="tertiary"
          class="w-full"
          data-testid="find-box-advanced"
          onClick={advanced}
        >
          {m.find_box_advanced_search()}
        </Button>
      </Show>
    </div>
  );
}
