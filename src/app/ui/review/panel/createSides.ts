import { createSignal, untrack } from "solid-js";

import { m } from "#app/paraglide/messages";
import type { CompareSource } from "#core/compare";

import { describe } from "../../../describe";
import type { Navigate, Shell } from "../../../ProjectContext";
import type { Services } from "../../../services";
import { COPY_REVIEW, fetchCopy } from "../../../suggestions";
import { syncWatch } from "../../../syncWatch";
import { createRecordedVersion } from "../../panels/recorded";
import { sourceChoices, type SourceChoice } from "../sources";
import type { Decisions } from "./createDecisions";
import type { ReviewRoute } from "./createReviewRoute";
import { LIVE, writerSide } from "./helpers";

export interface SidesInputs {
  readonly shell: Shell;
  readonly services: Services;
  readonly navigate: Navigate;
  readonly route: ReviewRoute;
  readonly decisions: Decisions;
  readonly setNote: (note: string) => void;
  readonly setBusy: (busy: string) => void;
}

function createSideState(inputs: SidesInputs) {
  const { shell, route } = inputs;
  const version = createRecordedVersion(shell);
  const shared = createRecordedVersion(shell, "shared", route.theirsRef);
  const common = createRecordedVersion(shell, "base", route.theirsRef);

  const [leftId, setLeftId] = createSignal("project", { name: "reviewLeftKind" });
  const [rightId, setRightId] = createSignal(route.initialRightId(), { name: "reviewRightKind" });
  const againstShared = (): boolean => rightId() === "shared" || leftId() === "shared";
  const againstWriter = (): boolean => rightId() === "writer" || leftId() === "writer";
  const [leftPicked, setLeftPicked] = createSignal<CompareSource | undefined>(undefined, {
    name: "reviewLeftPicked",
  });
  const [rightPicked, setRightPicked] = createSignal<CompareSource | undefined>(undefined, {
    name: "reviewRightPicked",
  });
  return {
    version,
    shared,
    common,
    leftId,
    setLeftId,
    rightId,
    setRightId,
    againstShared,
    againstWriter,
    leftPicked,
    setLeftPicked,
    rightPicked,
    setRightPicked,
  };
}

type SideState = ReturnType<typeof createSideState>;

function createSourceChoices(inputs: SidesInputs, state: SideState) {
  const { shell, services, route } = inputs;
  const { pull, fromCopy } = route;
  const { shared } = state;

  const sharedLabelWords = (): string | undefined => {
    if (pull() !== undefined) return m.review_the_suggested_changes();
    return fromCopy() ? m.review_your_copy() : undefined;
  };

  const choices = (): readonly SourceChoice[] =>
    sourceChoices({
      services,
      project: shell.project(),
      baselineOf: (book) => services.save.baseline(book),
      shared: shared.recorded(),
      sharedLabel: sharedLabelWords(),
      writer: writerSide(shell),
    });

  const choiceOf = (id: string): SourceChoice | undefined =>
    choices().find((choice) => choice.id === id);
  return { choices, choiceOf };
}

function createChoices(inputs: SidesInputs, state: SideState) {
  const { version, shared, leftId, rightId, leftPicked, rightPicked } = state;
  const { choices, choiceOf } = createSourceChoices(inputs, state);

  const sourceFor = (id: string, picked: CompareSource | undefined): CompareSource | undefined => {
    const choice = choiceOf(id);
    if (choice === undefined) return undefined;
    return choice.immediate === undefined ? picked : choice.immediate();
  };

  const left = (): CompareSource | undefined => sourceFor(leftId(), leftPicked());
  const right = (): CompareSource | undefined => sourceFor(rightId(), rightPicked());

  // Against a suggestion the editor stands for the shared project the
  // suggestion would change: it opens from the latest version, and what this
  // device adds to it is labelled on its passages as its own, not published yet.
  const editorAsShared = (): boolean => inputs.route.pull() !== undefined && leftId() === "project";
  // What comes from outside reads as what this device has, then what is arriving: against a
  // suggestion or the shared project the editor is drawn first, the incoming side second.
  const editorFirst = (): boolean =>
    leftId() === "project" && (inputs.route.pull() !== undefined || rightId() === "shared");
  const leftShort = (): string =>
    editorAsShared()
      ? m.review_your_latest_version_short()
      : (choiceOf(leftId())?.shortLabel ?? m.review_this_side());
  const rightShort = (): string => choiceOf(rightId())?.shortLabel ?? m.review_the_other_side();
  const leftLabel = (): string =>
    editorAsShared()
      ? m.review_your_latest_version()
      : (left()?.label ?? choiceOf(leftId())?.label ?? "");
  const rightLabel = (): string => right()?.label ?? choiceOf(rightId())?.label ?? "";

  const target = (): "left" | "right" | undefined => {
    if (left()?.canApply === true) return "left";
    return right()?.canApply === true ? "right" : undefined;
  };

  const live = (): boolean => LIVE.has(leftId()) || LIVE.has(rightId());

  /**
   * Whether there is any reason to compare with the shared project, beside its
   * row: what this device has to send and what is new there, or up to date.
   */
  const status = (id: string): string | undefined => {
    if (id !== "shared" || inputs.route.pull() !== undefined) return undefined;
    const reading = syncWatch.sync(inputs.shell.project()?.root)?.reading;
    if (reading?.origin === undefined) return undefined;
    const ahead = reading.ahead.length;
    const behind = reading.behind.length;
    if (ahead === 0 && behind === 0) return m.review_up_to_date();
    const parts: string[] = [];
    if (ahead > 0) parts.push(m.review_count_to_send({ count: ahead }));
    if (behind > 0) parts.push(m.review_count_new_there({ count: behind }));
    return parts.join(" · ");
  };

  const waitingFor = (): string | undefined => {
    for (const id of [leftId(), rightId()]) {
      const pending =
        (id === "shared" && !shared.recorded().read) ||
        (id === "recorded" && !version.recorded().read);
      if (pending) return choiceOf(id)?.shortLabel ?? m.review_the_other_side();
    }
    return undefined;
  };
  return {
    choices,
    choiceOf,
    editorAsShared,
    editorFirst,
    left,
    right,
    leftShort,
    rightShort,
    leftLabel,
    rightLabel,
    target,
    live,
    waitingFor,
    status,
  };
}

