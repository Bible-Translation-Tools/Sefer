import { Effect, FileSystem, Option } from "effect";

import { m } from "#app/paraglide/messages";
import { joinPath } from "#core/fileSystem/path";
import { Git } from "#core/git/git";
import { excludeSeferFolder } from "#core/git/intake";
import type { Project } from "#core/project/project";
import { Remote } from "#core/remote/remote";

import { APP_AUTHOR, personAuthor } from "../../author";
import { collaboration } from "../../collaboration";
import type { Shell } from "../../ProjectContext";
import { recordVersion } from "../../recordVersion";
import { syncWatch } from "../../syncWatch";
import { metadataOf } from "../workspace/project";

export const suggestedName = (project: Project): string => {
  const metadata = metadataOf(project);
  const language = metadata?.language.tag ?? "";
  const resource = metadata?.id ?? "";
  const folder = project.root.slice(project.root.lastIndexOf("/") + 1);
  let named = resource !== "" ? resource : folder;
  if (language !== "" && resource !== "" && !resource.includes(language))
    named = `${language}_${resource}`;
  return named.toLowerCase().replace(/[^a-z0-9._-]+/gu, "-");
};

/**
 * Makes the project on WACS under the signed-in account, sends this device's versions there, and
 * refreshes what the cloud menu knows. A project that never kept a version (imported, or opened
 * from a folder) has nothing to send: WACS refused it with "Could not find master", after the
 * project was already made and attached, and the popover then read "Everything has been
 * uploaded". So its books become a first version before anything is made.
 */
export const putOnline = async (
  services: Shell["services"],
  project: Project,
  staticName: string,
): Promise<void> => {
  try {
    const { repo, head, everything } = await services.run(
      Effect.gen(function* () {
        const git = yield* Git;
        const fileSystem = yield* FileSystem.FileSystem;
        const repo = yield* git.init(project.root);
        // A repository with no commit has no HEAD to resolve: none, not a failure.
        const head = yield* git
          .resolve(repo, "HEAD")
          .pipe(Effect.orElseSucceed(() => Option.none()));
        if (Option.isSome(head)) return { repo, head, everything: [] };
        // The first version holds the whole folder, as an import's does: a commit
        // is built from what is staged, and staging only the books opened here
        // (all `recordVersion` can stage from a book) made a version of Genesis
        // alone, which every later Save built on.
        yield* excludeSeferFolder(fileSystem, project.root);
        const status = yield* git.status(repo);
        const everything = status.changed
          .map((entry) => entry.path)
          .filter((path) => path !== ".sefer" && !path.startsWith(".sefer/"))
          .map((path) => joinPath(project.root, path));
        return { repo, head, everything };
      }),
    );
    if (Option.isNone(head)) {
      const author = Option.getOrElse(await services.run(personAuthor()), () => APP_AUTHOR);
      const first = await recordVersion(
        services,
        project,
        project.books,
        m.cloud_first_version(),
        author,
        everything,
      );
      if (first.kind !== "recorded") throw new Error(m.cloud_first_version_failed());
    }
    await services.run(
      Effect.gen(function* () {
        const remote = yield* Remote;
        yield* remote.publish(repo, staticName);
      }),
    );
  } finally {
    void syncWatch.refresh(services, project).catch(() => undefined);
    void collaboration.refresh(services, project);
  }
};
