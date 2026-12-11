import type { JSX } from "@solidjs/web";
import { Effect, Fiber, Result, Stream } from "effect";
import Minus from "lucide-solid/icons/minus";
import Plus from "lucide-solid/icons/plus";
import SearchIcon from "lucide-solid/icons/search";
import { For, Show, createEffect, createSignal, onCleanup, untrack } from "solid-js";

import { exportDiagnostics } from "#app/diagnostics";
import { BUILD_ENDPOINTS, endpointsChangedSinceBoot } from "#app/endpoints";
import { m } from "#app/paraglide/messages";
import { useShell } from "#app/ProjectContext";
import {
  SETTING_GROUPS,
  settingShown,
  shellKeys,
  shellSettings,
  storedAppearance,
  type AnyDescriptor,
} from "#app/settings";
import { CloudPanel } from "#app/ui/CloudPanel";
import { DesktopDownloadCard } from "#app/ui/DesktopDownloadCard";
import {
  Button,
  Card,
  IconButton,
  Input,
  PanelHeader,
  SegmentedControl,
  Select,
  Switch,
} from "#app/ui/primitives";
import { SettingsNav, createSettingsNav } from "#app/ui/SettingsNav";
import { SourceTextsCard } from "#app/ui/SourceTextsCard";
import { SousSettingsPanel } from "#app/ui/SousSettingsPanel";
import { applyAppearance, type Appearance } from "#app/ui/theme";
import { UpdatePanel } from "#app/ui/UpdatePanel";
import type { SettingKey } from "#core/host/settings";
import { CHANNEL_ENDPOINTS, LOCAL_WACS, WEB_TRANSPORT_SPEC } from "#core/remote/channels";
import { parseTransport } from "#core/remote/transport";

import "@wycliffeassociates/sefer-editor/editor.css";

/**
 * The settings screen. With a project open it lives under it
 * (`/project/$slug/settings`; Will, 2026-10-07: leaving the project to reach
 * Settings unloaded it, and part of what is here is about that project).
 * With none it is `/settings` (Will, 2026-11-18: the preferences are this
 * device's, so they must not need a project); the project's own cards then
 * stay out, as each already does without a root.
 *
 * One card per declared group, one row per registered key,
 * and the widget chosen by the descriptor's `kind`.
 *
 * Reads are synchronous — `Settings.get` returns an already-decoded value — and
 * writes are Effects, because a write validates against the key's schema and
 * rewrites the whole file. A rejected write is shown rather than swallowed: a
 * preference that silently did not stick is worse than an error.
 *
 * Three of the keys are also DOM state — theme, interface text size, zoom — so
 * every write re-applies the whole appearance to `<html>` through
 * `src/app/ui/theme.ts`. That module is the only writer of `data-theme`, and it
 * caches the answer so the next load's first paint does not have to wait for
 * the composition to build.
 *
 * The `switch` on `kind` is a plain switch, not a `<Switch>`: a preference's
 * type never changes at runtime, and only a real switch narrows the key's type
 * parameter along with the widget.
 */

type Services = ReturnType<typeof useShell>["services"];
type Keys = ReturnType<typeof shellKeys>;

interface SettingsModel {
  readonly read: <S>(key: SettingKey<S>) => S;
  readonly write: <S>(key: SettingKey<S>, value: S) => void;
  readonly drifted: () => boolean;
  readonly problem: () => string;
}

function createAdvancedVisible(services: Services, keys: Keys): () => boolean {
  const [advancedVisible, setAdvancedVisible] = createSignal<boolean>(
    services.settings.get(keys.showAdvancedSettings),
    { name: "showAdvancedSettings" },
  );
  const advancedChanges = services.runtime.runFork(
    Stream.runForEach(services.settings.changes(keys.showAdvancedSettings), (visible) =>
      Effect.sync(() => setAdvancedVisible(visible)),
    ),
  );
  onCleanup(() => {
    Effect.runFork(Fiber.interrupt(advancedChanges));
  });
  return advancedVisible;
}

