import { Dynamic } from "@solidjs/web";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  CommandPage,
  CommandShortcut,
  createCommandController,
} from "@ui-sdk/solid/command";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/solid/dialog";
import Check from "lucide-solid/icons/check";
import ChevronRight from "lucide-solid/icons/chevron-right";
import { createEffect, createSignal, For, Match, Show, Switch, type Component } from "solid-js";

import { cx } from "./cx";
import { KBD_CLASS } from "./Kbd";
import { SwitchTrack } from "./Switch";

/** One option of a choice drawn in a row, or listed on a page of its own. */
export interface RowOption {
  readonly value: string;
  readonly label: string;
  /** Drawn in a segment instead of the label; the label is still what is read out. */
  readonly icon?: Component<{ readonly size?: number }>;
  /** A diff palette (`data-diff-palette`) whose two colours are drawn instead of the label. */
  readonly swatch?: string;
  /** On a page of actions, the chord that runs this one elsewhere (`Mod-Shift-v`). */
  readonly keys?: string;
}

/**
 * What a row draws besides its title, for one that holds a state. Absent, the
 * row is an action: the title and its shortcut.
 */
export type RowState =
  /** A switch at the row's end. */
  | { readonly kind: "switch"; readonly on: () => boolean }
  /** A small segmented control at the row's end; ←/→ choose while the row is highlighted. */
  | {
      readonly kind: "segments";
      readonly options: () => readonly RowOption[];
      readonly value: () => string;
      readonly choose: (value: string) => void;
    }
  /**
   * The current value at the row's end; choosing the row opens a page listing the options.
   * Without a `value` the page is actions, not a choice (Format, then which books): no tick,
   * each option's shortcut at its end.
   */
  | {
      readonly kind: "page";
      readonly options: () => readonly RowOption[];
      readonly value?: () => string;
      readonly choose: (value: string) => void;
    };

/** One row of the palette: what runs, what it says, and the chord that runs it elsewhere. */
export interface CommandRow {
  readonly value: string;
  readonly title: string;
  /** The chord as `src/app/commands.ts` spells it (`Mod-Shift-s`); shown, never bound here. */
  readonly keys?: string;
  readonly testId?: string;
  readonly state?: RowState;
}

export interface CommandMenuProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly label: string;
  readonly placeholder: string;
  readonly empty: string;
  /** Every row the palette can show, in the order it shows them. */
  readonly rows: readonly CommandRow[];
  /** The caller's rule for which rows the current query shows. */
  readonly shows: (value: string) => boolean;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  /** A row chosen; one with a switch or segments leaves the menu open. Never called for a page's row. */
  readonly onRun: (value: string) => void;
  /** A row's accessible name with its value, in the language of the moment ("Display mode: Dark"). */
  readonly withValue: (title: string, value: string) => string;
}

/** `Mod-Shift-s` → `mod+shift+s`, the spelling ui-sdk formats as ⌘⇧S or Ctrl+Shift+S. */
const shortcutOf = (keys: string): string => keys.toLowerCase().replaceAll("-", "+");

/** A page option's value: its row's value, then the option's. No row value has "::". */
const OPTION = "::";

const labelOf = (state: RowState & { readonly kind: "segments" | "page" }): string => {
  const value = state.value?.();
  if (value === undefined) return "";
  return state.options().find((option) => option.value === value)?.label ?? value;
};

/** The two colours of a diff palette, removed then added, whatever the app's own palette. */
function Swatch(props: { readonly palette: string }) {
  return (
    <span data-diff-palette={props.palette} class="flex gap-0.5" aria-hidden="true">
      <span class="size-2.5 rounded-full bg-(--diff-removed)" />
      <span class="size-2.5 rounded-full bg-(--diff-added)" />
    </span>
  );
}

/**
 * The segmented control drawn, not a control: the row is the option and says
 * the value in its name. A pointer on a segment chooses it directly.
 */
