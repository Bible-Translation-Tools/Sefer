import type { JSX } from "@solidjs/web";

import { cx, type ClassValue } from "./cx";

export interface KbdProps {
  readonly class?: ClassValue;
  readonly children: JSX.Element;
}

/** The keycap's look, for a surface drawn outside Solid (an editor popup). */
export const KBD_CLASS = cx(
  "inline-flex items-center rounded-sm border border-kbd-border bg-kbd-surface",
  "px-1.5 py-px font-mono text-smallest text-kbd-on-surface",
);

export function Kbd(props: KbdProps) {
  return <kbd class={cx(KBD_CLASS, props.class)}>{props.children}</kbd>;
}
