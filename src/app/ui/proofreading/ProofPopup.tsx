import MoreVertical from "lucide-solid/icons/ellipsis-vertical";
import PowerOff from "lucide-solid/icons/power-off";
import { Show, createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";
import type { Finding } from "#core/findings/finding";
import type { ProofCheck } from "#core/findings/proofreading";

import { SousSentence } from "../panels/SousSentence";
import { Button, IconButton, Menu, MenuItem, Popover, type PopoverAnchor } from "../primitives";
import { checkText, groupName, type ProofMark } from "./proofreading";

export interface ProofPopupProps {
  readonly mark: ProofMark;
  readonly check: ProofCheck;
  /** The host finding behind the mark; absent for the engine's own (verse numbers, markup). */
  readonly finding: Finding | undefined;
  readonly anchor: PopoverAnchor;
  /** Left of a point at the window's right edge, or centred above or below the squiggle. */
  readonly side: "left" | "top" | "bottom";
  /** The verse the mark is in, labelled in the project's book names; the group's name when unknown. */
  readonly place: string | undefined;
  readonly onClose: () => void;
  readonly onIgnore: () => void;
  /** Paisano's lint card answers: always allow the flagged text, turn its check off. */
  readonly allow: { readonly label: string; readonly run: () => void } | undefined;
  readonly turnOff: { readonly label: string; readonly run: () => void } | undefined;
}

/**
 * A proofreading mark's popup, opened by a click on it: the verse it is in,
 * the engine's sentence, then the lint card's answers — a quick fix when there
 * is one, OK here, Always allow where the finding has it, and Turn off in the
 * kebab at the top right.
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
      side={props.side}
      align={props.side === "left" ? "start" : "center"}
      contentRef={(panel) => (card = panel)}
      sideOffset={props.side === "left" ? 0 : 6}
      class="proof-card w-max max-w-[420px] rounded-2xl border border-surface-border bg-surface-primary p-3! shadow-(--shadow-large)"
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
          <Show when={props.turnOff}>
            {(answer) => (
              <Menu
                label={groupName(props.check.group)}
                side="bottom"
                align="end"
                trigger={
                  <IconButton
                    data-testid="proof-menu"
                    label={m.proof_options()}
                    icon={<MoreVertical />}
                  />
                }
              >
                <MenuItem
                  data-testid="proof-turn-off"
                  icon={<PowerOff aria-hidden="true" />}
                  onSelect={close(answer().run)}
                >
                  {answer().label}
                </MenuItem>
              </Menu>
            )}
          </Show>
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

        {/* Paisano's lint card: OK here and Always allow along the bottom, Turn off in the kebab, all md secondary (Thomas, 2026-12-10). */}
        <div class="flex flex-wrap items-center gap-2">
          <Show when={props.mark.actions[0]}>
            {(fix) => (
              <Button variant="accent" data-testid="proof-fix" onClick={close(fix().run)}>
                {fix().name}
              </Button>
            )}
          </Show>
          <Button variant="accent" data-testid="proof-ignore" onClick={close(props.onIgnore)}>
            {m.common_fine_here()}
          </Button>
          <Show when={props.allow}>
            {(answer) => (
              <Button
                variant="accent"
                data-keep-case
                data-testid="proof-allow"
                onClick={close(answer().run)}
              >
                {answer().label}
              </Button>
            )}
          </Show>
        </div>
      </div>
    </Popover>
  );
}
