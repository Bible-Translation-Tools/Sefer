import { createEffect, createSignal, type Accessor } from "solid-js";

import { designStandIn } from "#app/designStandIn";
import { m } from "#app/paraglide/messages";
import { suggestionDetails } from "#app/suggestions";

import type { PanelModel } from "../panelModel";
import type { InlineSource } from "./source";

/**
 * Who made the other side's changes, for the cards: a suggestion's author
 * when this is a suggestion, else the other side's short name. Real commit
 * authors for the shared project are a later step.
 */
function createTheirName(panel: PanelModel): Accessor<string> {
  const [author, setAuthor] = createSignal<string | undefined>(undefined, {
    name: "inlineSuggestionAuthor",
  });
  createEffect(
    () => ({ project: panel.shell.project(), number: panel.route.search().pull }),
    ({ project, number }) => {
      if (project === undefined || number === undefined) return;
      void suggestionDetails(panel.shell.services, project, number).then((held) =>
        setAuthor(held?.suggestion.author),
      );
    },
  );
  // A design build's suggestion stands in after the screen opens, so it is read here, not fetched.
  const standIn = (): string | undefined =>
    __SEFER_DESIGN__
      ? (designStandIn().author ?? designStandIn().suggestion?.suggestion.author)
      : undefined;
  return () => standIn() ?? author() ?? panel.sides.rightShort();
}

/** Who is editing on this device: "You", or the design build's stand-in. */
const myName = (): string =>
  (__SEFER_DESIGN__ ? designStandIn().editor : undefined) ?? m.review_you();

/** Review's comparison as the inline layout reads it. */
export function reviewSource(panel: PanelModel): InlineSource {
  const theirName = createTheirName(panel);
  return {
    shell: panel.shell,
    books: panel.units.readerBooks,
    editable: panel.writes.editable,
    decisionFor: panel.decisions.decisionFor,
    effectiveFor: panel.units.effectiveFor,
    originOf: panel.units.originOf,
    originals: panel.decisions.originals,
    seatBook: panel.writes.seatBook,
    names: () => ({ mine: myName(), theirs: theirName() }),
  };
}
