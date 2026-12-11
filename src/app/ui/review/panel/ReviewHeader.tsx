import ChevronDown from "lucide-solid/icons/chevron-down";
import CircleHelp from "lucide-solid/icons/circle-question-mark";
import Save from "lucide-solid/icons/save";
import { Match, Show, Switch } from "solid-js";

import { m } from "#app/paraglide/messages";

import { dated } from "../../panels/format";
import { Badge, Button, Popover, Tooltip } from "../../primitives";
import { useBackToEditor } from "../../workspace/BackToEditor";
import { bookCount, changeCount } from "../reader/helpers";
import type { Compare } from "./createCompare";
import type { Decisions } from "./createDecisions";
import type { SaveForm } from "./createSaveForm";
import type { Sides } from "./createSides";
import { SourcePicker } from "./SourcePicker";

interface ReviewHeaderProps {
  readonly sides: Sides;
  readonly compare: Compare;
  readonly decisions: Decisions;
  readonly form: SaveForm;
  readonly busy: string;
  readonly note: string;
  /** How the person got here, which the subtitle answers: Review is no longer reached only from Save. */
  readonly reason: ReviewReason;
  readonly changes: number;
  readonly books: number;
  /** The inline layout draws the title and the actions apart, above its cards. */
  readonly part?: "title" | "actions";
  /** False keeps Save greyed out, as the inline layout does until every change is decided. */
  readonly saveReady?: boolean;
}

export type ReviewReason = "unsaved" | "suggestion" | "copy" | "incoming" | "writer" | "other";

function why(reason: ReviewReason, changes: number, books: number): string {
  if (changes === 0) return m.review_both_sides_hold_exactly_the();
  const words = { changes: changeCount(changes), books: bookCount(books) };
  switch (reason) {
    case "unsaved":
      return m.review_why_unsaved(words);
    case "suggestion":
      return m.review_why_suggestion(words);
    case "copy":
      return m.review_why_copy(words);
    case "incoming":
      return m.review_why_incoming(words);
    case "writer":
      return m.review_why_writer(words);
    default:
      return m.review_why_other(words);
  }
}

function SidePicker(props: { readonly sides: Sides; readonly side: "left" | "right" }) {
  return (
    <SourcePicker
      side={props.side}
      from={(props.side === "left") === props.sides.editorFirst()}
      value={props.side === "left" ? props.sides.leftId() : props.sides.rightId()}
      other={props.side === "left" ? props.sides.rightId() : props.sides.leftId()}
      picked={props.side === "left" ? props.sides.leftPicked() : props.sides.rightPicked()}
      choice={props.sides.choiceOf(
        props.side === "left" ? props.sides.leftId() : props.sides.rightId(),
      )}
      choices={props.sides.choices()}
      status={props.sides.status}
      onPick={props.sides.pick}
    />
  );
}

/**
 * What this Review answers, said as a sentence a translator reads without
 * knowing git: "Your changes since you last saved · Dec 3, 11:40". The way in
 * (the menu, the cloud pill, a suggestion) already chose the two sides, so the
 * pickers wait behind "Compare something else…". Undefined for a pairing picked
 * by hand, which keeps the two sides' names.
 */
function basis(sides: Sides, reason: ReviewReason): string | undefined {
  const left = sides.leftId();
  const right = sides.rightId();
  if (left !== "project" && right !== "project") return undefined;
  const other = left === "project" ? right : left;
  if (reason === "suggestion") return m.review_basis_suggestion();
  // "disk" is each book's last recorded text, the default Review's other side: the same version.
  if (other === "recorded" || other === "disk") {
    const version = sides.version.recorded();
    if (!version.read) return undefined;
    if (version.head === undefined) return m.review_basis_nothing_saved();
    const made = version.made;
    if (made === undefined) return undefined;
    return made.mine
      ? m.review_basis_since_you_saved({ when: dated(made.at) })
      : m.review_basis_since_version_by({ name: made.by, when: dated(made.at) });
  }
  if (other === "shared") {
    if (reason === "copy") return m.review_basis_your_copy();
    const made = sides.shared.recorded().made;
    return made === undefined
      ? undefined
      : m.review_basis_new_in_shared({ name: made.by, when: dated(made.at) });
  }
  return undefined;
}

