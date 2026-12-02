import type { ComponentProps, JSX } from "@solidjs/web";
import { merge, omit } from "solid-js";

import { variants } from "./cx";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "accent"
  | "tertiary"
  | "quiet"
  | "link"
  | "danger";
export type ButtonSize = "sm" | "md" | "lg" | "flush";

/** Pressed (`aria-pressed`), for every variant but `quiet`, which has its own. */
const PRESSED = "aria-pressed:bg-brand-light aria-pressed:border-brand aria-pressed:text-brand";

const classes = variants({
  base: [
    "inline-flex items-center justify-center border font-medium",
    "whitespace-nowrap transition-colors cursor-pointer select-none",
    "disabled:cursor-not-allowed disabled:border-surface-border",
    "disabled:bg-surface-secondary disabled:text-on-surface-tertiary",
    "aria-disabled:cursor-not-allowed aria-disabled:text-on-surface-tertiary",
  ].join(" "),
  variants: {
    variant: {
      primary: `button-primary ${PRESSED}`,
      secondary: `bg-surface-primary text-button-secondary-on-surface border-button-secondary-border hover:not-disabled:bg-button-secondary-surface-hover ${PRESSED}`,
      accent: `bg-surface-primary text-brand border-button-secondary-border hover:not-disabled:bg-button-secondary-surface-hover ${PRESSED}`,
      tertiary: `bg-transparent text-button-tertiary-on-surface border-transparent hover:not-disabled:bg-button-tertiary-surface-hover ${PRESSED}`,
      // A toggle on the canvas (Review's Show final): muted text, and the paper under it on hover and while pressed.
      quiet:
        "bg-transparent text-on-surface-secondary border-transparent hover:not-disabled:bg-surface-primary aria-pressed:bg-surface-primary aria-pressed:text-on-surface-primary",
      link: `bg-transparent text-brand border-transparent hover:not-disabled:not-aria-disabled:underline ${PRESSED}`,
      danger: `bg-surface-error text-on-surface-error border-surface-error hover:not-disabled:brightness-95 ${PRESSED}`,
    },
    size: {
      sm: "h-7 gap-1.5 rounded-md px-2.5 text-smallest [&>svg]:size-4",
      md: "h-12 gap-1.5 rounded-lg px-3 text-small [&>svg]:size-5",
      lg: "h-14 gap-2 rounded-xl px-4 text-body",
      flush: "gap-1.5 text-body",
    },
  },
  defaults: { variant: "secondary", size: "md" },
});

export interface ButtonProps extends ComponentProps<"button"> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly icon?: JSX.Element;
  readonly loading?: boolean;
}

export function Button(props: ButtonProps) {
  const rest = omit(props, "variant", "size", "icon", "loading", "class", "type", "disabled");
  const merged = merge(rest, {
    get type() {
      return props.type ?? "button";
    },
    get disabled() {
      return props.disabled === true || props.loading === true;
    },
    get class() {
      return classes({ variant: props.variant, size: props.size }, props.class);
    },
  });

  return (
    <button {...merged}>
      {props.loading === true ? (
        <span
          aria-hidden="true"
          class="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : (
        props.icon
      )}
      {props.children}
    </button>
  );
}

export interface ButtonLinkProps extends ComponentProps<"a"> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly icon?: JSX.Element;
}

/**
 * A link that looks like a Button: for what the browser should do itself,
 * such as a download (`href` and `download`), where a button would have to
 * script it and lose the browser's own progress, pause and cancel.
 */
export function ButtonLink(props: ButtonLinkProps) {
  const rest = omit(props, "variant", "size", "icon", "class");
  const merged = merge(rest, {
    get class() {
      return classes({ variant: props.variant, size: props.size }, ["no-underline", props.class]);
    },
  });
  return (
    <a {...merged}>
      {props.icon}
      {props.children}
    </a>
  );
}
