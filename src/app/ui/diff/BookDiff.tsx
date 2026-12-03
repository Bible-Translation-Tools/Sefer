import type { JSX } from "@solidjs/web";
import {
  createAlignedGroup,
  editorPolicy,
  mountCard,
  mountDiffView,
  type DiffFold,
  type DiffPaint,
  type EditorBook,
  type EditorHandle,
} from "@wycliffeassociates/sefer-editor";
import { Show, createEffect, createMemo, createSignal, untrack } from "solid-js";

import { m } from "#app/paraglide/messages";
import type { Analysis, MergeSide } from "#core/galley";
import type { DecisionUnit } from "#core/galley/diff";

import "@wycliffeassociates/sefer-editor/editor.css";

import type { ObservabilityService } from "#core/observability";

import { cx } from "../primitives";
import { sameFields, wasBlock, type DiffSides } from "./DiffCard";
import { hunkPaint, sidePaint, type Controls, type Side } from "./paint";

export interface BookDiffApi {
  readonly showUnit: (unit: DecisionUnit) => void;
  readonly middle: () => number | undefined;
  /** The unit under a screen point, in the current text: what a click landed in. */
  readonly unitAt: (point: { readonly x: number; readonly y: number }) => DecisionUnit | undefined;
  /** Every changed word of the unit sits inside the current text's visible area: no need to show it. */
  readonly shows: (unit: DecisionUnit) => boolean;
}

const spanOn = (side: Side, unit: DecisionUnit) =>
  side === "baseline" ? unit.baseline : unit.current;

const unitAt = (
  units: readonly DecisionUnit[],
  side: Side,
  at: number,
): DecisionUnit | undefined => {
  let found: DecisionUnit | undefined;
  for (const unit of units) {
    const span = side === "baseline" ? unit.baseline : unit.current;
    if (span === undefined) continue;
    if (span.from > at) break;
    found = unit;
  }
  return found;
};

/** Where a unit's changed words are in the current text, or the unit itself when none are marked there. */
const changedSpan = (unit: DecisionUnit): { from: number; to: number } | undefined => {
  let from = Number.POSITIVE_INFINITY;
  let to = Number.NEGATIVE_INFINITY;
  for (const run of unit.text?.current ?? []) {
    if (run.kind === "unchanged") continue;
    from = Math.min(from, run.from);
    to = Math.max(to, run.to);
  }
  return from <= to ? { from, to } : unit.current;
};

export interface BookDiffProps {
  readonly sides: DiffSides;
  readonly units: readonly DecisionUnit[];
  readonly split: boolean;
  readonly usfm: boolean;
  readonly controls: Controls | undefined;
  /** A choice to stand above each column in place of its label, side by side only. */
  readonly columnChoice?: ((side: MergeSide) => JSX.Element) | undefined;
  readonly currentLabel: string;
  readonly baselineLabel: string;
  readonly currentFirst?: boolean;
  readonly linked?: () => boolean;
  readonly observability: ObservabilityService;
  readonly initial?: DecisionUnit | undefined;
  readonly ref?: (api: BookDiffApi) => void;
  readonly onPlace?: (unit: DecisionUnit | undefined) => void;
  readonly class?: string;
  readonly live?:
    | { readonly book: EditorBook; readonly analyze: (text: string) => Analysis }
    | undefined;
  readonly awaitLive?: boolean;
  /** One text only: removed words drawn struck through where they stood, as tracked changes. */
  readonly inlineRemoved?: boolean;
  /** No label row above the text: the host already names what it shows. */
  readonly hideLabel?: boolean;
  /** The unit the reader is on: its changed words carry `cm-diff-active` as well. */
  readonly activeUnit?: string | undefined;
  /** A decided unit draws as plain text (unless it is the active one): the text it settled on. */
  readonly settled?: (unit: DecisionUnit) => boolean;
  /** A change from the other side: inline, what only that side has reads as arriving. */
  readonly incoming?: (unit: DecisionUnit) => boolean;
  /** Rows of their own between lines of the one text, e.g. chapters the book lacks. */
  readonly notes?: (text: string) => readonly { readonly at: number; readonly text: string }[];
  /**
   * Stretches of the one text folded to a row each (chapters with no changes). Read
   * reactively: what it reads (a setting, a fold opened) repaints the text.
   */
  readonly folds?: (text: string) => readonly DiffFold[];
}

