import type { Address } from "@wycliffeassociates/sefer-text/location/address";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";

import { availableCommands, runCommand } from "../commands";
import { useShell } from "../ProjectContext";
import { Kbd } from "./primitives";

export interface PaletteProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

type Commands = ReturnType<typeof availableCommands>;

/** A query or a title as lowercase words, letters and digits of any script. */
const words = (text: string): readonly string[] =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

interface PaletteListProps {
  readonly shown: Commands;
  /** The `hiddenUntilTyped` commands the query found, listed after the place. */
  readonly typed: Commands;
  readonly place: { readonly address: Address; readonly label: string } | undefined;
  readonly onChoose: (id: string) => void;
  readonly onGo: () => void;
}

function CommandRows(props: {
  readonly commands: Commands;
  readonly onChoose: (id: string) => void;
}) {
  return (
    <For each={props.commands}>
      {(command) => (
        <li>
          <button
            type="button"
            class="flex w-full cursor-pointer items-center gap-2 px-4 py-2 text-start text-small text-on-surface-primary hover:bg-surface-secondary"
            onClick={() => props.onChoose(command.id)}
          >
            <span>{command.title()}</span>
            <Show when={command.keys}>{(keys) => <Kbd class="ms-auto">{keys()}</Kbd>}</Show>
          </button>
        </li>
      )}
    </For>
  );
}

function PaletteList(props: PaletteListProps) {
  return (
    <ul class="overflow-auto py-1">
      <CommandRows commands={props.shown} onChoose={props.onChoose} />
      <Show when={props.place}>
        {(found) => (
          <li>
            <button
              type="button"
              data-testid="palette-reference"
              class="flex w-full cursor-pointer items-center gap-2 px-4 py-2 text-start text-small text-on-surface-primary hover:bg-surface-secondary"
              onClick={props.onGo}
            >
              <span>{m.palette_go_to_place({ place: found().label })}</span>
              <Kbd class="ms-auto">{m.palette_enter()}</Kbd>
            </button>
          </li>
        )}
      </Show>
      <CommandRows commands={props.typed} onChoose={props.onChoose} />
      <Show
        when={props.shown.length === 0 && props.typed.length === 0 && props.place === undefined}
      >
        <li class="px-4 py-2 text-small text-on-surface-tertiary">
          {m.palette_no_command_matches()}
        </li>
      </Show>
    </ul>
  );
}

export function CommandPalette(props: PaletteProps) {
  const shell = useShell();
  const [query, setQuery] = createSignal("");
  const [box, setBox] = createSignal<HTMLInputElement | undefined>(undefined, {
    name: "paletteInput",
  });

  createEffect(
    () => ({ open: props.open, input: box() }),
    ({ open, input }) => {
      if (!open || input === undefined) return;
      input.focus();
      input.select();
    },
  );

  const shown = () =>
    availableCommands().filter(
      (command) =>
        command.hiddenUntilTyped !== true &&
        command.title().toLowerCase().includes(query().trim().toLowerCase()),
    );

  // After the place, so a reference typed is not shadowed by a setting that shares a word.
  const typed = createMemo(() => {
    const wanted = words(query());
    if (wanted.join("").length < 2) return [];
    return availableCommands().filter((command) => {
      if (command.hiddenUntilTyped !== true) return false;
      const held = words([command.title(), ...(command.keywords?.() ?? [])].join(" "));
      return wanted.every((word) => held.some((candidate) => candidate.startsWith(word)));
    });
  });

  const place = createMemo(() => {
    if (shown().length > 0) return undefined;
    if (shell.project() === undefined) return undefined;
    const citation = shell.location.read(query());
    const first: Address | undefined = citation.ok ? citation.addresses[0] : undefined;
    if (first === undefined) return undefined;
    return { address: first, label: shell.location.label(first) };
  });

  const choose = (id: string): void => {
    props.onClose();
    setQuery("");
    runCommand(id);
  };

  const go = (): void => {
    const found = place();
    if (found === undefined) return;
    props.onClose();
    setQuery("");
    shell.showReference(found.address);
  };

  return (
    <Show when={props.open}>
      <div
        class="fixed inset-0 z-40 flex justify-center bg-surface-overlay pt-[12vh]"
        role="presentation"
        data-testid="palette"
        onClick={(event) => {
          if (event.target === event.currentTarget) props.onClose();
        }}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          props.onClose();
        }}
      >
        <div
          class="flex h-fit max-h-[60vh] w-[min(36rem,90vw)] flex-col overflow-hidden rounded-xl border border-surface-border bg-surface-primary shadow-large"
          role="dialog"
          aria-label={m.palette_commands()}
        >
          <input
            type="search"
            spellcheck="false"
            autocorrect="off"
            autocapitalize="off"
            ref={setBox}
            data-testid="palette-input"
            class="border-b border-surface-border bg-transparent px-4 py-3 text-h4 text-on-surface-primary placeholder:text-on-surface-tertiary focus:outline-none"
            placeholder={m.palette_type_a_command()}
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              const first = shown()[0];
              const setting = typed()[0];
              if (first !== undefined) choose(first.id);
              else if (place() !== undefined) go();
              else if (setting !== undefined) choose(setting.id);
            }}
          />
          <PaletteList
            shown={shown()}
            typed={typed()}
            place={place()}
            onChoose={choose}
            onGo={go}
          />
        </div>
      </div>
    </Show>
  );
}
