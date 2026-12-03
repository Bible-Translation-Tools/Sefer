import Check from "lucide-solid/icons/check";
import Minus from "lucide-solid/icons/minus";
import { Show } from "solid-js";

import { cx } from "./cx";

/**
 * A checkbox drawn, not a control: the box and its tick for a row whose
 * whole surface is the control (a list option, a menu row), where a real
 * `<input>` inside would be a second thing to press and to announce.
 * `indeterminate` draws a dash, for "some of these".
 */
export function CheckMark(props: { readonly checked: boolean; readonly indeterminate?: boolean }) {
  const on = (): boolean => props.checked || props.indeterminate === true;
  return (
    <span
      aria-hidden="true"
      class={cx(
        "flex size-4 shrink-0 items-center justify-center rounded-sm border-2 transition-colors",
        on()
          ? "border-brand bg-brand text-button-primary-on-surface"
          : "border-on-surface-tertiary text-transparent",
      )}
    >
      <Show
        when={props.indeterminate === true && !props.checked}
        fallback={<Check size={12} strokeWidth={3} />}
      >
        <Minus size={12} strokeWidth={3} />
      </Show>
    </span>
  );
}
