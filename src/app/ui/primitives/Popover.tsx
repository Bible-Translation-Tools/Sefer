import type { JSX } from "@solidjs/web";
import { Popover as UiPopover, PopoverContent, PopoverTrigger } from "@ui-sdk/solid/popover";

import { cx, type ClassValue } from "./cx";

export type PopoverSide = "top" | "bottom" | "left" | "right";
export type PopoverAlign = "start" | "center" | "end";

export interface PopoverProps {
  readonly trigger: JSX.Element;
  readonly children: JSX.Element;
  readonly label: string;
  readonly side?: PopoverSide;
  readonly align?: PopoverAlign;
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  readonly variant?: "panel" | "menu";
  readonly class?: ClassValue;
  readonly triggerClass?: ClassValue;
  readonly fitViewport?: boolean;
  readonly initialFocus?: string;
  /** False when the opener puts focus back itself: the editor's right-click menu does. */
  readonly restoreFocus?: boolean;
  /**
   * Stay open when a click or focus lands on a password manager's own overlay
   * (an injected iframe or custom element) — filling a sign-in form otherwise
   * closes the popover under it.
   */
  readonly keepOpenForPasswordManagers?: boolean;
}

/**
 * Whether an element belongs to something a browser extension put in the
 * page rather than to Sefer: an iframe, or inside a custom element (a tag with
 * a dash, which Sefer's own markup does not use).
 */
const injected = (target: EventTarget | null | undefined): boolean => {
  for (
    let node = target instanceof Element ? target : null;
    node !== null;
    node = node.parentElement
  )
    if (node.tagName === "IFRAME" || node.tagName.includes("-")) return true;
  return false;
};

/** What an outside press or a focus move landed on: the event's target, else what holds focus now. */
const landedOn = (event: Event | undefined): EventTarget | null => {
  if (event instanceof FocusEvent) return event.relatedTarget ?? document.activeElement;
  return event?.target ?? document.activeElement;
};

const FOCUSABLE = "button, input, select, textarea, a[href], [tabindex]";

/**
 * The trigger's state belongs on the control a person reaches, not on the
 * role-less span around it: copy `aria-expanded` and `aria-controls` onto the
 * first focusable element inside, so a screen reader hears "collapsed" on the
 * button itself, and name the span after it.
 */
const mirrorTriggerState = (span: HTMLElement): void => {
  const copy = (): void => {
    const control = span.querySelector<HTMLElement>(FOCUSABLE);
    if (control === null) return;
    // Named after the control too, which is what ui-sdk's development check asks of a trigger.
    if (control.id === "") control.id = `${span.id || "popover"}-control`;
    if (span.getAttribute("aria-labelledby") !== control.id)
      span.setAttribute("aria-labelledby", control.id);
    for (const name of ["aria-expanded", "aria-controls"]) {
      const value = span.getAttribute(name);
      if (value !== null && control.getAttribute(name) !== value) control.setAttribute(name, value);
    }
  };
  // The span's own attributes and its direct children only: watching the
  // subtree would hear our own writes on the control and loop.
  const watch = new MutationObserver(copy);
  watch.observe(span, {
    attributes: true,
    attributeFilter: ["aria-expanded", "aria-controls"],
    childList: true,
  });
  queueMicrotask(copy);
};

/**
 * Our trigger wrapper for a ui-sdk popup: `ref` goes on the trigger part, and
 * `control` is the caller's element inside it — where focus goes back on
 * close, since the span itself takes no focus.
 */
export const wrappedTrigger = (): {
  readonly ref: (span: HTMLElement) => void;
  readonly control: () => HTMLElement | undefined;
} => {
  let held: HTMLElement | undefined;
  return {
    ref: (span) => {
      held = span;
      mirrorTriggerState(span);
    },
    control: () => held?.querySelector<HTMLElement>(FOCUSABLE) ?? undefined,
  };
};

/**
 * A panel that opens from a trigger, on ui-sdk's popover.
 *
 * The trigger is an `inline-flex` span around the caller's element (a box to
 * place against, never `display: contents`); a click or Enter on the element
 * inside reaches it. The panel is non-modal: the page stays usable, and focus
 * or a press leaving it closes it. It shows in the top layer, so it needs no
 * z-index and sits above any dialog it was opened from.
 */
export function Popover(props: PopoverProps) {
  const trigger = wrappedTrigger();
  return (
    <UiPopover
      modal={false}
      open={props.open}
      onOpenChange={(next, details) => {
        if (
          !next &&
          props.keepOpenForPasswordManagers === true &&
          (details.reason === "outside-press" || details.reason === "focus-out") &&
          injected(landedOn(details.event))
        ) {
          details.cancel();
          return;
        }
        props.onOpenChange?.(next);
      }}
    >
      <PopoverTrigger
        ref={trigger.ref}
        class={cx("inline-flex", props.triggerClass)}
        render={(part) => <span {...part}>{props.trigger}</span>}
      />
      <PopoverContent
        aria-label={props.label}
        side={props.side ?? "bottom"}
        align={props.align ?? "center"}
        sideOffset={8}
        collisionPadding={8}
        initialFocus={props.initialFocus ?? "auto"}
        finalFocus={props.restoreFocus === false ? "none" : trigger.control}
        class={cx(
          "border border-surface-border bg-surface-primary text-small",
          "text-on-surface-primary shadow-large",
          props.variant === "menu" ? "rounded-xl py-2" : "rounded-lg p-3",
          props.fitViewport === true &&
            "scrollbar-subtle max-h-(--available-height) overflow-y-auto",
          props.class,
        )}
      >
        {props.children}
      </PopoverContent>
    </UiPopover>
  );
}
