import type { SourceStamp } from "@wycliffeassociates/sefer-text/source";
import { Context, Data, Effect, Option, Result } from "effect";

import { escapesRoot, normalisePath } from "../fileSystem/path";

export const DEFAULT_BRANCH = "master";

/**
 * Set by a Writer migration to the head of the pack it wrote: that pack is the
 * whole line to there and needs no other object, so a first publish into an
 * empty repository can send it as it is. Gone once that publish lands.
 */
export const REPLAYED_REF = "refs/sefer/replayed";

/** Where a log may end: the sync survey reads only back to where two lines meet. */
export interface LogStop {
  readonly until?: readonly CommitId[];
  readonly depth?: number;
}

export type CommitId = string;

export interface Repo {
  readonly root: string;
}

export interface SaveReceiptLike {
  readonly path: string;
  readonly stamp: SourceStamp;
}

export interface Author {
  readonly name: string;
  readonly email: string;
}

export interface Commit {
  readonly id: CommitId;
  readonly message: string;
  readonly author: Author;
  readonly at: number;
}

/** A git object as stored: its kind, and its content without git's `"<type> <length>\0"` header. */
export interface GitObject {
  readonly type: "commit" | "tree" | "blob";
  readonly bytes: Uint8Array;
}

/** Reads objects by id, batched; an id it cannot find is left out of the answer. */
export type ObjectReader = (
  ids: readonly string[],
) => Effect.Effect<ReadonlyMap<string, GitObject>, GitError>;

export type ChangeKind = "added" | "modified" | "deleted" | "untracked";

export interface ChangedPath {
  readonly path: string;
  readonly kind: ChangeKind;
}

export interface CommitOptions {
  readonly alsoParents?: readonly CommitId[];
}

export interface Status {
  readonly changed: readonly ChangedPath[];
}

export interface Version {
  readonly commit: Commit;
  readonly bytes: () => Effect.Effect<Uint8Array, GitError>;
}

export type GitFailureReason = "NotARepository" | "Io" | "Conflict" | "Refused";

export class GitError extends Data.TaggedError("GitError")<{
  readonly reason: GitFailureReason;
  readonly description?: string | undefined;
}> {}

export interface GitService {
  readonly open: (root: string) => Effect.Effect<Repo, GitError>;
  readonly init: (root: string) => Effect.Effect<Repo, GitError>;
  readonly status: (repo: Repo) => Effect.Effect<Status, GitError>;
  readonly commit: (
    repo: Repo,
    receipts: readonly SaveReceiptLike[],
    message: string,
    author: Author,
    options?: CommitOptions,
  ) => Effect.Effect<CommitId, GitError>;
  readonly mergeBase: (
    repo: Repo,
    a: string,
    b: string,
  ) => Effect.Effect<Option.Option<CommitId>, GitError>;
  readonly log: (repo: Repo, path?: string) => Effect.Effect<readonly Commit[], GitError>;
  /**
   * The log from `ref`, newest first. With `stop`, a host may end it early:
   * once every `until` commit is reached (it included), or after `depth`
   * commits. A host that ignores `stop` is still right, only slower.
   */
  readonly logFrom: (
    repo: Repo,
    ref: string,
    stop?: LogStop,
  ) => Effect.Effect<readonly Commit[], GitError>;
  readonly resolve: (repo: Repo, ref: string) => Effect.Effect<Option.Option<CommitId>, GitError>;
  readonly branch: (repo: Repo) => Effect.Effect<Option.Option<string>, GitError>;
  readonly shallow: (repo: Repo) => Effect.Effect<boolean, GitError>;
  readonly changedPathsBetween: (
    repo: Repo,
    from: string,
    to: string,
  ) => Effect.Effect<readonly ChangedPath[], GitError>;
  /**
   * The repository's objects by id, for a walk that drives its own rounds
   * (bttwriter's `readHistory`). One reader per walk, so a host can keep what
   * it loaded (isomorphic-git's pack cache) between rounds.
   */
  readonly objectReader: (repo: Repo) => ObjectReader;
  readonly show: (repo: Repo, rev: string, path: string) => Effect.Effect<Uint8Array, GitError>;
  readonly previousVersions: (
    repo: Repo,
    path: string,
  ) => Effect.Effect<readonly Version[], GitError>;
  readonly timeline: (
    repo: Repo,
    paths: readonly string[],
    shared?: string,
  ) => Effect.Effect<GitTimeline, GitError>;
  /**
   * What one commit changed against its first parent: which of `paths` (repository paths) differ,
   * and the parent (none for a root commit). History shows a version this way, merges included; a
   * file's own history leaves out a merge that matches one of its parents.
   */
  readonly againstFirstParent: (
    repo: Repo,
    id: CommitId,
    paths: readonly string[],
  ) => Effect.Effect<FirstParentChange, GitError>;
}

