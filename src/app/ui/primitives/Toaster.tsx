import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
} from "@ui-sdk/solid/toast";
import Check from "lucide-solid/icons/check";
import Info from "lucide-solid/icons/info";
import LoaderCircle from "lucide-solid/icons/loader-circle";
import X from "lucide-solid/icons/x";
import { Match, Show, Switch } from "solid-js";

import { m } from "#app/paraglide/messages";

import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { queue } from "./toasts";

/** The tone is ui-sdk's `data-type`; a loading toast looks like an info one, with a spinner. */
const TOAST = [
  "flex items-start gap-2 rounded-lg border p-3 shadow-medium",
  "border-surface-border bg-surface-primary",
  "data-[type=error]:border-on-surface-error/30 data-[type=error]:bg-surface-error",
  "data-[type=success]:border-on-surface-success/30 data-[type=success]:bg-surface-success",
].join(" ");

/**
 * The one place toasts show, mounted once in `src/routes/_app.tsx`: ui-sdk's
 * toast region over our queue (`toasts.ts`), bottom right, every toast laid
 * out in a column as it always was, newest at the bottom. It sits in the top
 * layer, so a toast shows above a dialog and stays usable while one is open.
 */
export function Toaster() {
  return (
    <ToastRegion
      toaster={queue}
      side="bottom"
      align="end"
      expanded
      maxVisible={8}
      aria-label={m.common_notifications()}
      class="fixed end-4 bottom-4 m-0 flex w-[min(24rem,90vw)] flex-col-reverse gap-2 border-0 bg-transparent p-0 [&>ol]:contents"
    >
      {(toast) => (
        <Toast class={TOAST}>
          <span aria-hidden="true" class="mt-px shrink-0">
            <Switch fallback={<Info size={16} class="text-on-surface-tertiary" />}>
              <Match when={toast.type === "loading"}>
                <LoaderCircle size={16} class="animate-spin" />
              </Match>
              <Match when={toast.type === "error"}>
                <X size={16} class="text-on-surface-error" />
              </Match>
              <Match when={toast.type === "success"}>
                <Check size={16} class="text-on-surface-success" />
              </Match>
            </Switch>
          </span>
          <div class="min-w-0 flex-1">
            <ToastTitle class="text-small font-medium text-on-surface-primary" />
            <ToastDescription class="mt-0.5 text-smallest break-words text-on-surface-tertiary" />
          </div>
          <Show when={toast.action}>
            <ToastAction
              render={(part) => (
                <Button {...part} size="sm" variant="secondary">
                  {toast.action?.label}
                </Button>
              )}
            />
          </Show>
          <Show when={toast.dismissible !== false}>
            <ToastClose
              render={(part) => (
                <IconButton {...part} label={m.common_dismiss()} size="sm" icon={<X />} />
              )}
            />
          </Show>
        </Toast>
      )}
    </ToastRegion>
  );
}