function createPicking(
  inputs: SidesInputs,
  state: SideState,
  choiceOf: (id: string) => SourceChoice | undefined,
) {
  const { setNote, setBusy } = inputs;
  const { leftId, setLeftId, setRightId } = state;
  const { leftPicked, setLeftPicked, setRightPicked } = state;

  const pick = (side: "left" | "right", id: string): void => {
    const choice = choiceOf(id);
    if (side === "right" && id === "project") {
      const wasId = leftId();
      const wasPicked = leftPicked();
      setLeftId(id);
      setLeftPicked(undefined);
      setRightId(wasId);
      setRightPicked(wasPicked);
      inputs.decisions.startOver();
      return;
    }
    // A zip or a folder is chosen in the host's own dialog; Cancel there (or a
    // failure) puts this side back as it was, not on an empty "zip" with nothing read.
    const wasId = side === "left" ? leftId() : state.rightId();
    const wasPicked = side === "left" ? leftPicked() : state.rightPicked();
    const setId = side === "left" ? setLeftId : setRightId;
    const setPicked = side === "left" ? setLeftPicked : setRightPicked;
    const putBack = (): void => {
      setId(wasId);
      setPicked(wasPicked);
      inputs.decisions.startOver();
    };
    setId(id);
    setPicked(undefined);
    inputs.decisions.startOver();
    if (choice?.pick === undefined) return;
    setBusy(m.common_reading());
    void choice
      .pick()
      .then((source) => {
        setBusy("");
        if (source === undefined) putBack();
        else setPicked(source);
      })
      .catch((cause: unknown) => {
        setBusy("");
        putBack();
        setNote(describe(cause));
      });
  };

  return { pick, ...createSeeing(inputs, state, pick) };
}

function createSeeing(
  inputs: SidesInputs,
  state: SideState,
  pick: (side: "left" | "right", id: string) => void,
) {
  const { shell, services, navigate, route } = inputs;
  const { search, fromCopy } = route;
  const { shared, common, leftId, rightId } = state;

  const seeShared = (): void => {
    shared.refresh();
    common.refresh();
    if (rightId() !== "shared" && leftId() !== "shared") pick("right", "shared");
  };

  const seeCopy = (): void => {
    const project = shell.project();
    if (untrack(fromCopy) && untrack(() => search().against) === "shared") {
      if (project !== undefined) void fetchCopy(services, project).then(seeShared);
      return;
    }
    void navigate({
      to: "/project/$slug/review",
      params: { slug: shell.slug() },
      search: COPY_REVIEW,
    });
  };
  return { seeShared, seeCopy };
}

export function createSides(inputs: SidesInputs) {
  const state = createSideState(inputs);
  const choices = createChoices(inputs, state);
  const picking = createPicking(inputs, state, choices.choiceOf);
  const { version, shared, common, leftId, rightId, leftPicked, rightPicked } = state;
  const { againstShared, againstWriter } = state;

  return {
    version,
    shared,
    common,
    leftId,
    rightId,
    leftPicked,
    rightPicked,
    againstShared,
    againstWriter,
    ...choices,
    ...picking,
  };
}

export type Sides = ReturnType<typeof createSides>;
