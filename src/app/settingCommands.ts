import { Effect, Fiber, Stream } from "effect";
import { createSignal } from "solid-js";

import type { SettingKey } from "#core/host/settings";

import { openSettings, registerCommand, type ShellBridge } from "./commands";
import { m } from "./paraglide/messages";
import {
  SETTING_GROUPS,
  settingShown,
  shellKeys,
  shellSettings,
  storedAppearance,
  type AnyDescriptor,
  type ChoiceSetting,
} from "./settings";
import type { RowOption, RowState } from "./ui/primitives";
import { applyAppearance } from "./ui/theme";

/**
 * Every row of the Settings page as palette commands, generated from the
 * registry (`shellSettings`), so a setting added or removed there is added or
 * removed here. The row is drawn by the setting's kind, never by the setting:
 *
 * - a switch is one row with the switch drawn at its end; Enter flips it;
 * - a short choice (`segmented`) is one row with a small segmented control at
 *   its end; ←/→ move the choice and Enter steps to the next;
 * - any other choice (Language, Review layout) is "Change language…", which
 *   opens a page of the palette listing the options;
 * - a number or a text field is not typed into the palette: "Zoom: change in
 *   Settings" opens Settings at the row.
 *
 * Flipping a switch or moving a choice leaves the palette open and the row
 * redraws (`revision`). They are `hiddenUntilTyped`, too many to list unasked,
 * except `LISTED`. They are on offer exactly when the row is on the Settings
 * page (`settingShown`), and they write through `Settings.set`, the store the
 * page writes, with no toast, as the page gives none.
 */

/** The settings rows the palette lists unasked (Will, 2026-12-01). */
const LISTED: ReadonlySet<string> = new Set(["editor.preferChapterView"]);

/**
 * A choice drawn in its row: four options at most, each an icon, a swatch or
 * a label of 14 characters or fewer in the language of the moment, which is
 * what fits beside a title in the palette's width. Longer or more, a page.
 */
const SEGMENTS_MOST = 4;
const SEGMENT_LABEL_MOST = 14;

const segmented = (descriptor: ChoiceSetting): boolean =>
  descriptor.as !== "select" &&
  descriptor.options.length <= SEGMENTS_MOST &&
  descriptor.options.every(
    (option) =>
      option.icon !== undefined ||
      option.swatch !== undefined ||
      option.label.length <= SEGMENT_LABEL_MOST,
  );

/** "editor.annotateEmptyParagraphs" → "editor annotate empty paragraphs": the key's own words. */
const nameWords = (name: string): string =>
  name
    .replaceAll(/([a-z])([A-Z])/g, "$1 $2")
    .replaceAll(".", " ")
    .toLowerCase();

/** "Language" → "language", for "Change language…"; a script without case is left as it is. */
const lowerFirst = (text: string): string => text.slice(0, 1).toLocaleLowerCase() + text.slice(1);

/** Polls briefly for the row on the page just navigated to, then brings it into view and focuses its control. */
const reveal = (name: string): void => {
  let tries = 0;
  const look = (): void => {
    const row = globalThis.document?.querySelector<HTMLElement>(
      `[data-setting="${CSS.escape(name)}"]`,
    );
    if (row === null || row === undefined) {
      tries += 1;
      if (tries < 60) setTimeout(look, 50);
      return;
    }
    row.scrollIntoView({ block: "center" });
    row.querySelector<HTMLElement>("button:not(:disabled), input, select")?.focus({
      preventScroll: true,
    });
  };
  look();
};

