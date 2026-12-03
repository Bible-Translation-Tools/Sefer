import ChevronDown from "lucide-solid/icons/chevron-down";
import { For, Show } from "solid-js";

import { m } from "#app/paraglide/messages";
import type { Facets, FindingsFilter } from "#core/findings/filter";

import { Popover, Switch } from "../primitives";
import { codeLabel } from "./findingLabels";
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
        class="w-80"
        trigger={
          <button
            type="button"
            data-filter-group="code"
            data-narrowed={filter().codes !== null ? "" : undefined}
            class="inline-flex min-h-12 cursor-pointer items-center gap-1.5 rounded-md border border-surface-border bg-surface-primary px-3 text-small font-medium text-on-surface-secondary transition-colors hover:bg-surface-secondary hover:text-on-surface-primary"
          >
            {m.findings_filter()}
            <span class="text-on-surface-tertiary">
              {m.findings_filter_count({ count: props.shown })}
            </span>
            <ChevronDown size={20} aria-hidden="true" />
          </button>
        }
      >
        <ul class="-my-1 flex flex-col" data-findings-filter-switches>
          <For each={props.facets.codes}>
            {(facet) => (
              <li>
                <Switch
                  class="min-h-12 w-full justify-between gap-3 text-start"
                  labelFirst
                  label={m.findings_filter_row({
                    label: codeLabel(facet.value),
                    count: facet.count,
                  })}
                  checked={chosen(filter().codes, facet.value)}
                  onChange={(on) => turn(facet.value, on)}
                />
              </li>
            )}
          </For>
        </ul>
      </Popover>
    </Show>
  );
}