function createSettingsModel(
  services: Services,
  descriptors: readonly AnyDescriptor[],
): SettingsModel {
  const [tick, setTick] = createSignal(0, { name: "settingsTick" });
  const [problem, setProblem] = createSignal("", { name: "settingsProblem" });

  const drifted = (): boolean => {
    tick();
    return endpointsChangedSinceBoot(services.settings);
  };

  const read = <S,>(key: SettingKey<S>): S => {
    tick();
    return services.settings.get(key);
  };

  const appearance = (): Appearance => storedAppearance(services.settings);

  applyAppearance(appearance());

  // A row changed from elsewhere (the palette's settings commands) is redrawn too.
  const elsewhere = services.runtime.runFork(
    Stream.runForEach(
      Stream.mergeAll(
        descriptors.map((descriptor) => services.settings.changes<unknown>(descriptor.key)),
        { concurrency: "unbounded" },
      ),
      () => Effect.sync(() => setTick((held) => held + 1)),
    ),
  );
  onCleanup(() => {
    Effect.runFork(Fiber.interrupt(elsewhere));
  });

  const write = <S,>(key: SettingKey<S>, value: S): void => {
    void services.run(Effect.result(services.settings.set(key, value))).then((result) => {
      setProblem(
        Result.isFailure(result)
          ? m.common_key_reason({ key: result.failure.key, reason: result.failure.reason })
          : "",
      );
      setTick((held) => held + 1);
      applyAppearance(appearance());
    });
  };

  return { read, write, drifted, problem };
}

function Stepper(props: {
  readonly descriptor: AnyDescriptor & { readonly kind: "number" };
  readonly model: SettingsModel;
}) {
  const descriptor = untrack(() => props.descriptor);
  const step = descriptor.step ?? 1;
  const low = descriptor.min ?? Number.NEGATIVE_INFINITY;
  const high = descriptor.max ?? Number.POSITIVE_INFINITY;
  const value = (): number => props.model.read(descriptor.key);
  const nudge = (by: number): void =>
    props.model.write(descriptor.key, Math.min(high, Math.max(low, value() + by)));

  return (
    <div class="flex items-center gap-1">
      <IconButton
        label={m.settings_decrease_label({ label: descriptor.label })}
        variant="outlined"
        size="sm"
        icon={<Minus />}
        disabled={value() <= low}
        onClick={() => nudge(-step)}
      />
      <span class="w-16 text-center text-small tabular-nums text-on-surface-primary">
        {value()}
        {descriptor.unit ?? ""}
      </span>
      <IconButton
        label={m.settings_increase_label({ label: descriptor.label })}
        variant="outlined"
        size="sm"
        icon={<Plus />}
        disabled={value() >= high}
        onClick={() => nudge(step)}
      />
    </div>
  );
}

function createNetworkDraft(services: Services, model: SettingsModel, key: SettingKey<string>) {
  const which = (): keyof typeof BUILD_ENDPOINTS | undefined => {
    const held = shellKeys(services.settings);
    if (key === held.contentHost) return "contentHost";
    if (key === held.catalogueUrl) return "catalogueUrl";
    if (key === held.webTransport) return "webTransport";
    return undefined;
  };
  const built = (): string => {
    const name = which();
    return (name === undefined ? null : BUILD_ENDPOINTS[name]) ?? "";
  };
  const stored = (): string => model.read(key).trim();
  const inUse = (): string => stored() || built();
  const [draft, setDraft] = createSignal(untrack(inUse), { name: "networkDraft" });

  const invalid = (): string => {
    const value = draft().trim();
    if (value === "") return "";
    if (which() === "webTransport") {
      const pairs = value.split(",").filter((pair) => pair.trim() !== "");
      return parseTransport(value).size === pairs.length
        ? ""
        : m.settings_every_pair_must_be_host();
    }
    try {
      const url = new URL(value);
      return url.protocol === "https:" || url.protocol === "http:"
        ? ""
        : m.settings_use_a_full_http_s();
    } catch {
      return m.settings_use_a_full_http_s();
    }
  };
  const dirty = (): boolean => draft().trim() !== inUse();
  const save = (): void => {
    const value = draft().trim();
    model.write(key, value === built() ? "" : value);
    if (value === "") setDraft(built());
  };
  const useBuilds = (): void => {
    model.write(key, "");
    setDraft(built());
  };
  return { built, stored, draft, setDraft, invalid, dirty, save, useBuilds };
}

