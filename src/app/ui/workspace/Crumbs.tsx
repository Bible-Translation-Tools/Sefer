import type { JSX } from "@solidjs/web";
import { fold } from "@wycliffeassociates/scripture-kitchen/canon";
import ChevronDown from "lucide-solid/icons/chevron-down";
import ChevronUp from "lucide-solid/icons/chevron-up";
import ListTree from "lucide-solid/icons/list-tree";
import { Show, createMemo, createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";

import { FilterList, IconButton, Popover } from "../primitives";

export interface CrumbBook {
  readonly id: string;
  readonly name: string;
  readonly count?: number;
}

export interface CrumbChapter {
  readonly ordinal: number;
  readonly label: string;
  readonly intro: boolean;
  readonly count?: number;
}

export interface CrumbsProps {
  readonly book: string;
  readonly books: () => readonly CrumbBook[];
  readonly currentBook: string | undefined;
  readonly matchBook?: (book: CrumbBook, query: string) => boolean;
  readonly onBook: (book: CrumbBook, query: string) => void;
  readonly chapter: string;
  readonly chapters: () => readonly CrumbChapter[];
  readonly currentChapter: number | undefined;
  readonly onChapter: (ordinal: number) => void;
  readonly step?: {
    readonly onPrevious: () => void;
    readonly onNext: () => void;
    readonly first: boolean;
    readonly last: boolean;
  };
  readonly end?: JSX.Element;
}

export function LocationStrip(props: {
  readonly children: JSX.Element;
  readonly testId?: string;
  readonly class?: string;
}) {
  return (
    <div
      data-testid={props.testId}
      class={[
        "sticky top-0 z-20 flex items-center gap-1 border-b border-surface-border bg-surface-primary px-3 py-1",
        props.class,
      ]}
    >
      {props.children}
    </div>
  );
}

const crumb =
  "cursor-pointer truncate rounded px-1 py-0.5 text-smallest font-medium text-on-surface-secondary transition-colors hover:bg-surface-secondary hover:text-on-surface-primary";

function Count(props: { readonly count: number | undefined }) {
  return (
    <Show when={props.count}>
      {(count) => (
        <span class="ms-auto shrink-0 text-smallest text-on-surface-tertiary tabular-nums">
          {count()}
        </span>
      )}
    </Show>
  );
}

function BookCrumb(props: {
  readonly crumbs: CrumbsProps;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  return (
    <Popover
      label={m.common_books()}
      side="bottom"
      align="start"
      class="flex max-h-[60vh] w-64 flex-col p-2"
      open={props.open}
      onOpenChange={props.onOpenChange}
      trigger={
        <button type="button" data-testid="location-book" class={crumb}>
          {/* A book's name is the translator's (or canon's): never Title Cased. */}
          <span data-keep-case>{props.crumbs.book}</span>
        </button>
      }
    >
      <FilterList
        label={m.workspace_filter_books()}
        placeholder={m.workspace_book_or_code()}
        items={props.crumbs.books()}
        current={props.crumbs.currentBook}
        key={(book) => book.id}
        match={(book, query) => {
          const needle = fold(query);
          return (
            fold(book.name).includes(needle) ||
            book.id.toLowerCase().includes(needle) ||
            props.crumbs.matchBook?.(book, query) === true
          );
        }}
        onPick={(book, query) => {
          props.onOpenChange(false);
          props.crumbs.onBook(book, query);
        }}
      >
        {(book) => (
          <>
            <span class="w-9 shrink-0 font-mono text-smallest text-on-surface-tertiary">
              {book.id}
            </span>
            <span class="truncate" data-keep-case>
              {book.name}
            </span>
            <Count count={book.count} />
          </>
        )}
      </FilterList>
    </Popover>
  );
}

function ChapterCrumb(props: {
  readonly crumbs: CrumbsProps;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly rows: readonly CrumbChapter[];
}) {
  return (
    <Popover
      label={m.workspace_outline()}
      side="bottom"
      align="start"
      class="flex max-h-[60vh] w-56 flex-col p-2"
      open={props.open}
      onOpenChange={props.onOpenChange}
      trigger={
        <button
          type="button"
          data-testid="location-chapter"
          class={["inline-flex items-center gap-1", crumb]}
        >
          {props.crumbs.chapter}
          <ListTree size={12} aria-hidden="true" />
        </button>
      }
    >
      <FilterList
        label={m.workspace_filter_chapters()}
        placeholder={m.workspace_chapter()}
        items={props.rows}
        current={
          props.crumbs.currentChapter === undefined
            ? undefined
            : String(props.crumbs.currentChapter)
        }
        key={(row) => String(row.ordinal)}
        match={(row, query) => fold(row.label).startsWith(fold(query))}
        onPick={(row) => {
          props.onOpenChange(false);
          props.crumbs.onChapter(row.ordinal);
        }}
      >
        {(row) => (
          <>
            <span data-testid={`outline-${row.intro ? "intro" : row.label}`}>
              {row.intro ? row.label : m.common_chapter_label({ label: row.label })}
            </span>
            <Count count={row.count} />
          </>
        )}
      </FilterList>
    </Popover>
  );
}

function StepButtons(props: { readonly step: CrumbsProps["step"] }) {
  return (
    <Show when={props.step}>
      {(step) => (
        <>
          <IconButton
            size="sm"
            data-testid="location-previous"
            label={m.workspace_previous_chapter()}
            tooltipSide="bottom"
            icon={<ChevronUp />}
            disabled={step().first}
            onClick={() => step().onPrevious()}
          />
          <IconButton
            size="sm"
            data-testid="location-next"
            label={m.workspace_next_chapter()}
            tooltipSide="bottom"
            icon={<ChevronDown />}
            disabled={step().last}
            onClick={() => step().onNext()}
          />
        </>
      )}
    </Show>
  );
}

export function Crumbs(props: CrumbsProps) {
  const [outline, setOutline] = createSignal(false, { name: "crumbOutlineOpen" });
  const [picking, setPicking] = createSignal(false, { name: "crumbBookOpen" });
  const rows = createMemo(() => (outline() ? props.chapters() : []), { name: "crumbRows" });

  return (
    <>
      <BookCrumb crumbs={props} open={picking()} onOpenChange={setPicking} />

      <Show when={props.chapter !== ""}>
        <span aria-hidden="true" class="text-smallest text-on-surface-tertiary">
          ·
        </span>

        <ChapterCrumb crumbs={props} open={outline()} onOpenChange={setOutline} rows={rows()} />
      </Show>

      <span class="ms-auto flex items-center gap-0.5">
        <StepButtons step={props.step} />
        {props.end}
      </span>
    </>
  );
}
