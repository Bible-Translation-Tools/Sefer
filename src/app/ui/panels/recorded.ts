import type { BookId } from "@wycliffeassociates/sefer-text/book";
import * as TextResult from "@wycliffeassociates/sefer-text/result";
import { decode, type Source } from "@wycliffeassociates/sefer-text/source";
import { Duration, Effect, Option, Result } from "effect";
import { createEffect, createSignal, type Accessor } from "solid-js";

import { Git, repositoryPath, type Repo } from "#core/git/git";
import type { Project } from "#core/project/project";
import { trackingRef } from "#core/sync";

import { APP_AUTHOR, personAuthor } from "../../author";
import { designStandIn } from "../../designStandIn";
import type { Shell } from "../../ProjectContext";

export interface Recorded {
  readonly head: string | undefined;
  readonly texts: ReadonlyMap<BookId, Source>;
  readonly read: boolean;
  /** Who made the version and when, for Review's "since you last saved · Dec 3, 11:40". */
  readonly made?: { readonly by: string; readonly at: number; readonly mine: boolean };
}

const NOTHING: Recorded = { head: undefined, texts: new Map(), read: true };

const HELD = 4 * 70;
const held = new Map<string, Source>();
const textAt = (key: string): Source | undefined => {
  const found = held.get(key);
  if (found !== undefined) {
    held.delete(key);
    held.set(key, found);
  }
  return found;
};
const hold = (key: string, source: Source): void => {
  held.set(key, source);
  while (held.size > HELD) {
    const oldest = held.keys().next();
    if (oldest.done === true) break;
    held.delete(oldest.value);
  }
};

export interface RecordedVersion {
  readonly recorded: Accessor<Recorded>;
  readonly refresh: () => void;
}

export type RecordedRef = "head" | "shared" | "base";

const none = () => Option.none<string>();

const tipOf = (ref: RecordedRef, theirs: (() => string | undefined) | undefined, repo: Repo) =>
  Effect.gen(function* () {
    const git = yield* Git;
    if (ref === "head") {
      const tip = yield* Effect.orElseSucceed(git.resolve(repo, "HEAD"), none);
      return Option.getOrUndefined(tip);
    }
    const branch = yield* Effect.orElseSucceed(git.branch(repo), none);
    const tip = Option.isNone(branch)
      ? Option.none<string>()
      : yield* Effect.orElseSucceed(
          git.resolve(repo, theirs?.() ?? trackingRef(branch.value)),
          none,
        );
    let head = Option.getOrUndefined(tip);
    if (ref === "base" && head !== undefined) {
      const theirTip = head;
      const mine = yield* Effect.orElseSucceed(git.resolve(repo, "HEAD"), none);
      head = Option.isNone(mine)
        ? undefined
        : Option.getOrUndefined(
            yield* Effect.orElseSucceed(git.mergeBase(repo, mine.value, theirTip), none),
          );
    }
    return head;
  });

/**
 * A read that fails just after the page opens (the repository busy with its
 * first sync check and history index) is not the same as a book or a version
 * that is not there: the comparison would show the whole book as added. So a
 * failure is tried once more after a pause before it is taken as absence. A
 * book added since the last version pays the pause, once.
 */
const RETRY = Duration.millis(500);

const readTexts = (project: Project, repo: Repo, head: string) =>
  Effect.gen(function* () {
    const texts = yield* readSome(project, repo, head, project.books);
    const missed = project.books.filter((book) => !texts.has(book.id));
    if (missed.length === 0) return texts;
    yield* Effect.sleep(RETRY);
    const again = yield* readSome(project, repo, head, missed);
    for (const [bookId, source] of again) texts.set(bookId, source);
    return texts;
  });

const readSome = (project: Project, repo: Repo, head: string, books: Project["books"]) =>
  Effect.gen(function* () {
    const git = yield* Git;
    const texts = new Map<BookId, Source>();
    for (const book of books) {
      const inside = repositoryPath(project.root, book.path);
      if (Option.isNone(inside)) continue;
      const key = `${project.root}\0${head}\0${inside.value}`;
      const known = textAt(key);
      if (known !== undefined) {
        texts.set(book.id, known);
        continue;
      }
      const bytes = yield* Effect.result(git.show(repo, head, inside.value));
      if (Result.isFailure(bytes)) continue;
      const source = decode(bytes.success);
      if (TextResult.isFailure(source)) continue;
      hold(key, source.success);
      texts.set(book.id, source.success);
    }
    return texts;
  });

/** The version's author, as "you" when it is this person or Sefer on their behalf. */
const madeBy = (repo: Repo, head: string) =>
  Effect.gen(function* () {
    const git = yield* Git;
    const log = yield* Effect.orElseSucceed(git.logFrom(repo, head, { depth: 1 }), () => []);
    const commit = log[0];
    if (commit === undefined) return undefined;
    const me = Option.getOrUndefined(yield* personAuthor());
    const mine = commit.author.name === APP_AUTHOR.name || commit.author.name === me?.name;
    return { by: commit.author.name, at: commit.at, mine };
  });

const readRecorded = (
  project: Project,
  ref: RecordedRef,
  theirs: (() => string | undefined) | undefined,
) =>
  Effect.gen(function* () {
    const git = yield* Git;
    const opened = yield* Effect.result(git.open(project.root));
    if (Result.isFailure(opened)) return NOTHING;
    const repo = opened.success;
    let head = yield* tipOf(ref, theirs, repo);
    // A project that has a repository but no version yet is told apart from one read too early.
    if (head === undefined && ref === "head") {
      yield* Effect.sleep(RETRY);
      head = yield* tipOf(ref, theirs, repo);
    }
    if (head === undefined) return NOTHING;
    const texts = yield* readTexts(project, repo, head);
    const made = yield* madeBy(repo, head);
    return { head, texts, read: true, ...(made === undefined ? {} : { made }) } satisfies Recorded;
  });

export const createRecordedVersion = (
  shell: Shell,
  ref: RecordedRef = "head",
  theirs?: () => string | undefined,
): RecordedVersion => {
  const [recorded, setRecorded] = createSignal<Recorded>(
    { head: undefined, texts: new Map(), read: false },
    { name: "recordedVersion" },
  );

  const load = (project: Project | undefined): void => {
    if (project === undefined) {
      void Promise.resolve().then(() => setRecorded(NOTHING));
      return;
    }
    void shell.services.run(readRecorded(project, ref, theirs)).then(setRecorded);
  };

  createEffect(
    () => shell.project(),
    (project) => {
      load(project);
    },
  );

  const standIn = (): Recorded | undefined => {
    if (!__SEFER_DESIGN__) return undefined;
    const held = designStandIn()[ref];
    return held === undefined ? undefined : { head: held.head, texts: held.texts, read: true };
  };

  return { recorded: () => standIn() ?? recorded(), refresh: () => load(shell.project()) };
};
