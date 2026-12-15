import { Show, createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";
import type { Finding } from "#core/findings/finding";
import type { ProofCheck } from "#core/findings/proofreading";

import { SousSentence } from "../panels/SousSentence";
import { Button, Popover, type PopoverAnchor } from "../primitives";
import { checkText, groupName, type ProofMark } from "./proofreading";

export interface ProofPopupProps {
  readonly mark: ProofMark;
  readonly check: ProofCheck;
  /** The host finding behind the mark; absent for the engine's own (verse numbers, markup). */
  readonly finding: Finding | undefined;
  /** The squiggle on the clicked line: the card opens below it, or above when there is no room. */
  readonly anchor: PopoverAnchor;
  /** Opened from the keyboard: focus goes to its first answer, and back to the text on close. */
  readonly fromKeyboard: boolean;
  /** The verse the mark is in, labelled in the project's book names; the group's name when unknown. */
  readonly place: string | undefined;
  readonly onClose: () => void;
  /** OK here; absent where the mark may not be waved through (the markup's own errors). */
  readonly onIgnore: (() => void) | undefined;
  /** Paisano's lint card answers: always allow the flagged text. Turning a check off is in Settings. */
  readonly allow: { readonly label: string; readonly run: () => void } | undefined;
}

/** Half the answer row less half its gap, never narrower than the label. */
const HALF = "min-w-fit flex-[1_1_calc(50%-4px)]";

/**
 * A proofreading mark's popup, opened by a click on it: the verse it is in,
 * the engine's sentence, then the lint card's answers — a quick fix when there
 * is one, OK here, and Always allow. Turning a check off is in Settings.
 */
export function ProofPopup(props: ProofPopupProps) {
  const [more, setMore] = createSignal(false, { name: "proofMore" });
  // Draggable by its header, in case it still covers something (Thomas, 2026-12-11):
  // the CSS `translate` moves it on top of where the popover placed it.
  let card: HTMLElement | undefined;
  const drag = (start: PointerEvent): void => {
    if (card === undefined || start.button !== 0) return;
    if (start.target instanceof Element && start.target.closest("button") !== null) return;
    const panel = card;
    const [x0, y0] = (panel.style.translate || "0px 0px").split(" ").map((v) => parseFloat(v) || 0);
    const handle = start.currentTarget;
    if (!(handle instanceof HTMLElement)) return;
    handle.setPointerCapture(start.pointerId);
    start.preventDefault();
    const move = (event: PointerEvent): void => {
      panel.style.translate = `${x0 + event.clientX - start.clientX}px ${y0 + event.clientY - start.clientY}px`;
    };
    const end = (): void => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };
  const close = (then: () => void) => () => {
    props.onClose();
    then();
  };
  return (
    <Popover
      label={groupName(props.check.group)}
      anchor={props.anchor}
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      side="bottom"
      align="center"
      contentRef={(panel) => {
        card = panel;
        // The popover moves focus only when a control opens it; this one mounts open.
        if (props.fromKeyboard)
          setTimeout(() =>
            // The first answer, else More (a mark with no answers, as the engine's).
            (
              panel.querySelector<HTMLElement>("[data-proof-answers] button") ??
              panel.querySelector<HTMLElement>("button")
            )?.focus(),
          );
      }}
      sideOffset={6}
      class="proof-card w-max max-w-[280px] rounded-2xl border border-surface-border bg-surface-primary p-3! shadow-(--shadow-large)"
    >
      <div data-testid="proof-popup" class="flex flex-col gap-3">
        <div
          class="-m-3 mb-0 flex cursor-grab touch-none items-center gap-2 p-3 pb-0 select-none active:cursor-grabbing"
          data-testid="proof-drag"
          onPointerDown={drag}
        >
          <h2 class="min-w-0 flex-1 truncate font-semibold text-on-surface-primary">
            {props.place ?? groupName(props.check.group)}
          </h2>
        </div>
        <p class="text-on-surface-primary">
          <Show when={props.finding?.described} fallback={props.mark.message}>
            {(described) => <SousSentence message={described()} tier="headline" />}
          </Show>{" "}
          <button
            type="button"
            class="cursor-pointer text-brand underline-offset-2 hover:underline"
            aria-expanded={more() ? "true" : "false"}
            onClick={() => setMore(!more())}
          >
            {more() ? m.proof_less() : m.proof_more()}
          </button>
        </p>
        <Show when={more()}>
          <p data-testid="proof-more" class="text-small text-on-surface-secondary">
            {checkText(props.check)}
            <Show when={props.finding?.details}>
              {(details) => <span class="mt-2 block">{details()}</span>}
            </Show>
          </p>
        </Show>

        {/* Paisano's lint card: OK here and Always allow along the bottom (Thomas, 2026-12-10).
            Equal halves when both fit on one line, else each the full width (2026-12-11):
            each grows from half the row but never below its own label, so a long label
            pushes it onto its own line, where it grows to the whole row. */}
        <Show when={props.mark.actions[0] ?? props.onIgnore ?? props.allow}>
          <div data-proof-answers class="flex flex-wrap items-center gap-2">
            <Show when={props.mark.actions[0]}>
              {(fix) => (
                <Button
                  variant="accent"
                  class={HALF}
                  data-testid="proof-fix"
                  onClick={close(fix().run)}
                >
                  {fix().name}
                </Button>
              )}
            </Show>
            <Show when={props.onIgnore}>
              {(okHere) => (
                <Button
                  variant="accent"
                  class={HALF}
                  data-testid="proof-ignore"
                  onClick={close(okHere())}
                >
                  {m.common_fine_here()}
                </Button>
              )}
            </Show>
            <Show when={props.allow}>
              {(answer) => (
                <Button
                  variant="accent"
                  class={HALF}
                  data-keep-case
                  data-testid="proof-allow"
                  onClick={close(answer().run)}
                >
                  {answer().label}
                </Button>
              )}
            </Show>
          </div>
        </Show>
      </div>
    </Popover>
  );
}
