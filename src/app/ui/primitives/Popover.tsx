import type { JSX } from "@solidjs/web";
import { Popover as UiPopover, PopoverContent, PopoverTrigger } from "@ui-sdk/solid/popover";
import { Show } from "solid-js";

import { cx, type ClassValue } from "./cx";

export type PopoverSide = "top" | "bottom" | "left" | "right";
export type PopoverAlign = "start" | "center" | "end";

/** Anything with a box to sit beside: a mark in the text, a point a click landed on. */
export interface PopoverAnchor {
  readonly getBoundingClientRect: () => DOMRect;
}

export interface PopoverProps {
  /** The control that opens it. Without one, give `anchor` and drive `open` yourself. */
  readonly trigger?: JSX.Element;
  /**
   * Placed against this instead of the trigger: read again as it moves. With
   * no trigger, focus goes back on close to whatever held it when it opened.
   */
  readonly anchor?: PopoverAnchor | undefined;
  readonly children: JSX.Element;
  readonly label: string;
  readonly side?: PopoverSide;
  readonly align?: PopoverAlign;
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  /** `toolbar`: a row of choices on the inverted surface, over the text it acts on. */
  readonly variant?: "panel" | "menu" | "toolbar";
  /** The panel itself, once it is in the page: for a caller that listens on it (a hover that keeps it up). */
  readonly contentRef?: (panel: HTMLElement) => void;
  /** Gap from the anchor, and shift along it, in pixels. */
  readonly sideOffset?: number;
  readonly alignOffset?: number;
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
  // Asked of the props object, never by reading `props.trigger`: that would build the caller's JSX again.
  const anchored = !("trigger" in props);
  /** Where focus was when an anchored popover opened: no trigger to go back to. */
  let before: HTMLElement | undefined;
  const remember = (): void => {
    before = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  };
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
      <Show when={!anchored}>
        <PopoverTrigger
          ref={trigger.ref}
          class={cx("inline-flex", props.triggerClass)}
          render={(part) => <span {...part}>{props.trigger}</span>}
        />
      </Show>
      <PopoverContent
        ref={(panel: HTMLElement) => {
          if (anchored) remember();
          props.contentRef?.(panel);
        }}
        aria-label={props.label}
        anchor={props.anchor}
        side={props.side ?? "bottom"}
        align={props.align ?? "center"}
        sideOffset={props.sideOffset ?? 8}
        alignOffset={props.alignOffset}
        collisionPadding={8}
        initialFocus={props.initialFocus ?? "auto"}
        finalFocus={
          props.restoreFocus === false ? "none" : anchored ? () => before : trigger.control
        }
        class={cx(
          props.variant === "toolbar"
            ? // The UI's face even over scripture: the panel sits in the page where it opens.
              "flex gap-1 rounded-xl bg-surface-invert p-1 font-(family-name:--font-ui) text-small text-on-surface-invert shadow-medium"
            : [
                "border border-surface-border bg-surface-primary text-small",
                "text-on-surface-primary shadow-large",
                props.variant === "menu" ? "rounded-xl py-2" : "rounded-lg p-3",
              ],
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
