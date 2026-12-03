import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { Effect, Option } from "effect";

import { m } from "#app/paraglide/messages";
import { Git, type Author } from "#core/git/git";
import type { Verdict } from "#core/observability";
import type { Project } from "#core/project/project";
import { elsewhereOf } from "#core/remote/onGitea";
import { COPY_REMOTE, Remote, remoteVerdict, type RemoteFailureReason } from "#core/remote/remote";
import {
  combine,
  receive,
  trackingRef,
  type CombineRefusal,
  type CombineState,
  type ReceiveRefusal,
} from "#core/sync";

import { collaboration } from "./collaboration";
import { describe, remoteReasonOf } from "./describe";
import { contentHostFor } from "./endpoints";
import { recordVersion, type RecordOutcome } from "./recordVersion";
import type { Services } from "./services";
import {
  canWriteShared,
  copyStanding,
  fetchCopy,
  modeOf,
  sendingTo,
  workInOwnCopy,
} from "./suggestions";
import { syncPhase } from "./syncPhase";
import { syncPreferences } from "./syncSettings";
import { syncStatus } from "./syncStatus";
import { syncWatch } from "./syncWatch";
import { checkWriter } from "./writerWatch";

const destination = (services: Services, project: Project): Promise<string> =>
  sendingTo(services, project);

type CheckResult = "up-to-date" | "fetched" | "detached" | "no-branch" | "no-repository";

const fetchFromShared = (root: string): Effect.Effect<CheckResult, unknown, Git | Remote> =>
  Effect.gen(function* () {
    const git = yield* Git;
    const remote = yield* Remote;
    const opened = yield* Effect.result(git.open(root));
    if (opened._tag === "Failure") return "no-repository";
    const repo = opened.success;
    const url = Option.getOrUndefined(yield* remote.origin(repo));
    if (url === undefined) return "detached";
    const branch = Option.getOrUndefined(yield* git.branch(repo));
    if (branch === undefined) return "no-branch";
    const probe = yield* remote.probe(url);
    const tracking = Option.getOrUndefined(yield* git.resolve(repo, trackingRef(branch)));
    if (Option.getOrUndefined(probe.head) === tracking) return "up-to-date";
    yield* remote.fetch(repo);
    return "fetched";
  });

/**
 * Every sync entry point below sends its events to the project's one machine
 * (`src/core/sync/lifecycle.ts`). A check starts only from idle: over a send or a settle it
 * is declined, since each of those ends by reading the shared project anyway.
 */
export const checkForChanges = async (services: Services, project: Project): Promise<void> => {
  const operation = services.composition.observability.operation("sync.check");
  if (!syncStatus.interfaceUp()) {
    operation.end("declined", { "sync.check.result": "offline" });
    return;
  }
  if (syncPhase.now(project.root).kind !== "idle") {
    operation.end("declined", { "sync.check.result": "busy" });
    return;
  }
  syncPhase.send(project.root, { kind: "check" });
  await checkShared(services, project, operation);
  await checkWriter(services, project);
};

/** A send that waits for the check in flight, and the sends in flight, one per project. */
const waiting = new Map<
  string,
  { readonly outcome: Promise<SendOutcome>; readonly start: () => void }
>();
const sending = new Map<string, Promise<SendOutcome>>();

/** The check or receive ended: if a send waited for it, the machine is in `routing` and it starts. */
const startWaiting = (root: string): void => {
  const next = waiting.get(root);
  if (next === undefined || syncPhase.now(root).kind !== "routing") return;
  waiting.delete(root);
  next.start();
};

/** A sync may have brought a new manifest (its book names among them): the project reads it again. */
const rereadManifest = (services: Services, project: Project): Promise<void> =>
  services.run(project.refreshMetadata());