function NetworkRow(props: {
  readonly descriptor: AnyDescriptor & { kind: "string" };
  readonly model: SettingsModel;
}) {
  const { services } = useShell();
  const key = untrack(() => props.descriptor.key);
  const { built, stored, draft, setDraft, invalid, dirty, save, useBuilds } = createNetworkDraft(
    services,
    untrack(() => props.model),
    key,
  );

  return (
    <div class="space-y-2 py-3" data-setting={key.name}>
      <label for={key.name} class="block text-small text-on-surface-primary">
        {props.descriptor.label}
        <Show when={props.descriptor.description}>
          {(description) => (
            <span class="block text-smallest text-on-surface-tertiary">{description()}</span>
          )}
        </Show>
      </label>
      <div class="flex items-center gap-2">
        <Input
          id={key.name}
          type="text"
          size="sm"
          wrapperClass="min-w-0 flex-1"
          class="font-mono"
          placeholder={built() || m.common_none()}
          value={draft()}
          aria-invalid={invalid() === "" ? undefined : "true"}
          onInput={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && dirty() && invalid() === "") save();
          }}
        />
        <Button size="sm" variant="primary" disabled={!dirty() || invalid() !== ""} onClick={save}>
          {m.common_save()}
        </Button>
        <Button size="sm" variant="secondary" disabled={stored() === ""} onClick={useBuilds}>
          {m.settings_use_this_builds()}
        </Button>
      </div>
      <p data-in-use={key.name} class="text-smallest text-on-surface-tertiary">
        <Show
          when={invalid() === ""}
          fallback={<span class="text-on-surface-error">{invalid()}</span>}
        >
          {stored() === ""
            ? m.settings_in_use_this_builds_value()
            : m.settings_in_use_your_override_this({
                built: built() || m.common_none(),
              })}
        </Show>
      </p>
    </div>
  );
}

const widget = (descriptor: AnyDescriptor, model: SettingsModel): JSX.Element => {
  switch (descriptor.kind) {
    case "boolean":
      return (
        <Switch
          id={descriptor.key.name}
          aria-label={descriptor.label}
          checked={model.read(descriptor.key)}
          onChange={(next) => model.write(descriptor.key, next)}
        />
      );
    case "choice":
      if (descriptor.as === "select")
        return (
          <Select
            id={descriptor.key.name}
            size="sm"
            wrapperClass="w-64"
            value={model.read(descriptor.key)}
            onChange={(event) => model.write(descriptor.key, event.currentTarget.value)}
          >
            <For each={descriptor.options}>
              {(option) => <option value={option.value}>{option.label}</option>}
            </For>
          </Select>
        );
      return (
        <SegmentedControl
          label={descriptor.label}
          value={model.read(descriptor.key)}
          onChange={(next) => model.write(descriptor.key, next)}
          items={descriptor.options.map((option) => ({
            value: option.value,
            label: option.label,
          }))}
        />
      );
    case "number":
      return <Stepper descriptor={descriptor} model={model} />;
    case "string":
      return (
        <Input
          id={descriptor.key.name}
          type="text"
          size="sm"
          wrapperClass="w-64"
          value={model.read(descriptor.key)}
          onChange={(event) => model.write(descriptor.key, event.currentTarget.value)}
        />
      );
  }
};

type ServerChoice = "build" | "dev" | "production" | "local";

/** The presets a choice writes; `local` is the dev server's own (`pnpm wacs:up`). */
const SERVER_PRESETS = {
  dev: CHANNEL_ENDPOINTS.dev,
  production: CHANNEL_ENDPOINTS.production,
  local: LOCAL_WACS,
} as const;

const SERVER_CHOICES = import.meta.env.DEV
  ? (["dev", "production", "local"] as const)
  : (["dev", "production"] as const);

/**
 * The quick flip between the dev and production servers: writes the content
 * host, the catalogue and the browser's proxies together (or clears them back
 * to the build's), then reloads, since transfers and the catalogue are wired at boot. The fields
 * below stay for anything else, such as a localhost.
 */
