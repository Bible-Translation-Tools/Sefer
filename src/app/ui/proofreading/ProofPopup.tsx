import MoreVertical from "lucide-solid/icons/more-vertical";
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
  readonly onClose: () => void;
  readonly onIgnore: () => void;
  readonly onHideThis: (() => void) | undefined;
  /** Paisano's lint card answers: always allow the flagged text, turn its check off. */
  readonly allow: { readonly label: string; readonly run: () => void } | undefined;
  readonly turnOff: { readonly label: string; readonly run: () => void } | undefined;
  readonly onHideGroup: () => void;
  readonly onShowAll: () => void;
  readonly onSettings: () => void;
}

/**
 * A proofreading mark's popup, opened by a click on it: the group with its
 * colour, a short why-and-what, the engine's longer sentence behind More, a
 * quick fix when there is one, and OK here, on the editor's lint card. Everything else is in its menu.
 */
export function ProofPopup(props: ProofPopupProps) {
  const [more, setMore] = createSignal(false, { name: "proofMore" });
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
      class="proof-card w-max max-w-[34rem] rounded-[10px] border border-surface-border bg-surface-primary p-0 shadow-(--shadow-large)"
    >
      <div data-testid="proof-popup" class="flex flex-col gap-2 px-3 py-2.5">
        <div class="flex items-center gap-2">
          <span
            aria-hidden="true"
            class="size-3 shrink-0 rounded-full"
            style={{ background: `var(--proof-${props.check.group})` }}
          />
          <h2 class="min-w-0 flex-1 truncate font-semibold text-on-surface-primary">
            {groupName(props.check.group)}
          </h2>
          <Menu
            label={m.proof_options()}
            trigger={<IconButton label={m.proof_options()} icon={<MoreVertical />} />}
          >
            <Show when={props.onHideThis}>
              {(hide) => (
                <MenuItem onSelect={close(hide())} data-testid="proof-hide-this">
                  {m.proof_hide_this()}
                </MenuItem>
              )}
            </Show>
            <MenuItem onSelect={close(props.onHideGroup)} data-testid="proof-hide-group">
              {m.proof_hide_group()}
            </MenuItem>
            <MenuItem onSelect={close(props.onShowAll)} data-testid="proof-show-all">
              {m.proof_show_all()}
            </MenuItem>
            <MenuItem onSelect={close(props.onSettings)} data-testid="proof-settings">
              {m.proof_settings()}
            </MenuItem>
          </Menu>
        </div>

        <p class="text-on-surface-primary">
          {checkText(props.check)}{" "}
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
            <Show when={props.finding?.described} fallback={props.mark.message}>
              {(described) => <SousSentence message={described()} tier="headline" />}
            </Show>
            <Show when={props.finding?.described !== undefined && props.finding?.details}>
              {(details) => <span class="mt-2 block">{details()}</span>}
            </Show>
          </p>
        </Show>

        {/* Paisano's lint card: OK here, Always allow, Turn off along the bottom, md (Thomas, 2026-12-09). */}
        <div class="flex flex-wrap items-center gap-2">
          <Show when={props.mark.actions[0]}>
            {(fix) => (
              <Button variant="primary" data-testid="proof-fix" onClick={close(fix().run)}>
                {fix().name}
              </Button>
            )}
          </Show>
          <Button variant="primary" data-testid="proof-ignore" onClick={close(props.onIgnore)}>
            {m.common_fine_here()}
          </Button>
          <Show when={props.allow}>
            {(answer) => (
              <Button data-keep-case data-testid="proof-allow" onClick={close(answer().run)}>
                {answer().label}
              </Button>
            )}
          </Show>
          <Show when={props.turnOff}>
            {(answer) => (
              <Button data-testid="proof-turn-off" onClick={close(answer().run)}>
                {answer().label}
              </Button>
            )}
          </Show>
        </div>
      </div>
    </Popover>
  );
}
