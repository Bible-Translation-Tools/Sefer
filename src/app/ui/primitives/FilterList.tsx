import type { JSX } from "@solidjs/web";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@ui-sdk/solid/command";
import { For, createMemo, createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";

export interface FilterListProps<T> {
  readonly items: readonly T[];
  readonly match: (item: T, query: string) => boolean;
  readonly key: (item: T) => string;
  readonly children: (item: T) => JSX.Element;
  readonly onPick: (item: T, query: string) => void;
  readonly current?: string;
  readonly placeholder?: string;
  readonly onQuery?: (query: string) => void;
  readonly searching?: boolean;
  readonly label: string;
}

/**
 * A list you can type at, on ui-sdk's Command: the filter box keeps focus,
 * the arrows move a highlight through the rows that match, Enter picks the
 * highlighted one (the first until the arrows move). Which rows match is the
 * caller's `match`, handed to Command as its `filter`; the rows keep their
 * order.
 */
export function FilterList<T>(props: FilterListProps<T>) {
  const [query, setQuery] = createSignal("", { name: "filterListQuery" });
  const byKey = createMemo(() => new Map(props.items.map((item) => [props.key(item), item])));

  const retype = (value: string): void => {
    setQuery(value);
    props.onQuery?.(value.trim());
  };

  return (
    <Command
      query={query()}
      onQueryChange={(next) => retype(next)}
      filter={(entry, text) => {
        const item = byKey().get(String(entry.value));
        return item !== undefined && (text.trim() === "" || props.match(item, text.trim()));
      }}
      autoHighlight
      onAction={(value) => {
        const item = byKey().get(value);
        if (item !== undefined) props.onPick(item, query().trim());
      }}
      class="flex min-h-0 flex-col gap-2"
    >
      <CommandInput
        autofocus
        aria-label={props.label}
        placeholder={props.placeholder ?? m.common_filter()}
        class="h-7 w-full shrink-0 rounded-md border border-surface-border bg-surface-primary px-2.5 text-smallest text-on-surface-primary transition-colors placeholder:text-on-surface-tertiary hover:border-brand/40 focus:border-brand focus:outline-none"
      />
      <CommandEmpty class="hidden px-2 py-3 text-center text-smallest text-on-surface-tertiary data-empty:block">
        {props.searching === true
          ? m.common_searching()
          : m.common_nothing_matches_query({ query: query() })}
      </CommandEmpty>
      <CommandList class="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        <For each={props.items}>
          {(item) => (
            <CommandItem
              value={props.key(item)}
              label={props.key(item)}
              data-testid={`filter-row-${props.key(item)}`}
              data-current={props.key(item) === props.current ? "" : undefined}
              class="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-start text-small text-on-surface-primary transition-colors data-current:bg-brand-light data-current:font-semibold data-current:text-brand data-highlighted:bg-surface-secondary"
            >
              {props.children(item)}
            </CommandItem>
          )}
        </For>
      </CommandList>
    </Command>
  );
}
