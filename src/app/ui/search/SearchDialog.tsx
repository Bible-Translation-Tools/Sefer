import { useNavigate } from "@tanstack/solid-router";
import { Option, Result } from "effect";
import SearchIcon from "lucide-solid/icons/search";
import { For, Show, createMemo, createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";
import type {
  FindingQuery,
  FindingQueryClass,
  FindingQueryPart,
  FindingQueryPurpose,
} from "#core/galley";
import { createReadings, type Readings } from "#core/search/reading";
import * as Search from "#core/search/search";

import { uiLocale } from "../../locale";
import { useShell } from "../../ProjectContext";
import { Dialog, IconButton, Kbd, cx } from "../primitives";

const SHOWN = 200;

const PREVIEW_WIDTH = 400;

// The engine also offers "others" (any other form the project writes); the
// dialog does not show it. These checks ask whether the project is
// consistent about this one form, so the answer is where it occurs and, when
// there is one, what it should read instead; a "usually" column answers a
// question nobody asked.
const PURPOSES: readonly ("this" | "alternative")[] = ["this", "alternative"];

const heading = (purpose: FindingQueryPurpose): string =>
  purpose === "alternative" ? m.search_instead() : m.search_here();

const visible = (escape: string, hex: string): string => {
  const mark = String.fromCodePoint(Number.parseInt(hex, 16));
  return /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u.test(mark) ? mark : escape;
};

const source = (query: FindingQuery): string =>
  query.kind === "literal" ? query.needle : query.source.replace(/\\u\{([0-9a-f]+)\}/giu, visible);

const partsOf = (query: FindingQuery): readonly FindingQueryPart[] =>
  query.kind === "literal" ? [{ text: query.needle }] : query.shape;

const classWord = (name: FindingQueryClass): string => {
  switch (name) {
    case "letter":
      return m.search_a_letter();
    case "digit":
      return m.search_a_digit();
    case "space":
      return m.search_a_space();
    case "punctuation":
      return m.search_a_punctuation_mark();
    case "capital":
      return m.search_a_capital();
    case "lowercase":
      return m.search_a_lowercase_letter();
  }
};

const plain = (query: FindingQuery): string =>
  partsOf(query)
    .map((part) => ("text" in part ? `“${part.text}”` : classWord(part.class)))
    .join(" + ");

function Shape(props: { readonly query: FindingQuery }) {
  return (
    <span class="inline-flex flex-wrap items-baseline gap-1">
      <For each={partsOf(props.query)}>
        {(part) =>
          "text" in part ? (
            <Kbd>{part.text}</Kbd>
          ) : (
            <span class="text-small text-on-surface-secondary italic">{classWord(part.class)}</span>
          )
        }
      </For>
    </span>
  );
}

export function SearchDialog(props: {
  readonly queries: readonly FindingQuery[];
  /** Opened from elsewhere (a menu row) instead of its own search button. */
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
}) {
  const [held, setHeld] = createSignal(false, { name: "searchDialogOpen" });
  const open = (): boolean => props.open ?? held();
  const setOpen = (next: boolean): void => {
    setHeld(next);
    props.onOpenChange?.(next);
  };

  // Where this form occurs, beside what it should read when the finding has an
  // alternative; with none, the one list of where it occurs.
  const columns = createMemo(
    () =>
      PURPOSES.flatMap((purpose) => {
        const queries = props.queries.filter((query) => query.purpose === purpose);
        return queries.length === 0 ? [] : [{ purpose, queries }];
      }),
    { name: "searchDialogColumns" },
  );

  const form = (): string => {
    const here = props.queries.find((query) => query.purpose === "this");
    return here === undefined ? "" : plain(here);
  };

  return (
    <Show when={columns().some((column) => column.purpose === "this")}>
      <Show when={props.open === undefined}>
        <IconButton
          size="sm"
          label={m.search_search_the_project_for_form({ form: form() })}
          icon={<SearchIcon />}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        />
      </Show>
      <Dialog
        open={open()}
        onOpenChange={setOpen}
        title={m.search_form_in_the_project({ form: form() })}
        class={columns().length > 1 ? "w-[min(90rem,95vw)]" : "w-[min(56rem,92vw)]"}
      >
        <Show when={open()}>
          <Results columns={columns()} onGo={() => setOpen(false)} />
        </Show>
      </Dialog>
    </Show>
  );
}

interface ColumnOf {
  readonly purpose: FindingQueryPurpose;
  readonly queries: readonly FindingQuery[];
}

function Results(props: { readonly columns: readonly ColumnOf[]; readonly onGo: () => void }) {
  const shell = useShell();
  const readings = createReadings(shell.services.galley);

  return (
    <div
      class={cx(
        "grid gap-4 md:divide-x md:divide-surface-border",
        props.columns.length > 1 && "md:grid-cols-2",
      )}
    >
      <For each={props.columns}>
        {(column) => (
          <section
            class="flex min-w-0 flex-col gap-4 md:not-first:ps-4"
            data-search-column={column.purpose}
          >
            <Show when={props.columns.length > 1}>
              <h3 class="text-smallest font-medium tracking-wide text-on-surface-tertiary uppercase">
                {heading(column.purpose)}
              </h3>
            </Show>
            <For each={column.queries}>
              {(query) => (
                <Hits
                  query={query}
                  share={column.queries.length}
                  readings={readings}
                  onGo={props.onGo}
                />
              )}
            </For>
          </section>
        )}
      </For>
    </div>
  );
}

const findHits = (
  shell: ReturnType<typeof useShell>,
  props: { readonly query: FindingQuery; readonly readings: Readings },
): readonly Search.Hit[] => {
  const analysisOf = (id: string) =>
    Option.getOrUndefined(shell.services.projectAnalysis.analysis(id))?.analysis;
  const project = shell.project();
  if (project === undefined) return [];
  const options = { analysisOf, previewWidth: PREVIEW_WIDTH };
  const query = props.query;
  if (query.kind === "literal") {
    const found = shell.services.galley.findAll(
      { text: query.needle, caseSensitive: query.caseSensitive, wholeWord: query.wholeWord },
      "targets",
    );
    return Search.fromEngine(props.readings, project.books, found, options);
  }
  const held = Search.findInReading(
    props.readings,
    project.books,
    { text: query.source, regex: true, unicode: query.flags === "u", caseSensitive: true },
    options,
  );
  return Result.isSuccess(held) ? held.success : [];
};

interface HitRowProps {
  readonly hit: Search.Hit;
  readonly place: string;
  readonly onGo: () => void;
}

function HitRow(props: HitRowProps) {
  return (
    <li>
      <button
        type="button"
        class="grid w-full cursor-pointer grid-cols-[7rem_1fr] gap-3 rounded-md px-2 py-1.5 text-start hover:bg-surface-secondary"
        onClick={() => props.onGo()}
      >
        <span class="text-smallest font-medium text-on-surface-secondary">{props.place}</span>
        {/* Scripture as written: the button's Title Case would hide a lowercase "jesus". */}
        <span class="min-w-0 text-small break-words" data-keep-case>
          {props.hit.preview.slice(0, props.hit.previewMatch.from)}
          <mark class="rounded-xs bg-surface-highlight px-0.5 text-on-surface-highlight">
            {props.hit.preview.slice(props.hit.previewMatch.from, props.hit.previewMatch.to)}
          </mark>
          {props.hit.preview.slice(props.hit.previewMatch.to)}
        </span>
      </button>
    </li>
  );
}

function Hits(props: {
  readonly query: FindingQuery;
  readonly share: number;
  readonly readings: Readings;
  readonly onGo: () => void;
}) {
  const shell = useShell();
  const navigate = useNavigate();

  const hits = createMemo((): readonly Search.Hit[] => findHits(shell, props), {
    name: "searchDialogHits",
  });

  const place = (hit: Search.Hit): string =>
    hit.address === undefined ? hit.bookId : shell.location.label(hit.address);

  const go = (hit: Search.Hit): void => {
    shell.aim(hit.bookId, hit.from, hit.to);
    props.onGo();
    void navigate({
      to: "/project/$slug/book/$book",
      params: { slug: shell.slug(), book: encodeURIComponent(hit.bookId) },
    });
  };

  return (
    <div class="flex min-w-0 flex-col gap-2">
      <p class="flex items-baseline gap-2">
        <span class="min-w-0 break-all" title={source(props.query)}>
          <Shape query={props.query} />
        </span>
        <Show when={props.query.kind === "literal" && props.query.wholeWord}>
          <span class="text-smallest text-on-surface-tertiary">{m.search_whole_word()}</span>
        </Show>
        <span class="ms-auto tabular-nums text-on-surface-secondary">
          {hits().length.toLocaleString(uiLocale())}
        </span>
      </p>
      <Show
        when={hits().length > 0}
        fallback={<p class="text-small text-on-surface-tertiary">{m.search_none_found()}</p>}
      >
        <ul
          class="scrollbar-subtle -mx-2 flex flex-col overflow-y-auto"
          style={{ "max-height": `calc(62vh / ${props.share})` }}
        >
          <For each={hits().slice(0, SHOWN)}>
            {(hit) => <HitRow hit={hit} place={place(hit)} onGo={() => go(hit)} />}
          </For>
        </ul>
        <Show when={hits().length > SHOWN}>
          <p class="text-smallest text-on-surface-tertiary">
            {m.search_the_first_shown_of_count({
              shown: SHOWN,
              count: hits().length.toLocaleString(uiLocale()),
            })}
          </p>
        </Show>
      </Show>
    </div>
  );
}
