import { RouterProvider, createRouter } from "@tanstack/solid-router";
import { Result } from "effect";
import { Show } from "solid-js";

import { composeApplication } from "#app/composition";
import { CompositionProvider, useComposition } from "#app/CompositionContext";
import { m } from "#app/paraglide/messages";
import { DelayedSpinner, PENDING_MS } from "#app/ui/primitives";

import "#app/ui/app.css";

import { routeTree } from "./routeTree.gen";

/** The router's own error screen, plus the stack under the dev server: the message alone names no caller. */
function RouteError(props: { readonly error: unknown }) {
  const error = (): Error =>
    props.error instanceof Error ? props.error : new Error(String(props.error));
  return (
    <div class="space-y-3 p-6 text-on-surface-primary" data-route-error>
      <p class="text-h4 font-bold">{m.common_something_went_wrong()}</p>
      <pre class="text-small whitespace-pre-wrap text-on-surface-error">{error().message}</pre>
      <Show when={import.meta.env.DEV}>
        <pre class="text-smallest whitespace-pre-wrap text-on-surface-secondary">
          {error().stack}
        </pre>
      </Show>
    </div>
  );
}

const router = createRouter({
  routeTree,
  defaultPendingMs: PENDING_MS,
  defaultPendingComponent: DelayedSpinner,
  defaultErrorComponent: RouteError,
});

declare module "@tanstack/solid-router" {
  interface Register {
    router: typeof router;
  }
}

const composition = await composeApplication();

function Shell() {
  const composed = useComposition();
  const booted = Result.isSuccess(composed.boot) ? composed.boot.success : null;
  const bootErrorTag = Result.isFailure(composed.boot) ? composed.boot.failure._tag : "";

  return (
    <Show
      when={booted}
      fallback={<main data-boot-error={bootErrorTag}>boot failed: {bootErrorTag}</main>}
    >
      {(info) => (
        <>
          <div data-host={info().host} data-build={info().build} data-boot-phase={info().phase} />
          <RouterProvider router={router} />
        </>
      )}
    </Show>
  );
}

export default function App() {
  return (
    <CompositionProvider value={composition}>
      <Shell />
    </CompositionProvider>
  );
}