function ServerPreset(props: { readonly model: SettingsModel }) {
  const { services } = useShell();
  const keys = shellKeys(services.settings);
  const choice = (): ServerChoice | undefined => {
    const contentHost = props.model.read(keys.contentHost).trim();
    const catalogueUrl = props.model.read(keys.catalogueUrl).trim();
    if (contentHost === "" && catalogueUrl === "") return "build";
    const resolved = {
      contentHost: contentHost || BUILD_ENDPOINTS.contentHost,
      catalogueUrl: catalogueUrl || BUILD_ENDPOINTS.catalogueUrl,
    };
    for (const channel of SERVER_CHOICES) {
      const preset = SERVER_PRESETS[channel];
      if (
        resolved.contentHost === preset.contentHost &&
        resolved.catalogueUrl === preset.catalogueUrl
      )
        return channel;
    }
    return undefined;
  };
  const pick = (next: ServerChoice): void => {
    if (next === choice()) return;
    const preset = next === "build" ? undefined : SERVER_PRESETS[next];
    const value = (wanted: string | undefined, built: string | null): string =>
      wanted === undefined || wanted === built ? "" : wanted;
    void services
      .run(
        Effect.all([
          services.settings.set(
            keys.contentHost,
            value(preset?.contentHost, BUILD_ENDPOINTS.contentHost),
          ),
          services.settings.set(
            keys.catalogueUrl,
            value(preset?.catalogueUrl, BUILD_ENDPOINTS.catalogueUrl),
          ),
          // A build made without servers (a laptop with no .env) has no
          // proxies either, and the browser cannot reach WACS without them.
          services.settings.set(
            keys.webTransport,
            value(
              preset === undefined ? undefined : WEB_TRANSPORT_SPEC,
              BUILD_ENDPOINTS.webTransport,
            ),
          ),
        ]),
      )
      .then(() => globalThis.location.reload());
  };
  return (
    <div class="flex items-center gap-6 py-3" data-setting="network.servers">
      <div class="min-w-0 flex-1">
        <span class="block text-small text-on-surface-primary">{m.settings_servers()}</span>
        <span class="block text-smallest text-on-surface-tertiary">
          {choice() === undefined ? m.settings_servers_custom() : m.settings_servers_description()}
        </span>
      </div>
      <SegmentedControl
        size="sm"
        label={m.settings_servers()}
        value={choice()}
        onChange={pick}
        items={[
          { value: "build", label: m.settings_servers_build() },
          { value: "dev", label: m.settings_servers_dev() },
          { value: "production", label: m.settings_servers_production() },
          ...(import.meta.env.DEV
            ? [{ value: "local" as const, label: m.settings_servers_local() }]
            : []),
        ]}
      />
    </div>
  );
}

/** The search box's words, lower-cased; empty when nothing is typed. */
type Query = () => string;

/** Whether every word typed appears somewhere in `text`. */
const matches = (query: string, text: string): boolean =>
  query === "" ||
  query
    .split(/\s+/)
    .filter((word) => word !== "")
    .every((word) => text.toLocaleLowerCase().includes(word));

/**
 * A card built elsewhere (cloud, updates, source texts), hidden when its own
 * words do not match the search. Read from what it shows, since its rows are not
 * descriptors; `display: contents` keeps the page's spacing when it shows.
 */
function Searchable(props: { readonly query: Query; readonly children: JSX.Element }) {
  let box: HTMLDivElement | undefined;
  const [hidden, setHidden] = createSignal(false, { name: "settingsSearchHidden" });
  createEffect(
    () => props.query(),
    (query) => {
      setHidden(!matches(query, box?.textContent ?? ""));
    },
  );
  return (
    <div
      ref={(element) => (box = element)}
      data-settings-searchable
      class={hidden() ? "hidden" : "contents"}
    >
      {props.children}
    </div>
  );
}

