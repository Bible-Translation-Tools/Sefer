import type { JSX } from "@solidjs/web";
import {
  Resizable as UiResizable,
  ResizableHandle,
  ResizablePanel,
  createResizableController,
  type ResizableSize,
} from "@ui-sdk/solid/resizable";
import ChevronLeft from "lucide-solid/icons/chevron-left";
import { For, Show, createContext, createSignal, onCleanup, untrack, useContext } from "solid-js";

import { cx, type ClassValue } from "./cx";

interface PanelSpec {
  readonly minSize: number;
  readonly maxSize: number;
  /** A floor in pixels, read at each drag: a panel whose content has a measure of its own. */
  readonly minPixels: () => number;
  readonly maxPixels: () => number;
  readonly onCollapse?: () => void;
}

interface SplitContext {
  readonly orientation: "horizontal" | "vertical";
  readonly addPanel: (spec: PanelSpec) => number;
  readonly addHandle: () => number;
  /** The panel's bounds as ui-sdk sizes: the tighter of the fraction and the pixels. */
  readonly bound: (index: number, side: "min" | "max") => ResizableSize;
  readonly pullOf: (index: number) => number | undefined;
  readonly press: (before: number, event: PointerEvent) => void;
}

const SplitContextValue = createContext<SplitContext>();

const useSplit = (): SplitContext => {
  const held = useContext(SplitContextValue);
  if (held === undefined) {
    throw new Error("Resizable.Panel and Resizable.Handle must be inside Resizable.Root");
  }
  return held;
};

interface ResizableRootProps {
  readonly orientation?: "horizontal" | "vertical";
  readonly onSizesChange?: (sizes: readonly number[]) => void;
  readonly class?: ClassValue;
  readonly children: JSX.Element;
}

/**
 * A split on ui-sdk's resizable: the drag, the keys (arrows, Home/End, Enter
 * to close a panel that can close), the separator's values and the cursor are
 * ui-sdk's. Kept ours, on top of it:
 *
 * - Bounds in fractions AND pixels, the pixels read again at each press: a
 *   panel's bound is the tighter of the two, handed to ui-sdk in pixels once
 *   the split has a width.
 * - Closing is the caller's. ui-sdk would shrink the panel to nothing; here
 *   the close is refused (`details.cancel()`), the sizes go back to where the
 *   drag began, and `onCollapse` asks the caller, who hides the panel so its
 *   width comes back with it.
 * - The collapse hint: how far past the minimum the pointer has pulled, which
 *   ui-sdk does not report (it holds the panel at its minimum), measured from
 *   the pointer itself.
 */
