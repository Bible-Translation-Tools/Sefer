import type { JSX } from "@solidjs/web";
import Braces from "lucide-solid/icons/braces";
import Pencil from "lucide-solid/icons/pencil";
import ThumbsDown from "lucide-solid/icons/thumbs-down";
import ThumbsUp from "lucide-solid/icons/thumbs-up";
import { For, Show, createUniqueId } from "solid-js";

import { m } from "#app/paraglide/messages";

import { Button, IconButton, cx } from "../../primitives";
import type { Item, Outcome } from "./createInlineItems";
import { markupLabel, partVerb, type Part, type What } from "./describeChange";

function Quoted(props: { readonly text: string; readonly tone: "removed" | "added" }) {
  return (
    <span
      class={cx(
        "break-words",
        props.tone === "removed" ? "text-on-surface-tertiary line-through" : "text-brand",
      )}
    >
      {m.review_quoted({ text: props.text })}
    </span>
  );
}

/** Where a message puts a component: the message said with a hole, split around it. */
const HOLE = "\u0000";
function Said(props: {
  readonly message: (inputs: { readonly text: string }) => string;
  readonly children: JSX.Element;
}) {
  const parts = (): readonly string[] => props.message({ text: HOLE }).split(HOLE);
  return (
    <>
      {parts()[0]}
      {props.children}
      {parts()[1]}
    </>
  );
}

function WhatHappened(props: { readonly what: What }) {
  return (
    <Show when={props.what.parts.length < 2} fallback={<PartsHappened parts={props.what.parts} />}>
      <OneChange what={props.what} />
    </Show>
  );
}

