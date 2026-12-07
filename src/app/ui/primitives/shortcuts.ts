/**
 * A key that runs an action while the component calling it is mounted: ui-sdk's shortcut
 * registry, so a page's keys pause under a modal and the topmost layer wins, like the rest of
 * ui-sdk. Keys are joined with `+` (`mod+k`, `space`, `left`); `repeat: true` keeps running
 * while the key is held.
 */
export { useShortcut } from "@ui-sdk/solid/shortcuts";