/** What is compared, and the door to change it: another version from history, a zip, the shared project. */
function SourcesPopover(props: { readonly sides: Sides; readonly reason: ReviewReason }) {
  const said = (): string | undefined => basis(props.sides, props.reason);
  const label = (): string =>
    props.sides.editorFirst()
      ? `${props.sides.leftLabel()} → ${props.sides.rightLabel()}`
      : `${props.sides.rightLabel()} → ${props.sides.leftLabel()}`;
  return (
    <>
      <Show when={said()}>
        {(sentence) => (
          <span class="min-w-0 text-smallest text-on-surface-secondary" data-review-basis>
            {sentence()}
          </span>
        )}
      </Show>
      <SourcesDoor sides={props.sides} label={said() === undefined ? label() : undefined} />
    </>
  );
}

function SourcesDoor(props: { readonly sides: Sides; readonly label: string | undefined }) {
  return (
    <Popover
      label={m.review_what_is_compared()}
      align="start"
      class="w-[min(35rem,90vw)]"
      trigger={
        <button
          type="button"
          data-review-sources
          title={m.review_change_what_is_compared()}
          class="-mx-1.5 inline-flex min-w-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-start text-smallest text-on-surface-secondary transition-colors hover:bg-button-tertiary-surface-hover"
        >
          <Show
            when={props.label}
            fallback={
              <span class="underline underline-offset-2">{m.review_compare_something_else()}</span>
            }
          >
            {(text) => (
              <>
                <span class="min-w-0 truncate">{text()}</span>
                <ChevronDown
                  size={14}
                  aria-hidden="true"
                  class="shrink-0 text-on-surface-tertiary"
                />
              </>
            )}
          </Show>
        </button>
      }
    >
      <div class="space-y-3">
        <div class="grid gap-3 sm:grid-cols-2">
          {/* In the order the label reads: the editor first when what is arriving comes second. */}
          <SidePicker sides={props.sides} side={props.sides.editorFirst() ? "left" : "right"} />
          <SidePicker sides={props.sides} side={props.sides.editorFirst() ? "right" : "left"} />
        </div>
        <Show when={props.sides.leftId() === props.sides.rightId()}>
          <p class="text-smallest text-on-surface-secondary">
            {m.review_pick_two_different_sides_a()}
          </p>
        </Show>
      </div>
    </Popover>
  );
}

function HeaderNotices(props: { readonly header: ReviewHeaderProps }) {
  return (
    <>
      <SourcesPopover sides={props.header.sides} reason={props.header.reason} />
      <Show
        when={
          props.header.sides.target() === undefined && props.header.compare.result() !== undefined
        }
      >
        <Badge tone="muted" data-review-readonly>
          {m.review_reading_only()}
        </Badge>
      </Show>
      <Show when={props.header.busy !== ""}>
        <span class="text-smallest text-on-surface-tertiary">{props.header.busy}</span>
      </Show>
      <Show when={props.header.note !== ""}>
        <span class="min-w-0 truncate text-smallest text-on-surface-error" data-review-note>
          {props.header.note}
        </span>
      </Show>
      <Show when={props.header.compare.diffRefusal()}>
        {(reason) => (
          <span
            class="text-smallest text-on-surface-error"
            data-review-engine="missing"
            title={reason()}
          >
            {m.review_this_builds_engine_has_no()}
          </span>
        )}
      </Show>
    </>
  );
}