function Root(props: ResizableRootProps) {
  const staticOrientation = untrack(() => props.orientation ?? "horizontal");
  const vertical = staticOrientation === "vertical";
  const controller = createResizableController();
  const specs: PanelSpec[] = [];
  const [width, setWidth] = createSignal(0, { name: "splitWidth", ownedWrite: true });
  // Bumped at each press, so a pixel bound that moved (a font, a measure) is read again.
  const [tick, setTick] = createSignal(0, { name: "splitTick", ownedWrite: true });
  const [pull, setPull] = createSignal<
    { readonly index: number; readonly amount: number } | undefined
  >(undefined, { name: "splitPull", ownedWrite: true });
  let started: readonly number[] = [];
  let closed = false;

  const watch = new ResizeObserver(([entry]) => {
    if (entry !== undefined)
      setWidth(vertical ? entry.contentRect.height : entry.contentRect.width);
  });
  onCleanup(() => watch.disconnect());

  const context: SplitContext = {
    orientation: staticOrientation,
    addPanel: (spec) => specs.push(spec) - 1,
    addHandle: () => specs.length - 1,
    bound: (index, side) => {
      tick();
      const spec = specs[index];
      const total = width();
      if (spec === undefined) return side === "min" ? 0 : 100;
      if (total === 0) return (side === "min" ? spec.minSize : spec.maxSize) * 100;
      return side === "min"
        ? `${Math.max(spec.minSize * total, spec.minPixels())}px`
        : `${Math.min(spec.maxSize * total, spec.maxPixels())}px`;
    },
    pullOf: (index) => {
      const held = pull();
      return held !== undefined && held.index === index ? held.amount : undefined;
    },
    press: (before, event) => {
      setTick((at) => at + 1);
      started = controller.getLayout();
      closed = false;
      const spec = specs[before];
      const handle = event.currentTarget;
      const panel = handle instanceof HTMLElement ? handle.previousElementSibling : null;
      if (spec?.onCollapse === undefined || !(panel instanceof HTMLElement)) return;
      const origin = vertical ? event.clientY : event.clientX;
      const from = vertical ? panel.offsetHeight : panel.offsetWidth;
      const move = (moving: PointerEvent): void => {
        const floor = Math.max(spec.minSize * width(), spec.minPixels());
        const wanted = from + (vertical ? moving.clientY : moving.clientX) - origin;
        setPull(
          !closed && wanted < floor && floor > 0
            ? { index: before, amount: Math.min(1, (floor - wanted) / (floor / 2)) }
            : undefined,
        );
      };
      const stop = (): void => {
        setPull(undefined);
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", stop);
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", stop);
    },
  };

  return (
    <SplitContextValue value={context}>
      <UiResizable
        ref={(element: HTMLElement) => watch.observe(element)}
        orientation={staticOrientation}
        controller={controller}
        onLayoutChange={(layout, details) => {
          const shut = layout.findIndex(
            (size, index) => specs[index]?.onCollapse !== undefined && size < 0.5,
          );
          if (shut !== -1) {
            // The caller closes the panel, by hiding it; the sizes stay where the drag began.
            details.cancel();
            if (closed) return;
            closed = true;
            setPull(undefined);
            if (started.length > 0) props.onSizesChange?.(started.map((size) => size / 100));
            specs[shut]?.onCollapse?.();
            return;
          }
          props.onSizesChange?.(layout.map((size) => size / 100));
        }}
        class={cx("size-full", props.class)}
      >
        {props.children}
      </UiResizable>
    </SplitContextValue>
  );
}

interface ResizablePanelProps {
  readonly initialSize?: number;
  readonly minSize?: number;
  readonly maxSize?: number;
  /**
   * A floor in pixels as well as the fraction: the drag stops there, and the
   * panel will not shrink below it when the window does.
   */
  readonly minPixels?: () => number;
  /** A ceiling in pixels as well as the fraction, the same way. */
  readonly maxPixels?: () => number;
  readonly onCollapse?: () => void;
  readonly collapseHint?: { readonly title: string; readonly detail: string };
  readonly class?: ClassValue;
  readonly children: JSX.Element;
}

const CHEVRONS = [0, 1, 2, 3, 4] as const;

function Panel(props: ResizablePanelProps) {
  const split = useSplit();
  const index = untrack(() =>
    split.addPanel({
      minSize: props.minSize ?? 0,
      maxSize: props.maxSize ?? 1,
      minPixels: () => props.minPixels?.() ?? 0,
      maxPixels: () => props.maxPixels?.() ?? Number.POSITIVE_INFINITY,
      onCollapse: props.onCollapse,
    }),
  );
  const initial = untrack(() => props.initialSize);

  return (
    <ResizablePanel
      data-resizable-panel={index}
      {...(initial === undefined ? {} : { defaultSize: initial * 100 })}
      minSize={split.bound(index, "min")}
      maxSize={split.bound(index, "max")}
      collapsible={props.onCollapse !== undefined}
      class={cx("relative min-h-0 min-w-0 overflow-hidden", props.class)}
    >
      {props.children}
      <Show when={props.collapseHint !== undefined && split.pullOf(index)}>
        {(amount) => (
          <div
            data-collapse-hint=""
            role="status"
            class="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-surface-overlay p-4 text-center"
          >
            <p class="text-body font-semibold text-on-surface-invert">
              {props.collapseHint?.title}
            </p>
            <p class="text-small text-on-surface-invert-muted">{props.collapseHint?.detail}</p>

            <div aria-hidden="true" class="flex items-center">
              <For each={CHEVRONS}>
                {(step) => (
                  <ChevronLeft
                    size={24}
                    strokeWidth={2.5}
                    class={cx(
                      "-mx-1 transition-colors",
                      amount() * CHEVRONS.length > CHEVRONS.length - 1 - step
                        ? "text-on-surface-invert"
                        : "text-on-surface-invert-muted/40",
                    )}
                  />
                )}
              </For>
            </div>
          </div>
        )}
      </Show>
    </ResizablePanel>
  );
}

interface ResizableHandleProps {
  readonly label?: string;
  readonly edge?: boolean;
  /**
   * Nothing at rest: the hairline and a grip appear only on hover, focus or
   * drag. For a split whose two sides sit on one surface with no border
   * between them (Refine's language panels).
   */
  readonly quiet?: boolean;
  readonly class?: ClassValue;
}

const gutter = (vertical: boolean): string => (vertical ? "py-1" : "px-1");

const handleLine = (edge: boolean, quiet: boolean, vertical: boolean): string => {
  if (!edge)
    return cx(quiet ? "bg-transparent" : "bg-surface-border", vertical ? "h-px w-full" : "w-px");
  return cx(
    "absolute bg-transparent",
    vertical
      ? "inset-x-0 top-1/2 h-0.5 -translate-y-1/2"
      : "inset-y-0 start-1/2 w-0.5 -translate-x-1/2",
  );
};

const LIT = "group-hover:bg-brand group-focus-visible:bg-brand group-data-dragging:bg-brand";

function Handle(props: ResizableHandleProps) {
  const split = useSplit();
  const before = split.addHandle();
  const vertical = split.orientation === "vertical";

  return (
    <ResizableHandle
      aria-label={props.label}
      class={cx(
        "group relative flex items-stretch justify-center outline-none",
        vertical ? "cursor-row-resize flex-col" : "cursor-col-resize",
        props.edge === true ? "z-10" : gutter(vertical),
        props.edge === true && (vertical ? "h-0" : "w-0"),
        props.class,
      )}
      onPointerDown={(event: PointerEvent) => split.press(before, event)}
    >
      {props.edge === true && (
        <span
          aria-hidden="true"
          class={cx("absolute", vertical ? "inset-x-0 -inset-y-1.5" : "inset-y-0 -inset-x-1.5")}
        />
      )}
      <span
        aria-hidden="true"
        class={cx(
          "rounded-full transition-colors",
          handleLine(props.edge === true, props.quiet === true, vertical),
          LIT,
        )}
      />
      {props.quiet === true && (
        <span
          aria-hidden="true"
          class={cx(
            "absolute rounded-full border border-brand bg-surface-primary opacity-0 transition-opacity",
            "group-hover:opacity-100 group-focus-visible:opacity-100 group-data-dragging:opacity-100",
            vertical
              ? "start-1/2 top-1/2 h-2 w-8 -translate-1/2"
              : "start-1/2 top-1/2 h-8 w-2 -translate-1/2",
          )}
        />
      )}
    </ResizableHandle>
  );
}

export const Resizable = { Root, Panel, Handle };