interface Pane {
  readonly editor: EditorHandle;
  repaint(paint: DiffPaint): void;
  showAt(at: number, align?: "start" | "center"): void;
  destroy(): void;
}

interface Mounted {
  side: Side | "unified";
  mount: Pane;
  paint: () => DiffPaint;
  live: boolean;
}

interface MountArgs {
  readonly split: boolean;
  readonly markup: boolean;
  readonly live: BookDiffProps["live"];
  readonly leftHost: HTMLDivElement | undefined;
  readonly rightHost: HTMLDivElement;
  readonly now: () => { sides: DiffSides; units: readonly DecisionUnit[] };
  readonly operation: ReturnType<ObservabilityService["operation"]>;
  readonly controls: () => Controls | undefined;
  readonly report: (unit: DecisionUnit | undefined) => void;
  readonly linked: () => boolean;
  readonly currentFirst: boolean;
  readonly inlineRemoved: boolean;
  readonly active: () => string | undefined;
  readonly settled: (unit: DecisionUnit) => boolean;
  readonly incoming: (unit: DecisionUnit) => boolean;
  readonly notes: (text: string) => readonly { readonly at: number; readonly text: string }[];
  readonly folds: (text: string) => readonly DiffFold[];
}

const mountPanes = (args: MountArgs): { held: Mounted[]; release: () => void } => {
  const { split, markup, live, leftHost, rightHost, now, operation, controls, report, linked } =
    args;
  const { currentFirst } = args;
  const { sides } = now();
  const mode = markup ? "usfm" : "default";
  const held: Mounted[] = [];
  const releases: (() => void)[] = [];

  const follow = (side: Side, mount: Pane): void => {
    if (split && side !== "current") return;
    releases.push(
      mount.editor.onViewport((where) => {
        if (where === null) return;
        const probe = Math.max(where.top, where.topLineEnd - 1);
        report(unitAt(now().units, side, probe));
      }),
    );
  };

  const add = (
    side: Side | "unified",
    parent: HTMLElement,
    text: string,
    paint: () => DiffPaint,
  ): Pane => {
    if (side !== "baseline" && live !== undefined) {
      const card = mountCard({
        parent,
        book: live.book,
        range: { from: 0, to: live.book.source().text.length },
        clip: false,
        policy: editorPolicy(mode === "usfm" ? "usfm" : "regular"),
        surface: "cm-diff",
        analyze: live.analyze,
        diff: paint(),
        label: `review:${sides.bookId}`,
      });
      const mount: Pane = {
        editor: card,
        repaint: (next) => card.setDiff(next),
        showAt: (at, align = "start") => card.reveal({ from: at }, { scroll: align }),
        destroy: () => card.destroy(),
      };
      held.push({ side, mount, paint, live: true });
      return mount;
    }
    const analysis = side === "baseline" ? sides.baseline : sides.current;
    const view = mountDiffView({
      parent,
      text,
      analyze: () => analysis,
      mode,
      paint: paint(),
    });
    const mount: Pane = {
      editor: view,
      repaint: (next) => view.repaint(next),
      showAt: (at, align) => view.showAt(at, align),
      destroy: () => view.destroy(),
    };
    held.push({ side, mount, paint, live: false });
    return mount;
  };

  const painted = operation.span("review.diff.mount");
  if (split && leftHost !== undefined) {
    const was = add("baseline", leftHost, sides.baselineText, () =>
      sidePaint(now().units, "baseline", markup, undefined, now().sides.baseline, currentFirst),
    );
    const current = add("current", rightHost, sides.currentText, () =>
      sidePaint(now().units, "current", markup, controls(), now().sides.current, currentFirst),
    );
    follow("baseline", was);
    follow("current", current);
    const group = createAlignedGroup("reveal");
    releases.push(
      group.join({ editor: was.editor, book: sides.bookId, leads: linked, follows: linked }),
      group.join({
        editor: current.editor,
        book: sides.bookId,
        leads: linked,
        follows: linked,
      }),
    );
  } else {
    const current = add("unified", rightHost, sides.currentText, () => ({
      notes: args.notes(live?.book.source().text ?? now().sides.currentText),
      folds: args.folds(live?.book.source().text ?? now().sides.currentText),
      ...hunkPaint(
        now().units,
        markup,
        controls(),
        wasBlock(now().sides.baseline, mode),
        now().sides.current,
        args.inlineRemoved,
        args.active(),
        args.settled,
        args.incoming,
      ),
    }));
    follow("current", current);
  }
  painted();
  operation.end("passed", {
    "diff.units": now().units.length,
    "diff.live": live !== undefined,
  });
  return {
    held,
    release: () => {
      for (const release of releases) release();
      for (const entry of held) entry.mount.destroy();
    },
  };
};

