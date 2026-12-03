import type { Book, BookId } from "@wycliffeassociates/sefer-text/book";
import * as TextResult from "@wycliffeassociates/sefer-text/result";
import { decode, encode, type SourceStamp } from "@wycliffeassociates/sefer-text/source";
import { Effect, FileSystem, Option, Result } from "effect";

import { writeFileAtomic } from "#core/fileSystem/atomic";
import { joinPath } from "#core/fileSystem/path";
import type { DecisionUnit, GalleyService } from "#core/galley";
import { repositoryPath, type Author, type CommitId, type Repo } from "#core/git/git";
import { excludeSeferFolder } from "#core/git/intake";
import type { Project } from "#core/project/project";
import { headerOf, namesOf, type Names } from "#core/rules/bookNames";
import { namesAt, renamed } from "#core/rules/bookNamesRecorded";

import type { Services } from "./services";

export type RecordOutcome =
  | { readonly kind: "nothing" }
  | { readonly kind: "not-written"; readonly error: unknown }
  | { readonly kind: "not-recorded"; readonly error: unknown; readonly books: readonly BookId[] }
  | {
      readonly kind: "recorded";
      readonly commit: CommitId;
      readonly receipts: number;
      readonly books: readonly BookId[];
    };

/**
 * Books whose names the project list should take at the next recorded version
 * though their text may not have changed: chosen through a names finding's fix
 * or the Book names shortcut. Per project root, for this session. Module-level
 * because recording is reached from Save, Review and Sync alike, none of which
 * holds the shell.
 */
const queued = new Map<string, Set<BookId>>();

const queueBookNames = (root: string, books: readonly BookId[]): void => {
  const held = queued.get(root) ?? new Set<BookId>();
  for (const book of books) held.add(book);
  queued.set(root, held);
};

export const queuedBookNames = (root: string): readonly BookId[] => [...(queued.get(root) ?? [])];

/** A book's three names now: from its held parse when that is current, else a fresh one. */
const namesNow = (services: Services, book: Book): Names => {
  const held = services.projectAnalysis.analysis(book.id);
  const analysis =
    Option.isSome(held) && services.projectAnalysis.fresh(book.id, book.source().stamp)
      ? held.value.analysis
      : services.galley.analyzeText(book.source().text, "bookNames.record");
  return namesOf(headerOf(analysis));
};

/**
 * The project list's names to write with this version (RFC "Book names"):
 * each recorded book whose names differ from its last recorded version, and
 * each book queued by hand. Written through bento's handle (`renameBooks`);
 * the paths it wrote are recorded with the books.
 */
const renameForRecord = (services: Services, project: Project, books: readonly Book[]) =>
  Effect.gen(function* () {
    const repo = yield* services.git.init(project.root);
    const chosen = new Set(queuedBookNames(project.root));
    const renames: { book: string; short?: string; long?: string; abbr?: string }[] = [];
    const seen = new Set<BookId>();
    for (const book of [...books, ...project.books.filter((each) => chosen.has(each.id))]) {
      if (seen.has(book.id)) continue;
      seen.add(book.id);
      const now = namesNow(services, book);
      if (!chosen.has(book.id)) {
        const inside = repositoryPath(project.root, book.path);
        const before = Option.isNone(inside)
          ? undefined
          : yield* namesAt(repo, "HEAD", inside.value);
        if (!renamed(before, now)) continue;
      }
      if (now.short === undefined && now.long === undefined && now.abbr === undefined) continue;
      renames.push({ book: book.id.toUpperCase(), ...now });
    }
    if (renames.length === 0) return [];
    const written = yield* services.admin.renameBooks(project.root, renames);
    return written.written;
  });

/**
 * The project list takes these books' own names now (a names finding's fix,
 * the Book names shortcut): the manifest is written at once, as autosave
 * writes the text, and the books stay queued so the next recorded version
 * commits it. Answers how many books it renamed; a manifest that can't be
 * written leaves the queue as it was and fails.
 */
export const useOwnBookNames = (
  services: Services,
  project: Project,
  books: readonly BookId[],
): Promise<number> =>
  services.run(
    Effect.gen(function* () {
      const renames: { book: string; short?: string; long?: string; abbr?: string }[] = [];
      for (const id of books) {
        const book = project.book(id);
        if (book === undefined) continue;
        const now = namesNow(services, book);
        if (now.short === undefined && now.long === undefined && now.abbr === undefined) continue;
        renames.push({ book: id.toUpperCase(), ...now });
      }
      if (renames.length === 0) return 0;
      yield* services.admin.renameBooks(project.root, renames);
      queueBookNames(project.root, books);
      yield* project.refreshMetadata();
      return renames.length;
    }),
  );

