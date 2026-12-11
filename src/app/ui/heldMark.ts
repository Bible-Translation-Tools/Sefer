import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { createSignal } from "solid-js";

/**
 * A range the editor keeps highlighted while some other screen part is
 * pointing at it: Findings holds the active card's text lit until another card
 * is picked or the page closes. Drawn with the Find box's highlight, so it is
 * only shown while that box is closed.
 */
export interface HeldMark {
  readonly bookId: BookId;
  readonly from: number;
  readonly to: number;
}

const [heldMark, setHeldMark] = createSignal<HeldMark | undefined>(undefined, {
  name: "heldMark",
  // ownedWrite: Findings clears it from an onCleanup, an owned scope since Solid 2.0.5.
  ownedWrite: true,
});

export { heldMark, setHeldMark };