export function BookDiff(props: BookDiffProps) {
  const [left, setLeft] = createSignal<HTMLDivElement | undefined>(undefined, { name: "bookLeft" });
  const [right, setRight] = createSignal<HTMLDivElement | undefined>(undefined, {
    name: "bookRight",
  });

  let mounts: Mounted[] = [];

  const placeIn = (side: Side, unit: DecisionUnit): number | undefined => {
    const own = spanOn(side, unit);
    if (own !== undefined) return own.from;
    const units = untrack(() => props.units);
    for (let index = units.indexOf(unit) - 1; index >= 0; index--) {
      const before = units[index];
      const span = before === undefined ? undefined : spanOn(side, before);
      if (span !== undefined) return span.to;
    }
    return 0;
  };
  const showUnit = (unit: DecisionUnit): void => {
    for (const entry of mounts) {
      const at = placeIn(entry.side === "baseline" ? "baseline" : "current", unit);
      if (at !== undefined) entry.mount.showAt(at, "center");
    }
  };
  const middle = (): number | undefined => {
    const entry = mounts.find((held) => held.side !== "baseline");
    return entry?.mount.editor.centerOffset();
  };
  const unitAtPoint = (point: { readonly x: number; readonly y: number }) => {
    const entry = mounts.find((held) => held.side !== "baseline");
    const at = entry?.mount.editor.offsetAt(point);
    return at === undefined
      ? undefined
      : unitAt(
          untrack(() => props.units),
          "current",
          at,
        );
  };
  const shows = (unit: DecisionUnit): boolean => {
    const entry = mounts.find((held) => held.side !== "baseline");
    const pane = untrack(right);
    const span = changedSpan(unit);
    if (entry === undefined || pane === undefined || span === undefined) return false;
    const box = pane.getBoundingClientRect();
    if (box.height === 0) return false;
    const top = entry.mount.editor.offsetAt({ x: box.left + 1, y: box.top + 1 });
    const bottom = entry.mount.editor.offsetAt({ x: box.right - 1, y: box.bottom - 1 });
    return top !== undefined && bottom !== undefined && top <= span.from && span.to <= bottom;
  };
  createEffect(
    () => props.ref,
    (give) => {
      give?.({ showUnit, middle, unitAt: unitAtPoint, shows });
    },
  );

  const built = createMemo(
    () => ({
      bookId: props.sides.bookId,
      baselineText: props.sides.baselineText,
      currentText: props.live === undefined ? props.sides.currentText : undefined,
      live: props.live,
      split: props.split,
      markup: props.usfm,
      decidable: props.controls !== undefined,
      waiting: props.awaitLive === true && props.live === undefined,
      leftHost: left(),
      rightHost: right(),
    }),
    { name: "bookDiffBuilt", equals: sameFields },
  );

  createEffect(
    () => built(),
    ({ split, markup, live, waiting, leftHost, rightHost }) => {
      if (waiting || rightHost === undefined || (split && leftHost === undefined)) return;
      const now = () => untrack(() => ({ sides: props.sides, units: props.units }));
      const { sides } = now();
      const observability = untrack(() => props.observability);
      const operation = observability.operation("review.diff.book", {
        "diff.book": sides.bookId,
        "diff.layout": split ? "split" : "unified",
        "diff.mode": markup ? "usfm" : "regular",
      });
      const controls = (): Controls | undefined => untrack(() => props.controls);
      const onPlace = untrack(() => props.onPlace);
      const report = (unit: DecisionUnit | undefined): void => onPlace?.(unit);
      const linked = (): boolean => untrack(() => props.linked?.() ?? true);
      const { held, release } = mountPanes({
        split,
        markup,
        live,
        leftHost,
        rightHost,
        now,
        operation,
        controls,
        report,
        linked,
        currentFirst: untrack(() => props.currentFirst === true),
        inlineRemoved: untrack(() => props.inlineRemoved === true),
        active: () => untrack(() => props.activeUnit),
        settled: (unit) => untrack(() => props.settled?.(unit) === true),
        incoming: (unit) => untrack(() => props.incoming?.(unit) === true),
        notes: (text) => untrack(() => props.notes?.(text) ?? []),
        folds: (text) => untrack(() => props.folds?.(text) ?? []),
      });
      mounts = held;
      const first = untrack(() => props.initial);
      if (first !== undefined) requestAnimationFrame(() => showUnit(first));

      return () => {
        mounts = [];
        release();
      };
    },
  );

  createEffect(
    () => ({
      units: props.units,
      text: props.sides.currentText,
      decided: props.units.map((unit) => props.controls?.decision(unit) ?? "-").join(","),
      active: props.activeUnit,
      settled: props.units.map((unit) => (props.settled?.(unit) === true ? "s" : "-")).join(""),
      folded: (props.folds?.(props.sides.currentText) ?? []).map((fold) => fold.key).join(","),
    }),
    ({ text }) => {
      for (const entry of mounts) {
        if (entry.live) {
          const editor = entry.mount.editor;
          if (editor.length() !== text.length || editor.text() !== text) continue;
        }
        entry.mount.repaint(untrack(entry.paint));
      }
    },
  );

  return (
    <div
      class={cx(
        props.split ? "grid min-h-0 grid-cols-2 gap-3" : "grid min-h-0 grid-cols-1",
        // Inline's own look (editor.css, beside `.cm-diff-note`).
        props.inlineRemoved === true && "cm-diff-inline",
        props.class,
      )}
      data-diff-book={props.sides.bookId}
    >
      <Show when={props.split}>
        <div class={cx("flex min-h-0 flex-col", props.currentFirst === true && "order-last")}>
          <div class="flex min-w-0 items-center gap-2 pb-1 text-smallest text-on-surface-tertiary">
            <Show
              when={props.columnChoice}
              fallback={<p class="truncate">{props.baselineLabel}</p>}
            >
              {(choice) => choice()("baseline")}
            </Show>
          </div>
          <div class="cm-diff-pane min-h-0 flex-1" ref={setLeft} />
        </div>
      </Show>
      <div class="flex min-h-0 flex-col">
        <Show when={props.hideLabel !== true}>
          <div class="flex min-w-0 items-center gap-2 pb-1 text-smallest text-on-surface-tertiary">
            <Show
              when={props.split ? props.columnChoice : undefined}
              fallback={
                <p class="truncate">
                  {props.currentLabel}
                  <Show when={props.live !== undefined}>
                    <span class="text-brand"> · {m.diff_editable()}</span>
                  </Show>
                </p>
              }
            >
              {(choice) => (
                <>
                  {choice()("current")}
                  <Show when={props.live !== undefined}>
                    <span class="truncate text-brand">{m.diff_editable()}</span>
                  </Show>
                </>
              )}
            </Show>
          </div>
        </Show>
        <div
          class={cx(
            "cm-diff-pane min-h-0 flex-1",
            props.live !== undefined && "cm-diff-live",
            props.controls !== undefined && "cm-diff-deciding",
          )}
          ref={setRight}
        />
      </div>
    </div>
  );
}
