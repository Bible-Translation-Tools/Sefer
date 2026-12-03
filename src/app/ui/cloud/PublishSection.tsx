import { Effect, Option } from "effect";

import { m } from "#app/paraglide/messages";
import { Git } from "#core/git/git";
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
    const { repo, head } = await services.run(
      Effect.gen(function* () {
        const git = yield* Git;
        const repo = yield* git.init(project.root);
        // A repository with no commit has no HEAD to resolve: none, not a failure.
        const head = yield* git
          .resolve(repo, "HEAD")
          .pipe(Effect.orElseSucceed(() => Option.none()));
        return { repo, head };
      }),
    );
    // recordVersion makes a first version of the whole folder, not only the books opened here.
    if (Option.isNone(head)) {
      const author = Option.getOrElse(await services.run(personAuthor()), () => APP_AUTHOR);
      const first = await recordVersion(
        services,
        project,
        project.books,
        m.cloud_first_version(),
        author,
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
