import ChevronDown from "lucide-solid/icons/chevron-down";
import { For, Show } from "solid-js";

import { m } from "#app/paraglide/messages";
import type { Facets, FindingsFilter } from "#core/findings/filter";

import { Popover, Switch, Tooltip } from "../primitives";
import { codeHelp, codeLabel } from "./findingLabels";
import { chosen, type FindingsFilterState } from "./findingsFilter";

/**
 * Findings' one filter: a switch per kind of issue, every one on to start, so
 * the person turns off what they do not want to see, one at a time. The button
 * says how many issues the list holds now.
 */
export function FindingsFilters(props: {
  readonly state: FindingsFilterState;
  readonly facets: Facets;
  readonly shown: number;
}) {
  const filter = (): FindingsFilter => props.state.filter();
  const all = (): readonly string[] => props.facets.codes.map((facet) => facet.value);
  const turn = (code: string, on: boolean): void => {
    const held = filter().codes ?? all();
    const next = on ? [...held, code] : held.filter((each) => each !== code);
    // Every code on is `null`, so a code that turns up later is shown too.
    props.state.update({ codes: all().every((each) => next.includes(each)) ? null : next });
  };
  return (
    <Show when={props.facets.codes.length > 0}>
      <Popover
        label={m.findings_filter()}
        align="start"
        // Capped, so a short window scrolls the list instead of running off the screen.
        class="flex max-h-[min(28rem,70vh)] w-80 flex-col"
        trigger={
          <button
            type="button"
            data-filter-group="code"
            data-narrowed={filter().codes !== null ? "" : undefined}
            class="inline-flex min-h-12 shrink-0 cursor-pointer items-center gap-1.5 rounded-md whitespace-nowrap border border-surface-border bg-surface-primary px-3 text-small font-medium text-on-surface-secondary transition-colors hover:bg-surface-secondary hover:text-on-surface-primary"
          >
            {m.findings_filter()}
            <span class="text-on-surface-tertiary">
              {m.findings_filter_count({ count: props.shown })}
            </span>
            <ChevronDown size={20} aria-hidden="true" />
          </button>
        }
      >
        <ul
          class="scrollbar-subtle -mx-2 -my-1 flex min-h-0 flex-col overflow-y-auto"
          data-findings-filter-switches
        >
          <For each={props.facets.codes}>
            {(facet) => {
              const row = (
                <Switch
                  class="min-h-12 w-full justify-between gap-3 rounded-md px-2 text-start transition-colors hover:bg-surface-secondary"
                  labelFirst
                  label={m.findings_filter_row({
                    label: codeLabel(facet.value),
                    count: facet.count,
                  })}
                  checked={chosen(filter().codes, facet.value)}
                  onChange={(on) => turn(facet.value, on)}
                />
              );
              return (
                <li>
                  <Show when={codeHelp(facet.value)} fallback={row}>
                    {(help) => (
                      <Tooltip label={help()} side="left" block>
                        {row}
                      </Tooltip>
                    )}
                  </Show>
                </li>
              );
            }}
          </For>
        </ul>
      </Popover>
    </Show>
  );
}
