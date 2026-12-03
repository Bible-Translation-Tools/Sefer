import CorvuTooltip from "@corvu-next/tooltip";
import type { JSX } from "@solidjs/web";

export type TooltipSide = "top" | "bottom" | "left" | "right";

export interface TooltipProps {
  readonly label: string;
  readonly side?: TooltipSide;
  readonly children: JSX.Element;
  /** Held open (true) by its owner, as Save Changes does to answer a click; otherwise hover decides. */
  readonly open?: boolean;
}

export function Tooltip(props: TooltipProps) {
  return (
    <CorvuTooltip
      placement={props.side ?? "top"}
      openDelay={250}
      closeDelay={80}
      closeOnPointerDown={false}
      open={props.open}
    >
      <CorvuTooltip.Trigger
        as="span"
        class="inline-flex"
        role={undefined}
        aria-expanded={undefined}
      >
        {props.children}
      </CorvuTooltip.Trigger>
      {/* Above a Popover (z-60), so a tooltip inside one is not drawn behind it. */}
      <CorvuTooltip.Portal>
        <CorvuTooltip.Content class="z-70 max-w-xs rounded-md bg-on-surface-primary px-2 py-1 text-smallest text-surface-primary shadow-medium">
          {props.label}
        </CorvuTooltip.Content>
      </CorvuTooltip.Portal>
    </CorvuTooltip>
  );
}