function SaveButton(props: { readonly header: ReviewHeaderProps }) {
  const ready = (): boolean => props.header.saveReady !== false;
  // Every decision taken can still leave each book as its last version (Reject, Reject): nothing to keep.
  const nothing = (): boolean =>
    props.header.form.unsaved().length === 0 &&
    !props.header.form.namesQueued() &&
    !props.header.sides.againstShared();
  const title = (): string | undefined => {
    if (nothing()) return m.review_nothing_to_save_as_last_version();
    return ready() ? m.review_write_and_keep_a_version() : undefined;
  };
  return (
    <Button
      size="md"
      variant="primary"
      icon={<Save />}
      data-review-record
      // Disabled in look but focusable, so its tooltip can say why.
      aria-disabled={ready() && !nothing() ? undefined : "true"}
      class="aria-disabled:border-surface-border aria-disabled:bg-surface-secondary"
      title={title()}
      onClick={() => {
        if (ready() && !nothing()) props.header.form.openRecord();
      }}
    >
      {m.common_save()}
    </Button>
  );
}

function HeaderActions(props: { readonly header: ReviewHeaderProps }) {
  const back = useBackToEditor();
  return (
    <div class="ms-auto flex items-center gap-2">
      <Show when={props.header.decisions.receipt() !== ""}>
        <span class="text-smallest text-on-surface-success" data-review-receipt>
          {props.header.decisions.receipt()}
        </span>
      </Show>
      <Show when={props.header.sides.target() !== undefined}>
        {/* The inline layout keeps Save back until every change is decided. */}
        <Show
          when={props.header.saveReady === false}
          fallback={<SaveButton header={props.header} />}
        >
          <Tooltip label={m.review_finish_every_change_before_save()} side="bottom">
            <SaveButton header={props.header} />
          </Tooltip>
        </Show>
      </Show>
      <Show when={back()}>
        {(door) => (
          <Button
            size="md"
            variant="secondary"
            data-testid="back-to-editor"
            title={door().label}
            onClick={() => door().go()}
          >
            {/* Not "Cancel": leaving undoes nothing; Reject did whatever undoing there is (Will, 2026-12-07). */}
            {m.review_back_to_editor()}
          </Button>
        )}
      </Show>
    </div>
  );
}

function HeaderTitle(props: { readonly header: ReviewHeaderProps }) {
  return (
    <>
      <h1 class="text-h3 font-semibold text-on-surface-primary">{m.review_review_changes()}</h1>
      <p class="max-w-prose text-small text-on-surface-secondary" data-review-why>
        {why(props.header.reason, props.header.changes, props.header.books)}
      </p>
      <div class="flex min-w-0 flex-wrap items-center gap-2 empty:hidden">
        <HeaderNotices header={props.header} />
      </div>
    </>
  );
}

export function ReviewHeader(props: ReviewHeaderProps) {
  return (
    <Switch
      fallback={
        <header class="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2" data-review-header>
          <div class="flex min-w-0 flex-1 flex-col gap-1">
            <HeaderTitle header={props} />
          </div>
          <HeaderActions header={props} />
        </header>
      }
    >
      <Match when={props.part === "title"}>
        <div class="flex min-w-0 flex-col gap-1" data-review-header>
          <div class="flex items-center gap-2">
            <h1 class="text-h3 font-semibold text-on-surface-primary">
              {m.review_review_changes()}
            </h1>
            <Tooltip label={why(props.reason, props.changes, props.books)} side="bottom">
              <span
                tabindex={0}
                aria-label={why(props.reason, props.changes, props.books)}
                class="grid size-6 cursor-help place-items-center rounded-full text-on-surface-secondary hover:bg-surface-secondary"
                data-review-why
              >
                <CircleHelp size={18} aria-hidden="true" />
              </span>
            </Tooltip>
          </div>
          <div class="flex min-w-0 flex-wrap items-center gap-2 empty:hidden">
            <HeaderNotices header={props} />
          </div>
        </div>
      </Match>
      <Match when={props.part === "actions"}>
        <HeaderActions header={props} />
      </Match>
    </Switch>
  );
}
