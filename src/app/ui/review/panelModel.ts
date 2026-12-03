import type { JSX } from "@solidjs/web";
import type { Accessor } from "solid-js";

import type { BookComparison } from "#core/compare";

import type { Navigate, Shell } from "../../ProjectContext";
import type { Compare } from "./panel/createCompare";
import type { Decisions } from "./panel/createDecisions";
import type { Receipt } from "./panel/createReceipt";
import type { RecordAction } from "./panel/createRecordAction";
import type { ReviewRoute } from "./panel/createReviewRoute";
import type { SaveForm } from "./panel/createSaveForm";
import type { Sides } from "./panel/createSides";
import type { Units } from "./panel/createUnits";
import type { Writes } from "./panel/createWrites";

/** Everything a Review layout reads: the comparison, the decisions, the writes and the Save. */
export interface PanelModel {
  readonly shell: Shell;
  readonly navigate: Navigate;
  readonly route: ReviewRoute;
  readonly sides: Sides;
  readonly compare: Compare;
  readonly units: Units;
  readonly decisions: Decisions;
  readonly form: SaveForm;
  readonly writes: Writes;
  readonly receipt: Receipt;
  readonly record: RecordAction;
  readonly busy: Accessor<string>;
  readonly note: Accessor<string>;
  readonly settled: () => boolean;
  readonly emptySide: () => string | undefined;
  readonly bookLabel: (book: BookComparison) => string;
  /**
   * The header's title or its actions, for a layout that places them itself:
   * the inline layout puts both above its cards, and keeps Save back until
   * every change is decided (`saveReady`).
   */
  readonly header: (part: "title" | "actions", saveReady?: () => boolean) => JSX.Element;
}
