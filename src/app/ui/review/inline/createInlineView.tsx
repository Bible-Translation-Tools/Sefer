import { Effect } from "effect";
import { onCleanup, untrack } from "solid-js";

import { m } from "#app/paraglide/messages";

import type { Shell } from "../../../ProjectContext";
import { shellKeys } from "../../../settings";
import { MenuCheckbox } from "../../primitives";
import { followSetting } from "../followSetting";

/**
 * How the inline layout draws, the same on every screen that uses it: the
 * active verse banded (`review.band`), unchanged chapters folded
 * (`review.fold`), spacing-only changes hidden (`review.hideSpacing`), and
 * the text in USFM on request. The text stays in the
 * mode the person chose; leaving puts the mode back as it was.
 */
export function createInlineView(shell: Shell) {
  const keys = shellKeys(shell.services.settings);
  const set = (key: typeof keys.reviewBand, on: boolean): void =>
    void shell.services.run(Effect.result(shell.services.settings.set(key, on)));
  const band = followSetting(shell.services, keys.reviewBand, "inlineBand");
  const fold = followSetting(shell.services, keys.reviewFold, "inlineFold");
  const hideSpacing = followSetting(shell.services, keys.reviewHideSpacing, "inlineHideSpacing");

  const modeBefore = untrack(() => shell.mode());
  const usfm = (): boolean => shell.mode() === "usfm";
  const toggleUsfm = (): void => shell.setMode(usfm() ? "default" : "usfm");
  onCleanup(() => shell.setMode(modeBefore));

  /** The view's switches, for the ⋯ menu above the cards. */
  const menuItems = () => (
    <>
      <MenuCheckbox
        checked={band()}
        onChange={(on) => set(keys.reviewBand, on)}
        data-testid="inline-band"
      >
        {m.settings_review_band()}
      </MenuCheckbox>
      <MenuCheckbox
        checked={fold()}
        onChange={(on) => set(keys.reviewFold, on)}
        data-testid="inline-fold"
      >
        {m.settings_review_fold()}
      </MenuCheckbox>
      <MenuCheckbox
        checked={hideSpacing()}
        onChange={(on) => set(keys.reviewHideSpacing, on)}
        data-testid="inline-hide-spacing"
      >
        {m.settings_review_hide_spacing()}
      </MenuCheckbox>
      <MenuCheckbox checked={usfm()} onChange={toggleUsfm} data-testid="inline-usfm">
        {m.review_show_usfm_markup()}
      </MenuCheckbox>
    </>
  );

  return { band, fold, hideSpacing, usfm, toggleUsfm, menuItems };
}
