import { useNavigate } from "@tanstack/solid-router";
import type { BookId } from "@wycliffeassociates/sefer-text/book";
import Scale from "lucide-solid/icons/scale";
import {
  Show,
  createEffect,
  createSignal,
  getOwner,
  onCleanup,
  runWithOwner,
  untrack,
} from "solid-js";

import type { BookComparison } from "#core/compare";

import { m } from "../../paraglide/messages";
import { useShell, type Navigate, type Shell } from "../../ProjectContext";
import type { Services } from "../../services";
import { shellKeys } from "../../settings";
import { EmptyState, cx } from "../primitives";
import { bookName } from "../workspace/books";
import { metadataOf } from "../workspace/project";
import { followSetting } from "./followSetting";
import { InlineReview } from "./InlineReview";
import { createCompare } from "./panel/createCompare";
import { createDecisions, type Decisions } from "./panel/createDecisions";
import { createReceipt } from "./panel/createReceipt";
import { createRecordAction } from "./panel/createRecordAction";
import { createReviewRoute, type ReviewRoute } from "./panel/createReviewRoute";
import { createSaveForm } from "./panel/createSaveForm";
import { createSides, type Sides } from "./panel/createSides";
import { createUnits } from "./panel/createUnits";
import { createWrites } from "./panel/createWrites";
import { ReviewBody } from "./panel/ReviewBody";
import { ReviewHeader, type ReviewReason } from "./panel/ReviewHeader";
import { SaveDialog } from "./panel/SaveDialog";
import type { PanelModel } from "./panelModel";
import { BeforeSuggestion } from "./SuggestionLine";

interface PanelBase {
  readonly shell: Shell;
  readonly services: Services;
  readonly navigate: Navigate;
  readonly route: ReviewRoute;
  readonly sides: Sides;
  readonly decisions: Decisions;
  readonly setNote: (note: string) => void;
  readonly nameOf: (bookId: BookId) => string;
}

function createPanelParts(base: PanelBase) {
  const { shell, services, navigate, route, sides, decisions, setNote, nameOf } = base;
  const compare = createCompare({ shell, services, sides, decisions, setNote });
  const units = createUnits({ services, route, sides, decisions, compare, nameOf });
  const writes = createWrites({
    shell,
    services,
    sides,
    decisions,
    units,
    setNote,
    onWritten: compare.patchLive,
  });
  const form = createSaveForm({ shell, services, route, sides });
  const receipt = createReceipt({ shell, services, navigate, sides, form });
  const record = createRecordAction({
    shell,
    services,
    navigate,
    route,
    sides,
    decisions,
    units,
    writes,
    form,
    receipt,
  });
  return { compare, units, writes, form, receipt, record };
}

function watchRoute(route: ReviewRoute, decisions: Decisions, sides: Sides): void {
  const { search } = route;
  const { leftId, rightId, pick, seeShared } = sides;
  let wasCopy = untrack(route.fromCopy);
  createEffect(
    () => `${String(search().against)}:${String(search().copy)}`,
    () => {
      const nowCopy = untrack(route.fromCopy);
      if (nowCopy !== wasCopy) untrack(decisions.startOver);
      wasCopy = nowCopy;
      const against = untrack(() => search().against);
      if (against === "shared") untrack(seeShared);
      if (against === "writer" && untrack(rightId) !== "writer" && untrack(leftId) !== "writer")
        untrack(() => pick("right", "writer"));
    },
  );
}

function reasonOf(panel: PanelModel): ReviewReason {
  if (panel.route.pull() !== undefined) return "suggestion";
  if (panel.route.fromCopy()) return "copy";
  if (panel.sides.againstShared()) return "incoming";
  if (panel.sides.againstWriter()) return "writer";
  const ids = new Set([panel.sides.leftId(), panel.sides.rightId()]);
  return ids.has("project") && ids.has("disk") ? "unsaved" : "other";
}

