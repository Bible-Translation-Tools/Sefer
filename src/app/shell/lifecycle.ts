import type { EditorBook } from "@wycliffeassociates/sefer-editor";
import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { decode } from "@wycliffeassociates/sefer-text/source";
import { Effect, Option, Result } from "effect";
import { createSignal, onCleanup, untrack, type Accessor, type Setter } from "solid-js";

import { m } from "#app/paraglide/messages";
import { ProjectAnalysis } from "#core/analysis/projectAnalysis";
import { repositoryPath } from "#core/git/git";
import { Repositories } from "#core/git/repository";
import { Observability } from "#core/observability";
import { stepProject, type ProjectEvent, type ProjectPhase } from "#core/project/lifecycle";
import { openProject as openProjectEffect, type Project } from "#core/project/project";
import { highestVersions } from "#core/resources/relationships";
import { SaveCoordinator } from "#core/save/saveCoordinator";

import { editsReported } from "../editReports";
import type { ResourceHandles } from "../kinds/handles";
import { registerLegacyMarkers } from "../legacyMarkers";
import { noteRenamed } from "../projectNames";
import type { Services } from "../services";
import type { LastLocation } from "../settings";
import type { ShellStores } from "../shellStores";
import type { SuppressionStore } from "../suppressions";
import { checkForChanges } from "../syncActions";
import { syncPreferences } from "../syncSettings";
import { syncWatch } from "../syncWatch";
import { toasts } from "../ui/primitives";
import * as Workflows from "../workflows/references";
import type { LiveProject } from "./types";

export interface LifecycleDeps {
  readonly services: Services;
  readonly stores: ShellStores;
  readonly suppressions: SuppressionStore;
  readonly resources: ResourceHandles;
  readonly project: Accessor<Project | undefined>;
  readonly setProject: Setter<Project | undefined>;
  readonly setFocused: Setter<EditorBook | undefined>;
  readonly setCursor: Setter<number>;
  readonly live: LiveProject;
  readonly lastLocation: (root: string) => LastLocation | undefined;
  /** Puts the view in the mode Settings names as the default, as a project opens. */
  readonly startInDefaultMode: () => void;
}

type Gesture = ReturnType<Services["composition"]["observability"]["operation"]>;

const createSeatWatch = (services: Services, changed: ShellStores["changed"]) => {
  let unwatchSeats: (() => void) | undefined;
  onCleanup(() => unwatchSeats?.());

  const edits = {
    held: new Map<BookId, () => void>(),
    follow(bookId: BookId): void {
      edits.held.get(bookId)?.();
      edits.held.delete(bookId);
      const book = services.seated(bookId);
      if (book === undefined) return;
      edits.held.set(
        bookId,
        book.changes(() => {
          if (editsReported(bookId)) return;
          services.projectAnalysis.invalidate(bookId);
          changed({ kind: "book.apply", books: [bookId] });
        }),
      );
    },
  };
  const watchSeatedEdits = (): (() => void) => () => {
    for (const stop of edits.held.values()) stop();
    edits.held.clear();
  };

  const release = (): void => {
    unwatchSeats?.();
    unwatchSeats = undefined;
  };

  const watch = (ready: Project): void => {
    const unwatchEdits = watchSeatedEdits();
    const unmountAutosave = services.autosave.mount(ready);
    const unwatchSwaps = ready.changed((bookId) => {
      edits.follow(bookId);
      changed({
        kind: services.seated(bookId) === undefined ? "seat.close" : "seat.open",
        books: [bookId],
      });
    });
    unwatchSeats = () => {
      unwatchSwaps();
      unwatchEdits();
      unmountAutosave();
    };
  };

  return { release, watch };
};

const noteLegacyMarkers = (services: Services, ready: Project, gesture: Gesture): void => {
  const started = performance.now();
  const legacy = registerLegacyMarkers(services.galley, function* () {
    for (const book of ready.books) yield book.source().text;
  });
  gesture.note("project.legacy_markers", "ready", undefined, {
    "project.legacy_markers": legacy.markers.map((marker) => marker.name).join(",") || "none",
    "project.legacy_refused": legacy.refused.length,
    "project.legacy_scan_ms": Math.round((performance.now() - started) * 1000) / 1000,
  });
};

/**
 * The recorded version of each book whose file differs from local HEAD: a
 * file autosave wrote last session that no version holds yet. Every other
 * book's recorded version is its file, as `adopt` already said. A project
 * outside git, or a status that fails, leaves every book at its file; either
 * way `project.recorded` says what it found.
 */
const adoptRecorded = (services: Services, ready: Project) =>
  Effect.gen(function* () {
    const observability = yield* Observability;
    yield* Effect.catch(
      Effect.gen(function* () {
        const repo = yield* services.git.open(ready.root);
        const status = yield* services.git.status(repo);
        const changed = new Set(status.changed.map((entry) => entry.path));
        let corrected = 0;
        for (const book of ready.books) {
          const inside = repositoryPath(ready.root, book.path);
          if (Option.isNone(inside) || !changed.has(inside.value)) continue;
          const bytes = yield* Effect.result(services.git.show(repo, "HEAD", inside.value));
          // Not in HEAD at all (a new book): no recorded version, so every line is a change.
          const text = Result.isSuccess(bytes) ? decode(bytes.success) : undefined;
          services.save.recordedAs(
            book,
            text !== undefined && text._tag === "Success" ? text.success.text : "",
          );
          corrected += 1;
        }
        observability.note("project.recorded", "ready", undefined, {
          "git.changed": changed.size,
          "project.recorded_books": corrected,
        });
      }),
      (cause) =>
        Effect.sync(() => {
          observability.note(
            "project.recorded",
            // A folder outside git has no versions to read: nothing went wrong.
            cause.reason === "NotARepository" ? "unavailable" : "failed",
            [cause.reason, cause.description].filter(Boolean).join(": "),
          );
        }),
    );
  });