export const registerSettingCommands = (bridge: ShellBridge): (() => void) => {
  const { settings, hostInfo } = bridge.services;
  const keys = shellKeys(settings);

  // Read by every drawn state, so a row redraws when its value changes from anywhere.
  const [revision, setRevision] = createSignal(0, { name: "settingCommandsRevision" });
  const read = <S>(key: SettingKey<S>): S => {
    revision();
    return settings.get(key);
  };
  const watching = bridge.services.runtime.runFork(
    Stream.runForEach(
      Stream.mergeAll(
        shellSettings(settings).map((descriptor) => settings.changes<unknown>(descriptor.key)),
        { concurrency: "unbounded" },
      ),
      () => Effect.sync(() => setRevision((held) => held + 1)),
    ),
  );

  // Labels are read again each time, so they are in the language of the moment.
  const row = (name: string): AnyDescriptor | undefined =>
    shellSettings(settings).find((descriptor) => descriptor.key.name === name);
  const label = (name: string): string => row(name)?.label ?? name;
  const options = (name: string): readonly RowOption[] => {
    const descriptor = row(name);
    return descriptor?.kind === "choice" ? descriptor.options : [];
  };
  const drawnInRow = (name: string): boolean => {
    const descriptor = row(name);
    return descriptor?.kind === "choice" && segmented(descriptor);
  };
  const shown = (name: string): boolean => {
    const descriptor = row(name);
    return (
      descriptor !== undefined &&
      settingShown(descriptor, {
        advanced: settings.get(keys.showAdvancedSettings),
        host: hostInfo.kind(),
      })
    );
  };
  const keywords = (name: string) => (): readonly string[] => {
    const descriptor = row(name);
    const group = SETTING_GROUPS.find((entry) => entry.id === descriptor?.group);
    return [
      label(name),
      group?.title() ?? "",
      m.common_settings(),
      nameWords(name),
      // "dark" finds Display mode, "espa" finds Change language….
      ...options(name).map((option) => option.label),
    ];
  };

  const write = <S>(key: SettingKey<S>, value: S) =>
    Effect.andThen(
      settings.set(key, value),
      Effect.sync(() => applyAppearance(storedAppearance(settings))),
    );
  const writeNow = <S>(key: SettingKey<S>, value: S): void => {
    void bridge.services.run(Effect.result(write(key, value)));
  };

  const commands = (descriptor: AnyDescriptor) => {
    const name = descriptor.key.name;
    const common = {
      hiddenUntilTyped: !LISTED.has(name),
      keywords: keywords(name),
      when: () => shown(name),
    } as const;
    switch (descriptor.kind) {
      case "boolean": {
        const key = descriptor.key;
        // One chapter is also the reader's view now: flipped, the open book follows.
        const flip =
          key === keys.preferChapterView
            ? () => Effect.sync(() => bridge.setChapterScope(!settings.get(key)))
            : () => write(key, !settings.get(key));
        return [
          registerCommand({
            ...common,
            id: `setting.${name}`,
            title: () => label(name),
            state: () => ({ kind: "switch", on: () => read(key) }),
            run: flip,
          }),
        ];
      }
      case "choice": {
        const key = descriptor.key;
        const value = (): string => read(key);
        const choose = (next: string): void => writeNow(key, next);
        const state = (): RowState =>
          drawnInRow(name)
            ? { kind: "segments", options: () => options(name), value, choose }
            : { kind: "page", options: () => options(name), value, choose };
        return [
          registerCommand({
            ...common,
            id: `setting.${name}`,
            title: () =>
              drawnInRow(name)
                ? label(name)
                : m.palette_change_setting({ setting: lowerFirst(label(name)) }),
            state,
            // The palette opens the page itself; elsewhere, Enter steps to the next option.
            run: () => {
              const held = options(name);
              const at = held.findIndex((option) => option.value === settings.get(key));
              const next = held[(at + 1) % held.length];
              if (next !== undefined) return write(key, next.value);
            },
          }),
        ];
      }
      case "number":
      case "string":
        return [
          registerCommand({
            ...common,
            id: `setting.${name}.open`,
            title: () =>
              m.palette_setting_action({
                setting: label(name),
                action: m.palette_change_in_settings(),
              }),
            run: () => {
              openSettings(bridge);
              reveal(name);
            },
          }),
        ];
    }
  };

  const unregister = shellSettings(settings).flatMap(commands);
  return () => {
    Effect.runFork(Fiber.interrupt(watching));
    for (const off of unregister) off();
  };
};
