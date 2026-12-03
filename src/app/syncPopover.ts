import { createSignal } from "solid-js";

/**
 * A request to open the app bar's sync popover from elsewhere: the menu's
 * Review and upload, when the next step is the popover's (put the project
 * online, sign in). Each request bumps the count; the popover opens on a change.
 */
const [asked, setAsked] = createSignal(0, { name: "syncPopoverAsked", ownedWrite: true });

export const syncPopoverAsked = asked;

export const askForSyncPopover = (): void => {
  setAsked((count) => count + 1);
};
