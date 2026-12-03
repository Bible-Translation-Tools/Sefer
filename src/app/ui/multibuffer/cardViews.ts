import { createMemo, createSignal, untrack, type Accessor } from "solid-js";

import type { Extent } from "#core/excerpts/excerpts";

import { CARD_VIEW, reduce, sameExtent, type CardEvent, type CardView } from "./cardState";

export interface CardViews<Drawn> {
  readonly view: (key: string) => CardView;
  readonly send: (key: string, event: CardEvent) => void;
  readonly extents: Accessor<ReadonlyMap<string, Extent>>;
  // Untracked: a builder re-run by `extents` must not subscribe to one card.
  readonly extentOf: (key: string) => Extent | undefined;
  readonly drawn: {
    readonly set: (key: string, drawn: Drawn) => void;
    readonly get: (key: string) => Drawn | undefined;
  };
}

export const createCardViews = <Drawn>(name: string): CardViews<Drawn> => {
  const [views, setViews] = createSignal<ReadonlyMap<string, CardView>>(new Map(), {
    name: `${name}Views`,
  });

  // One signal per card, so a card reads only its own view: with the one map above as the read,
  // a "Why?" on one card re-ran every mounted card's header and rebuilt its finding lines.
  interface Cell {
    readonly get: () => CardView;
    readonly set: (next: CardView) => void;
  }
  const cells = new Map<string, Cell>();
  const cell = (key: string): Cell => {
    const held = cells.get(key);
    if (held !== undefined) return held;
    const [read, write] = createSignal<CardView>(untrack(views).get(key) ?? CARD_VIEW, {
      name: `${name}View`,
    });
    const made: Cell = { get: () => read(), set: (next) => write(() => next) };
    cells.set(key, made);
    return made;
  };

  const extents = createMemo<ReadonlyMap<string, Extent>>(
    () => {
      const out = new Map<string, Extent>();
      for (const [key, view] of views()) if (view.extent !== undefined) out.set(key, view.extent);
      return out;
    },
    {
      name: `${name}Extents`,
      equals: (a, b) =>
        a.size === b.size && [...a].every(([key, extent]) => sameExtent(extent, b.get(key))),
    },
  );

  let held: { readonly key: string; readonly drawn: Drawn } | undefined;

  return {
    view: (key) => cell(key).get(),
    send: (key, event) => {
      const next = reduce(untrack(views).get(key) ?? CARD_VIEW, event);
      cell(key).set(next);
      setViews((was) => new Map(was).set(key, next));
    },
    extents,
    extentOf: (key) => untrack(extents).get(key),
    drawn: {
      set: (key, drawn) => {
        held = { key, drawn };
      },
      get: (key) => (held?.key === key ? held.drawn : undefined),
    },
  };
};
