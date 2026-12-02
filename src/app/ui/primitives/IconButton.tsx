import type { ComponentProps, JSX } from "@solidjs/web";
import { merge, omit } from "solid-js";

import { variants } from "./cx";
import { Tooltip, type TooltipSide } from "./Tooltip";

export type IconButtonVariant = "subtle" | "filled" | "outlined" | "quiet" | "bare" | "tinted";
export type IconButtonSize = "xs" | "sm" | "md" | "lg";

/** Pressed (`aria-pressed`), for every variant but `tinted`, which has its own. */
const PRESSED = "aria-pressed:bg-brand-light aria-pressed:border-brand aria-pressed:text-brand";

const classes = variants({
  base: [
    "inline-flex items-center justify-center border transition-colors",
    "cursor-pointer disabled:cursor-not-allowed disabled:opacity-60",
    // The button, not the icon's paths, is what the pointer is over: keeps hover and the pointer cursor steady.
    "[&_svg]:pointer-events-none",
  ].join(" "),
  variants: {
    variant: {
      subtle: `border-transparent bg-transparent text-on-surface-primary hover:not-disabled:bg-button-tertiary-surface-hover ${PRESSED}`,
      filled: `border-button-primary-surface bg-button-primary-surface text-button-primary-on-surface hover:not-disabled:bg-button-primary-surface-hover ${PRESSED}`,
      outlined: `border-surface-border bg-surface-primary text-on-surface-primary hover:not-disabled:bg-surface-secondary ${PRESSED}`,
      quiet: `border-transparent bg-transparent text-on-surface-secondary hover:not-disabled:bg-surface-primary hover:not-disabled:text-on-surface-primary ${PRESSED}`,
      bare: `border-transparent bg-transparent text-on-surface-secondary hover:not-disabled:text-on-surface-primary ${PRESSED}`,
      // A badge that is also a switch, on a card (Review's "only in USFM"): a grey chip, darker while pressed.
      tinted:
        "border-transparent bg-surface-secondary text-on-surface-secondary hover:not-disabled:text-on-surface-primary aria-pressed:bg-surface-tertiary",
    },
    size: {
      xs: "size-6 rounded-md [&>svg]:size-3.5",
      sm: "size-7 rounded-md [&>svg]:size-4",
      md: "size-12 rounded-lg [&>svg]:size-5",
      lg: "size-14 rounded-xl",
    },
  },
  defaults: { variant: "subtle", size: "md" },
});

export interface IconButtonProps extends ComponentProps<"button"> {
  readonly label: string;
  readonly icon: JSX.Element;
  readonly variant?: IconButtonVariant;
  readonly size?: IconButtonSize;
  readonly tooltipSide?: TooltipSide;
}

export function IconButton(props: IconButtonProps) {
  const rest = omit(props, "label", "icon", "variant", "size", "tooltipSide", "class", "type");
  const merged = merge(rest, {
    get type() {
      return props.type ?? "button";
    },
    get "aria-label"() {
      return props.label;
    },
    get class() {
      return classes({ variant: props.variant, size: props.size }, props.class);
    },
  });

  return (
    <Tooltip label={props.label} side={props.tooltipSide}>
      <button {...merged}>{props.icon}</button>
    </Tooltip>
  );
}