export const createLifecycle = ({
  services,
  stores,
  suppressions,
  resources,
  project,
  setProject,
  setFocused,
  setCursor,
  live,
  lastLocation,
  startInDefaultMode,
}: LifecycleDeps) => {
  const { changed } = stores;

  const seatWatch = createSeatWatch(services, changed);

  const [phase, setPhase] = createSignal<ProjectPhase>(
    { kind: "closed" },
    { name: "projectPhase" },
  );
  // The plain value is the truth and the signal draws it: Solid 2 batches writes.
  let now: ProjectPhase = { kind: "closed" };
  const send = (event: ProjectEvent): void => {
    now = stepProject(now, event);
    setPhase(now);
  };

  const tearDown = async (): Promise<void> => {
    const staticOpen = untrack(() => project());
    // Whatever autosave is waiting on reaches disk before the books go.
    if (staticOpen !== undefined) await services.run(services.autosave.flush);
    seatWatch.release();
    live.set(undefined);
    setFocused(undefined);
    setProject(undefined);
    resources.releaseAll();
    suppressions.clear();
    stores.clear();
    if (staticOpen === undefined) return;
    const closing = services.composition.observability.operation("project.close", {
      "project.books": staticOpen.books.length,
    });
    await services.run(Effect.flatMap(Repositories, (lanes) => lanes.close(staticOpen.root)));
    await services.run(Effect.provideService(staticOpen.close(), Observability, closing));
    await services.run(services.save.forget());
    closing.end("passed");
  };

  const closeProject = (): Promise<void> => {
    send({ kind: "close" });
    return tearDown();
  };

  let opening: { readonly root: string; readonly done: Promise<void> } | undefined;

  const openProject = (root: string): Promise<void> => {
    if (opening !== undefined && opening.root === root) return opening.done;
    send({ kind: "ask", root });
    // One open at a time: another root waits for the one in flight, so its close finds what that one set.
    const run = (): Promise<void> =>
      openProjectOnce(root).catch((cause: unknown) => {
        // A defect, not a refusal: without this the phase would say "opening" for good. Logged,
        // not toasted: an open interrupted by a newer one or by a hot reload lands here too, and
        // the project opens all the same.
        services.composition.observability.note("project.open", "failed", String(cause), {
          "project.root": root,
        });
        send({ kind: "refused", root, reason: "Refused" });
      });
    const mine = { root, done: (opening?.done ?? Promise.resolve()).then(run, run) };
    opening = mine;
    return mine.done.finally(() => {
      if (opening === mine) opening = undefined;
    });
  };

  const attachAnalysis = (root: string, ready: Project, gesture: Gesture) =>
    services.run(
      Effect.provideService(
        Effect.gen(function* () {
          const coordinator = yield* SaveCoordinator;
          yield* Effect.forEach(ready.books, (book) => coordinator.adopt(book), {
            discard: true,
          });
          yield* adoptRecorded(services, ready);
          const analysis = yield* ProjectAnalysis;
          yield* Effect.promise(() => suppressions.load(root));
          yield* analysis.attach(ready, { first: lastLocation(root)?.bookId });
        }),
        Observability,
        gesture,
      ),
    );

  const openProjectOnce = async (root: string): Promise<void> => {
    await tearDown();
    const gesture = services.composition.observability.operation("project.open", {
      "project.root": root,
      "op.trigger": "shell",
    });
    const opened = await services.run(
      Effect.provideService(
        Effect.result(openProjectEffect(root, { seat: services.seat })),
        Observability,
        gesture,
      ),
    );
    if (Result.isFailure(opened)) {
      gesture.end("failed", { "project.error": opened.failure.reason });
      toasts.error({
        title: m.shell_could_not_open_root_reason({ root, reason: opened.failure.reason }),
      });
      send({ kind: "refused", root, reason: opened.failure.reason });
      return;
    }
    const ready = opened.success;
    noteLegacyMarkers(services, ready, gesture);
    await attachAnalysis(root, ready, gesture);
    gesture.end("ready", { "project.books": ready.books.length });
    live.set(ready);
    void suppressions.prune();
    await services.run(
      services.library.declare(
        ready.root,
        Option.match(ready.metadata(), {
          onNone: () => [],
          onSome: (metadata) => highestVersions(metadata.related),
        }),
      ),
    );
    startInDefaultMode();
    setProject(ready);
    send({ kind: "opened", root });
    setCursor(0);
    void services.run(services.admin.recordedName(root)).then((recorded) => {
      if (Option.isSome(recorded)) noteRenamed(root, recorded.value);
    });
    if (syncPreferences(services.settings, root).checkOnOpen) void checkForChanges(services, ready);
    else void syncWatch.refresh(services, ready).catch(() => undefined);
    seatWatch.watch(ready);
    changed({ kind: "project.open" });
    void services.run(Workflows.bindReferences(ready.root)).then((bound) => {
      const first = ready.books[0]?.id;
      if (live.get() === ready && bound.ids.length > 0 && first !== undefined)
        services.projectAnalysis.invalidate(first);
    });
  };

  return { phase, closeProject, openProject };
};
