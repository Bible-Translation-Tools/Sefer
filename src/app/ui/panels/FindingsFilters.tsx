import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { bookName } from "@wycliffeassociates/sefer-text/location/bookName";
import Search from "lucide-solid/icons/search";
import { Show, createEffect, createSignal, untrack } from "solid-js";

import { m } from "#app/paraglide/messages";
import type { Facet, Facets, FindingsFilter } from "#core/findings/filter";
import type { Producer, Severity } from "#core/findings/finding";

import { useShell } from "../../ProjectContext";
import {
  Badge,
  BookScope,
  Input,
  MultiSelect,
  scopeBooks,
  ToggleGroup,
  cx,
  severityTone,
  type BookScopeKind,
} from "../primitives";
import { metadataOf } from "../workspace/project";
import { codeLabel, producerLabel } from "./findingLabels";
import { chosen, narrowed, toggled, type FindingsFilterState } from "./findingsFilter";

const countOf = <T,>(rows: readonly Facet<T>[], value: T): number =>
  rows.find((row) => row.value === value)?.count ?? 0;

export interface FindingsFiltersProps {
  readonly state: FindingsFilterState;
  readonly facets: Facets;
  readonly books: readonly BookId[];
  readonly class?: string;
}

const some = (kept: number, total: number): string =>
  kept >= total ? m.findings_all() : m.common_kept_of_total({ kept, total });

const narrowedSummary = (held: readonly string[] | null, total: number): string =>
  held === null ? m.findings_all() : m.common_kept_of_total({ kept: held.length, total });

const byText = (value: string, query: string): boolean =>
  value.toLowerCase().includes(query.toLowerCase());

function SeverityToggle(props: FindingsFiltersProps) {
  return (
    <ToggleGroup
      label={m.findings_severity()}
      items={props.facets.severities.map((facet: Facet<Severity>) => ({
        value: facet.value,
        label: m.findings_severity_name({ severity: facet.value }),
        adornment: <Badge tone={severityTone(facet.value)}>{facet.count}</Badge>,
      }))}
      pressed={(value) => props.state.filter().severities.includes(value)}
      onToggle={(value) =>
        props.state.update({ severities: toggled(props.state.filter().severities, value) })
      }
    />
  );
}

/** Most findings first, as the codes are listed; a facet's own order breaks ties. */
const byCount = <T,>(rows: readonly Facet<T>[]): readonly Facet<T>[] =>
  [...rows].sort((a, b) => b.count - a.count);

function ProducerSelect(props: FindingsFiltersProps) {
  const filter = (): FindingsFilter => props.state.filter();
  return (
    <MultiSelect
      id="producer"
      label={m.findings_producer()}
      summary={some(filter().producers.length, props.facets.producers.length)}
      narrowed={filter().producers.length < props.facets.producers.length}
      items={byCount(props.facets.producers)}
      key={(facet: Facet<Producer>) => facet.value}
      match={(facet, query) => byText(producerLabel(facet.value), query)}
      selected={(facet) => filter().producers.includes(facet.value)}
      onToggle={(facet) =>
        props.state.update({ producers: toggled(filter().producers, facet.value) })
      }
      onSelectMany={(chosen) =>
        props.state.update({ producers: chosen.map((facet) => facet.value) })
      }
    >
      {(facet) => (
        <>
          <span class="flex-1">{producerLabel(facet.value)}</span>
          <Badge>{facet.count}</Badge>
        </>
      )}
    </MultiSelect>
  );
}

function CodeSelect(props: FindingsFiltersProps) {
  const filter = (): FindingsFilter => props.state.filter();
  return (
    <MultiSelect
      id="code"
      label={m.findings_codes()}
      summary={narrowedSummary(filter().codes, props.facets.codes.length)}
      narrowed={filter().codes !== null}
      items={props.facets.codes}
      key={(facet: Facet<string>) => facet.value}
      match={(facet, query) => byText(codeLabel(facet.value), query) || byText(facet.value, query)}
      selected={(facet) => chosen(filter().codes, facet.value)}
      onToggle={(facet) => props.state.update({ codes: narrowed(filter().codes, facet.value) })}
      onSelectMany={(chosen) =>
        props.state.update({
          // Every code is `null`, so a code that turns up later is shown too.
          codes:
            chosen.length >= props.facets.codes.length ? null : chosen.map((facet) => facet.value),
        })
      }
    >
      {(facet) => (
        <>
          <span class="flex-1 truncate" title={facet.value}>
            {codeLabel(facet.value)}
          </span>
          <Badge>{facet.count}</Badge>
        </>
      )}
    </MultiSelect>
  );
}

const createScope = (props: FindingsFiltersProps, filter: () => FindingsFilter) => {
  const shell = useShell();
  const [kind, setKind] = createSignal<BookScopeKind>(
    untrack(() => (filter().books === null ? "project" : "custom")),
    { name: "findingsScope" },
  );
  const [custom, setCustom] = createSignal<readonly BookId[]>(
    untrack(() => filter().books ?? []),
    {
      name: "findingsCustomBooks",
    },
  );
  const thisBook = (): BookId | undefined => {
    const project = shell.project();
    return (
      shell.focused()?.id ??
      (project === undefined ? undefined : shell.lastLocation(project.root)?.bookId)
    );
  };
  createEffect(
    () => ({ kind: kind(), custom: custom(), focused: thisBook(), books: props.books }),
    (now) => {
      const books = scopeBooks(now.kind, now.books, now.focused, now.custom) ?? null;
      untrack(() => props.state.update({ books }));
    },
  );

  return { kind, setKind, custom, setCustom, thisBook };
};

export function FindingsFilters(props: FindingsFiltersProps) {
  const filter = (): FindingsFilter => props.state.filter();
  const shell = useShell();
  const nameOf = (bookId: BookId): string => bookName(bookId, metadataOf(shell.project()));

  const { kind, setKind, custom, setCustom, thisBook } = createScope(props, filter);

  return (
    <div
      class={cx("flex flex-wrap items-center gap-2", props.class)}
      aria-label={m.findings_filters()}
      data-findings-filters
    >
      <SeverityToggle state={props.state} facets={props.facets} books={props.books} />

      <ProducerSelect state={props.state} facets={props.facets} books={props.books} />

      <BookScope
        value={kind()}
        onChange={setKind}
        books={props.books.map((id) => ({
          id,
          name: nameOf(id),
          count: countOf(props.facets.books, id),
        }))}
        custom={custom()}
        onCustom={setCustom}
        hasFocused={thisBook() !== undefined}
      />

      <Show when={props.facets.codes.length > 0}>
        <CodeSelect state={props.state} facets={props.facets} books={props.books} />
      </Show>

      <Input
        type="search"
        size="sm"
        wrapperClass="min-w-40 flex-1"
        icon={<Search />}
        aria-label={m.findings_filter_findings()}
        placeholder={m.findings_filter_by_text()}
        value={filter().text}
        onInput={(event) => props.state.update({ text: event.currentTarget.value })}
      />
    </div>
  );
}
