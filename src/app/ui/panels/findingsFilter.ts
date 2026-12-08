import { Effect, Fiber, Stream } from "effect";
import { createSignal, onCleanup, type Accessor } from "solid-js";

import {
  DEFAULT_FILTER,
  PRODUCERS,
  SEVERITIES,
  type FindingsFilter,
  type GroupKind,
} from "#core/findings/filter";

import type { Services } from "../../services";
import { shellKeys, type FindingsFilterPreference } from "../../settings";

export type FindingsView = GroupKind | "flat";

export interface FindingsFilterState {
  readonly filter: Accessor<FindingsFilter>;
  readonly update: (patch: Partial<FindingsFilter>) => void;
  readonly view: Accessor<FindingsView>;
  readonly setView: (view: FindingsView) => void;
}

const EVERYTHING = { severities: SEVERITIES, producers: PRODUCERS } as const;

export const createFindingsFilter = (services: Services, code?: string): FindingsFilterState => {
  const keys = shellKeys(services.settings);
  const stored = services.settings.get(keys.findingsFilter);
  const [filter, setFilter] = createSignal<FindingsFilter>(
    // Every severity and producer always: the screen no longer filters by them, so a
    // stored choice from before must not hide anything with no way to undo it.
    {
      ...DEFAULT_FILTER,
      ...stored,
      ...EVERYTHING,
      ...(code === undefined ? {} : { codes: [code] }),
    },
    { name: "findingsFilter" },
  );
  const [view, setView] = createSignal<FindingsView>("book", { name: "findingsView" });

  const watching = services.runtime.runFork(
    Stream.runForEach(services.settings.changes(keys.findingsFilter), (next) =>
      Effect.sync(() => setFilter((held) => ({ ...held, ...next, ...EVERYTHING }))),
    ),
  );
  onCleanup(() => {
    Effect.runFork(Fiber.interrupt(watching));
  });

  const persist = (next: FindingsFilter): void => {
    const preference: FindingsFilterPreference = {
      severities: next.severities,
      producers: next.producers,
      hideStale: next.hideStale,
    };
    void services.run(Effect.result(services.settings.set(keys.findingsFilter, preference)));
  };

  const update = (patch: Partial<FindingsFilter>): void => {
    const next = { ...filter(), ...patch };
    setFilter(next);
    const touchesPreference =
      patch.severities !== undefined ||
      patch.producers !== undefined ||
      patch.hideStale !== undefined;
    if (touchesPreference) persist(next);
  };

  return {
    filter,
    update,
    view,
    setView: (next) => {
      setView(next);
    },
  };
};

export const chosen = <T>(held: readonly T[] | null, value: T): boolean =>
  held === null || held.includes(value);
