import { Effect } from "effect";

import { RemoteError, type RemoteService } from "../remote/remote";
import { GitError, type GitService } from "./git";
import type { RepositoriesService, RepositoryError, WriteKind } from "./repository";

const asGit = (error: RepositoryError): GitError =>
  new GitError({ reason: "Refused", description: error.description });

const asRemote = (error: RepositoryError): RemoteError =>
  new RemoteError({ reason: "Rejected", description: error.description });

export const serialiseGit = (git: GitService, repositories: RepositoriesService): GitService => {
  const read = <A>(root: string, effect: Effect.Effect<A, GitError>) =>
    Effect.catchTag(repositories.shared(root, effect), "RepositoryError", (error) =>
      Effect.fail(asGit(error)),
    );
  const write = <A>(root: string, kind: WriteKind, effect: Effect.Effect<A, GitError>) =>
    Effect.catchTag(repositories.exclusive(root, kind, effect), "RepositoryError", (error) =>
      Effect.fail(asGit(error)),
    );
  return {
    open: git.open,
    init: (root) => write(root, "init", git.init(root)),
    commit: (repo, receipts, message, author, options) =>
      write(repo.root, "commit", git.commit(repo, receipts, message, author, options)),
    mergeBase: (repo, a, b) => read(repo.root, git.mergeBase(repo, a, b)),
    status: (repo) => read(repo.root, git.status(repo)),
    log: (repo, path) => read(repo.root, git.log(repo, path)),
    logFrom: (repo, ref, stop) => read(repo.root, git.logFrom(repo, ref, stop)),
    resolve: (repo, ref) => read(repo.root, git.resolve(repo, ref)),
    branch: (repo) => read(repo.root, git.branch(repo)),
    shallow: (repo) => read(repo.root, git.shallow(repo)),
    changedPathsBetween: (repo, from, to) =>
      read(repo.root, git.changedPathsBetween(repo, from, to)),
    objectReader: (repo) => {
      const inner = git.objectReader(repo);
      return (ids) => read(repo.root, inner(ids));
    },
    show: (repo, rev, path) => read(repo.root, git.show(repo, rev, path)),
    previousVersions: (repo, path) => read(repo.root, git.previousVersions(repo, path)),
    timeline: (repo, paths, shared) => read(repo.root, git.timeline(repo, paths, shared)),
    againstFirstParent: (repo, id, paths) =>
      read(repo.root, git.againstFirstParent(repo, id, paths)),
  };
};

export const serialiseRemote = (
  remote: RemoteService,
  repositories: RepositoriesService,
): RemoteService => {
  const read = <A>(root: string, effect: Effect.Effect<A, RemoteError>) =>
    Effect.catchTag(repositories.shared(root, effect), "RepositoryError", (error) =>
      Effect.fail(asRemote(error)),
    );
  const write = <A>(root: string, kind: WriteKind, effect: Effect.Effect<A, RemoteError>) =>
    Effect.catchTag(repositories.exclusive(root, kind, effect), "RepositoryError", (error) =>
      Effect.fail(asRemote(error)),
    );
  return {
    clone: (url, into, options) => write(into, "clone", remote.clone(url, into, options)),
    deepen: (repo, more) => write(repo.root, "deepen", remote.deepen(repo, more)),
    backfills: remote.backfills,
    attach: (repo, url) => write(repo.root, "attach", remote.attach(repo, url)),
    attachAs: (repo, name, url) => write(repo.root, "attach", remote.attachAs(repo, name, url)),
    urlOf: (repo, name) => read(repo.root, remote.urlOf(repo, name)),
    fetchRef: (repo, from, into, name) =>
      write(repo.root, "fetch", remote.fetchRef(repo, from, into, name)),
    origin: (repo) => read(repo.root, remote.origin(repo)),
    probe: remote.probe,
    fetch: (repo) => write(repo.root, "fetch", remote.fetch(repo)),
    fastForward: (repo, to) => write(repo.root, "fast-forward", remote.fastForward(repo, to)),
    push: (repo, to) => write(repo.root, "push", remote.push(repo, to)),
    publish: (repo, target) => write(repo.root, "publish", remote.publish(repo, target)),
    abortMerge: (repo) => write(repo.root, "abort-merge", remote.abortMerge(repo)),
    progress: remote.progress,
  };
};