function SettingRow(props: { readonly descriptor: AnyDescriptor; readonly model: SettingsModel }) {
  return (
    <div class="flex items-center gap-6 py-3" data-setting={props.descriptor.key.name}>
      <div class="min-w-0 flex-1">
        <label for={props.descriptor.key.name} class="block text-small text-on-surface-primary">
          {props.descriptor.label}
          <Show when={props.descriptor.description}>
            {(description) => (
              <span class="block text-smallest text-on-surface-tertiary">{description()}</span>
            )}
          </Show>
        </label>
        <Show when={props.descriptor.kind === "choice" && props.descriptor.preview}>
          <DiffSample />
        </Show>
      </div>
      <div class="shrink-0">{widget(props.descriptor, props.model)}</div>
    </div>
  );
}

function SettingsGroup(props: {
  readonly group: (typeof SETTING_GROUPS)[number];
  readonly descriptors: readonly AnyDescriptor[];
  readonly advancedVisible: boolean;
  readonly model: SettingsModel;
  readonly query: Query;
}) {
  const { services } = useShell();
  // A row matches on its group's title, its own name and description, and its
  // choices together, so "editor font" finds the Editor card's font row.
  const rowMatches = (descriptor: AnyDescriptor): boolean =>
    matches(
      props.query(),
      [
        props.group.title(),
        descriptor.label,
        descriptor.description ?? "",
        ...(descriptor.kind === "choice" ? descriptor.options.map((option) => option.label) : []),
      ].join(" "),
    );
  const rows = () =>
    props.descriptors.filter(
      (descriptor) =>
        descriptor.group === props.group.id &&
        settingShown(descriptor, {
          advanced: props.advancedVisible,
          host: services.hostInfo.kind(),
        }) &&
        (descriptor.shownWhen?.(props.model.read) ?? true) &&
        rowMatches(descriptor),
    );
  return (
    <Show when={rows().length > 0}>
      <Card class="space-y-1" data-settings-group={props.group.id}>
        <PanelHeader level={3} title={props.group.title()} subtitle={props.group.subtitle?.()} />
        <div class="divide-y divide-surface-border">
          <Show when={props.group.id === "network"}>
            <ServerPreset model={props.model} />
          </Show>
          <For each={rows()}>
            {(descriptor) =>
              descriptor.group === "network" && descriptor.kind === "string" ? (
                <NetworkRow descriptor={descriptor} model={props.model} />
              ) : (
                <SettingRow descriptor={descriptor} model={props.model} />
              )
            }
          </For>
        </div>
        <Show when={props.group.id === "network" && props.model.drifted()}>
          <div class="flex items-center gap-3 pt-3">
            <p class="min-w-0 flex-1 text-smallest text-on-surface-tertiary">
              {m.settings_screens_are_using_the_new()}
            </p>
            <Button size="sm" variant="secondary" onClick={() => globalThis.location.reload()}>
              {m.common_reload()}
            </Button>
          </div>
        </Show>
      </Card>
    </Show>
  );
}

function DiagnosticsCard() {
  const shell = useShell();
  const { services } = shell;
  return (
    <Card class="space-y-1" data-settings-group="diagnostics">
      <PanelHeader level={3} title={m.settings_diagnostics()} />
      <div class="flex items-center gap-6 py-3">
        <p class="min-w-0 flex-1 text-smallest text-on-surface-tertiary">
          {m.settings_kept_for_seven_days_at({ size: 5 })}
        </p>
        <Button
          size="sm"
          variant="secondary"
          data-action="export-diagnostics"
          onClick={() => void exportDiagnostics(services, shell.project())}
        >
          {m.settings_export_diagnostics()}
        </Button>
      </div>
    </Card>
  );
}