/** A verse with several tracked changes: one line each, where they stand in the verse. */
function PartsHappened(props: { readonly parts: readonly Part[] }) {
  return (
    <ul class="space-y-1 text-small text-on-surface-secondary" data-inline-parts>
      <For each={props.parts}>
        {(part) => (
          <li>
            <Show when={partVerb(part) === "Replace"}>
              <Quoted text={part.removed} tone="removed" /> →{" "}
              <Quoted text={part.added} tone="added" />
            </Show>
            <Show when={partVerb(part) === "Delete"}>
              <Said message={m.review_delete_text}>
                <Quoted text={part.removed} tone="removed" />
              </Said>
            </Show>
            <Show when={partVerb(part) === "Add"}>
              <Said message={m.review_add_text}>
                <Quoted text={part.added} tone="added" />
              </Said>
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
}

function OneChange(props: { readonly what: What }) {
  return (
    <div class="space-y-1 text-small text-on-surface-secondary">
      <Show when={props.what.verb === "Replace"}>
        <p>
          <Said message={m.review_replace_text}>
            <Quoted text={props.what.removed} tone="removed" />
          </Said>
        </p>
        <p>
          <Said message={m.review_with_text}>
            <Quoted text={props.what.added} tone="added" />
          </Said>
        </p>
      </Show>
      <Show when={props.what.verb === "Delete"}>
        <p>
          <Said message={m.review_delete_text}>
            <Quoted text={props.what.removed} tone="removed" />
          </Said>
        </p>
      </Show>
      <Show when={props.what.verb === "Add"}>
        <p>
          <Said message={m.review_add_text}>
            <Quoted text={props.what.added} tone="added" />
          </Said>
        </p>
      </Show>
      <Show when={props.what.verb === "Formatting"}>
        <p data-inline-markup>{markupLabel(props.what.markers)}</p>
      </Show>
    </div>
  );
}

function CardHead(props: {
  readonly item: Item;
  /** Ids for the name and the reference: what the card's own button is called. */
  readonly ids: { readonly from: string; readonly reference: string };
  readonly end?: JSX.Element;
  /** The text shows USFM now; the badge on a markup-only change turns it on and off. */
  readonly usfm: boolean;
  readonly onToggleUsfm: () => void;
}) {
  return (
    <div class="flex min-w-0 items-center gap-2">
      <span
        aria-hidden="true"
        class="grid size-8 shrink-0 place-items-center rounded-full bg-surface-secondary text-smallest font-semibold text-on-surface-secondary uppercase"
      >
        {props.item.from.slice(0, 1)}
      </span>
      <span
        id={props.ids.from}
        class="min-w-0 truncate text-small font-semibold text-on-surface-primary"
      >
        {props.item.from}
      </span>
      <span
        id={props.ids.reference}
        class="min-w-0 flex-1 truncate text-small text-on-surface-secondary"
      >
        {props.item.reference}
      </span>
      <Show when={props.item.usfmOnly}>
        <IconButton
          variant="tinted"
          size="xs"
          label={props.usfm ? m.review_hide_usfm() : m.review_only_visible_in_usfm()}
          icon={<Braces aria-hidden="true" />}
          aria-pressed={props.usfm ? "true" : "false"}
          // Above the card's own button, which covers the card.
          class="relative shrink-0"
          data-inline-usfm
          onClick={(event: MouseEvent) => {
            event.stopPropagation();
            props.onToggleUsfm();
          }}
        />
      </Show>
      {props.end}
    </div>
  );
}

export function ChangeCard(props: {
  readonly item: Item;
  readonly what: What;
  readonly active: boolean;
  readonly editable: boolean;
  readonly onActivate: () => void;
  readonly onDecide?: (outcome: "accepted" | "rejected") => void;
  /**
   * What the active card offers instead of Accept and Reject, on a screen that
   * does not decide: History's Adopt. Shown only on the active card.
   */
  readonly actions?: JSX.Element;
  /**
   * Decided cards stay in the list: Accept and Reject stay too, the chosen one
   * marked. The other switches sides; the chosen one again takes it back.
   */
  readonly outcome?: Outcome;
  readonly onUndo?: () => void;
  /** Decided, then edited by hand: the verse is neither side's text any more. */
  readonly custom?: boolean;
  /** Pick a side again over custom edits: that side's text comes back. */
  readonly onRepick?: (outcome: "accepted" | "rejected") => void;
  readonly usfm: boolean;
  readonly onToggleUsfm: () => void;
}) {
  const ids = { from: createUniqueId(), reference: createUniqueId() };
  // Decided cards fold to one line once another card is picked, never while still in hand.
  const folded = (): Outcome | undefined =>
    props.custom !== true && !props.active ? props.outcome : undefined;
  return (
    <Show when={folded()} fallback={<OpenCard {...props} ids={ids} />}>
      {(outcome) => (
        <div
          data-inline-card={props.item.key}
          data-inline-decided={outcome()}
          class="relative rounded-xl bg-surface-primary py-1 ps-4 pe-1"
        >
          <button
            type="button"
            aria-labelledby={`${ids.from} ${ids.reference}`}
            class="absolute inset-0 m-0 cursor-pointer rounded-xl"
            data-inline-pick
            onClick={() => props.onActivate()}
          />
          <CardHead
            ids={ids}
            item={props.item}
            usfm={props.usfm}
            onToggleUsfm={props.onToggleUsfm}
            end={
              <span class="relative flex shrink-0 items-center">
                <For each={["accepted", "rejected"] as const}>
                  {(side) => (
                    <IconButton
                      variant="subtle"
                      size="md"
                      label={
                        outcome() === side
                          ? m.common_undo()
                          : side === "accepted"
                            ? m.review_accept()
                            : m.review_reject()
                      }
                      icon={side === "accepted" ? <ThumbsUp /> : <ThumbsDown />}
                      aria-pressed={outcome() === side ? "true" : "false"}
                      disabled={!props.editable}
                      class={cx(
                        "text-on-surface-tertiary",
                        side === "accepted"
                          ? "aria-pressed:text-brand"
                          : "aria-pressed:text-on-surface-error",
                      )}
                      data-inline-choice={side}
                      onClick={(event: MouseEvent) => {
                        event.stopPropagation();
                        if (outcome() === side) props.onUndo?.();
                        else props.onDecide?.(side);
                      }}
                    />
                  )}
                </For>
              </span>
            }
          />
        </div>
      )}
    </Show>
  );
}

type CardProps = Parameters<typeof ChangeCard>[0];
interface CardIds {
  readonly from: string;
  readonly reference: string;
}

function OpenCard(props: CardProps & { readonly ids: CardIds }) {
  return (
    <div
      data-inline-card={props.item.key}
      data-active={props.active ? "" : undefined}
      class="relative space-y-3 rounded-xl bg-surface-primary p-4 transition-shadow data-active:shadow-medium"
    >
      {/* The whole card picks it: a real button laid over the card, named by its
          head; the buttons inside sit above it (`relative`). Not CardFrame: its
          bordered header and footer are not this card's look. */}
      <button
        type="button"
        aria-labelledby={`${props.ids.from} ${props.ids.reference}`}
        // m-0: out of the card's space-y, which would lift its bottom edge.
        class="absolute inset-0 m-0 cursor-pointer rounded-xl"
        data-inline-pick
        onClick={() => props.onActivate()}
      />
      <CardHead
        ids={props.ids}
        item={props.item}
        usfm={props.usfm}
        onToggleUsfm={props.onToggleUsfm}
        end={
          <Show when={props.custom === true}>
            <span
              class="flex shrink-0 items-center gap-1 text-small font-semibold text-on-surface-primary"
              data-inline-outcome="custom"
            >
              <Pencil size={16} aria-hidden="true" />
              {m.review_outcome_custom()}
            </span>
          </Show>
        }
      />
      <WhatHappened what={props.what} />
      <Show when={props.item.yours}>
        <p class="text-smallest text-on-surface-tertiary" data-inline-yours>
          {m.review_yours_not_published_yet()}
        </p>
      </Show>
      <Show when={props.item.both}>
        <p class="text-smallest text-on-surface-tertiary" data-inline-both>
          {m.review_you_changed_this_verse_too()}
        </p>
      </Show>
      <Show when={props.custom === true}>
        <p class="text-smallest text-on-surface-secondary" data-inline-custom>
          {m.review_custom_edits_for_this_verse()}
        </p>
      </Show>
      <Show when={props.custom === true && props.active && props.editable}>
        <div class="grid grid-cols-2 gap-2">
          <Button
            size="md"
            variant="secondary"
            icon={<ThumbsUp />}
            class="relative"
            data-inline-repick="accepted"
            onClick={(event: MouseEvent) => {
              event.stopPropagation();
              props.onRepick?.("accepted");
            }}
          >
            {m.review_accept()}
          </Button>
          <Button
            size="md"
            variant="secondary"
            icon={<ThumbsDown />}
            class="relative"
            data-inline-repick="rejected"
            onClick={(event: MouseEvent) => {
              event.stopPropagation();
              props.onRepick?.("rejected");
            }}
          >
            {m.review_reject()}
          </Button>
        </div>
      </Show>
      <Show when={props.active ? props.actions : undefined}>
        {(actions) => <div class="relative flex flex-wrap gap-2">{actions()}</div>}
      </Show>
      <Show when={props.custom !== true && props.active && props.editable}>
        <div class="grid grid-cols-2 gap-2">
          <For each={["accepted", "rejected"] as const}>
            {(side) => (
              <Button
                size="md"
                variant="secondary"
                icon={side === "accepted" ? <ThumbsUp /> : <ThumbsDown />}
                aria-pressed={props.outcome === side ? "true" : "false"}
                class={cx(
                  "relative",
                  props.outcome === side &&
                    (side === "accepted"
                      ? "ring-2 ring-brand ring-inset"
                      : "ring-2 ring-on-surface-error ring-inset"),
                )}
                data-inline-choice={side}
                onClick={(event: MouseEvent) => {
                  event.stopPropagation();
                  if (props.outcome === side) props.onUndo?.();
                  else props.onDecide?.(side);
                }}
              >
                {side === "accepted" ? m.review_accept() : m.review_reject()}
              </Button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
