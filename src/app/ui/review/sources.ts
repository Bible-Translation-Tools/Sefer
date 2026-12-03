import type { Book } from "@wycliffeassociates/sefer-text/book";
import { Option, Result } from "effect";

import { m } from "#app/paraglide/messages";
import {
  currentProjectSource,
  folderSource,
  savedSource,
  sharedSource,
  type CompareSource,
  type RecordedTexts,
} from "#core/compare";
import type { Project } from "#core/project/project";
import type { Baseline } from "#core/save/baseline";

import type { Services } from "../../services";

export interface SourceChoice {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly available: boolean;
  readonly immediate?: () => CompareSource | undefined;
  readonly pick?: () => Promise<CompareSource | undefined>;
}

const scratchRoot = (services: Services): string => `${services.hostInfo.paths().temp}/review`;

export interface ChoiceContext {
  readonly services: Services;
  readonly project: Project | undefined;
  readonly baselineOf: (book: Book) => Option.Option<Baseline>;
  readonly shared: RecordedTexts;
  readonly sharedLabel?: string | undefined;
  readonly writer?: { readonly texts: RecordedTexts; readonly label: string } | undefined;
}

const projectChoice = ({ services, project }: ChoiceContext): SourceChoice => ({
  id: "project",
  label: m.review_in_the_editor(),
  shortLabel: m.review_the_editor(),
  available: project !== undefined,
  immediate: () =>
    project === undefined
      ? undefined
      : currentProjectSource(project, {
          label: m.review_in_the_editor(),
          edits: (before, after) => {
            const found = services.galley.mergeSplices(before, after, new Map(), "current");
            return Result.isSuccess(found) ? found.success : undefined;
          },
        }),
});

const diskChoice = (context: ChoiceContext): SourceChoice => {
  const { project } = context;
  return {
    id: "disk",
    label: m.review_on_disk(),
    shortLabel: m.review_the_file(),
    available: project !== undefined,
    immediate: () =>
      project === undefined
        ? undefined
        : savedSource(project, context.baselineOf, m.review_on_disk()),
  };
};

const sharedChoice = (context: ChoiceContext): SourceChoice => {
  const { project } = context;
  return {
    id: "shared",
    label: context.sharedLabel ?? m.review_the_shared_project(),
    shortLabel: context.sharedLabel?.toLowerCase() ?? m.review_the_shared_project_2(),
    available: project !== undefined && context.shared.head !== undefined,
    immediate: () =>
      project === undefined
        ? undefined
        : sharedSource(context.shared, context.sharedLabel ?? m.review_the_shared_project()),
  };
};

const writerChoice = (context: ChoiceContext): SourceChoice => {
  const { project } = context;
  return {
    id: "writer",
    label: context.writer?.label ?? m.review_from_writer(),
    shortLabel: m.common_writer(),
    available: project !== undefined && context.writer !== undefined,
    immediate: () =>
      project === undefined || context.writer === undefined
        ? undefined
        : sharedSource(context.writer.texts, context.writer.label),
  };
};

const zipChoice = (services: Services, web: boolean): SourceChoice => ({
  id: "zip",
  label: m.review_a_zip(),
  shortLabel: m.review_the_zip(),
  available: web,
  pick: async () => {
    const intake = await import("#platform/web/intake");
    const taken = await services.run(
      intake.pickInto(services.fileSystem, scratchRoot(services), "zip"),
    );
    return taken === undefined
      ? undefined
      : folderSource(services.fileSystem, taken.root, taken.name);
  },
});

const folderChoice = (services: Services, nativeFolder: boolean): SourceChoice => ({
  id: "folder",
  label: m.review_a_folder(),
  shortLabel: m.review_the_folder(),
  available: true,
  pick: async () => {
    if (nativeFolder) {
      const picked = await services.run(
        services.dialogs.pickFolder(m.review_select_a_folder_to_compare()),
      );
      const root = Option.getOrUndefined(picked);
      return root === undefined ? undefined : folderSource(services.fileSystem, root);
    }
    const intake = await import("#platform/web/intake");
    const taken = await services.run(
      intake.pickInto(services.fileSystem, scratchRoot(services), "folder"),
    );
    return taken === undefined
      ? undefined
      : folderSource(services.fileSystem, taken.root, taken.name);
  },
});

export const sourceChoices = (context: ChoiceContext): readonly SourceChoice[] => {
  const { services } = context;
  const web = services.hostInfo.kind() === "web";
  const capabilities = services.hostInfo.capabilities();
  const nativeFolder = capabilities.nativeDisk && capabilities.dialogs;

  return [
    projectChoice(context),
    // "The last recorded version" was a second row for the same version: each book's
    // last recorded text is what Last version (disk) already reads.
    diskChoice(context),
    sharedChoice(context),
    writerChoice(context),
    zipChoice(services, web),
    folderChoice(services, nativeFolder),
  ];
};
