import { Show } from "solid-js";

import { m } from "#app/paraglide/messages";
import type { Finding } from "#core/findings/finding";
import type { ProofCheck } from "#core/findings/proofreading";

import { SousSentence } from "../panels/SousSentence";
import { Button, Popover, type PopoverAnchor } from "../primitives";
import { groupName, type ProofMark } from "./proofreading";

export interface ProofPopupProps {
  readonly mark: ProofMark;
  readonly check: ProofCheck;
  /** The host finding behind the mark; absent for the engine's own (verse numbers, markup). */
  readonly finding: Finding | undefined;
  readonly anchor: PopoverAnchor;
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
 * is one, OK here, and Always allow and Turn off where the finding has them.
 */
export function ProofPopup(props: ProofPopupProps) {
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
      align="start"
      sideOffset={6}
      class="proof-card w-max max-w-[34rem] rounded-2xl border border-surface-border bg-surface-primary p-0 shadow-(--shadow-large)"
    >
      <div data-testid="proof-popup" class="flex flex-col gap-3 p-4">
        <h2 class="font-semibold text-on-surface-primary">
          {props.place ?? groupName(props.check.group)}
        </h2>
        <p class="text-on-surface-primary">
          <Show when={props.finding?.described} fallback={props.mark.message}>
            {(described) => <SousSentence message={described()} tier="headline" />}
          </Show>
        </p>

        {/* Paisano's lint card: OK here, Always allow, Turn off along the bottom, all md secondary (Thomas, 2026-12-10). */}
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
          <Show when={props.turnOff}>
            {(answer) => (
              <Button variant="accent" data-testid="proof-turn-off" onClick={close(answer().run)}>
                {answer().label}
              </Button>
            )}
          </Show>
        </div>
      </div>
    </Popover>
  );
}