/**
 * A project's first version holds the whole folder, as an import's arrival
 * commit does. A commit is built from what is staged, and a Save stages only the
 * books it changed: examples.bsb (a zip import from before arrival commits) had
 * no version, and its first Save made one of Genesis alone that every later
 * Save built on, so Review read the other 65 books as added. Nothing to add
 * once the repository has a HEAD.
 */
const everythingIfFirst = (services: Services, project: Project) =>
  Effect.gen(function* () {
    const opened = yield* Effect.result(services.git.open(project.root));
    if (Result.isSuccess(opened)) {
      const head = yield* Effect.orElseSucceed(services.git.resolve(opened.success, "HEAD"), () =>
        Option.none<string>(),
      );
      if (Option.isSome(head)) return [];
    }
    const fileSystem = yield* FileSystem.FileSystem;
    yield* Effect.ignore(excludeSeferFolder(fileSystem, project.root));
    const repo = yield* services.git.init(project.root);
    const status = yield* services.git.status(repo);
    return status.changed
      .map((entry) => entry.path)
      .filter((path) => path !== ".sefer" && !path.startsWith(".sefer/"))
      .map((path) => joinPath(project.root, path));
  }).pipe(Effect.orElseSucceed((): readonly string[] => []));

export const recordVersion = async (
  services: Services,
  project: Project,
  books: readonly Book[],
  message: string,
  author: Author,
  also: readonly string[] = [],
): Promise<RecordOutcome> => {
  const named = queuedBookNames(project.root).length > 0;
  if (books.length === 0 && also.length === 0 && !named) return { kind: "nothing" };
  const saved = await services.run(Effect.result(services.save.saveAll(project.books)));
  if (Result.isFailure(saved)) return { kind: "not-written", error: saved.failure };

  const receipts: { readonly path: string; readonly stamp: SourceStamp }[] = [];
  for (const book of books) {
    const baseline = services.save.baseline(book);
    if (Option.isNone(baseline)) continue;
    receipts.push({ path: baseline.value.path, stamp: baseline.value.stamp });
  }
  for (const path of also) receipts.push({ path, stamp: { revision: 0, length: 0 } });
  for (const path of await services.run(everythingIfFirst(services, project)))
    if (!receipts.some((receipt) => receipt.path === path))
      receipts.push({ path, stamp: { revision: 0, length: 0 } });
  // The project list follows the books' names; a manifest that can't be written leaves the version without it.
  const manifests = await services.run(
    Effect.catch(renameForRecord(services, project, books), (error) =>
      Effect.sync((): readonly string[] => {
        services.composition.observability.note("bookNames.record", "failed", String(error));
        return [];
      }),
    ),
  );
  for (const path of manifests)
    if (!receipts.some((receipt) => receipt.path === path))
      receipts.push({ path, stamp: { revision: 0, length: 0 } });
  if (receipts.length === 0) return { kind: "nothing" };
  const staged = new Set(receipts.map((receipt) => receipt.path));
  for (const receipt of saved.success)
    for (const path of receipt.also)
      if (!staged.has(path)) {
        staged.add(path);
        receipts.push({ path, stamp: receipt.stamp });
      }

  const ids = books.map((book) => book.id);
  // Autosave stands aside: the files must not move between the commit and marking them recorded.
  const recorded = await services.run(
    services.autosave.hold(
      Effect.result(
        Effect.gen(function* () {
          const repo = yield* services.git.init(project.root);
          const commit = yield* services.git.commit(repo, receipts, message, author);
          for (const book of project.books) if (staged.has(book.path)) services.save.recorded(book);
          return commit;
        }),
      ),
    ),
  );
  if (Result.isFailure(recorded))
    return { kind: "not-recorded", error: recorded.failure, books: ids };
  if (manifests.length > 0) {
    queued.delete(project.root);
    await services.run(project.refreshMetadata());
  }
  return { kind: "recorded", commit: recorded.success, receipts: receipts.length, books: ids };
};

const sidsOf = (unit: DecisionUnit): readonly string[] =>
  [unit.currentAddr?.sid, unit.baselineAddr?.sid].filter((sid) => sid !== undefined);

/**
 * The editor's own work in a book, as a text: the last recorded version with every passage the
 * editor changed and the suggestion does not read the same way. A passage the editor reads as
 * the suggestion does (taken from it, or written the same) is the suggestion's, and comes with
 * the merge. Undefined when the engine cannot say: then all of it is the editor's.
 */
