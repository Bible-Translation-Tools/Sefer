import type { JSX } from "@solidjs/web";
import { Tooltip as UiTooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/solid/tooltip";

export type TooltipSide = "top" | "bottom" | "left" | "right";

export interface TooltipProps {
  readonly label: string;
  readonly side?: TooltipSide;
  readonly children: JSX.Element;
  /** Held open (true) or shut (false) by its owner, as Save Changes does to answer a click; otherwise hover decides. */
  readonly open?: boolean;
  /** Stretch the trigger to its row (`flex` rather than `inline-flex`): a whole list row is the target. */
  readonly block?: boolean;
}

/**
 * A hint on hover and keyboard focus, over whatever element it wraps.
 *
 * The trigger is an `inline-flex` span around the caller's element, never
 * `display: contents`: the tooltip places itself against the trigger's box,
 * and a contents-display element has none. Hover and focus reach the span
 * from the element inside it (`pointerenter`, `focusin`). A press leaves the
 * tooltip up (`closeOnPress={false}`), as it always has here. The content is
 * inside the span, so a wrapped element keeps the siblings it had
 * (`space-x-*`, `last:`); it shows in the browser's top layer, above any
 * dialog or popover, so it needs no z-index.
 *
 * `type="label"`: the span has no role, so what it is called is moot; the
 * element inside names itself (an `IconButton` has its `aria-label`). Said
 * outright, so ui-sdk's development check stops asking the span for a name.
 */
export function Tooltip(props: TooltipProps) {
  return (
    <UiTooltip delay={250} closeDelay={80} closeOnPress={false} type="label" open={props.open}>
      <TooltipTrigger
        render={(trigger) => (
          <span {...trigger} class={props.block === true ? "flex w-full" : "inline-flex"}>
            {props.children}
            <TooltipContent
              side={props.side ?? "top"}
              class="max-w-xs rounded-md bg-on-surface-primary px-2 py-1 text-smallest text-surface-primary shadow-medium"
            >
              {props.label}
            </TooltipContent>
          </span>
        )}
      />
    </UiTooltip>
  );
}