/**
 * Against a suggestion the headline counts what it offers, not the editor's own work or the text
 * published after it was made, which are shown beside it.
 */
function changesOf(panel: PanelModel): number {
  if (panel.compare.result() === undefined) return 0;
  return panel.route.pull() === undefined ? panel.units.totals().total : panel.units.offeredCount();
}

function booksOf(panel: PanelModel): number {
  const books = panel.compare.result()?.changedBooks ?? 0;
  return panel.route.pull() === undefined ? books : panel.units.offeredBooks();
}

function ReviewHeaderView(props: {
  readonly panel: PanelModel;
  readonly part?: "title" | "actions";
  readonly saveReady?: () => boolean;
}) {
  return (
    <ReviewHeader
      sides={props.panel.sides}
      compare={props.panel.compare}
      decisions={props.panel.decisions}
      form={props.panel.form}
      busy={props.panel.busy()}
      note={props.panel.note()}
      reason={reasonOf(props.panel)}
      changes={changesOf(props.panel)}
      books={booksOf(props.panel)}
      part={props.part}
      saveReady={props.saveReady?.()}
    />
  );
}

function ReviewBodyView(props: { readonly panel: PanelModel }) {
  return (
    <ReviewBody
      shell={props.panel.shell}
      route={props.panel.route}
      sides={props.panel.sides}
      compare={props.panel.compare}
      units={props.panel.units}
      decisions={props.panel.decisions}
      form={props.panel.form}
      writes={props.panel.writes}
      settled={props.panel.settled()}
      emptySide={props.panel.emptySide()}
      bookLabel={props.panel.bookLabel}
      usfm={props.panel.shell.mode() === "usfm"}
      onUsfm={(on) => props.panel.shell.setMode(on ? "usfm" : "default")}
    />
  );
}

function SaveDialogView(props: { readonly panel: PanelModel }) {
  return (
    <SaveDialog
      form={props.panel.form}
      receipt={props.panel.receipt}
      record={props.panel.record}
      route={props.panel.route}
      sides={props.panel.sides}
      units={props.panel.units}
      onDone={() => {
        props.panel.receipt.closeRecord();
        const next = props.panel.route.before();
        if (props.panel.form.caughtUp() && next !== undefined) {
          props.panel.form.setCaughtUp(false);
          void props.panel.navigate({
            to: "/project/$slug/review",
            params: { slug: props.panel.shell.slug() },
            search: { against: "shared", pull: next },
          });
          return;
        }
        if (props.panel.form.broughtIn()) {
          props.panel.form.setBroughtIn(false);
          void props.panel.navigate({
            to: "/project/$slug/suggestions",
            params: { slug: props.panel.shell.slug() },
          });
        }
      }}
    />
  );
}

