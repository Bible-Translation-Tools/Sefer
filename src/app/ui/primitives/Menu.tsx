import type { JSX } from "@solidjs/web";
import {
  Menu as UiMenu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem as UiMenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator as UiMenuSeparator,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import Check from "lucide-solid/icons/check";
import {
  createContext,
  createSignal,
  createUniqueId,
  onSettled,
  untrack,
  useContext,
} from "solid-js";

import { cx, variants, type ClassValue } from "./cx";
import { wrappedTrigger, type PopoverAlign, type PopoverSide } from "./Popover";
import { SwitchTrack } from "./Switch";

export type MenuSize = "md" | "lg";

const MenuSizeValue = createContext<{ readonly size: () => MenuSize }>();

const useSize = (): (() => MenuSize) => {
  const held = useContext(MenuSizeValue);
  if (held === undefined) throw new Error("a menu row must be inside <Menu>");
  return held.size;
};

// ui-sdk's items are focusable even when disabled (the menu pattern asks it),
// so a disabled row still shows where the keyboard is, and looks off by `data-disabled`.
const row = variants({
  base: [
    "flex w-full cursor-pointer items-center text-start text-on-surface-primary outline-none",
    "data-highlighted:bg-surface-secondary",
    "data-disabled:cursor-not-allowed data-disabled:text-on-surface-tertiary",
  ].join(" "),
  variants: {
    size: {
      md: "min-h-12 gap-3 p-3 text-small font-medium [&>svg]:size-5",
      lg: "gap-4 p-4 text-body font-medium",
    },
  },
  defaults: { size: "md" },
});

export interface MenuProps {
  readonly label: string;
  readonly trigger: JSX.Element;
  readonly children: JSX.Element;
  readonly size?: MenuSize;
  readonly side?: PopoverSide;
  readonly align?: PopoverAlign;
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  readonly class?: ClassValue;
  readonly triggerClass?: ClassValue;
  /** False when the opener puts focus back itself (the editor's right-click menu). */
  readonly restoreFocus?: boolean;
  readonly fitViewport?: boolean;
}

/**
 * A menu on ui-sdk's: arrows, Home/End and typeahead, focus on the first row
 * when it opens, back to the trigger when it closes. Non-modal (`modal={false}`)
 * like the popovers, so a press outside both closes it and reaches what it hit.
 */
export function Menu(props: MenuProps) {
  const [own, setOwn] = createSignal(false, { name: "menuOpen" });
  const open = (): boolean => props.open ?? own();
  const change = (next: boolean): void => {
    setOwn(next);
    props.onOpenChange?.(next);
  };
  const trigger = wrappedTrigger();
  // A menu rendered open (the editor's right-click menu) was opened by
  // something other than its trigger, so ui-sdk leaves focus where it was;
  // ours always took the first row, so arrows and typeahead work at once.
  let content: HTMLElement | undefined;
  onSettled(() => {
    if (!untrack(open)) return;
    requestAnimationFrame(() =>
      content
        ?.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])')
        ?.focus(),
    );
  });

  return (
    <MenuSizeValue value={{ size: () => props.size ?? "md" }}>
      <UiMenu modal={false} open={open()} onOpenChange={change}>
        <MenuTrigger
          ref={trigger.ref}
          class={cx("inline-flex", props.triggerClass)}
          render={(part) => (
            // ui-sdk makes a non-button trigger a button with a tab stop; the
            // caller's control inside already is one, so the span keeps no role
            // and leaves the Tab order (-1, which its roving check still accepts).
            <span {...part} role={undefined} tabindex={-1}>
              {props.trigger}
            </span>
          )}
        />
        <MenuContent
          ref={(element: HTMLElement) => {
            content = element;
          }}
          aria-label={props.label}
          side={props.side ?? "bottom"}
          align={props.align ?? "center"}
          sideOffset={8}
          collisionPadding={8}
          finalFocus={props.restoreFocus === false ? "none" : trigger.control}
          class={cx(
            "rounded-xl border border-surface-border bg-surface-primary px-0 py-2 text-small",
            "text-on-surface-primary shadow-large outline-none",
            props.fitViewport === true &&
              "scrollbar-subtle max-h-(--available-height) overflow-y-auto",
            props.class,
          )}
        >
          {props.children}
        </MenuContent>
      </UiMenu>
    </MenuSizeValue>
  );
}

interface RowProps {
  readonly children: JSX.Element;
  readonly icon?: JSX.Element;
  readonly disabled?: boolean;
  readonly title?: string;
  readonly class?: ClassValue;
  readonly "data-testid"?: string;
}

