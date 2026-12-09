import { createSignal } from "solid-js";

import type { Locale } from "../../paraglide/runtime";

/**
 * The language the top bar's own labels are drawn in, when the design
 * surface's "Top bar language" tweak picks one; `undefined` is the app's.
 * A module signal and not the shell's: it is a design stand-in, shared by the
 * bar and its Save button, and gone from a production build with the tweak.
 */
const [barLocale, setBarLocale] = createSignal<Locale | undefined>(undefined, {
  name: "barLocale",
});

export { barLocale, setBarLocale };

/** The bar's labels take `{ locale }` only while the tweak has one. */
export const inBar = (): { locale?: Locale } => {
  const locale = barLocale();
  return locale === undefined ? {} : { locale };
};