const checkShared = async (
  services: Services,
  project: Project,
  operation: ReturnType<Services["composition"]["observability"]["operation"]>,
): Promise<void> => {
  const root = project.root;
  let result: CheckResult | undefined;
  let verdict: Verdict = "passed";
  let reason: string | undefined;
  try {
    result = await services.run(fetchFromShared(root));
    syncStatus.noteSuccess();
    syncWatch.noteFetched(root);
  } catch (cause) {
    const failure = remoteReasonOf(cause);
    if (failure !== undefined) syncStatus.noteFailure(failure);
    verdict = remoteVerdict(failure);
    reason = failure ?? "unknown";
  }
  const receives =
    result === "fetched" && syncPreferences(services.settings, root).skipReviewIncoming;
  syncPhase.send(root, { kind: receives ? "fetched" : "checked" });
  operation.end(verdict, {
    "sync.check.result": result ?? "unreachable",
    ...(reason === undefined ? {} : { "sync.reason": reason }),
  });
  try {
    await syncWatch.refresh(services, project).catch(() => undefined);
    if (verdict === "passed") {
      if ((await modeOf(services, project)) === "copy") await fetchCopy(services, project);
      void collaboration.refresh(services, project);
    }
    if (!receives) return;
    const received = await services.run(Effect.result(receive({ project })));
    if (received._tag === "Success") await rereadManifest(services, project);
    syncPhase.send(root, { kind: "received" });
    services.composition.observability.note(
      "sync.receive",
      received._tag === "Success" ? "rewrote" : "declined",
      received._tag === "Success" ? undefined : received.failure.refusal,
      { "sync.auto": true },
    );
    await syncWatch.refresh(services, project).catch(() => undefined);
  } finally {
    // However the tail ended, the machine leaves `receiving` and a waiting send starts.
    syncPhase.send(root, { kind: "received" });
    startWaiting(root);
  }
};

/**
 * Where a device stands once it has tried to come up to the shared project's latest version:
 * already there (or only ahead), brought there now, needing the incoming review first, or not
 * able to ask.
 */
export type CatchUp = "current" | "received" | "review" | "unreachable";

/** Refusals that mean this device holds work the latest version would have to be reviewed against. */
const NEEDS_REVIEW: ReadonlySet<ReceiveRefusal> = new Set([
  "diverged",
  "unrecorded",
  "review",
  "moved",
]);

/**
 * Before a suggestion opens, the device comes up to the shared project's latest version, so the
 * review starts from it rather than showing newer published text as differences (review.md,
 * "From the latest version, in stages"). A plain receive: it fast-forwards when nothing here is
 * in the way, and refuses over unpublished work to a file it changes, or over commits of this
 * device's own; then the incoming review comes first. A settle in the sync machine, so no check
 * or send overlaps it.
 */
export const catchUpWithShared = async (services: Services, project: Project): Promise<CatchUp> => {
  const operation = services.composition.observability.operation("suggestion.catchUp");
  if (!syncStatus.interfaceUp()) {
    operation.end("declined", { "suggestion.catchUp": "offline" });
    return "unreachable";
  }
  const root = project.root;
  while (syncPhase.now(root).kind !== "idle") await syncPhase.whenIdle(root);
  syncPhase.send(root, { kind: "settle" });
  let outcome: CatchUp;
  let refusal: ReceiveRefusal | undefined;
  try {
    const received = await services.run(Effect.result(receive({ project })));
    if (received._tag === "Success") {
      outcome = received.success.paths.length > 0 ? "received" : "current";
      if (outcome === "received") await rereadManifest(services, project);
    } else {
      refusal = received.failure.refusal;
      if (refusal === undefined) outcome = "unreachable";
      else outcome = NEEDS_REVIEW.has(refusal) ? "review" : "current";
    }
  } finally {
    syncPhase.send(root, { kind: "settled" });
  }
  await syncWatch.refresh(services, project).catch(() => undefined);
  operation.end(outcome === "unreachable" ? "failed" : "passed", {
    "suggestion.catchUp": outcome,
    ...(refusal === undefined ? {} : { "sync.refusal": refusal }),
  });
  return outcome;
};

export type SendOutcome =
  | { readonly kind: "sent"; readonly toCopy?: true; readonly ownCopy?: string }
  | { readonly kind: "detached" }
  | { readonly kind: "held" }
  /** The project is on another server than the one Sefer is set to; nothing is sent. */
  | { readonly kind: "elsewhere"; readonly host: string }
  | {
      readonly kind: "refused";
      readonly reason: RemoteFailureReason;
      readonly toCopy?: true;
      /** This account may not write to the shared project: not a conflict, so nothing to compare. */
      readonly noWrite?: true;
      readonly description?: string;
    };

