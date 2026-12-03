import { Effect, Fiber, Stream } from "effect";
import { createSignal, onCleanup, type Accessor } from "solid-js";

import type { SettingKey } from "#core/host/settings";

import type { Services } from "../../services";

/** A setting as a signal that follows it: changed in Settings or the palette, the screen redraws. */
export function followSetting<S>(
  services: Services,
  key: SettingKey<S>,
  name: string,
): Accessor<S> {
  // Boxed: a signal's value may not be a function, and a setting's type says nothing of that.
  const [held, setHeld] = createSignal<{ readonly value: S }>(
    { value: services.settings.get(key) },
    { name },
  );
  const watching = services.runtime.runFork(
    Stream.runForEach(services.settings.changes(key), (value) =>
      Effect.sync(() => setHeld({ value })),
    ),
  );
  onCleanup(() => {
    Effect.runFork(Fiber.interrupt(watching));
  });
  return () => held().value;
}
