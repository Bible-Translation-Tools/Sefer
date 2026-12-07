import type { JSX } from "@solidjs/web";
import { untrack } from "solid-js";

import { m } from "#app/paraglide/messages";

import type { Shell } from "../../../ProjectContext";
import { REVIEW_CARDS_WIDTH } from "../../../settings";
import { Resizable } from "../../primitives";

/**
 * The inline layout's frame: the text centred in its own measure on the left,
 * the cards on the right under their header, the split's width remembered.
 * Only the cards scroll; the header stays at the top.
 */
export function InlineFrame(props: {
  readonly shell: Shell;
  readonly text: JSX.Element;
  readonly header: JSX.Element;
  readonly cards: JSX.Element;
}) {
  // Plain value: Resizable.Panel reads its sizes once, at registration; the split owns the width after.
  const cardsWidth = untrack(() => props.shell.reviewCardsWidth());
  return (
    <div class="flex min-h-0 flex-1 bg-surface-canvas" data-inline-review>
      <Resizable.Root
        class="min-h-0 flex-1"
        onSizesChange={(sizes) => {
          const cards = sizes[1];
          if (cards !== undefined) props.shell.setReviewCardsWidth(cards);
        }}
      >
        <Resizable.Panel class="flex min-h-0 justify-center pe-2">{props.text}</Resizable.Panel>
        <Resizable.Handle label={m.review_resize_columns()} />
        <Resizable.Panel
          initialSize={cardsWidth}
          minSize={REVIEW_CARDS_WIDTH.min}
          maxSize={REVIEW_CARDS_WIDTH.max}
          minPixels={() => 280}
          class="flex min-h-0 flex-col"
        >
          <aside class="flex min-h-0 w-full flex-1 flex-col">
            <div class="flex flex-col gap-3 bg-surface-canvas px-3 pt-3 pb-2 [&_.ms-auto]:ms-0">
              {props.header}
            </div>
            {props.cards}
          </aside>
        </Resizable.Panel>
      </Resizable.Root>
    </div>
  );
}