/**
 * Send this project's versions. During a check the send waits for it; while a send is already
 * in flight this is that send; during a settle it is held, since the settle sends by itself.
 */
export const sendNow = (
  services: Services,
  project: Project,
  cause: "save" | "press" = "press",
  to?: string,
): Promise<SendOutcome> => {
  const root = project.root;
  const run = (): Promise<SendOutcome> => {
    const outcome = runSend(services, project, cause, to).finally(() => sending.delete(root));
    sending.set(root, outcome);
    return outcome;
  };
  const phase = syncPhase.now(root);
  if (phase.kind === "idle") {
    syncPhase.send(root, { kind: "send" });
    return run();
  }
  if (phase.kind === "checking" || phase.kind === "receiving") {
    const already = waiting.get(root);
    if (already !== undefined) return already.outcome;
    syncPhase.send(root, { kind: "send" });
    const { promise, resolve, reject } = Promise.withResolvers<SendOutcome>();
    waiting.set(root, { outcome: promise, start: () => void run().then(resolve, reject) });
    return promise;
  }
  return sending.get(root) ?? Promise.resolve({ kind: "held" });
};

const runSend = async (
  services: Services,
  project: Project,
  cause: "save" | "press",
  to: string | undefined,
): Promise<SendOutcome> => {
  const root = project.root;
  let outcome: SendOutcome;
  try {
    outcome = await attemptSend(services, project, cause, to);
  } catch (thrown) {
    syncPhase.send(root, { kind: "refused", reason: undefined });
    throw thrown;
  }
  if (outcome.kind === "refused" && outcome.reason === "Rejected") {
    syncPhase.send(root, { kind: "rejected" });
    await checkShared(
      services,
      project,
      services.composition.observability.operation("sync.check"),
    );
    await checkWriter(services, project);
  } else {
    if (outcome.kind === "sent") syncPhase.send(root, { kind: "sent" });
    else if (outcome.kind === "refused")
      syncPhase.send(root, {
        kind: "refused",
        reason: outcome.noWrite === true ? undefined : outcome.reason,
      });
    // Refused before routing, with no failure of its own: back to idle, no failure noted.
    else if (outcome.kind === "elsewhere")
      syncPhase.send(root, { kind: "refused", reason: undefined });
    else syncPhase.send(root, { kind: "detached" });
    await syncWatch.refresh(services, project).catch(() => undefined);
  }
  if (outcome.kind === "refused" && outcome.toCopy === true)
    await collaboration.refresh(services, project);
  if (outcome.kind === "refused" && outcome.reason === "Unauthorized")
    await collaboration.refresh(services, project);
  if (outcome.kind === "sent" && outcome.ownCopy !== undefined)
    await collaboration.refresh(services, project);
  return outcome;
};

type Route = { readonly to: string; readonly ownCopy?: string } | { readonly noWrite: string };

/**
 * Where a send goes. Someone who may not write to the shared project and has no copy yet
 * sends to their own copy: the one they already hold on the server, or a new one. Sending is
 * already on (send on save, or Send pressed), so making the copy is part of the send.
 */
const routeOf = async (
  services: Services,
  project: Project,
  explicit: string | undefined,
): Promise<Route> => {
  const to = explicit ?? (await destination(services, project));
  if (explicit !== undefined || to === COPY_REMOTE) return { to };
  if ((await canWriteShared(services, project)) !== false) return { to };
  try {
    const made = await workInOwnCopy(services, project);
    if (made.kind === "copy") return { to: COPY_REMOTE, ownCopy: made.copy };
    if (made.kind === "rerooted") return { to: COPY_REMOTE };
    return { noWrite: m.sync_no_write_shared() };
  } catch (cause) {
    return { noWrite: describe(cause) };
  }
};

