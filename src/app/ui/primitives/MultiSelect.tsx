import type { JSX } from "@solidjs/web";
import {
  Select,
  SelectContent,
  SelectEmpty,
  SelectInput,
  SelectItem,
  SelectList,
  SelectSelectAll,
  SelectTrigger,
} from "@ui-sdk/solid/select";
import Check from "lucide-solid/icons/check";
import ChevronDown from "lucide-solid/icons/chevron-down";
import { For, Show, createMemo, createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";

import { CheckMark } from "./CheckMark";
import { cx } from "./cx";

export interface MultiSelectProps<T> {
  readonly items: readonly T[];
  readonly key: (item: T) => string;
  readonly children: (item: T) => JSX.Element;
  readonly selected: (item: T) => boolean;
  readonly onToggle: (item: T) => void;
  /**
   * The whole selection after the popup's "Select all" row, which picks (or,
   * once they are all picked, clears) every row the filter shows. Multiple
   * only; without it there is no such row.
   */
  readonly onSelectMany?: (chosen: readonly T[]) => void;
  readonly label: string;
  readonly summary: string;
  readonly narrowed: boolean;
  readonly match?: (item: T, query: string) => boolean;
  readonly placeholder?: string;
  readonly id?: string;
  readonly single?: boolean;
  /**
   * The trigger: `chip` (default) is a filter bar's chip, the label and the
   * summary; `field` is a full-width field showing `trigger`, or the summary.
   */
  readonly look?: "chip" | "field";
  /** What a `field` trigger shows, instead of the summary. */
  readonly trigger?: JSX.Element;
  readonly testId?: string;
  readonly empty?: string;
  readonly onOpen?: () => void;
}

const CHIP = [
  "inline-flex items-center gap-1.5 rounded-md border border-surface-border bg-surface-primary",
  "px-2.5 py-1.5 text-smallest font-medium text-on-surface-secondary cursor-pointer",
  "hover:bg-surface-secondary hover:text-on-surface-primary transition-colors",
  "data-narrowed:border-brand data-narrowed:bg-brand-light data-narrowed:text-brand",
].join(" ");

const FIELD = [
  "flex h-12 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border",
  "border-surface-border bg-surface-primary ps-3 pe-3 text-small text-on-surface-primary",
  "transition-colors hover:border-brand/40 focus:border-brand",
].join(" ");

const ROW = [
  "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-small",
  "text-on-surface-primary transition-colors data-highlighted:bg-surface-secondary",
].join(" ");

/**
 * A list to pick from in a popup, on ui-sdk's Select: one item (`single`), or
 * several, each row a drawn checkbox. With `match` the popup opens on a
 * filter box, which keeps focus while the arrows move through the rows;
 * without it the list takes focus. With `onSelectMany`, a "Select all" row
 * first, which clears the rows showing once they are all picked. The Findings "Codes"
 * picker is the shape every multi-select keeps: filter box, a box per row,
 * a count per row (the caller's `children`), a summary on the trigger.
 */
export function MultiSelect<T>(props: MultiSelectProps<T>) {
  const [query, setQuery] = createSignal("", { name: "multiSelectQuery" });
  const byKey = createMemo(() => new Map(props.items.map((item) => [props.key(item), item])));
  const chosen = (): string[] => props.items.filter(props.selected).map(props.key);

  const pickOne = (next: string | null): void => {
    const item = next === null ? undefined : byKey().get(next);
    if (item !== undefined) props.onToggle(item);
  };
  const pickMany = (next: readonly string[]): void => {
    const after = new Set(next);
    const changed = props.items.filter(
      (item) => props.selected(item) !== after.has(props.key(item)),
    );
    // One row is a press on it; more is "Select all", which ui-sdk applies to every row showing.
    const [only] = changed;
    if (changed.length === 1 && only !== undefined) props.onToggle(only);
    else if (changed.length > 1)
      props.onSelectMany?.(props.items.filter((item) => after.has(props.key(item))));
  };
  const filter = (item: { readonly value: unknown }, text: string): boolean => {
    const held = byKey().get(String(item.value));
    return held !== undefined && (props.match?.(held, text.trim()) ?? true);
  };
  const opened = (open: boolean): void => {
    if (open) props.onOpen?.();
  };
  // The filter box takes focus once the popup is up, as the Codes picker always
  // did: ui-sdk would leave it on the first chosen row, and there every row starts chosen.
  let search: HTMLInputElement | undefined;
  const settled = (open: boolean): void => {
    if (open) search?.focus();
  };
  const holdSearch = (input: HTMLInputElement | undefined): void => {
    search = input;
  };

  // Two roots, because ui-sdk types `multiple` apart: one value or a list of them.
  return (
    <Show
      when={props.single === true}
      fallback={
        <Select
          multiple
          modal={false}
          value={chosen()}
          onValueChange={pickMany}
          query={query()}
          onQueryChange={(next) => setQuery(next)}
          filter={filter}
          onOpenChange={opened}
          onOpenChangeComplete={settled}
        >
          <Parts {...props} query={query()} search={holdSearch} />
        </Select>
      }
    >
      <Select
        modal={false}
        value={chosen()[0] ?? null}
        onValueChange={pickOne}
        query={query()}
        onQueryChange={(next) => setQuery(next)}
        filter={filter}
        onOpenChange={opened}
        onOpenChangeComplete={settled}
      >
        <Parts {...props} query={query()} search={holdSearch} />
      </Select>
    </Show>
  );
}

/** The trigger and the popup, the same under either root. */
function Parts<T>(
  props: MultiSelectProps<T> & {
    readonly query: string;
    readonly search: (input: HTMLInputElement | undefined) => void;
  },
) {
  return (
    <>
      <SelectTrigger
        data-filter-group={props.id}
        data-narrowed={props.narrowed ? "" : undefined}
        data-testid={props.testId}
        aria-label={props.label}
        class={props.look === "field" ? FIELD : CHIP}
      >
        <Show
          when={props.look === "field"}
          fallback={
            <>
              {props.label}
              <span class="text-on-surface-tertiary">{props.summary}</span>
              <ChevronDown size={13} aria-hidden="true" />
            </>
          }
        >
          <span class="truncate">{props.trigger ?? props.summary}</span>
          <ChevronDown aria-hidden="true" class="size-5 text-on-surface-tertiary" />
        </Show>
      </SelectTrigger>
      <SelectContent
        aria-label={props.label}
        side="bottom"
        align="start"
        sideOffset={8}
        collisionPadding={8}
        class={cx(
          "flex max-h-(--available-height) w-72 flex-col gap-2 rounded-lg border border-surface-border",
          "bg-surface-primary p-3 text-small text-on-surface-primary shadow-large",
        )}
      >
        <Show when={props.match !== undefined}>
          <SelectInput
            ref={(input: HTMLInputElement) => props.search(input)}
            aria-label={props.label}
            placeholder={props.placeholder ?? m.common_filter()}
            class="h-7 w-full shrink-0 rounded-md border border-surface-border bg-surface-primary px-2.5 text-smallest text-on-surface-primary transition-colors placeholder:text-on-surface-tertiary hover:border-brand/40 focus:border-brand focus:outline-none"
          />
        </Show>
        <SelectEmpty class="px-2 py-3 text-center text-smallest text-on-surface-tertiary empty:hidden">
          {props.query.trim() === "" && props.empty !== undefined
            ? props.empty
            : m.common_nothing_matches_query({ query: props.query })}
        </SelectEmpty>
        <SelectList class="scrollbar-subtle -mx-1 min-h-0 overflow-y-auto px-1 outline-none">
          <Show when={props.single !== true && props.onSelectMany !== undefined}>
            <SelectSelectAll class={cx(ROW, "font-medium")} data-testid="multi-select-all">
              {(state) => (
                <>
                  <CheckMark checked={state.checked} indeterminate={state.indeterminate} />
                  <span class="flex-1">
                    {state.checked ? m.multiselect_clear_all() : m.multiselect_select_all()}
                  </span>
                </>
              )}
            </SelectSelectAll>
          </Show>
          {/* Keyed by the caller's key, not the object: a caller's items are rebuilt whenever a
              count moves, and a fresh object per item rebuilt every row of a closed list. */}
          <For each={props.items} keyed={(item: T) => props.key(item)}>
            {(item) => (
              <SelectItem value={props.key(item())} data-key={props.key(item())} class={ROW}>
                <Show
                  when={props.single === true}
                  fallback={<CheckMark checked={props.selected(item())} />}
                >
                  <Check
                    size={14}
                    aria-hidden="true"
                    class={props.selected(item()) ? "text-brand" : "invisible"}
                  />
                </Show>
                {props.children(item())}
              </SelectItem>
            )}
          </For>
        </SelectList>
      </SelectContent>
    </>
  );
}