export interface FirstParentChange {
  readonly parent: Option.Option<CommitId>;
  readonly paths: readonly string[];
}

/** `againstFirstParent` for a host whose `resolve` understands `<id>^` (git2). */
export const composedAgainstFirstParent =
  (git: Pick<GitService, "resolve" | "changedPathsBetween">) =>
  (
    repo: Repo,
    id: CommitId,
    paths: readonly string[],
  ): Effect.Effect<FirstParentChange, GitError> =>
    Effect.gen(function* () {
      const parent = yield* git.resolve(repo, `${id}^`);
      if (Option.isNone(parent)) return { parent, paths: [] };
      const wanted = new Set(paths);
      const changed = yield* git.changedPathsBetween(repo, parent.value, id);
      return {
        parent,
        paths: changed.map((entry) => entry.path).filter((path) => wanted.has(path)),
      };
    });

export interface GitTimeline {
  readonly commits: readonly Commit[];
  readonly versions: ReadonlyMap<string, readonly Version[]>;
  readonly shared: ReadonlySet<CommitId> | undefined;
}

export const composedTimeline =
  (git: Pick<GitService, "log" | "logFrom" | "resolve" | "previousVersions">) =>
  (repo: Repo, paths: readonly string[], shared?: string): Effect.Effect<GitTimeline, GitError> =>
    Effect.gen(function* () {
      const commits = yield* git.log(repo);
      const versions = new Map<string, readonly Version[]>();
      for (const path of paths) {
        const found = yield* Effect.result(git.previousVersions(repo, path));
        if (Result.isSuccess(found)) versions.set(path, found.success);
      }
      return { commits, versions, shared: yield* sharedFrom(git, repo, shared) };
    });

export const sharedFrom = (
  git: Pick<GitService, "logFrom" | "resolve">,
  repo: Repo,
  ref: string | undefined,
): Effect.Effect<ReadonlySet<CommitId> | undefined, GitError> =>
  Effect.gen(function* () {
    if (ref === undefined) return undefined;
    const tip = yield* Effect.orElseSucceed(git.resolve(repo, ref), () => Option.none<CommitId>());
    if (Option.isNone(tip)) return undefined;
    const reached = yield* Effect.result(git.logFrom(repo, ref));
    return Result.isSuccess(reached)
      ? new Set(reached.success.map((commit) => commit.id))
      : undefined;
  });

export class Git extends Context.Service<Git, GitService>()("Git") {}

export const repositoryPath = (root: string, path: string): Option.Option<string> => {
  const normalisedRoot = normalisePath(root);
  const normalisedPath = normalisePath(path);
  if (!path.startsWith("/") && !path.startsWith("\\")) {
    return normalisedPath === "" || normalisedPath.startsWith("..")
      ? Option.none()
      : Option.some(normalisedPath);
  }
  if (escapesRoot(normalisedRoot, normalisedPath) || normalisedPath === normalisedRoot) {
    return Option.none();
  }
  return Option.some(normalisedPath.slice(normalisedRoot === "/" ? 1 : normalisedRoot.length + 1));
};

export const relativeOrRefuse = (repo: Repo, path: string): Effect.Effect<string, GitError> =>
  Option.match(repositoryPath(repo.root, path), {
    onNone: () =>
      Effect.fail(
        new GitError({
          reason: "Refused",
          description: `path is outside the repository root: ${path}`,
        }),
      ),
    onSome: Effect.succeed,
  });