const attemptSend = async (
  services: Services,
  project: Project,
  cause: "save" | "press",
  explicit: string | undefined,
): Promise<SendOutcome> => {
  const root = project.root;
  if (!syncStatus.interfaceUp()) {
    syncStatus.noteFailure("Network");
    return { kind: "refused", reason: "Network" };
  }
  const operation = services.composition.observability.operation("sync.transfer", {
    "sync.action": "push",
    "sync.cause": cause,
  });
  let to: string | undefined;
  let ownCopy: string | undefined;
  try {
    // Before routing: a route may make a copy on Sefer's server for a project that lives on another.
    const elsewhere = await services.run(
      Effect.gen(function* () {
        const origin = yield* (yield* Remote).origin(yield* (yield* Git).open(root));
        return elsewhereOf(Option.getOrUndefined(origin), contentHostFor(services.settings));
      }),
    );
    if (elsewhere !== undefined) {
      operation.end("declined", { "sync.reason": "Elsewhere" });
      return { kind: "elsewhere", host: elsewhere };
    }
    const route = await routeOf(services, project, explicit);
    if ("noWrite" in route) {
      operation.end("refused", { "sync.reason": "NoWrite" });
      return { kind: "refused", reason: "Unauthorized", noWrite: true, description: route.noWrite };
    }
    to = route.to;
    ownCopy = route.ownCopy;
    syncPhase.send(root, { kind: "routed" });
    const target = to;
    const sent = await services.run(
      Effect.gen(function* () {
        const git = yield* Git;
        const remote = yield* Remote;
        const repo = yield* git.open(root);
        if (Option.isNone(yield* remote.origin(repo))) return false;
        yield* remote.push(repo, target);
        return true;
      }),
    );
    if (sent) syncStatus.noteSuccess();
    if (sent && target === "copy") await fetchCopy(services, project);
    operation.end("passed", { "sync.sent": sent });
    if (!sent) return { kind: "detached" };
    if (target !== COPY_REMOTE) return { kind: "sent" };
    return ownCopy === undefined
      ? { kind: "sent", toCopy: true }
      : { kind: "sent", toCopy: true, ownCopy };
  } catch (cause) {
    const reason = remoteReasonOf(cause) ?? "Rejected";
    if (
      to === "origin" &&
      reason !== "Network" &&
      reason !== "Unavailable" &&
      (await canWriteShared(services, project)) === false
    ) {
      operation.end("refused", { "sync.reason": "NoWrite", "sync.to": to });
      return { kind: "refused", reason: "Unauthorized", noWrite: true };
    }
    const standing =
      to === "copy" && reason === "Rejected"
        ? await fetchCopy(services, project).then(() => copyStanding(services, project))
        : undefined;
    syncStatus.noteFailure(reason);
    operation.end(remoteVerdict(reason), {
      "sync.reason": reason,
      ...(to === undefined ? {} : { "sync.to": to }),
      ...(standing === undefined ? {} : { "sync.copy": standing }),
    });
    if (standing === "own" || standing === "behind")
      return { kind: "refused", reason, toCopy: true };
    if (standing === "none") return { kind: "refused", reason, description: describe(cause) };
    return { kind: "refused", reason };
  }
};

/** A save that does not send: held for later, or, not on WACS at all, detached (the receipt offers putting it online). */
export const keepAfterSave = async (services: Services, project: Project): Promise<SendOutcome> => {
  await syncWatch.refresh(services, project).catch(() => undefined);
  if (syncWatch.sync(project.root)?.reading.origin === undefined) return { kind: "detached" };
  return { kind: "held" };
};

export const sendAfterSave = async (services: Services, project: Project): Promise<SendOutcome> =>
  syncPreferences(services.settings, project.root).sendOnSave
    ? sendNow(services, project, "save")
    : keepAfterSave(services, project);

const optionalTheirs = (theirs: string | undefined) => (theirs === undefined ? {} : { theirs });

export type SettleOutcome =
  | {
      readonly kind: "received";
      readonly recorded: RecordOutcome;
      readonly sending: Promise<SendOutcome> | undefined;
    }
  | {
      readonly kind: "combined";
      readonly commit: string | undefined;
      readonly sent: boolean;
      readonly to: string;
    }
  | {
      readonly kind: "refused";
      readonly receive?: ReceiveRefusal | undefined;
      readonly combine?: CombineRefusal | undefined;
      readonly books?: readonly string[] | undefined;
      readonly state?: CombineState | undefined;
      readonly description: string;
    };

const sendAfterRecording = (
  services: Services,
  project: Project,
  recorded: Awaited<ReturnType<typeof recordVersion>>,
  sendTo: string | undefined,
): Promise<SendOutcome> | undefined => {
  if (sendTo !== undefined) {
    if (recorded.kind === "recorded" || recorded.kind === "nothing")
      return sendNow(services, project, "save", sendTo);
    return undefined;
  }
  if (recorded.kind === "recorded") return sendAfterSave(services, project);
  return undefined;
};

