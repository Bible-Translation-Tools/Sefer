import ChevronDown from "lucide-solid/icons/chevron-down";
import { For, Show } from "solid-js";

import { m } from "#app/paraglide/messages";
import type { CompareSource } from "#core/compare";

import { Menu, MenuRadio } from "../../primitives";
import type { SourceChoice } from "../sources";

/**
 * One side of the comparison: a menu, not the native select, so each row can
 * say whether there is any reason to pick it ("2 to send · 3 new", "Up to
 * date"). Rows this project cannot use are left out, not greyed: a Writer row
 * on a project with no Writer side was a question nobody could answer.
 */
export function SourcePicker(props: {
  readonly side: "left" | "right";
  /** Drawn first, so it reads as From; the other reads as To. */
  readonly from: boolean;
  readonly value: string;
  readonly other: string;
  readonly picked: CompareSource | undefined;
  readonly choice: SourceChoice | undefined;
  readonly choices: readonly SourceChoice[];
  /** A row's status beside its name: the shared project's send and receive counts. */
  readonly status: (id: string) => string | undefined;
  readonly onPick: (side: "left" | "right", id: string) => void;
}) {
  const rows = (): readonly SourceChoice[] =>
    props.choices.filter((entry) => entry.available || entry.id === props.value);
  const shown = (): string => props.picked?.label ?? props.choice?.label ?? "";
  return (
    <div class="space-y-1">
      <span class="text-smallest font-medium text-on-surface-tertiary">
        {props.from ? m.review_from() : m.review_to()}
      </span>
      <Menu
        label={props.from ? m.review_compare_from() : m.review_compare_to()}
        align="start"
        trigger={
          <button
            type="button"
            data-review-side={props.side}
            class="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md border border-surface-border bg-surface-primary px-2.5 py-1.5 text-start text-small text-on-surface-primary hover:bg-button-tertiary-surface-hover"
          >
            <span class="min-w-0 flex-1 truncate">{shown()}</span>
            <Show when={props.status(props.value)}>
              {(status) => (
                <span class="shrink-0 text-smallest text-on-surface-tertiary">{status()}</span>
              )}
            </Show>
            <ChevronDown size={14} aria-hidden="true" class="shrink-0 text-on-surface-tertiary" />
          </button>
        }
      >
        <For each={rows()}>
          {(entry) => (
            <MenuRadio
              checked={entry.id === props.value}
              disabled={entry.id === props.other}
              onSelect={() => props.onPick(props.side, entry.id)}
              data-testid={`review-side-${props.side}-${entry.id}`}
            >
              <span class="flex items-baseline gap-3">
                <span class="min-w-0 flex-1 truncate">
                  {entry.pick === undefined ? entry.label : `${entry.label}…`}
                </span>
                <Show when={props.status(entry.id)}>
                  {(status) => (
                    <span class="shrink-0 text-smallest text-on-surface-tertiary">{status()}</span>
                  )}
                </Show>
              </span>
            </MenuRadio>
          )}
        </For>
      </Menu>
    </div>
  );
}
