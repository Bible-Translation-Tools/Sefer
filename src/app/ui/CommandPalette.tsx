import type { Address } from "@wycliffeassociates/sefer-text/location/address";
import { createMemo, createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";

import { availableCommands, runCommand } from "../commands";
import { useShell } from "../ProjectContext";
import { CommandMenu, type CommandRow } from "./primitives";

export interface PaletteProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

type Commands = ReturnType<typeof availableCommands>;

/** A query or a title as lowercase words, letters and digits of any script. */
const words = (text: string): readonly string[] =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** The "Go to …" row's value; no command id has a colon. */
const GO_TO = "palette:go-to";

/**
 * Mod-k. Commands by title; the settings commands (`hiddenUntilTyped`) only
 * once two letters are typed, matched at word starts against their title and
 * keywords; and "Go to Psalms 23" for a reference typed, pinned first, when no
 * plain command matches. Enter runs the first row showing.
 */
export function CommandPalette(props: PaletteProps) {
  const shell = useShell();
  const [query, setQuery] = createSignal("", { name: "paletteQuery" });

  const plain = (command: Commands[number]): boolean =>
    command.hiddenUntilTyped !== true &&
    command.title().toLowerCase().includes(query().trim().toLowerCase());

  // After the place, so a reference typed is not shadowed by a setting that shares a word.
  const typed = (command: Commands[number]): boolean => {
    if (command.hiddenUntilTyped !== true) return false;
    const wanted = words(query());
    if (wanted.join("").length < 2) return false;
    const held = words([command.title(), ...(command.keywords?.() ?? [])].join(" "));
    return wanted.every((word) => held.some((candidate) => candidate.startsWith(word)));
  };

  const place = createMemo(() => {
    if (availableCommands().some(plain)) return undefined;
    if (shell.project() === undefined) return undefined;
    const citation = shell.location.read(query());
    const first: Address | undefined = citation.ok ? citation.addresses[0] : undefined;
    if (first === undefined) return undefined;
    return { address: first, label: shell.location.label(first) };
  });

  const rows = createMemo((): readonly CommandRow[] => {
    const found = place();
    const commands = availableCommands();
    const row = (command: Commands[number]): CommandRow => ({
      value: command.id,
      title: command.title(),
      ...(command.keys === undefined ? {} : { keys: command.keys }),
    });
    return [
      ...(found === undefined
        ? []
        : [
            {
              value: GO_TO,
              title: m.palette_go_to_place({ place: found.label }),
              keys: "Enter",
              testId: "palette-reference",
            },
          ]),
      ...commands.filter((command) => command.hiddenUntilTyped !== true).map(row),
      ...commands.filter((command) => command.hiddenUntilTyped === true).map(row),
    ];
  });

  const shows = (value: string): boolean => {
    if (value === GO_TO) return place() !== undefined;
    const command = availableCommands().find((each) => each.id === value);
    return command !== undefined && (plain(command) || typed(command));
  };

  const run = (value: string): void => {
    const found = place();
    props.onClose();
    setQuery("");
    if (value === GO_TO) {
      if (found !== undefined) shell.showReference(found.address);
    } else runCommand(value);
  };

  return (
    <CommandMenu
      open={props.open}
      onClose={props.onClose}
      label={m.palette_commands()}
      placeholder={m.palette_type_a_command()}
      empty={m.palette_no_command_matches()}
      rows={rows()}
      shows={shows}
      query={query()}
      onQuery={setQuery}
      onRun={run}
    />
  );
}
