import { useNavigate } from "@tanstack/solid-router";
import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { Option } from "effect";
import ChevronRight from "lucide-solid/icons/chevron-right";
import { For, Show, createMemo, createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";
import {
  chapterLabelsOf,
  keptAsWritten,
  renumbered,
  standardize as standardizeBook,
  wordsOf,
  type BookLabels,
  type ChapterLabel,
} from "#core/rules/chapterLabels";

import { runCommand } from "../../commands";
import { useShell } from "../../ProjectContext";
import { Button, Dialog, Input, Select } from "../primitives";
import { bookName } from "../workspace/books";
import { metadataOf } from "../workspace/project";

/** One book with chapter labels: the words it puts beside its numbers, and the labels it writes its own way. */
interface Row {
  readonly id: BookId;
  readonly name: string;
  readonly words: readonly (readonly [string, number])[];
  /** The book label's word, when it has one. */
  readonly bookWord?: string;
  readonly kept: readonly ChapterLabel[];
  /** Whether the book has any chapter label: one without is listed only while adding a word. */
  readonly labeled: boolean;
  readonly labels: BookLabels;
}

/**
 * Why a book is not yet standard, against the project's word; `undefined`
 * when Standardize with that word would change nothing and no number is off.
 */
type Difference = "number" | "mixed" | "word" | "perChapter" | "kept";

const differenceOf = (row: Row, projectWord: string | undefined): Difference | undefined => {
  if (row.kept.some((label) => label.mismatched)) return "number";
  if (row.words.length > 1) return "mixed";
  // Only labels written their own way: no word to judge, but each can be fixed.
  if (row.words.length === 0) return row.kept.length > 0 ? "kept" : undefined;
  if (projectWord === undefined) return undefined;
  if (row.words[0]?.[0] !== projectWord) return "word";
  return standardizeBook(row.labels, projectWord).length > 0 ? "perChapter" : undefined;
};

const differenceText = (difference: Difference, row: Row, projectWord: string): string => {
  switch (difference) {
    case "number":
      return m.chapter_labels_differs_number();
    case "mixed":
      return m.chapter_labels_differs_mixed({ count: row.words.length });
    case "word":
      return m.chapter_labels_differs_word({ word: projectWord });
    case "perChapter":
      return m.chapter_labels_differs_per_chapter();
    case "kept":
      return m.chapter_labels_differs_kept({ count: row.kept.length });
  }
};

/**
 * The select's two values that are not a word. OTHER starts with a
 * private-use character no label is written with; not NUL, which Solid puts
 * in the template's HTML and the parser turns into U+FFFD, so the select never
 * read OTHER back and "Another word" showed no field.
 */
const LEAVE = "";
const OTHER = "other";

/**
 * Chapter labels: opened from a chapter's title. It opens on the one fix most
 * Bibles want (Will, 2026-12-15): every book gets one label before chapter 1
 * with the project's most used word, and the labels chapters write their own
 * way go (`chapterLabels.standardize`); a printer that wants no labels drops
 * them downstream, but cannot put back ones that were never written. Psalms
 * keeps its own word ("Psalm"). The word can be changed, and "Adjust per book"
 * folds away a row per book: leave it, or pick its word, with the labels it
 * writes its own way listed under it to remove, renumber or go to one at a
 * time (`chapterLabels.fix`). A project with no labels reads numbers only,
 * which is fine; "Add a word" opens the same fix with no word yet.
 */
export function ChapterLabelsDialog(props: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const shell = useShell();
  const [adding, setAdding] = createSignal(false);
  const openChange = (open: boolean): void => {
    if (!open) {
      setAdding(false);
      setOwnWord(undefined);
      setChoices(new Map());
      setTyped(new Map());
    }
    props.onOpenChange(open);
  };
  const books = createMemo((): readonly Row[] => {
    if (!props.open) return [];
    // Read again when the analysis republishes, so a label fixed from here
    // (the dialog stays open) drops out of its book's list.
    shell.findings();
    const project = shell.project();
    if (project === undefined) return [];
    const metadata = metadataOf(project);
    return project.books.flatMap((book) => {
      const held = shell.services.projectAnalysis.analysis(book.id);
      if (Option.isNone(held)) return [];
      const labels = chapterLabelsOf(held.value.analysis);
      return [
        {
          id: book.id,
          name: bookName(book.id, metadata),
          words: [...wordsOf(labels)],
          ...(labels.book === undefined ? {} : { bookWord: labels.book.text }),
          kept: keptAsWritten(labels),
          labeled: labels.labels.some((label) => label.text !== ""),
          labels,
        },
      ];
    });
  });
  /** Every book once any has a label (or a word is being added): a book without one gets the word too. */
  const rows = createMemo(() => (adding() || books().some((row) => row.labeled) ? books() : []));
  const navigate = useNavigate();
  /** Into the book at the label, as Search opens a hit; the dialog closes. */
  const goTo = (row: Row, label: ChapterLabel): void => {
    shell.aim(row.id, label.textFrom, label.textTo, "centre");
    openChange(false);
    void navigate({
      to: "/project/$slug/book/$book",
      params: { slug: shell.slug(), book: encodeURIComponent(row.id) },
    });
  };
  const fix = (row: Row, label: ChapterLabel, action: "renumber" | "remove"): void => {
    runCommand("chapterLabels.fix", { book: row.id, from: label.from, action });
  };

  const [choices, setChoices] = createSignal<ReadonlyMap<BookId, string>>(new Map());
  const [typed, setTyped] = createSignal<ReadonlyMap<BookId, string>>(new Map());
  /** The word typed over the recommended one; `undefined` until Change is used. */
  const [ownWord, setOwnWord] = createSignal<string | undefined>(undefined);
  const word = (): string => (ownWord() ?? mostUsed()?.word ?? "").trim();

  /** Psalms keeps the word it already has ("Psalm"); every other book takes the project's. */
  const ownOf = (row: Row): string | undefined =>
    row.id === "PSA" && row.labeled ? (row.words[0]?.[0] ?? LEAVE) : undefined;
  /** What a row's select shows: what was picked, else what the recommended fix gives it. */
  const choiceOf = (row: Row): string =>
    choices().get(row.id) ?? ownOf(row) ?? (word() === "" ? LEAVE : word());
  const choose = (id: BookId, value: string): void => {
    setChoices(new Map(choices()).set(id, value));
  };
  const type = (id: BookId, value: string): void => {
    setTyped(new Map(typed()).set(id, value));
  };

  const wordFor = (row: Row): string | undefined => {
    const choice = choiceOf(row);
    if (choice === LEAVE) return undefined;
    const word = choice === OTHER ? (typed().get(row.id) ?? "").trim() : choice;
    return word === "" ? undefined : word;
  };

  /** The project's most used word: how many chapters read it, every book summed. */
  const mostUsed = createMemo((): { readonly word: string; readonly count: number } | undefined => {
    const totals = new Map<string, number>();
    // Psalms' own word ("Psalm") is not the project's: it keeps it, and nothing else should take it.
    for (const row of rows())
      if (row.id !== "PSA")
        for (const [word, count] of row.words) totals.set(word, (totals.get(word) ?? 0) + count);
    let best: { word: string; count: number } | undefined;
    for (const [word, count] of totals)
      if (best === undefined || count > best.count) best = { word, count };
    return best;
  });

  const difference = (row: Row): Difference | undefined =>
    row.labeled ? differenceOf(row, ownOf(row) ?? (word() || undefined)) : undefined;
  /** Books to look at first; books already standard fold away below them. */
  const differing = createMemo(() =>
    rows().filter((row) => row.labeled && difference(row) !== undefined),
  );
  const standard = createMemo(() =>
    rows().filter((row) => row.labeled && difference(row) === undefined),
  );
  const wordless = createMemo(() => rows().filter((row) => !row.labeled));
  const consistent = (): boolean => differing().length === 0 && wordless().length === 0;

  const standardize = (): void => {
    const chosen = new Map<BookId, string>();
    for (const row of rows()) {
      const word = wordFor(row);
      if (word !== undefined) chosen.set(row.id, word);
    }
    openChange(false);
    if (chosen.size > 0) runCommand("chapterLabels.standardize", chosen);
  };

  const bookRow = (row: Row) => (
    <div
      class="flex flex-col gap-2 border-t border-surface-border py-3"
      data-chapter-labels-book={row.id}
    >
      <div class="flex items-center justify-between gap-controls">
        <div class="flex min-w-0 flex-col">
          <span
            class={
              row.labeled && difference(row) === undefined
                ? "text-on-surface-secondary"
                : "font-medium"
            }
          >
            {row.name}
          </span>
          <Show when={difference(row)}>
            {(differs) => (
              <span class="text-smallest text-on-surface-warning">
                {differenceText(differs(), row, mostUsed()?.word ?? "")}
              </span>
            )}
          </Show>
        </div>
        <Select
          wrapperClass="w-60 shrink-0"
          aria-label={row.name}
          value={choiceOf(row)}
          onChange={(event) => choose(row.id, event.currentTarget.value)}
        >
          <option value={LEAVE}>{m.chapter_labels_leave()}</option>
          <Show when={word() !== "" && !row.words.some(([own]) => own === word())}>
            <option value={word()}>{word()}</option>
          </Show>
          <For each={row.words}>
            {([word, count]) => (
              <option value={word}>
                {word === row.bookWord
                  ? m.chapter_labels_book_label({ word, count })
                  : m.chapter_labels_word_count({ word, count })}
              </option>
            )}
          </For>
          <option value={OTHER}>{m.chapter_labels_other()}</option>
        </Select>
      </div>
      <Show when={choiceOf(row) === OTHER}>
        <Input
          aria-label={m.chapter_labels_other()}
          placeholder={m.chapter_labels_every_book_placeholder()}
          value={typed().get(row.id) ?? ""}
          onInput={(event) => type(row.id, event.currentTarget.value)}
        />
      </Show>
      <Show when={row.kept.length > 0}>
        <details
          class="group text-on-surface-secondary"
          open={row.kept.some((label) => label.mismatched) || difference(row) === "kept"}
        >
          <summary class="flex cursor-pointer list-none items-center gap-2">
            <ChevronRight
              aria-hidden="true"
              class="size-4 shrink-0 transition-transform group-open:rotate-90"
            />
            <span class="min-w-0 flex-1">{m.chapter_labels_kept({ count: row.kept.length })}</span>
          </summary>
          <ul class="mt-1 flex flex-col gap-1 ps-4">
            <For each={row.kept}>
              {(label) => (
                <li class="flex items-center gap-2">
                  <span class="min-w-0 flex-1">
                    {label.mismatched
                      ? m.chapter_labels_number_differs({
                          chapter: String(label.chapter),
                          text: label.text,
                        })
                      : m.chapter_labels_kept_row({
                          chapter: String(label.chapter),
                          text: label.text,
                        })}
                  </span>
                  <div class="flex shrink-0 items-center gap-1">
                    <Show when={label.mismatched ? renumbered(label) : undefined}>
                      {(change) => (
                        <Button
                          size="sm"
                          variant="secondary"
                          data-testid="chapter-labels-renumber"
                          onClick={() => fix(row, label, "renumber")}
                        >
                          {m.chapter_labels_renumber({ number: change().insert })}
                        </Button>
                      )}
                    </Show>
                    <Button
                      size="sm"
                      variant="tertiary"
                      data-testid="chapter-labels-remove"
                      onClick={() => fix(row, label, "remove")}
                    >
                      {m.chapter_labels_remove()}
                    </Button>
                    <Button
                      size="sm"
                      variant="tertiary"
                      data-testid="chapter-labels-go"
                      onClick={() => goTo(row, label)}
                    >
                      {m.chapter_labels_go()}
                    </Button>
                  </div>
                </li>
              )}
            </For>
          </ul>
        </details>
      </Show>
    </div>
  );

  return (
    <Dialog
      open={props.open}
      onOpenChange={openChange}
      title={m.chapter_labels_title()}
      description={m.chapter_labels_description()}
      class="w-[min(40rem,92vw)]"
      footer={
        <>
          <Button variant="tertiary" onClick={() => openChange(false)}>
            {m.common_cancel()}
          </Button>
          <Button
            variant="primary"
            disabled={
              (choices().size === 0 &&
                (word() === "" || (consistent() && ownWord() === undefined))) ||
              rows().every((row) => wordFor(row) === undefined)
            }
            data-testid="chapter-labels-standardize"
            onClick={standardize}
          >
            {m.chapter_labels_standardize()}
          </Button>
        </>
      }
    >
      <Show
        when={rows().length > 0}
        fallback={
          <div class="flex flex-col items-start gap-3">
            <p class="text-on-surface-secondary">{m.chapter_labels_none()}</p>
            <Button
              variant="secondary"
              data-testid="chapter-labels-add-word"
              onClick={() => setAdding(true)}
            >
              {m.chapter_labels_add_word()}
            </Button>
          </div>
        }
      >
        <div class="flex flex-col gap-2 pb-3" data-testid="chapter-labels-fix">
          <Show
            when={!consistent() || ownWord() !== undefined || word() === ""}
            fallback={
              <p class="text-on-surface-secondary">
                {m.chapter_labels_consistent({ word: word() })}
              </p>
            }
          >
            <Show when={!consistent() && books().some((row) => row.labeled)}>
              <p class="font-medium">{m.chapter_labels_inconsistent()}</p>
            </Show>
            <Show
              when={ownWord() !== undefined || word() === ""}
              fallback={
                <p class="flex flex-wrap items-center gap-x-2">
                  <span>{m.chapter_labels_use_word({ word: word() })}</span>
                  <Button
                    size="sm"
                    variant="tertiary"
                    data-testid="chapter-labels-change-word"
                    onClick={() => setOwnWord(word())}
                  >
                    {m.chapter_labels_change_word()}
                  </Button>
                </p>
              }
            >
              <Input
                aria-label={m.chapter_labels_word()}
                placeholder={m.chapter_labels_every_book_placeholder()}
                value={ownWord() ?? ""}
                onInput={(event) => setOwnWord(event.currentTarget.value)}
              />
            </Show>
            <p class="text-small text-on-surface-tertiary">{m.chapter_labels_adjust_hint()}</p>
          </Show>
        </div>
        <details class="group border-t border-surface-border" data-testid="chapter-labels-books">
          <summary class="flex cursor-pointer list-none items-center gap-2 py-3 text-small text-on-surface-secondary">
            <ChevronRight
              aria-hidden="true"
              class="size-4 shrink-0 transition-transform group-open:rotate-90"
            />
            {m.chapter_labels_adjust()}
          </summary>
          <div class="max-h-[50vh] overflow-y-auto">
            <For each={differing()}>{bookRow}</For>
            <Show when={wordless().length > 0}>
              <p class="pt-4 pb-1 text-smallest font-medium text-on-surface-tertiary">
                {m.chapter_labels_without_word()}
              </p>
              <For each={wordless()}>{bookRow}</For>
            </Show>
            <Show when={standard().length > 0}>
              <p class="pt-4 pb-1 text-smallest font-medium text-on-surface-tertiary">
                {m.chapter_labels_already_standard({ count: standard().length, word: word() })}
              </p>
              <For each={standard()}>{bookRow}</For>
            </Show>
          </div>
        </details>
      </Show>
    </Dialog>
  );
}
