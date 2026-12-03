import type { JSX } from "@solidjs/web";
import ThumbsDown from "lucide-solid/icons/thumbs-down";
import ThumbsUp from "lucide-solid/icons/thumbs-up";
import Undo2 from "lucide-solid/icons/undo-2";
import { Show } from "solid-js";

import { m } from "#app/paraglide/messages";

import { Popover, type PopoverAnchor } from "../../primitives";
import type { Item, Outcome } from "./createInlineItems";

/** One choice in the popup over the text (`Popover variant="toolbar"`): md (48px, text-small, 20px icon), no border. */
function PopupChoice(props: {
  readonly icon: JSX.Element;
  readonly onClick: () => void;
  readonly children: JSX.Element;
}) {
  return (
    <button
      type="button"
      class="flex h-12 cursor-pointer items-center gap-2 rounded-lg px-4 font-medium hover:bg-on-surface-invert/10"
      onClick={() => props.onClick()}
    >
      {props.icon}
      {props.children}
    </button>
  );
}

/**
 * Accept / Reject over a changed word in the text, or, over a decided change's
 * underline, what was decided with Undo: a shortcut beside the card's own
 * buttons, so focus stays in the text.
 */
export function ChangePopup(props: {
  readonly item: Item | undefined;
  readonly at: PopoverAnchor | undefined;
  /** Over a decided change: say what was decided, rather than offer a choice. */
  readonly settled: boolean;
  readonly outcomeOf: (item: Item) => Outcome;
  readonly onDecide: (item: Item, outcome: "accepted" | "rejected" | undefined) => void;
  readonly onClose: () => void;
  /** The pointer came onto the popup, or left it: a settled note stays while it is over it. */
  readonly onEnter: () => void;
  readonly onLeave: () => void;
}): JSX.Element {
  return (
    <Popover
      open={props.item !== undefined}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      anchor={props.at}
      label={props.item?.reference ?? ""}
      variant="toolbar"
      side="top"
      align="start"
      sideOffset={6}
      // Focus stays in the text: the popup is a shortcut beside the card's own buttons.
      initialFocus="none"
      contentRef={(panel) => {
        panel.dataset.inlinePopup = "";
        panel.addEventListener("mouseenter", () => props.onEnter());
        panel.addEventListener("mouseleave", () => props.onLeave());
      }}
    >
      <Show when={props.item}>
        {(item) => (
          <Show
            when={!props.settled}
            fallback={
              <>
                <span class="flex items-center gap-2 ps-3 pe-1 whitespace-nowrap text-on-surface-invert/80">
                  <Show
                    when={props.outcomeOf(item()) === "accepted"}
                    fallback={<ThumbsDown size={20} aria-hidden="true" />}
                  >
                    <ThumbsUp size={20} aria-hidden="true" />
                  </Show>
                  {props.outcomeOf(item()) === "accepted"
                    ? m.review_accepted_name_s_change({ name: item().from })
                    : m.review_rejected_name_s_change({ name: item().from })}
                </span>
                <PopupChoice
                  icon={<Undo2 size={20} aria-hidden="true" />}
                  onClick={() => props.onDecide(item(), undefined)}
                >
                  {m.common_undo()}
                </PopupChoice>
              </>
            }
          >
            <PopupChoice
              icon={<ThumbsUp size={20} aria-hidden="true" />}
              onClick={() => props.onDecide(item(), "accepted")}
            >
              {m.review_accept()}
            </PopupChoice>
            <PopupChoice
              icon={<ThumbsDown size={20} aria-hidden="true" />}
              onClick={() => props.onDecide(item(), "rejected")}
            >
              {m.review_reject()}
            </PopupChoice>
          </Show>
        )}
      </Show>
    </Popover>
  );
}

/**
 * Over text published after the suggestion was made: a tooltip saying it is not part of the
 * suggestion, and that its author never saw it. Who published it waits for commit authors.
 */
export function PublishedNote(props: {
  readonly at: PopoverAnchor | undefined;
  readonly onClose: () => void;
  readonly onEnter: () => void;
  readonly onLeave: () => void;
}): JSX.Element {
  return (
    <Popover
      open={props.at !== undefined}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      anchor={props.at}
      label={m.review_published_after_the_suggestion()}
      variant="toolbar"
      side="top"
      align="start"
      sideOffset={6}
      initialFocus="none"
      contentRef={(panel) => {
        panel.dataset.inlinePublished = "";
        panel.addEventListener("mouseenter", () => props.onEnter());
        panel.addEventListener("mouseleave", () => props.onLeave());
      }}
    >
      <span class="block max-w-xs px-3 py-2 text-small text-on-surface-invert/80">
        {m.review_published_after_the_suggestion_hint()}
      </span>
    </Popover>
  );
}