/**
 * Acts and closes. `keepOpen` for a row that changes the menu itself, like a
 * group that unfolds (`expanded` says whether it is).
 */
export function MenuItem(
  props: RowProps & {
    readonly onSelect: () => void;
    readonly keepOpen?: boolean;
    readonly expanded?: boolean;
  },
) {
  const size = useSize();
  return (
    <UiMenuItem
      aria-expanded={props.expanded === undefined ? undefined : props.expanded ? "true" : "false"}
      disabled={props.disabled}
      closeOnSelect={props.keepOpen !== true}
      title={props.title}
      data-testid={props["data-testid"]}
      class={row({ size: size() }, props.class)}
      onSelect={() => props.onSelect()}
    >
      {props.icon}
      {props.children}
    </UiMenuItem>
  );
}

/**
 * Chooses and closes. Each row is its own one-item radio group: callers pass
 * `checked` per row and interleave radios with plain items (the line menu's
 * kinds sit among its actions), which a single group around the set could
 * not hold. Picking closes the menu (`closeOnSelect`), as our radios always have.
 */
export function MenuRadio(
  props: RowProps & { readonly checked: boolean; readonly onSelect: () => void },
) {
  const size = useSize();
  // Unique per row: the menu's arrow keys step through items by value, so rows
  // sharing one ("on") were a single stop and the arrows skipped all but one.
  const value = createUniqueId();
  return (
    <MenuRadioGroup
      class="contents"
      value={props.checked ? value : null}
      onValueChange={() => props.onSelect()}
    >
      <MenuRadioItem
        value={value}
        closeOnSelect
        disabled={props.disabled}
        title={props.title}
        data-testid={props["data-testid"]}
        class={row({ size: size() }, props.class)}
      >
        {props.icon}
        <span class="min-w-0 flex-1">{props.children}</span>
        <Check
          size={16}
          aria-hidden="true"
          class={cx("shrink-0 text-brand", !props.checked && "invisible")}
        />
      </MenuRadioItem>
    </MenuRadioGroup>
  );
}

/** Toggles and stays open. */
export function MenuCheckbox(
  props: RowProps & { readonly checked: boolean; readonly onChange: (checked: boolean) => void },
) {
  const size = useSize();
  const value = createUniqueId();
  return (
    <MenuCheckboxItem
      value={value}
      checked={props.checked}
      onCheckedChange={(next) => props.onChange(next)}
      disabled={props.disabled}
      title={props.title}
      data-testid={props["data-testid"]}
      class={row({ size: size() }, cx("group", props.class))}
    >
      {props.icon}
      <span class="min-w-0 flex-1 truncate">{props.children}</span>
      <span
        aria-hidden="true"
        class="flex size-4 shrink-0 items-center justify-center rounded-sm border-2 border-on-surface-tertiary text-transparent transition-colors group-data-checked:border-brand group-data-checked:bg-brand group-data-checked:text-button-primary-on-surface"
      >
        <Check size={12} strokeWidth={3} />
      </span>
    </MenuCheckboxItem>
  );
}

/** A switch in a menu: on or off, and the menu stays open. */
export function MenuSwitch(
  props: RowProps & { readonly checked: boolean; readonly onChange: (checked: boolean) => void },
) {
  const size = useSize();
  const value = createUniqueId();
  return (
    <MenuCheckboxItem
      value={value}
      checked={props.checked}
      onCheckedChange={(next) => props.onChange(next)}
      disabled={props.disabled}
      title={props.title}
      data-testid={props["data-testid"]}
      class={row({ size: size() }, cx("group", props.class))}
    >
      {props.icon}
      <span class="min-w-0 flex-1 truncate">{props.children}</span>
      <SwitchTrack checked={props.checked} />
    </MenuCheckboxItem>
  );
}

export function MenuLabel(props: { readonly children: JSX.Element; readonly inset?: string }) {
  const size = useSize();
  return (
    <p
      role="presentation"
      class={cx(
        "pb-1 font-semibold tracking-wide text-on-surface-tertiary uppercase",
        size() === "lg" ? "pt-2 text-small" : "pt-1 text-smallest",
        props.inset ?? (size() === "lg" ? "px-4" : "px-3"),
      )}
    >
      {props.children}
    </p>
  );
}

export function MenuSeparator() {
  return <UiMenuSeparator class="my-2 border-t border-surface-border" />;
}
