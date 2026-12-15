import { Effect, Fiber, Stream } from "effect";
import { createSignal, onCleanup, type Accessor } from "solid-js";

import type { SettingKey } from "#core/host/settings";

import type { Services } from "./services";

/** A setting as a signal, kept current while the calling owner lives. */
export const settingSignal = <S>(services: Services, key: SettingKey<S>): Accessor<S> => {
  // Boxed: a bare `S` could be a function, which Solid 2 would read as a derivation.
  const [held, setHeld] = createSignal<{ readonly value: S }>(
    { value: services.settings.get(key) },
    { name: key.name },
  );
  const watching = services.runtime.runFork(
    Stream.runForEach(services.settings.changes(key), (next) =>
      Effect.sync(() => setHeld({ value: next })),
    ),
  );
  onCleanup(() => {
    Effect.runFork(Fiber.interrupt(watching));
  });
  return () => held().value;
};
