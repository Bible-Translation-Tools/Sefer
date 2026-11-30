import type { BookId } from "@wycliffeassociates/sefer-text/book";
import type { Source } from "@wycliffeassociates/sefer-text/source";
import { createSignal } from "solid-js";

import type { SuggestionDetails } from "./suggestions";

/**
 * Design-build stand-ins for what only git and a forge can supply: the last
 * recorded version, the shared project, the version both last agreed on, and a
 * suggestion's details. Review's state switcher in the design panel sets them
 * over the fixture project so the REAL screen can be put in every state.
 *
 * Every reader checks `__SEFER_DESIGN__` first, so a production build folds
 * the lookups away and never sees this module's signal set.
 */
export interface RecordedStandIn {
  readonly head: string;
  readonly texts: ReadonlyMap<BookId, Source>;
}

/** One draft in a pool of several, merged at once: whose it is and its books. */
export interface PoolSourceStandIn {
  readonly id: string;
  readonly name: string;
  /** What they were doing: "Proofreading", "Names check". */
  readonly role: string;
  /** Where the copy came from: a remote, a URL, a zip. Each is a CompareSource in the end. */
  readonly origin: string;
  /** A CSS colour for the person's chip. */
  readonly tone: string;
  readonly texts: ReadonlyMap<BookId, string>;
}

/** Several drafts, each diffed against the same base: the text that was sent out. */
export interface PoolStandIn {
  readonly baseLabel: string;
  readonly base: ReadonlyMap<BookId, string>;
  readonly sources: readonly PoolSourceStandIn[];
}

interface DesignStandIn {
  readonly head?: RecordedStandIn;
  readonly shared?: RecordedStandIn;
  readonly base?: RecordedStandIn;
  readonly suggestion?: SuggestionDetails;
  /** Who made the shared project's changes, for a layout that names people. */
  readonly author?: string;
  /** Who is editing on this device, for a layout that names people. */
  readonly editor?: string;
  /** A pool of drafts merged at once, for the inline layout. */
  readonly pool?: PoolStandIn;
}

const [standIn, setStandIn] = createSignal<DesignStandIn>(
  {},
  { name: "designStandIn", ownedWrite: true },
);

export const designStandIn = standIn;
export const setDesignStandIn = setStandIn;