function Segments(props: { readonly state: RowState & { readonly kind: "segments" } }) {
  return (
    <span class="flex items-center gap-0.5 rounded-lg bg-surface-secondary p-0.5" data-segments>
      <For each={props.state.options()}>
        {(option) => (
          <span
            aria-hidden="true"
            title={option.label}
            data-chosen={option.value === props.state.value() ? "" : undefined}
            class={cx(
              "flex h-6 items-center justify-center rounded-md px-2 text-smallest whitespace-nowrap",
              option.value === props.state.value()
                ? "button-primary shadow-small"
                : "text-on-surface-secondary hover:bg-surface-tertiary",
            )}
            // Native, not delegated: it must stop the click before the row's own
            // listener steps to the next option. The segment, not the row, was chosen.
            ref={(element) =>
              element.addEventListener("click", (event) => {
                event.stopPropagation();
                props.state.choose(option.value);
              })
            }
          >
            <Switch fallback={option.label}>
              <Match when={option.icon}>{(Icon) => <Dynamic component={Icon()} size={14} />}</Match>
              <Match when={option.swatch}>{(palette) => <Swatch palette={palette()} />}</Match>
            </Switch>
          </span>
        )}
      </For>
    </span>
  );
}

/** What a row draws at its end: the shortcut, a switch, segments or the current value. */
function RowEnd(props: { readonly row: CommandRow }) {
  return (
    <Switch>
      <Match when={props.row.state?.kind === "switch" && props.row.state}>
        {(state) => <SwitchTrack checked={state().on()} />}
      </Match>
      <Match when={props.row.state?.kind === "segments" && props.row.state}>
        {(state) => <Segments state={state()} />}
      </Match>
      <Match when={props.row.state?.kind === "page" && props.row.state}>
        {(state) => (
          <span class="flex items-center gap-1 text-on-surface-tertiary" aria-hidden="true">
            {labelOf(state())}
            <ChevronRight size={16} class="rtl:-scale-x-100" />
          </span>
        )}
      </Match>
      <Match when={props.row.keys}>
        {(keys) => <CommandShortcut shortcut={shortcutOf(keys())} class={KBD_CLASS} />}
      </Match>
    </Switch>
  );
}

/** The row's name as read out: the title, and for a choice the value in force. */
const nameOf = (row: CommandRow, withValue: CommandMenuProps["withValue"]): string | undefined => {
  const state = row.state;
  if (state === undefined || state.kind === "switch") return undefined;
  // A page of actions holds no value to read out: its title is its name.
  if (state.kind === "page" && state.value === undefined) return undefined;
  return withValue(row.title, labelOf(state));
};

/**
 * The command palette's frame: ui-sdk's Command in a modal ui-sdk Dialog. The
 * field keeps focus while the arrows move a highlight, Enter runs the
 * highlighted row (the first visible one until the arrows move), and the
 * dialog takes care of Escape, the backdrop and focus on the way out.
 *
 * Which rows show is the caller's (`shows`), handed to Command as its
 * `filter`; the rows keep the order they are given in, so a caller can pin a
 * row first by listing it first. A row's shortcut is only shown
 * (`CommandShortcut`): the app's own key handler runs it, and binding it here
 * as well would run it twice. No match marks: `CommandItemText` marks what
 * its own fuzzy filter matched, and with ours it marks nothing.
 *
 * A row with a `state` is drawn by its kind, never by what it is: a switch, a
 * segmented control, or a page of options (ui-sdk's `CommandPage`; Backspace
 * in the empty field, or Escape, goes back). The drawn switch and segments are
 * presentational: the row is the one option, `aria-checked` or its name says
 * the value, and nothing inside it takes focus.
 */
