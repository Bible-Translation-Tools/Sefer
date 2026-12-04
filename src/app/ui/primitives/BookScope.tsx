import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { testamentOf } from "@wycliffeassociates/sefer-text/location/bookName";
import { Show } from "solid-js";

import { m } from "#app/paraglide/messages";

import { Badge } from "./Badge";
import { MultiSelect } from "./MultiSelect";
import { SegmentedControl } from "./SegmentedControl";

export type BookScopeKind = "book" | "project" | "ot" | "nt" | "custom";

export interface BookScopeRow {
  readonly id: BookId;
  readonly name: string;
  readonly count?: number;
}

export const scopeBooks = (
  kind: BookScopeKind,
  books: readonly BookId[],
  focused: BookId | undefined,
  custom: readonly BookId[],
): readonly BookId[] | undefined => {
  if (kind === "book") return focused === undefined ? undefined : [focused];
  if (kind === "ot" || kind === "nt") return books.filter((id) => testamentOf(id) === kind);
  if (kind === "custom") return custom;
  return undefined;
};

export interface BookScopeProps {
  readonly value: BookScopeKind;
  readonly onChange: (kind: BookScopeKind) => void;
  readonly books: readonly BookScopeRow[];
  readonly custom: readonly BookId[];
  readonly onCustom: (books: readonly BookId[]) => void;
  readonly hasFocused: boolean;
  readonly disabled?: boolean;
}

export function BookScope(props: BookScopeProps) {
  const ids = (): readonly BookId[] => props.books.map((row) => row.id);
  const splits = (): boolean =>
    props.books.some((row) => testamentOf(row.id) === "ot") &&
    props.books.some((row) => testamentOf(row.id) === "nt");
  const off = (): boolean => props.disabled === true;
  // With counts (Findings), most first, like every other pick-list there; without, in canon order.
  const rows = (): readonly BookScopeRow[] =>
    props.books.some((row) => row.count !== undefined)
      ? [...props.books].sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
      : props.books;

  return (
    <div class="flex flex-wrap items-center gap-2">
      <SegmentedControl<BookScopeKind>
        size="sm"
        label={m.common_scope()}
        value={props.value}
        onChange={(next) => props.onChange(next)}
        items={[
          { value: "book", label: m.common_this_book(), disabled: !props.hasFocused || off() },
          { value: "project", label: m.common_whole_project(), disabled: off() },
          ...(splits()
            ? [
                { value: "ot" as const, label: m.common_ot(), disabled: off() },
                { value: "nt" as const, label: m.common_nt(), disabled: off() },
              ]
            : []),
          { value: "custom", label: m.common_custom(), disabled: off() },
        ]}
      />
      <Show when={props.value === "custom"}>
        <MultiSelect
          id="scope-books"
          label={m.common_books()}
          summary={
            props.custom.length === 0
              ? m.common_none()
              : props.custom.length >= props.books.length
                ? m.findings_all()
                : m.common_kept_of_total({ kept: props.custom.length, total: props.books.length })
          }
          narrowed={props.custom.length > 0}
          items={rows()}
          key={(row: BookScopeRow) => row.id}
          match={(row, query) =>
            `${row.id} ${row.name}`.toLowerCase().includes(query.toLowerCase())
          }
          selected={(row) => props.custom.includes(row.id)}
          onToggle={(row) => {
            const held = props.custom;
            props.onCustom(
              held.includes(row.id)
                ? held.filter((id) => id !== row.id)
                : ids().filter((id) => id === row.id || held.includes(id)),
            );
          }}
          onSelectMany={(chosen) => props.onCustom(chosen.map((row) => row.id))}
        >
          {(row) => (
            <>
              <span class="flex-1" data-keep-case>
                {row.name}
              </span>
              <Show when={row.count !== undefined}>
                <Badge>{row.count}</Badge>
              </Show>
            </>
          )}
        </MultiSelect>
      </Show>
    </div>
  );
}
