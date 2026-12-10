import { createSignal } from "solid-js";

/**
 * The Bible open in the resource column, while one is: the editor's ⋯ menu
 * offers "Match formatting to …" from it (Thomas, 2026-12-10). A module signal
 * like `sidebarSlot.ts`: the column writes it and clears it as it closes, and
 * the menu, in another subtree, only reads it.
 */
const [shownSource, setShownSource] = createSignal<
  { readonly id: string; readonly title: string } | undefined
>(undefined, { name: "shownSource" });

export { setShownSource, shownSource };