export function CommandMenu(props: CommandMenuProps) {
  const [pages, setPages] = createSignal<string[]>([], { name: "commandMenuPages" });
  const command = createCommandController();
  createEffect(
    () => props.open,
    (open) => {
      if (!open) setPages([]);
    },
  );

  const rowOf = (value: string | null): CommandRow | undefined =>
    value === null ? undefined : props.rows.find((row) => row.value === value);

  const optionOf = (value: string) => {
    const at = value.indexOf(OPTION);
    if (at < 0) return undefined;
    const row = rowOf(value.slice(0, at));
    const state = row?.state;
    return state?.kind === "page" ? { state, option: value.slice(at + OPTION.length) } : undefined;
  };

  const shows = (value: string): boolean => {
    const found = optionOf(value);
    if (found === undefined) return props.shows(value);
    const wanted = props.query.trim().toLocaleLowerCase();
    const label = found.state.options().find((option) => option.value === found.option)?.label;
    return (label ?? "").toLocaleLowerCase().includes(wanted);
  };

  const run = (value: string): void => {
    const found = optionOf(value);
    if (found === undefined) {
      props.onRun(value);
      return;
    }
    found.state.choose(found.option);
    props.onQuery("");
    props.onClose();
  };

  /** ←/→ on a highlighted segmented row move its choice, the other way in right-to-left. */
  const step = (event: KeyboardEvent): void => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const state = rowOf(command.getValue())?.state;
    if (state?.kind !== "segments") return;
    event.preventDefault();
    const rtl =
      event.currentTarget instanceof HTMLElement &&
      getComputedStyle(event.currentTarget).direction === "rtl";
    const delta = (event.key === "ArrowRight") !== rtl ? 1 : -1;
    const options = state.options();
    const at = options.findIndex((option) => option.value === state.value());
    const next = options[(at + delta + options.length) % options.length];
    if (next !== undefined) state.choose(next.value);
  };

  return (
    <Dialog open={props.open} onOpenChange={(next) => !next && props.onClose()}>
      <DialogBackdrop class="fixed inset-0 bg-surface-overlay" />
      <DialogContent
        aria-label={props.label}
        data-testid="palette"
        class="fixed top-[12vh] left-1/2 flex h-fit max-h-[60vh] w-[min(36rem,90vw)] -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-surface-border bg-surface-primary p-0 shadow-large"
      >
        <Command
          query={props.query}
          onQueryChange={(next) => props.onQuery(next)}
          pages={pages()}
          onPagesChange={(next) => setPages(next)}
          controller={command}
          filter={(item) => shows(item.value)}
          autoHighlight
          onAction={(value) => run(value)}
          class="flex min-h-0 flex-col"
        >
          <CommandInput
            aria-label={props.label}
            placeholder={props.placeholder}
            spellcheck={false}
            autocorrect="off"
            autocapitalize="off"
            data-testid="palette-input"
            onKeyDown={step}
            class="border-b border-surface-border bg-transparent px-4 py-3 text-h4 text-on-surface-primary placeholder:text-on-surface-tertiary focus:outline-none"
          />
          <CommandEmpty class="hidden px-4 py-2 text-small text-on-surface-tertiary data-empty:block">
            {props.empty}
          </CommandEmpty>
          <CommandList class="overflow-auto py-1 empty:hidden">
            <CommandPage>
              <For each={props.rows}>
                {(row) => (
                  // ui-sdk leaves its filter out while the field is empty, so the
                  // caller's rule is asked here then (a row held back until typed).
                  <Show when={props.query.trim() !== "" || props.shows(row.value)}>
                    <CommandItem
                      value={row.value}
                      label={row.title}
                      page={row.state?.kind === "page" ? row.value : undefined}
                      aria-label={nameOf(row, props.withValue)}
                      aria-checked={
                        row.state?.kind === "switch"
                          ? row.state.on()
                            ? "true"
                            : "false"
                          : undefined
                      }
                      data-testid={row.testId}
                      data-row={row.state?.kind ?? "action"}
                      class="flex w-full cursor-pointer items-center gap-2 px-4 py-2 text-start text-small text-on-surface-primary data-highlighted:bg-surface-secondary"
                    >
                      <span class="min-w-0 truncate">{row.title}</span>
                      <span class="ms-auto flex shrink-0 items-center">
                        <RowEnd row={row} />
                      </span>
                    </CommandItem>
                  </Show>
                )}
              </For>
            </CommandPage>
            <For each={props.rows}>
              {(row) => (
                <Show when={row.state?.kind === "page" && row.state}>
                  {(state) => (
                    <CommandPage value={row.value}>
                      <For each={state().options()}>
                        {(option) => (
                          <CommandItem
                            value={`${row.value}${OPTION}${option.value}`}
                            label={option.label}
                            aria-checked={
                              state().value === undefined
                                ? undefined
                                : option.value === state().value?.()
                                  ? "true"
                                  : "false"
                            }
                            class="flex w-full cursor-pointer items-center gap-2 px-4 py-2 text-start text-small text-on-surface-primary data-highlighted:bg-surface-secondary"
                          >
                            <Show when={state().value !== undefined}>
                              <span class="flex size-4 shrink-0 items-center" aria-hidden="true">
                                <Show when={option.value === state().value?.()}>
                                  <Check size={16} class="text-brand" />
                                </Show>
                              </span>
                            </Show>
                            <span class="min-w-0 truncate">{option.label}</span>
                            <Show when={option.keys}>
                              {(keys) => (
                                <span class="ms-auto flex shrink-0 items-center">
                                  <CommandShortcut
                                    shortcut={shortcutOf(keys())}
                                    class={KBD_CLASS}
                                  />
                                </span>
                              )}
                            </Show>
                          </CommandItem>
                        )}
                      </For>
                    </CommandPage>
                  )}
                </Show>
              )}
            </For>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