function PreferencesTab(props: {
  readonly descriptors: readonly AnyDescriptor[];
  readonly advancedVisible: boolean;
  readonly model: SettingsModel;
  readonly query: Query;
}) {
  const shell = useShell();
  const { services } = shell;
  return (
    <>
      <For each={SETTING_GROUPS}>
        {(group) => (
          <SettingsGroup
            group={group}
            descriptors={props.descriptors}
            advancedVisible={props.advancedVisible}
            model={props.model}
            query={props.query}
          />
        )}
      </For>

      <Show when={props.model.problem() !== ""}>
        <p class="text-small text-on-surface-error">{props.model.problem()}</p>
      </Show>

      <Searchable query={props.query}>
        <SousSettingsPanel />
      </Searchable>

      <Show when={props.advancedVisible}>
        <Searchable query={props.query}>
          <DiagnosticsCard />
        </Searchable>
      </Show>

      <Searchable query={props.query}>
        <UpdatePanel />
      </Searchable>

      <Show when={services.hostInfo.kind() === "web"}>
        <Searchable query={props.query}>
          <DesktopDownloadCard />
        </Searchable>
      </Show>

      <Searchable query={props.query}>
        <CloudPanel root={shell.project()?.root} />
      </Searchable>

      <Searchable query={props.query}>
        <SourceTextsCard />
      </Searchable>

      <p class="text-smallest text-on-surface-tertiary" data-settings-footer>
        {m.settings_stored_in_file({
          file: `${services.hostInfo.paths().appData}/settings.json`,
        })}
      </p>
    </>
  );
}

export function SettingsPage() {
  const shell = useShell();
  const { services } = shell;
  const keys = shellKeys(services.settings);
  const descriptors = shellSettings(services.settings);
  const advancedVisible = createAdvancedVisible(services, keys);
  const model = createSettingsModel(services, descriptors);
  const nav = createSettingsNav();
  const [search, setSearch] = createSignal("", { name: "settingsSearch" });
  const query = (): string => search().trim().toLocaleLowerCase();
  // Whether the search left any card showing: read from the page after it filters,
  // since the cards built elsewhere decide from what they show.
  let page: HTMLElement | undefined;
  const [nothing, setNothing] = createSignal(false, { name: "settingsSearchEmpty" });
  createEffect(query, (typed) => {
    requestAnimationFrame(() => {
      const shown = [
        ...(page?.querySelectorAll("[data-settings-group], [data-settings-searchable] > *") ?? []),
      ];
      setNothing(typed !== "" && !shown.some((element) => element.getClientRects().length > 0));
    });
  });

  return (
    <div class="flex items-start gap-8 p-6">
      <aside
        class="sticky top-6 max-h-[calc(100dvh-7.5rem)] w-64 shrink-0 self-start overflow-y-auto scrollbar-padded [--scrollbar-thumb:var(--on-surface-tertiary)]"
        data-settings-nav
      >
        <PanelHeader title={m.common_settings()} />
        {/* Filters the cards and rows on the right as you type (Thomas, 2026-12-11). */}
        <Input
          wrapperClass="mt-3"
          type="search"
          data-testid="settings-search"
          icon={<SearchIcon />}
          aria-label={m.settings_search_label()}
          placeholder={m.common_search()}
          value={search()}
          onInput={(event) => setSearch(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setSearch("");
          }}
        />
        <nav aria-label={m.settings_nav_label()} class="mt-3">
          <SettingsNav nav={nav} />
        </nav>
      </aside>

      <main
        class="min-w-0 max-w-4xl flex-1 space-y-5"
        ref={(element) => {
          page = element;
          nav.watch(element);
        }}
      >
        <Show when={nothing()}>
          <p class="py-6 text-small text-on-surface-secondary" data-testid="settings-search-empty">
            {m.settings_search_empty({ query: search().trim() })}
          </p>
        </Show>
        <PreferencesTab
          descriptors={descriptors}
          advancedVisible={advancedVisible()}
          model={model}
          query={query}
        />
      </main>
    </div>
  );
}

function DiffSample() {
  return (
    <div
      class="mt-2 overflow-hidden rounded-md border border-surface-border font-[family-name:var(--font-scripture)] text-small"
      aria-hidden="true"
      data-diff-sample
    >
      <p class="cm-diff-was px-3 py-1">
        {m.settings_and_god()} <span class="cm-diff-removed">{m.settings_spoke()}</span>{" "}
        {m.settings_all_these_words()}
      </p>
      <p class="cm-diff-now px-3 py-1">
        {m.settings_and_god()} <span class="cm-diff-added">{m.settings_said()}</span>{" "}
        {m.settings_all_these_words()}
      </p>
    </div>
  );
}
