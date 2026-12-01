import type { JSX } from "@solidjs/web";
import {
  Dialog as UiDialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";

import { cx, type ClassValue } from "./cx";
import { raiseToasts } from "./toasts";

export interface DialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description?: string;
  readonly footer?: JSX.Element;
  readonly class?: ClassValue;
  readonly children: JSX.Element;
}

/**
 * A modal dialog on ui-sdk's: the page behind is inert and does not scroll,
 * Tab stays inside, Escape or a press on the backdrop closes it, and focus
 * goes back where it came from. It shows in the top layer, so a popover or a
 * tooltip opened inside it stacks above it by opening later. ui-sdk keeps the
 * toast region usable while it is open, and `raiseToasts` keeps it in view.
 */
export function Dialog(props: DialogProps) {
  return (
    <UiDialog
      open={props.open}
      onOpenChange={(next) => props.onOpenChange(next)}
      onOpenChangeComplete={(open) => {
        if (open) raiseToasts();
      }}
    >
      <DialogBackdrop class="fixed inset-0 bg-surface-overlay" />
      <DialogContent
        class={cx(
          "fixed top-1/2 left-1/2 w-[min(34rem,90vw)] -translate-x-1/2 -translate-y-1/2",
          "rounded-xl border border-surface-border bg-surface-primary p-5 shadow-large",
          props.class,
        )}
      >
        <DialogTitle class="text-h4 font-semibold text-on-surface-primary">
          {props.title}
        </DialogTitle>
        {props.description !== undefined && (
          <DialogDescription class="mt-1 text-small text-on-surface-tertiary">
            {props.description}
          </DialogDescription>
        )}
        <div class="mt-4 text-small text-on-surface-primary">{props.children}</div>
        {props.footer !== undefined && (
          <div class="mt-5 flex items-center justify-end gap-controls">{props.footer}</div>
        )}
      </DialogContent>
    </UiDialog>
  );
}
