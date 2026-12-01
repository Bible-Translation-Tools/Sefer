import { For } from "solid-js";

import { renderRich, type Tier } from "#core/findings/messages";
import type { FindingMessage } from "#core/galley";

import { sousWords } from "../../sousWords";
import { Kbd, KBD_CLASS } from "../primitives";

/** A sentence's run of words, or a mark it quotes, which is drawn as a keycap. */
type Part = string | { readonly glyph: string };

/**
 * The one reading of a Sous sentence into parts: the words in the interface
 * language, every mark the sentence quotes (`<g>`) kept apart so it can be
 * drawn as a keycap. "after <g>.</g>." would otherwise read "after .." — the
 * mark and the full stop that ends the sentence.
 */
const partsOf = (message: FindingMessage, tier: Tier): readonly Part[] =>
  renderRich<Part>(message, tier, (glyph) => ({ glyph }), sousWords());

export function SousSentence(props: { readonly message: FindingMessage; readonly tier: Tier }) {
  return (
    <For each={partsOf(props.message, props.tier)}>
      {(part) => (typeof part === "string" ? part : <Kbd>{part.glyph}</Kbd>)}
    </For>
  );
}

/**
 * The same sentence as plain DOM, for a surface Solid does not draw: the
 * editor's finding popup. Same parts, same keycap.
 */
export const sousSentenceNode = (message: FindingMessage, tier: Tier): HTMLElement => {
  const out = document.createElement("span");
  for (const part of partsOf(message, tier)) {
    if (typeof part === "string") {
      out.append(part);
      continue;
    }
    const kbd = document.createElement("kbd");
    kbd.className = KBD_CLASS;
    kbd.textContent = part.glyph;
    out.append(kbd);
  }
  return out;
};