export function ReviewPanel() {
  const shell = useShell();
  const navigate = useNavigate();
  const { services } = shell;
  const route = createReviewRoute(shell);
  const [note, setNote] = createSignal("", { name: "reviewNote" });
  const [busy, setBusy] = createSignal("", { name: "reviewBusy" });
  const decisions = createDecisions();
  const sides = createSides({ shell, services, navigate, route, decisions, setNote, setBusy });
  const { leftShort, rightShort, leftLabel, rightLabel } = sides;
  const nameOf = (bookId: BookId): string => bookName(bookId, metadataOf(shell.project()));

  const parts = createPanelParts({
    shell,
    services,
    navigate,
    route,
    sides,
    decisions,
    setNote,
    nameOf,
  });
  const { compare, units } = parts;

  const settled = (): boolean => {
    const found = compare.result();
    return (
      found !== undefined &&
      found.changedBooks === 0 &&
      decisions.decisions().size > 0 &&
      units.undecidedBoth() === 0
    );
  };

  watchRoute(route, decisions, sides);
  /**
   * The whole book with its changes in place (the default), or verse by verse:
   * a card per change, side by side or unified. Settings, `review.view`; the
   * old "book" value was the side-by-side choice, so it reads as verse by verse.
   */
  const view = followSetting(services, shellKeys(services.settings).reviewView, "reviewView");
  const inline = (): boolean => view() === "inline";
  if (__SEFER_DESIGN__) {
    // The design panel's "Review state" switcher; only a design build carries it.
    const owner = getOwner();
    let gone = false;
    void import("#dev/design/reviewStateTweak").then(({ designReviewStates }) => {
      if (!gone)
        runWithOwner(owner, () =>
          designReviewStates({ shell, route, sides, compare, units, decisions }),
        );
    });
    onCleanup(() => {
      gone = true;
    });
  }

  const emptySide = (): string | undefined => {
    const books = compare.result()?.books ?? [];
    if (books.length === 0) return undefined;
    if (books.every((book) => book.presence === "left")) return rightLabel();
    if (books.every((book) => book.presence === "right")) return leftLabel();
    return undefined;
  };

  const bookLabel = (book: BookComparison): string => {
    if (book.presence === "left")
      return m.review_book_only_in_source({ book: nameOf(book.bookId), source: leftShort() });
    if (book.presence === "right")
      return m.review_book_only_in_source({ book: nameOf(book.bookId), source: rightShort() });
    return nameOf(book.bookId);
  };

  const panel: PanelModel = {
    shell,
    navigate,
    route,
    sides,
    decisions,
    ...parts,
    busy,
    note,
    settled,
    emptySide,
    bookLabel,
    header: (part, saveReady) => (
      <ReviewHeaderView panel={panel} part={part} saveReady={saveReady} />
    ),
  };

  // The screen paints once before the cards are built: with thousands of changes
  // already compared, building them took seconds on the editor's last frame, and
  // "Review and publish" looked like it did nothing (Will, 2026-12-03, 14,766 changes).
  const [painted, setPainted] = createSignal(false, { name: "reviewPainted" });
  // A hidden window (another Space, a driven test build) runs no animation
  // frames, so a timer stands in for the frame; whichever comes first paints.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const paint = (): void => {
    clearTimeout(fallback);
    cancelAnimationFrame(frame);
    timer ??= setTimeout(() => setPainted(true), 0);
  };
  const frame = requestAnimationFrame(paint);
  const fallback = setTimeout(paint, 250);
  onCleanup(() => {
    cancelAnimationFrame(frame);
    clearTimeout(fallback);
    clearTimeout(timer);
  });

  return (
    <main
      class={cx(
        "flex h-full min-w-0 flex-col gap-2 px-4 pt-3 pb-2",
        // The inline layout sits on the canvas, the text and the cards on it.
        inline() && "bg-surface-canvas",
      )}
      data-review
    >
      <Show
        when={shell.project()}
        fallback={<EmptyState icon={<Scale size={22} />} title={m.common_open_a_project_first()} />}
      >
        <Show when={route.before()}>{(number) => <BeforeSuggestion number={number()} />}</Show>
        <Show
          when={inline()}
          fallback={
            <>
              <ReviewHeaderView panel={panel} />
              <ReviewBodyView panel={panel} />
            </>
          }
        >
          {/* Until the first compare lands: a big project takes seconds, and a blank screen reads as a dead button. */}
          <Show
            when={
              !painted() ||
              (panel.compare.result() === undefined &&
                (panel.compare.comparing() || panel.sides.waitingFor() !== undefined))
            }
            fallback={<InlineReview panel={panel} />}
          >
            <div
              class="flex items-center justify-center gap-2 py-10 text-small text-on-surface-secondary"
              role="status"
              data-review-comparing
            >
              <span
                aria-hidden="true"
                class="size-4 animate-spin rounded-full border-2 border-on-surface-tertiary border-t-transparent"
              />
              {m.review_comparing()}
            </div>
          </Show>
        </Show>

        <SaveDialogView panel={panel} />
      </Show>
    </main>
  );
}
