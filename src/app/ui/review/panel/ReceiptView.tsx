import CircleCheck from "lucide-solid/icons/circle-check";
import CircleX from "lucide-solid/icons/circle-x";
import Info from "lucide-solid/icons/info";
import TriangleAlert from "lucide-solid/icons/triangle-exclamation-point";
import { Show } from "solid-js";

import { m } from "#app/paraglide/messages";

import { Button } from "../../primitives";
import type { ReceiptAction, ReceiptLine } from "./helpers";

function glyphOf(tone: ReceiptLine["tone"]) {
  switch (tone) {
    case "success":
      return <CircleCheck size={18} class="text-on-surface-success" />;
    case "warning":
      return <TriangleAlert size={18} class="text-on-surface-warning" />;
    case "error":
      return <CircleX size={18} class="text-on-surface-error" />;
    case "muted":
      return <Info size={18} class="text-on-surface-tertiary" />;
  }
}

function labelOf(action: ReceiptAction): string {
  switch (action) {
    case "see":
      return m.review_compare_the_changes();
    case "copy":
      return m.review_compare_with_your_copy();
    case "retry":
      return m.review_try_sending_again();
    case "send":
      return m.review_send_now();
    case "open":
      return m.common_set_up_sharing();
    case "offer":
      return m.review_offer_these_changes();
    case "publish":
      return m.review_put_it_online();
  }
}

export function ReceiptView(props: {
  readonly line: ReceiptLine;
  readonly onAction: (action: ReceiptAction) => void;
}) {
  return (
    <div class="flex items-start gap-2" data-receipt-tone={props.line.tone}>
      <span aria-hidden="true" class="mt-0.5 inline-flex">
        {glyphOf(props.line.tone)}
      </span>
      <div class="min-w-0 flex-1 space-y-1">
        <p class="text-small font-medium text-on-surface-primary">{props.line.title}</p>
        <Show when={props.line.detail}>
          {(detail) => <p class="text-small text-on-surface-secondary">{detail()}</p>}
        </Show>
        <Show when={props.line.action}>
          {(action) => (
            <Button
              size="sm"
              variant={
                action() === "see" || action() === "copy" || action() === "offer"
                  ? "primary"
                  : "secondary"
              }
              data-receipt-action={action()}
              onClick={() => props.onAction(action())}
            >
              {labelOf(action())}
            </Button>
          )}
        </Show>
      </div>
    </div>
  );
}
