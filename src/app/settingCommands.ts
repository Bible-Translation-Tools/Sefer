import { Effect } from "effect";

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
} from "./settings";
import { applyAppearance } from "./ui/theme";

/**
 * Every row of the Settings page as palette commands, generated from the
 * registry (`shellSettings`), so a setting added or removed there is added or
 * removed here. A switch is one command that says what it will do ("Show
 * empty paragraph markers: turn off"); a choice is one command per option
 * not in force ("Display mode: Dark"); a number or a text field is not typed
 * into the palette, its command opens Settings at the row.
 *
 * They are `hiddenUntilTyped`: there are too many to list unasked. They are
 * on offer exactly when the row is on the Settings page (`settingShown`), and
 * they write through `Settings.set`, the store the page writes, with no toast,
 * as the page and the advanced settings commands give none.
 */

/** "editor.annotateEmptyParagraphs" → "editor annotate empty paragraphs": the key's own words. */
const nameWords = (name: string): string =>
  name
    .replaceAll(/([a-z])([A-Z])/g, "$1 $2")
    .replaceAll(".", " ")
    .toLowerCase();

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

  // Labels are read again each time, so they are in the language of the moment.
  const row = (name: string): AnyDescriptor | undefined =>
    shellSettings(settings).find((descriptor) => descriptor.key.name === name);
  const label = (name: string): string => row(name)?.label ?? name;
  const choice = (name: string, value: string): string => {
    const descriptor = row(name);
    const option =
      descriptor?.kind === "choice"
        ? descriptor.options.find((held) => held.value === value)
        : undefined;
    return option?.label ?? value;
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
    return [label(name), group?.title() ?? "", m.common_settings(), nameWords(name)];
  };

  const write = <S>(key: SettingKey<S>, value: S) =>
    Effect.andThen(
      settings.set(key, value),
      Effect.sync(() => applyAppearance(storedAppearance(settings))),
    );

  const commands = (descriptor: AnyDescriptor) => {
    const name = descriptor.key.name;
    const common = {
      hiddenUntilTyped: true,
      keywords: keywords(name),
    } as const;
    switch (descriptor.kind) {
      case "boolean": {
        const key = descriptor.key;
        return [
          registerCommand({
            ...common,
            id: `setting.${name}`,
            title: () =>
              m.palette_setting_action({
                setting: label(name),
                action: settings.get(key) ? m.palette_turn_off() : m.palette_turn_on(),
              }),
            when: () => shown(name),
            run: () => write(key, !settings.get(key)),
          }),
        ];
      }
      case "choice": {
        const key = descriptor.key;
        return descriptor.options.map(({ value }) =>
          registerCommand({
            ...common,
            id: `setting.${name}.${value === "" ? "automatic" : value}`,
            title: () =>
              m.palette_setting_action({ setting: label(name), action: choice(name, value) }),
            when: () => shown(name) && settings.get(key) !== value,
            run: () => write(key, value),
          }),
        );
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
            when: () => shown(name),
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
    for (const off of unregister) off();
  };
};