const ownPart = (
  galley: GalleyService,
  recorded: string,
  suggested: string,
  now: string,
): string | undefined => {
  const mine = galley.diff(recorded, now);
  const offered = galley.diff(suggested, now);
  if (Result.isFailure(mine) || Result.isFailure(offered)) return undefined;
  const differs = new Set(
    offered.success.units.filter((unit) => unit.status !== "unchanged").flatMap(sidsOf),
  );
  const decisions = new Map(
    mine.success.units
      .filter((unit) => unit.status !== "unchanged")
      .map(
        (unit) =>
          [
            unit.id,
            sidsOf(unit).some((sid) => differs.has(sid))
              ? ("current" as const)
              : ("baseline" as const),
          ] as const,
      ),
  );
  const merged = galley.merge(recorded, now, decisions, "baseline");
  return Result.isSuccess(merged) ? merged.success : undefined;
};

const textAt = (services: Services, repo: Repo, rev: string, path: string) =>
  Effect.map(Effect.result(services.git.show(repo, rev, path)), (bytes): string | undefined => {
    if (Result.isFailure(bytes)) return undefined;
    const source = decode(bytes.success);
    return TextResult.isSuccess(source) ? source.success.text : undefined;
  });

/**
 * Against a suggestion, the editor's unpublished work is recorded as its own version before the
 * merge (review.md, "Two commits, each meaning one thing"): Save's first commit. Its text is the
 * editor's own part of each book (`ownPart`), which differs from the editor's text where the
 * review took the suggestion's words; that text goes on the file just long enough to be
 * committed, then the editor's text is put back, autosave standing aside throughout. Each book
 * is then marked recorded AS that text, so what still differs is what the merge records.
 */
export const recordOwnWork = async (
  services: Services,
  project: Project,
  theirs: string,
  message: string,
  author: Author,
): Promise<RecordOutcome> => {
  const saved = await services.run(Effect.result(services.save.saveAll(project.books)));
  if (Result.isFailure(saved)) return { kind: "not-written", error: saved.failure };
  const dirty = project.books.filter((book) => services.save.dirty(book));
  if (dirty.length === 0) return { kind: "nothing" };
  const operation = services.composition.observability.operation("suggestion.ownWork", {
    "suggestion.dirty": dirty.length,
  });
  const own = await services.run(
    Effect.gen(function* () {
      const repo = yield* services.git.open(project.root);
      const out: { readonly book: Book; readonly text: string }[] = [];
      for (const book of dirty) {
        const inside = repositoryPath(project.root, book.path);
        if (Option.isNone(inside)) continue;
        const now = book.source().text;
        const recorded = yield* textAt(services, repo, "HEAD", inside.value);
        const suggested = yield* textAt(services, repo, theirs, inside.value);
        const text =
          recorded === undefined || suggested === undefined
            ? now
            : (ownPart(services.galley, recorded, suggested, now) ?? now);
        if (text !== recorded) out.push({ book, text });
      }
      return out;
    }),
  );
  if (own.length === 0) {
    operation.end("passed", { "suggestion.ownBooks": 0 });
    return { kind: "nothing" };
  }
  const ids = own.map((entry) => entry.book.id);
  const recorded = await services.run(
    services.autosave.hold(
      Effect.result(
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const repo = yield* services.git.init(project.root);
          const put = (book: Book, text: string) =>
            writeFileAtomic(fileSystem, book.path, encode({ ...book.source(), text }));
          for (const entry of own) yield* put(entry.book, entry.text);
          const commit = yield* Effect.ensuring(
            services.git.commit(
              repo,
              own.map((entry) => ({
                path: entry.book.path,
                stamp: { revision: 0, length: entry.text.length },
              })),
              message,
              author,
            ),
            // The editor's text goes back on the file whether or not the commit was made.
            Effect.orDie(Effect.forEach(own, (entry) => put(entry.book, entry.book.source().text))),
          );
          for (const entry of own) services.save.recordedAs(entry.book, entry.text);
          return commit;
        }),
      ),
    ),
  );
  if (Result.isFailure(recorded)) {
    operation.end("failed", { "suggestion.ownBooks": own.length });
    return { kind: "not-recorded", error: recorded.failure, books: ids };
  }
  operation.end("passed", { "suggestion.ownBooks": own.length });
  return { kind: "recorded", commit: recorded.success, receipts: own.length, books: ids };
};
