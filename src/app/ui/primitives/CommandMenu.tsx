import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@ui-sdk/solid/command";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/solid/dialog";
import { For, Show } from "solid-js";

import { KBD_CLASS } from "./Kbd";

/** One row of the palette: what runs, what it says, and the chord that runs it elsewhere. */
export interface CommandRow {
  readonly value: string;
  readonly title: string;
  /** The chord as `src/app/commands.ts` spells it (`Mod-Shift-s`); shown, never bound here. */
  readonly keys?: string;
  readonly testId?: string;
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
  readonly onRun: (value: string) => void;
}

/** `Mod-Shift-s` → `mod+shift+s`, the spelling ui-sdk formats as ⌘⇧S or Ctrl+Shift+S. */
const shortcutOf = (keys: string): string => keys.toLowerCase().replaceAll("-", "+");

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
 */
export function CommandMenu(props: CommandMenuProps) {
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
          filter={(item) => props.shows(item.value)}
          autoHighlight
          onAction={(value) => props.onRun(value)}
          class="flex min-h-0 flex-col"
        >
          <CommandInput
            aria-label={props.label}
            placeholder={props.placeholder}
            spellcheck={false}
            autocorrect="off"
            autocapitalize="off"
            data-testid="palette-input"
            class="border-b border-surface-border bg-transparent px-4 py-3 text-h4 text-on-surface-primary placeholder:text-on-surface-tertiary focus:outline-none"
          />
          <CommandEmpty class="hidden px-4 py-2 text-small text-on-surface-tertiary data-empty:block">
            {props.empty}
          </CommandEmpty>
          <CommandList class="overflow-auto py-1 empty:hidden">
            <For each={props.rows}>
              {(row) => (
                <CommandItem
                  value={row.value}
                  label={row.title}
                  data-testid={row.testId}
                  class="flex w-full cursor-pointer items-center gap-2 px-4 py-2 text-start text-small text-on-surface-primary data-highlighted:bg-surface-secondary"
                >
                  <span>{row.title}</span>
                  <Show when={row.keys}>
                    {(keys) => (
                      <CommandShortcut
                        shortcut={shortcutOf(keys())}
                        class={`ms-auto ${KBD_CLASS}`}
                      />
                    )}
                  </Show>
                </CommandItem>
              )}
            </For>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