interface Overrides {
  readonly theirs?: string;
  readonly sendTo?: string;
  /**
   * A suggestion: its head comes in as a merge whatever this device holds, and the editor's own
   * work was already recorded as its own version, so nothing else is recorded before it.
   */
  readonly merge?: true;
}

export const settleWithShared = async (
  services: Services,
  project: Project,
  author: Author,
  message: string,
  settled: ReadonlySet<BookId>,
  overrides: Overrides = {},
): Promise<SettleOutcome> => {
  const root = project.root;
  // A settle follows whatever is running: it is the person's Save, so it is never dropped.
  while (syncPhase.now(root).kind !== "idle") await syncPhase.whenIdle(root);
  syncPhase.send(root, { kind: "settle" });
  try {
    return await settle(services, project, author, message, settled, overrides);
  } finally {
    // Idle if the settle threw; otherwise it already said `settled` before its own send.
    syncPhase.send(root, { kind: "settled" });
  }
};

const settle = async (
  services: Services,
  project: Project,
  author: Author,
  message: string,
  settled: ReadonlySet<BookId>,
  overrides: Overrides,
): Promise<SettleOutcome> => {
  // An upload was refused because the shared project had moved, and this review is what it
  // was waiting for: it goes once the review is saved, whatever send-on-save says.
  const uploadWaits = syncPhase.now(project.root).refused === "Rejected";
  const receiving = () =>
    services.run(Effect.result(receive({ project, settled, ...optionalTheirs(overrides.theirs) })));
  let received = await receiving();
  const merge = overrides.merge === true;
  // Autosave keeps the person's edits in the files: an arriving book they changed refuses as
  // "unrecorded". This review is the moment to keep them, so they become a version first and
  // the transfer goes again, now as both sides having moved (combine). A suggestion's own-work
  // version is already recorded: what is unrecorded now is the review's decisions, which the
  // merge itself records.
  if (!merge && received._tag === "Failure" && received.failure.refusal === "unrecorded") {
    const mine = project.books.filter((book) => services.save.dirty(book));
    const kept = await recordVersion(services, project, mine, message, author);
    if (kept.kind === "recorded") received = await receiving();
  }
  if (received._tag === "Success") {
    await rereadManifest(services, project);
    const dirty = project.books.filter((book) => services.save.dirty(book));
    const recorded = await recordVersion(services, project, dirty, message, author);
    syncPhase.send(project.root, { kind: "settled" });
    const sending = sendAfterRecording(
      services,
      project,
      recorded,
      overrides.sendTo ?? (uploadWaits ? await destination(services, project) : undefined),
    );
    if (sending === undefined) void syncWatch.refresh(services, project).catch(() => undefined);
    return { kind: "received", recorded, sending };
  }
  const combines =
    received.failure.refusal === "diverged" || (merge && received.failure.refusal === "unrecorded");
  if (!combines)
    return {
      kind: "refused",
      receive: received.failure.refusal,
      books: received.failure.books,
      description: received.failure.description,
    };
  const sendTo = overrides.sendTo ?? (await destination(services, project));
  const combined = await services.run(
    Effect.result(
      combine({
        project,
        author,
        settled,
        sendTo,
        message,
        ...optionalTheirs(overrides.theirs),
        ...(merge ? { alwaysMerge: true } : {}),
      }),
    ),
  );
  void syncWatch.refresh(services, project).catch(() => undefined);
  if (combined._tag === "Success" || combined.failure.state === "recorded") {
    // The merge holds the decided books as their files now read: that is their last version.
    for (const book of project.books) if (settled.has(book.id)) services.save.recorded(book);
    await rereadManifest(services, project);
  }
  if (combined._tag === "Success")
    return { kind: "combined", commit: combined.success.commit, sent: true, to: sendTo };
  if (combined.failure.state === "recorded")
    return { kind: "combined", commit: undefined, sent: false, to: sendTo };
  return {
    kind: "refused",
    combine: combined.failure.refusal,
    state: combined.failure.state,
    description: combined.failure.description,
  };
};
