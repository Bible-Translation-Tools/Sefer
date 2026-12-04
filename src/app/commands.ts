import type { UseNavigateResult } from "@tanstack/solid-router";
import { withoutScrolling } from "@wycliffeassociates/sefer-editor";
import type { EditorAction, EditorBook, ProjectionName } from "@wycliffeassociates/sefer-editor";
import * as TextResult from "@wycliffeassociates/sefer-text/result";
import { Effect, Option, Result, type Scope } from "effect";
import { createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";
import { applyFormat, applyOverlay, formatBook, overlayBook } from "#core/fixes/fixes";
import { makeMultiBook } from "#core/multibook/multibook";
import { Observability, type ObservabilityService } from "#core/observability";
import type { Project } from "#core/project/project";
import { sourceOf } from "#core/project/shareLink";
import { headerChanges, headerOf, isHeaderEdit } from "#core/rules/bookNames";
import {
  chapterLabelsOf,
  keptAsWritten,
  removed,
  renumbered,
  standardize,
} from "#core/rules/chapterLabels";

import { personAuthor } from "./author";
import type { Message } from "./i18n";
import { textDirection } from "./language";
import { queuedBookNames, recordVersion } from "./recordVersion";
import type { Domain, Services } from "./services";
import { shellKeys } from "./settings";
import { copyPlaceLink } from "./shareLinks";
import type { ShellEvent } from "./shellEvent";
import { sendAfterSave } from "./syncActions";
import { askForSyncPopover } from "./syncPopover";
import { syncPreferences } from "./syncSettings";
import { syncWatch } from "./syncWatch";
import { openFind } from "./ui/find/findState";
import { toasts, type RowState } from "./ui/primitives";
import { bookName } from "./ui/workspace/books";
import { metadataOf } from "./ui/workspace/project";
import { exportBookToWord } from "./wordExport";

export type CommandResult =
  | Effect.Effect<unknown, unknown, Domain | Scope.Scope>
  | Promise<unknown>
  | void;

export interface CommandSpec {
  readonly id: string;
  /** A function, so the palette says it in the language of the moment. */
  readonly title: Message;
  readonly run: (argument?: unknown) => CommandResult;
  readonly when?: () => boolean;
  readonly keys?: string;
  /**
   * The palette's three levels. Listed, the default. `hiddenUntilTyped`: left
   * out of the list until the query is two letters or more and every word of
   * it begins a word of the title or `keywords`, in any order (the settings
   * commands, too many to list unasked). `palette: false`: never in the
   * palette, while its `keys` and `runCommand` work as ever, for a command a
   * button or a chord says better (Save, Next finding). Taking a command out
   * of the palette never takes its shortcut away.
   */
  readonly hiddenUntilTyped?: boolean;
  readonly palette?: false;
  /** More words such a command is found by, said in the language of the moment. */
  readonly keywords?: () => readonly string[];
  /**
   * For a command that holds a state (the settings commands): what its row
   * draws besides the title, a switch, segments or a page of options
   * (`RowState`, ui/primitives/CommandMenu.tsx). Running such a row leaves the
   * palette open. Read as the row is drawn, so a choice can move from its row
   * to a page when its labels grow in another language.
   */
  readonly state?: () => RowState;
}

export interface Command extends CommandSpec {
  readonly available: () => boolean;
}

export interface ShellBridge {
  readonly services: Services;
  readonly project: () => Project | undefined;
  readonly focused: () => EditorBook | undefined;
  readonly mode: () => ProjectionName;
  readonly setMode: (mode: ProjectionName) => void;
  readonly chapter: () => number | null;
  readonly setChapter: (ordinal: number | null) => void;
  readonly chapterCount: () => number;
  readonly historyDepth: () => { readonly undo: number; readonly redo: number };
  readonly stepFinding: (delta: 1 | -1) => void;
  readonly applyFix: () => void;
  readonly navigate: UseNavigateResult<string>;
  readonly slug: () => string;
  readonly openProject: (root: string) => Promise<void>;
  readonly setPaletteOpen: (open: boolean) => void;
  readonly setImportOpen: (open: boolean) => void;
  readonly setBookNamesOpen: (open: boolean) => void;
  readonly setChapterLabelsOpen: (open: boolean) => void;
  /** Opens the app bar's Account popover: the sign-in form, or who is signed in. */
  readonly openAccount: () => void;
  /** Whole book or one chapter, saved and applied at once (`setChapterScope`, shell/reader.ts). */
  readonly setChapterScope: (one: boolean) => void;
  readonly sidebarOpen: () => boolean;
  readonly setSidebarOpen: (open: boolean) => void;
  readonly aim: (bookId: string, from: number, to?: number) => void;
  readonly changed: (event: ShellEvent) => void;
}

// ownedWrite: commands register while the shell is built inside an owner, where Solid 2 throws on an unmarked write.
const [registry, setRegistry] = createSignal<readonly Command[]>([], {
  name: "commands",
  ownedWrite: true,
});

export const availableCommands = (): readonly Command[] =>
  registry().filter((command) => command.available());

let runner:
  | ((effect: Effect.Effect<unknown, unknown, Domain | Scope.Scope>) => Promise<void>)
  | undefined;

let narrator: ObservabilityService | undefined;

const setCommandObservability = (observability: ObservabilityService): void => {
  narrator = observability;
};

const setCommandRunner = (
  run: (effect: Effect.Effect<unknown, unknown, Domain | Scope.Scope>) => Promise<void>,
): void => {
  runner = run;
};

export const registerCommand = (spec: CommandSpec): (() => void) => {
  const command: Command = { ...spec, available: () => spec.when?.() ?? true };
  setRegistry((held) => [...held.filter((other) => other.id !== spec.id), command]);
  return () => {
    setRegistry((held) => held.filter((other) => other !== command));
  };
};

export const findCommand = (id: string): Command | undefined =>
  registry().find((command) => command.id === id);

/**
 * Runs a command and settles when it has finished, for a control that shows
 * it working (the reference panel's ¶ spinner). Failures are a toast from the
 * runner, so this never rejects.
 */
export const runCommandAndWait = (id: string, argument?: unknown): Promise<void> => {
  const command = findCommand(id);
  if (command === undefined || !command.available()) return Promise.resolve();
  const gesture = narrator?.operation(`command.${id}`);
  const outcome = command.run(argument);
  if (outcome === undefined) {
    gesture?.end("ready");
    return Promise.resolve();
  }
  if (Effect.isEffect(outcome)) {
    if (runner === undefined) {
      gesture?.end("failed");
      throw new Error(`command ${id} returned an Effect before a command runner was installed`);
    }
    return runner(
      Effect.onExit(
        gesture === undefined ? outcome : Effect.provideService(outcome, Observability, gesture),
        (exit) =>
          Effect.sync(() => {
            gesture?.end(exit._tag === "Success" ? "ready" : "failed");
          }),
      ),
    );
  }
  gesture?.end("ready");
  return Promise.resolve(outcome).then(
    () => undefined,
    () => undefined,
  );
};

export const runCommand = (id: string, argument?: unknown): void => {
  void runCommandAndWait(id, argument);
};

const MOD = (event: KeyboardEvent): boolean => (event.metaKey ? true : event.ctrlKey);

const matches = (keys: string, event: KeyboardEvent): boolean => {
  const parts = keys.split("-");
  const key = parts[parts.length - 1] ?? "";
  const wantMod = parts.includes("Mod");
  const wantShift = parts.includes("Shift");
  const wantAlt = parts.includes("Alt");
  if (MOD(event) !== wantMod || event.shiftKey !== wantShift || event.altKey !== wantAlt)
    return false;
  return event.key.toLowerCase() === key.toLowerCase();
};

const editing = (target: EventTarget | null): boolean => {
  if (target === null || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
};

export const installCommandKeys = (target: Document): (() => void) => {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) return;
    const bare = !(event.metaKey || event.ctrlKey || event.altKey);
    if (bare && editing(event.target)) return;
    for (const command of registry()) {
      if (command.keys === undefined || !matches(command.keys, event)) continue;
      if (!command.available()) continue;
      event.preventDefault();
      runCommand(command.id);
      return;
    }
  };
  target.addEventListener("keydown", onKeyDown);
  return () => {
    target.removeEventListener("keydown", onKeyDown);
  };
};

type Helpers = {
  readonly hasProject: () => boolean;
  readonly hasBook: () => boolean;
  readonly seated: () => EditorBook | undefined;
  readonly insertion: (
    id: string,
    title: Message,
    keys: string | undefined,
    action: EditorAction,
    palette?: false,
  ) => ReturnType<typeof registerCommand>;
  readonly multibook: ReturnType<typeof makeMultiBook>;
};

const seeIncoming = (bridge: ShellBridge): void => {
  if (bridge.project() === undefined) return;
  void bridge.navigate({
    to: "/project/$slug/review",
    params: { slug: bridge.slug() },
    search: { against: "shared" },
  });
};

/**
 * The menu's Review and publish never sends unseen. WACS ahead opens the popover
 * (see what came in); unsaved work opens Review, whose Save keeps a version and
 * uploads it; a project not on WACS yet with nothing to review opens the popover
 * (put it online); versions waiting open Review's list of them, with Upload.
 */
const sendMine = (bridge: ShellBridge): void => {
  const project = bridge.project();
  if (project === undefined) return;
  const reading = syncWatch.sync(project.root)?.reading;
  // WACS moved ahead: what came in is seen first, in the popover.
  if (reading !== undefined && reading.behind.length > 0) {
    askForSyncPopover();
    return;
  }
  // Work to review comes before publishing, on WACS or not: Review's Save keeps the
  // version, and its result offers the upload (or Publish to WACS, for a project not there yet).
  const unsaved = somethingToSave(bridge);
  // Not on WACS yet with nothing to review: the popover puts it there.
  if (!unsaved && (reading === undefined || reading.origin === undefined)) {
    askForSyncPopover();
    return;
  }
  // Work to decide, or versions waiting: Review says what will go, and its Save or Upload sends it.
  void bridge.navigate({
    to: "/project/$slug/review",
    params: { slug: bridge.slug() },
    search: { upload: 1 },
  });
};

const signedIn = (bridge: ShellBridge): boolean =>
  syncWatch.sync(bridge.project()?.root)?.reading.signedIn === true;

/** Save changes: Review, whose Save keeps a version; or straight to a version where the project skips that review. */
const openSaveReview = (bridge: ShellBridge): void => {
  const project = bridge.project();
  if (
    project !== undefined &&
    syncPreferences(bridge.services.settings, project.root).skipReviewMine
  ) {
    void saveWithoutReview(bridge, project);
    return;
  }
  void bridge.navigate({
    to: "/project/$slug/history",
    params: { slug: bridge.slug() },
    search: { review: true },
  });
};

/** Whether a version would hold anything new: a book differs from its last version, or names wait for one. */
const somethingToSave = (bridge: ShellBridge): boolean => {
  const project = bridge.project();
  if (project === undefined) return false;
  return (
    project.books.some((book) => bridge.services.save.dirty(book)) ||
    queuedBookNames(project.root).length > 0
  );
};

/** Whether Review and upload has anything to do: no origin yet, work, versions waiting, or WACS ahead. */
const somethingToSend = (bridge: ShellBridge): boolean => {
  const project = bridge.project();
  if (project === undefined) return false;
  const reading = syncWatch.sync(project.root)?.reading;
  if (reading === undefined || reading.origin === undefined) return true;
  return (
    reading.ahead.length > 0 ||
    reading.behind.length > 0 ||
    project.books.some((book) => bridge.services.save.dirty(book))
  );
};

const saveWithoutReview = async (bridge: ShellBridge, project: Project): Promise<void> => {
  const services = bridge.services;
  const books = project.books.filter((book) => services.save.dirty(book));
  const openReview = () =>
    void bridge.navigate({
      to: "/project/$slug/history",
      params: { slug: bridge.slug() },
      search: { review: true },
    });
  const named = queuedBookNames(project.root).length > 0;
  if (books.length === 0 && !named) {
    toasts.info({ title: m.command_nothing_to_save() });
    return;
  }
  const author = Option.getOrUndefined(await services.run(personAuthor()));
  if (author === undefined) {
    openReview();
    return;
  }
  const metadata = Option.getOrUndefined(project.metadata());
  const message =
    books.length === 0
      ? m.book_names_record_message()
      : m.command_edited_books({
          books: books.map((book) => bookName(book.id, metadata)).join(", "),
        });
  const outcome = await recordVersion(services, project, books, message, author);
  if (outcome.kind === "recorded") {
    bridge.changed({ kind: "book.write", books: outcome.books, recorded: true });
    void sendAfterSave(services, project);
    return;
  }
  if (outcome.kind === "not-recorded")
    bridge.changed({ kind: "book.write", books: outcome.books, recorded: false });
  openReview();
};

const shellHelpers = (bridge: ShellBridge): Helpers => {
  const { services } = bridge;
  const hasProject = (): boolean => bridge.project() !== undefined;
  const hasBook = (): boolean => bridge.focused() !== undefined;

  const seated = (): EditorBook | undefined => {
    const book = bridge.focused();
    return book === undefined ? undefined : services.seated(book.id);
  };

  const insertion = (
    id: string,
    title: Message,
    keys: string | undefined,
    action: EditorAction,
    palette: false | "typed" = "typed",
  ) =>
    registerCommand({
      id,
      title,
      ...(keys === undefined ? {} : { keys }),
      // Listed under Insert (`actionPages`); typing its name still finds it.
      ...(palette === false ? { palette } : { hiddenUntilTyped: true }),
      when: () => seated() !== undefined,
      run: () => {
        seated()?.perform(action);
      },
    });

  const multibook = makeMultiBook(() => bridge.project()?.books ?? []);
  return { hasProject, hasBook, seated, insertion, multibook };
};

const paletteCommands = (bridge: ShellBridge) => {
  return [
    registerCommand({
      id: "palette.open",
      title: m.command_command_palette,
      keys: "Mod-k",
      // Inside the palette it says nothing the palette is not already doing.
      palette: false,
      run: () => {
        bridge.setPaletteOpen(true);
      },
    }),

    registerCommand({
      id: "workspace.togglePanel",
      title: m.command_show_or_hide_the_project,
      keys: "Mod-b",
      run: () => bridge.setSidebarOpen(!bridge.sidebarOpen()),
    }),

    registerCommand({
      id: "project.settings",
      title: m.common_settings,
      keys: "Mod-,",
      run: () => {
        openSettings(bridge);
      },
    }),

    registerCommand({
      id: "project.copyLink",
      title: m.command_copy_a_link_to_this,
      // Offered only when there is a link to copy: a share link names the
      // project's shared copy (its `origin`, read by the sync survey) and
      // `sourceOf` must make an owner and a repository of it, as the link
      // builder does (`shareLinks.ts`).
      when: () => {
        const origin = syncWatch.facts(bridge.project()?.root)?.reading.origin;
        return origin !== undefined && sourceOf(origin) !== undefined;
      },
      run: () => {
        const root = bridge.project()?.root;
        return root === undefined ? undefined : copyPlaceLink(bridge.services, root);
      },
    }),
  ];
};

/** Settings under the open project, or `/settings` when none is open. */
export const openSettings = (bridge: ShellBridge): void => {
  if (bridge.slug() === "") void bridge.navigate({ to: "/settings" });
  else void bridge.navigate({ to: "/project/$slug/settings", params: { slug: bridge.slug() } });
};

const advancedCommands = (bridge: ShellBridge) => {
  return [
    registerCommand({
      id: "settings.showAdvanced",
      title: m.command_show_advanced_settings,
      when: () =>
        !bridge.services.settings.get(shellKeys(bridge.services.settings).showAdvancedSettings),
      run: () => {
        const key = shellKeys(bridge.services.settings).showAdvancedSettings;
        return Effect.gen(function* () {
          yield* bridge.services.settings.set(key, true);
          yield* Effect.sync(() => openSettings(bridge));
        });
      },
    }),

    registerCommand({
      id: "settings.hideAdvanced",
      title: m.command_hide_advanced_settings,
      when: () =>
        bridge.services.settings.get(shellKeys(bridge.services.settings).showAdvancedSettings),
      run: () => {
        const key = shellKeys(bridge.services.settings).showAdvancedSettings;
        return bridge.services.settings.set(key, false);
      },
    }),
  ];
};

const saveCommands = (bridge: ShellBridge, h: Helpers) => {
  const { hasProject } = h;
  return [
    // ⌘S writes whatever autosave is still holding, at once, and nothing else: the habit
    // key must not open a screen. Review is the Save button and ⌘⇧S.
    registerCommand({
      id: "book.save",
      title: m.status_save,
      keys: "Mod-s",
      // Saving is automatic; the chord stays for the habit, the palette need not offer it.
      palette: false,
      when: hasProject,
      run: () => {
        void bridge.services.run(bridge.services.autosave.flush);
      },
    }),

    registerCommand({
      id: "book.review",
      title: m.command_save_review,
      // Nothing differs from the last version: Review would only say "No differences".
      when: () => hasProject() && somethingToSave(bridge),
      run: () => {
        openSaveReview(bridge);
      },
    }),

    registerCommand({
      id: "project.saveAll",
      title: m.command_record_a_version,
      keys: "Mod-Shift-s",
      when: hasProject,
      run: () => {
        void bridge.navigate({
          to: "/project/$slug/history",
          params: { slug: bridge.slug() },
          search: { review: true },
        });
      },
    }),

    // The app bar's button and ⌘Z say it better; found when typed.
    registerCommand({
      id: "book.undo",
      title: m.common_undo,
      hiddenUntilTyped: true,
      when: () => bridge.historyDepth().undo > 0,
      run: () => {
        bridge.focused()?.history()?.undo();
      },
    }),

    registerCommand({
      id: "book.redo",
      title: m.common_redo,
      hiddenUntilTyped: true,
      when: () => bridge.historyDepth().redo > 0,
      run: () => {
        bridge.focused()?.history()?.redo();
      },
    }),
  ];
};

// The palette only, until the designer places it (2026-10-29).
const importCommands = (bridge: ShellBridge, h: Helpers) => {
  const { hasProject, hasBook } = h;
  return [
    registerCommand({
      id: "import.document",
      title: m.import_document_command,
      // Any book in the project takes it; none need be open.
      when: hasProject,
      run: () => bridge.setImportOpen(true),
    }),
    // The way there for the round trip the import brings back.
    registerCommand({
      id: "export.word",
      title: m.word_export_command,
      hiddenUntilTyped: true,
      when: hasBook,
      run: () => {
        const book = bridge.focused();
        if (book === undefined) return;
        return exportBookToWord(
          bridge.services,
          book.id,
          book.source().text,
          textDirection(metadataOf(bridge.project())),
        );
      },
    }),
  ];
};

const searchCommands = (bridge: ShellBridge, h: Helpers) => {
  const { hasProject, hasBook } = h;
  return [
    registerCommand({
      id: "find.box",
      hiddenUntilTyped: true,
      title: m.find_box_title,
      keys: "Mod-f",
      when: hasBook,
      run: () => {
        const book = bridge.focused();
        if (book === undefined) return;
        const range = book.selection() ?? { from: 0, to: 0 };
        const picked = book.source().text.slice(range.from, range.to);
        openFind(/\\|\n/.test(picked) ? "" : picked, { bookId: book.id, offset: range.from });
      },
    }),
    registerCommand({
      id: "search.open",
      hiddenUntilTyped: true,
      title: m.common_find_in_project,
      keys: "Mod-Shift-f",
      when: hasProject,
      run: () => {
        const book = bridge.focused();
        const range = book?.selection();
        const picked =
          book === undefined || range === undefined || range.from === range.to
            ? ""
            : book.source().text.slice(range.from, range.to).trim();
        const usable = picked !== "" && picked.length <= 200 && !/[\n\\]/.test(picked);
        void bridge.navigate({
          to: "/project/$slug/find",
          params: { slug: bridge.slug() },
          search: usable ? { q: picked } : {},
        });
      },
    }),

    registerCommand({
      id: "editor.toggleMode",
      title: m.command_toggle_usfm,
      keys: "Mod-Shift-m",
      when: hasProject,
      run: () => {
        bridge.setMode(bridge.mode() === "usfm" ? "default" : "usfm");
      },
    }),
  ];
};

const chapterCommands = (bridge: ShellBridge, h: Helpers) => {
  const { hasBook } = h;
  return [
    registerCommand({
      id: "editor.chapter.next",
      title: m.command_clip_to_next_chapter,
      palette: false,
      when: () => hasBook() && bridge.chapterCount() > 0,
      run: () => {
        const count = bridge.chapterCount();
        if (count === 0) return;
        const held = bridge.chapter();
        bridge.setChapter(held === null ? 0 : (held + 1) % count);
      },
    }),

    registerCommand({
      id: "editor.chapter.previous",
      title: m.command_clip_to_previous_chapter,
      palette: false,
      when: () => hasBook() && bridge.chapterCount() > 0,
      run: () => {
        const count = bridge.chapterCount();
        if (count === 0) return;
        const held = bridge.chapter();
        bridge.setChapter(held === null ? count - 1 : (held + count - 1) % count);
      },
    }),

    registerCommand({
      id: "editor.chapter.whole",
      title: m.command_show_the_whole_book,
      palette: false,
      when: () => hasBook() && bridge.chapter() !== null,
      run: () => {
        bridge.setChapter(null);
      },
    }),
  ];
};

const findingCommands = (bridge: ShellBridge, h: Helpers) => {
  const { hasProject } = h;
  return [
    registerCommand({
      id: "findings.next",
      title: m.command_next_finding,
      palette: false,
      keys: "Alt-F8",
      when: hasProject,
      run: () => {
        bridge.stepFinding(1);
      },
    }),

    registerCommand({
      id: "findings.previous",
      title: m.command_previous_finding,
      palette: false,
      keys: "Alt-Shift-F8",
      when: hasProject,
      run: () => {
        bridge.stepFinding(-1);
      },
    }),

    registerCommand({
      id: "findings.applyFix",
      title: m.command_apply_the_offered_fix,
      palette: false,
      when: hasProject,
      run: () => {
        bridge.applyFix();
      },
    }),
  ];
};

// The Account popover is the one sign-in; it says so itself when this build has no server.
const remoteCommands = (bridge: ShellBridge) => [
  registerCommand({
    id: "remote.login",
    title: m.command_sign_in_to_the_cloud,
    run: () => {
      bridge.openAccount();
    },
  }),
];

const syncCommands = (bridge: ShellBridge, h: Helpers) => {
  const { hasProject } = h;
  return [
    registerCommand({
      id: "remote.pull",
      title: m.command_receive_updates,
      when: hasProject,
      run: () => {
        seeIncoming(bridge);
      },
    }),

    registerCommand({
      id: "remote.push",
      title: m.common_send_my_changes,
      // Sending goes through the full screen (the sync popover's Send); not in the palette.
      palette: false,
      // The menu's one Review and publish. Signed out there is nowhere to publish
      // to, so it is Save changes: Review, and a version kept on this device.
      when: () =>
        hasProject() && (signedIn(bridge) ? somethingToSend(bridge) : somethingToSave(bridge)),
      run: () => {
        if (signedIn(bridge)) sendMine(bridge);
        else openSaveReview(bridge);
      },
    }),

    registerCommand({
      id: "findings.open",
      title: m.common_findings,
      when: hasProject,
      run: () => {
        void bridge.navigate({
          to: "/project/$slug/findings",
          params: { slug: bridge.slug() },
          search: {},
        });
      },
    }),

    registerCommand({
      id: "git.history",
      title: m.common_history,
      when: hasProject,
      run: () => {
        void bridge.navigate({
          to: "/project/$slug/history",
          params: { slug: bridge.slug() },
          search: {},
        });
      },
    }),
  ];
};

const insertCommands = (h: Helpers) => {
  const { insertion } = h;
  return [
    insertion("editor.insert.verse", m.command_insert_verse, "Mod-Shift-v", "insert.verse"),
    insertion(
      "editor.insert.paragraph",
      m.command_insert_paragraph,
      "Mod-Shift-p",
      "insert.paragraph",
    ),
    insertion("editor.insert.poetry", m.command_insert_poetry_line, "Mod-Shift-l", "insert.poetry"),
    insertion(
      "editor.insert.footnote",
      m.command_insert_footnote,
      "Mod-Shift-n",
      "insert.footnote",
    ),
    // Tables are not used in the projects Sefer serves; the editor still binds them.
    insertion(
      "editor.table.rowAbove",
      m.command_table_insert_row_above,
      undefined,
      "table.rowAbove",
      false,
    ),
    insertion(
      "editor.table.rowBelow",
      m.command_table_insert_row_below,
      undefined,
      "table.rowBelow",
      false,
    ),
    insertion(
      "editor.table.deleteRow",
      m.command_table_delete_row,
      undefined,
      "table.deleteRow",
      false,
    ),
    insertion(
      "editor.table.columnBefore",
      m.command_table_insert_column_before,
      undefined,
      "table.columnBefore",
      false,
    ),
    insertion(
      "editor.table.columnAfter",
      m.command_table_insert_column_after,
      undefined,
      "table.columnAfter",
      false,
    ),
    insertion(
      "editor.table.deleteColumn",
      m.command_table_delete_column,
      undefined,
      "table.deleteColumn",
      false,
    ),
  ];
};

const formatCommands = (bridge: ShellBridge, h: Helpers) => {
  const { hasBook, hasProject, multibook } = h;
  return [
    registerCommand({
      id: "format.book",
      hiddenUntilTyped: true,
      title: m.common_format_book,
      when: hasBook,
      run: () => {
        const book = bridge.focused();
        if (book === undefined) return;
        const previewed = formatBook(bridge.services.galley, book);
        if (Result.isFailure(previewed)) {
          toasts.error({ title: previewed.failure.description });
          return;
        }
        if (previewed.success.empty) {
          toasts.info({ title: m.command_book_is_already_formatted({ book: book.id }) });
          return;
        }
        const applied = applyFormat(previewed.success, book);
        if (TextResult.isFailure(applied))
          toasts.error({
            title: m.command_format_refused_reason({ reason: applied.failure.description }),
          });
        bridge.changed({ kind: "book.apply", books: [book.id] });
      },
    }),

    registerCommand({
      id: "format.project",
      hiddenUntilTyped: true,
      title: m.command_format_every_book,
      when: hasProject,
      run: () => {
        let refusal = "";
        const operation = multibook.runAcrossBooks("format", (book) => {
          const previewed = formatBook(bridge.services.galley, book);
          if (Result.isFailure(previewed)) {
            refusal = previewed.failure.description;
            return null;
          }
          return previewed.success.changes;
        });
        if (operation === null) {
          if (refusal === "") toasts.info({ title: m.command_nothing_to_format() });
          else toasts.error({ title: refusal });
          return;
        }
        bridge.changed({ kind: "book.apply", books: operation.books });
      },
    }),
  ];
};

const chapterExtent = (book: EditorBook, chapter: number | undefined) =>
  chapter === undefined
    ? undefined
    : book
        .structure()
        .chapters.find(
          (row: { readonly label: string }) => Number.parseInt(row.label, 10) === chapter,
        );

const chapterAtCaret = (book: EditorBook): number | undefined => {
  const at = book.selection().head;
  const row = book
    .structure()
    .chapters.find(
      (chapter: { readonly from: number; readonly to: number }) =>
        at >= chapter.from && at < chapter.to,
    );
  const number = row === undefined ? Number.NaN : Number.parseInt(row.label, 10);
  return Number.isFinite(number) ? number : undefined;
};

const boundSource = (bridge: ShellBridge, projectRoot: string) =>
  Effect.map(bridge.services.library.resolve(projectRoot, "source"), (bound) => bound[0]);

const showWhatNeedsText = (
  bridge: ShellBridge,
  book: EditorBook,
  done: string,
  within?: { readonly from: number; readonly to: number },
) =>
  Effect.gen(function* () {
    const holes = book
      .emptyBlocks()
      .filter(
        (hole) => within === undefined || (hole.from >= within.from && hole.from < within.to),
      );
    if (holes.length === 0) return;
    const caret = book.selection().head;
    const next = holes.find((hole) => hole.from >= caret) ?? holes[0];
    bridge.aim(book.id, next.from);
    const ghostKey = shellKeys(bridge.services.settings).annotateEmptyParagraphs;
    const wasOff = !bridge.services.settings.get(ghostKey);
    if (wasOff) yield* bridge.services.settings.set(ghostKey, true);
    toasts.info({
      title: wasOff
        ? m.command_blocks_need_text_showing_empty({
            done,
            count: holes.length,
          })
        : m.command_blocks_need_text({ done, count: holes.length }),
    });
  });

const overlayFocused = (bridge: ShellBridge, scope: "chapter" | "book") =>
  Effect.gen(function* () {
    const book = bridge.focused();
    const project = bridge.project();
    if (book === undefined || project === undefined) return;
    const chapter = scope === "chapter" ? chapterAtCaret(book) : undefined;
    if (scope === "chapter" && chapter === undefined) {
      toasts.info({ title: m.command_put_the_cursor_in_a() });
      return;
    }
    const source = yield* boundSource(bridge, project.root);
    if (source === undefined) {
      toasts.info({ title: m.command_no_source_text_is_bound() });
      return;
    }
    const text = yield* bridge.services.library.readBook(source.id, book.id);
    if (Option.isNone(text)) {
      toasts.info({ title: m.command_the_source_has_no_book({ book: book.id }) });
      return;
    }
    const previewed = overlayBook(
      bridge.services.galley,
      book,
      text.value,
      chapter === undefined ? undefined : { scope: { chapter } },
    );
    if (Result.isFailure(previewed)) {
      toasts.error({ title: previewed.failure.description });
      return;
    }
    if (previewed.success.empty) {
      toasts.info({
        title:
          chapter === undefined
            ? m.command_book_already_matches_the_sources({ book: book.id })
            : m.command_chapter_chapter_already_matches_the({ chapter }),
      });
      return;
    }
    const applied = withoutScrolling(() => applyOverlay(previewed.success, book));
    if (TextResult.isFailure(applied)) {
      toasts.error({
        title: m.command_match_formatting_refused_reason({ reason: applied.failure.description }),
      });
      return;
    }
    bridge.changed({ kind: "book.apply", books: [book.id] });
    const extent = chapterExtent(book, chapter);
    yield* showWhatNeedsText(
      bridge,
      book,
      chapter === undefined
        ? m.command_matched_book_to_source({ book: book.id, source: source.title })
        : m.command_matched_chapter_chapter_to_source({ chapter, source: source.title }),
      extent,
    );
  });

/**
 * The text to match formatting to: the one the reference pane shows when it
 * names one (Will, 2026-11-17: any two texts, not only the manifest's
 * source), else the project's bound source (the command palette).
 */
const overlaySource = (bridge: ShellBridge, projectRoot: string, resourceId: string | undefined) =>
  resourceId === undefined
    ? boundSource(bridge, projectRoot)
    : Effect.map(bridge.services.library.resources(), (held) =>
        held.find((resource) => resource.id === resourceId),
      );

const overlayProject = (
  bridge: ShellBridge,
  multibook: Helpers["multibook"],
  resourceId?: string,
) =>
  Effect.gen(function* () {
    const project = bridge.project();
    if (project === undefined) return;
    const source = yield* overlaySource(bridge, project.root, resourceId);
    if (source === undefined) {
      toasts.info({ title: m.command_no_source_text_is_bound() });
      return;
    }
    const texts = new Map<string, string>();
    for (const book of project.books) {
      const text = yield* bridge.services.library.readBook(source.id, book.id);
      if (Option.isSome(text)) texts.set(book.id, text.value);
    }
    if (texts.size === 0) {
      toasts.info({ title: m.command_source_has_none_of_this({ source: source.title }) });
      return;
    }
    let refusal = "";
    const operation = withoutScrolling(() =>
      multibook.runAcrossBooks("overlay", (book) => {
        const text = texts.get(book.id);
        if (text === undefined) return null;
        const previewed = overlayBook(bridge.services.galley, book, text);
        if (Result.isFailure(previewed)) {
          refusal = previewed.failure.description;
          return null;
        }
        return previewed.success.empty ? null : previewed.success.changes;
      }),
    );
    if (operation === null) {
      if (refusal === "")
        toasts.info({
          title: m.command_every_book_already_matches_source({ source: source.title }),
        });
      else toasts.error({ title: refusal });
      return;
    }
    bridge.changed({ kind: "book.apply", books: operation.books });
    const done = m.command_matched_count_books_to({
      count: operation.books.length,
      source: source.title,
    });
    const focused = bridge.focused();
    if (focused !== undefined && operation.books.includes(focused.id))
      yield* showWhatNeedsText(bridge, focused, done);
  });
/**
 * The chapter labels dialog's one action: each chosen book's labels made one
 * word (`standardize`, core/rules/chapterLabels.ts), computed from the book's
 * held parse at the moment of the press and refused for a book whose parse is
 * older than its text. One cross-book edit, so one Undo.
 */
const chapterLabelCommands = (bridge: ShellBridge, h: Helpers) => [
  // The palette's one way in; the three below are the dialog's own actions.
  registerCommand({
    id: "chapterLabels.open",
    title: m.command_chapter_labels,
    when: h.hasProject,
    run: () => bridge.setChapterLabelsOpen(true),
  }),
  registerCommand({
    id: "chapterLabels.standardize",
    title: m.command_standardize_chapter_labels,
    palette: false,
    when: h.hasProject,
    run: (argument) => {
      if (!(argument instanceof Map)) return;
      const analyses = bridge.services.projectAnalysis;
      let stale = false;
      const operation = h.multibook.runAcrossBooks("chapterLabels", (book) => {
        const word: unknown = argument.get(book.id);
        if (typeof word !== "string" || word.trim() === "") return null;
        const held = analyses.analysis(book.id);
        if (Option.isNone(held) || !analyses.fresh(book.id, book.source().stamp)) {
          stale = true;
          return null;
        }
        return standardize(chapterLabelsOf(held.value.analysis), word.trim());
      });
      if (operation === null) {
        toasts.info({ title: stale ? m.chapter_labels_stale() : m.chapter_labels_nothing() });
        return;
      }
      bridge.changed({ kind: "book.apply", books: operation.books });
    },
  }),
  /**
   * One label whose number is not its chapter's, repaired from the dialog:
   * `{ book, from, action }`, `action` "renumber" (its chapter's number, in
   * its own digits) or "remove"; a label written its own way ("Icipande34")
   * can be removed too, and the book's label then names the chapter. Found again in the held parse by where it
   * starts, and refused when the book changed or that label is no longer one.
   */
  registerCommand({
    id: "chapterLabels.fix",
    title: m.command_fix_chapter_label,
    palette: false,
    when: h.hasProject,
    run: (argument) => {
      if (typeof argument !== "object" || argument === null) return;
      const id: unknown = Reflect.get(argument, "book");
      const from: unknown = Reflect.get(argument, "from");
      const action: unknown = Reflect.get(argument, "action");
      if (typeof id !== "string" || typeof from !== "number") return;
      if (action !== "renumber" && action !== "remove") return;
      const analyses = bridge.services.projectAnalysis;
      let stale = false;
      const operation = h.multibook.runAcrossBooks("chapterLabels", (book) => {
        if (book.id !== id) return null;
        const held = analyses.analysis(book.id);
        if (Option.isNone(held) || !analyses.fresh(book.id, book.source().stamp)) {
          stale = true;
          return null;
        }
        const label = chapterLabelsOf(held.value.analysis).labels.find(
          (each) =>
            each.from === from &&
            (each.mismatched ||
              (action === "remove" && each.scope === "chapter" && each.shape === "other")),
        );
        if (label === undefined) {
          stale = true;
          return null;
        }
        const change = action === "remove" ? removed(label) : renumbered(label);
        return change === undefined ? null : [change];
      });
      if (operation === null) {
        toasts.info({ title: stale ? m.chapter_labels_stale() : m.chapter_labels_nothing() });
        return;
      }
      bridge.changed({ kind: "book.apply", books: operation.books });
    },
  }),
  /**
   * Every chapter label written its own way taken out, in the books given
   * (`{ books }`) or in every book: most translations name every chapter the
   * same way, so a `\cl` after `\c` that is not the book's word is noise.
   * The book's label, or the bare number, then names each chapter. One Undo.
   */
  registerCommand({
    id: "chapterLabels.removeKept",
    title: m.command_remove_kept_chapter_labels,
    palette: false,
    when: h.hasProject,
    run: (argument) => {
      const given: unknown =
        typeof argument === "object" && argument !== null
          ? Reflect.get(argument, "books")
          : undefined;
      const only = Array.isArray(given)
        ? new Set(given.filter((id): id is string => typeof id === "string"))
        : undefined;
      const analyses = bridge.services.projectAnalysis;
      let stale = false;
      let count = 0;
      const operation = h.multibook.runAcrossBooks("chapterLabels", (book) => {
        if (only !== undefined && !only.has(book.id)) return null;
        const held = analyses.analysis(book.id);
        if (Option.isNone(held)) return null;
        const kept = keptAsWritten(chapterLabelsOf(held.value.analysis));
        if (kept.length === 0) return null;
        if (!analyses.fresh(book.id, book.source().stamp)) {
          stale = true;
          return null;
        }
        count += kept.length;
        return kept.map(removed);
      });
      if (operation === null) {
        toasts.info({ title: stale ? m.chapter_labels_stale() : m.chapter_labels_nothing() });
        return;
      }
      bridge.changed({ kind: "book.apply", books: operation.books });
    },
  }),
];

/**
 * Book names (ui/rules/BookNames.tsx): open the dialog, and its one action,
 * each chosen book's header lines changed as asked (`headerChanges`,
 * core/rules/bookNames.ts), computed from the book's held parse at the press
 * and refused for a book whose parse is older than its text. One cross-book
 * edit; each changed book's own Undo takes its part back. The project list
 * will follow on Record a version (needs bento's manifest handle).
 */
const bookNameCommands = (bridge: ShellBridge, h: Helpers) => [
  registerCommand({
    id: "bookNames.open",
    title: m.command_book_names,
    when: h.hasProject,
    run: () => bridge.setBookNamesOpen(true),
  }),
  registerCommand({
    id: "bookNames.save",
    title: m.command_save_book_names,
    palette: false,
    when: h.hasProject,
    run: (argument) => {
      if (!(argument instanceof Map)) return;
      const analyses = bridge.services.projectAnalysis;
      let stale = false;
      const operation = h.multibook.runAcrossBooks("bookNames", (book) => {
        const edit: unknown = argument.get(book.id);
        if (!isHeaderEdit(edit)) return null;
        const held = analyses.analysis(book.id);
        if (Option.isNone(held) || !analyses.fresh(book.id, book.source().stamp)) {
          stale = true;
          return null;
        }
        const analysis = held.value.analysis;
        const changes = headerChanges(headerOf(analysis), analysis.text, edit);
        return changes.length === 0 ? null : changes;
      });
      if (operation === null) {
        toasts.info({ title: stale ? m.book_names_stale() : m.book_names_nothing() });
        return;
      }
      bridge.changed({ kind: "book.apply", books: operation.books });
    },
  }),
];

const overlayCommands = (bridge: ShellBridge, h: Helpers) => {
  const { hasBook, hasProject } = h;
  return [
    registerCommand({
      id: "overlay.chapter",
      hiddenUntilTyped: true,
      title: m.command_match_formatting_from_source_this,
      when: hasBook,
      run: () => overlayFocused(bridge, "chapter"),
    }),
    registerCommand({
      id: "overlay.book",
      hiddenUntilTyped: true,
      title: m.command_match_formatting_from_source_this_book,
      when: hasBook,
      run: () => overlayFocused(bridge, "book"),
    }),
    registerCommand({
      id: "overlay.project",
      hiddenUntilTyped: true,
      title: m.command_match_formatting_from_source_every,
      when: hasProject,
      run: (argument) =>
        overlayProject(bridge, h.multibook, typeof argument === "string" ? argument : undefined),
    }),
  ];
};

/**
 * A palette row that opens a page of actions: an action first, then what it reaches (Format,
 * then this book or every book; Insert, then a verse or a footnote). The options are commands
 * of their own, kept off the list until typed, so their shortcuts and `runCommand` work as
 * ever; a page lists only the ones available now.
 */
const actionPage = (
  id: string,
  title: Message,
  options: readonly { readonly command: string; readonly label: Message }[],
) => {
  const available = () =>
    options.filter((option) => findCommand(option.command)?.available() === true);
  return registerCommand({
    id,
    title,
    when: () => available().length > 0,
    run: () => undefined,
    state: () => ({
      kind: "page",
      options: () =>
        available().map((option) => {
          const keys = findCommand(option.command)?.keys;
          return {
            value: option.command,
            label: option.label(),
            ...(keys === undefined ? {} : { keys }),
          };
        }),
      choose: (command) => runCommand(command),
    }),
  });
};

const actionPages = () => [
  actionPage("palette.find", m.palette_find, [
    { command: "find.box", label: m.palette_find_in_this_book },
    { command: "search.open", label: m.palette_find_in_the_project },
  ]),
  actionPage("palette.format", m.palette_format, [
    { command: "format.book", label: m.palette_this_book },
    { command: "format.project", label: m.palette_every_book },
  ]),
  actionPage("palette.overlay", m.palette_match_formatting, [
    { command: "overlay.chapter", label: m.palette_this_chapter },
    { command: "overlay.book", label: m.palette_this_book },
    { command: "overlay.project", label: m.palette_every_book },
  ]),
  actionPage("palette.insert", m.palette_insert, [
    { command: "editor.insert.verse", label: m.palette_insert_verse },
    { command: "editor.insert.paragraph", label: m.palette_insert_paragraph },
    { command: "editor.insert.poetry", label: m.palette_insert_poetry_line },
    { command: "editor.insert.footnote", label: m.palette_insert_footnote },
  ]),
];

export const registerShellCommands = (bridge: ShellBridge): (() => void) => {
  const { services } = bridge;
  setCommandObservability(services.composition.observability);
  setCommandRunner((effect) =>
    services.run(effect).then(
      () => undefined,
      (cause: unknown) => {
        toasts.error({ title: m.command_failed_cause({ cause: String(cause) }) });
      },
    ),
  );
  const h = shellHelpers(bridge);
  const registrations = [
    ...paletteCommands(bridge),
    ...advancedCommands(bridge),
    ...saveCommands(bridge, h),
    ...searchCommands(bridge, h),
    ...importCommands(bridge, h),
    ...chapterCommands(bridge, h),
    ...findingCommands(bridge, h),
    ...remoteCommands(bridge),
    ...syncCommands(bridge, h),
    ...insertCommands(h),
    ...formatCommands(bridge, h),
    ...overlayCommands(bridge, h),
    ...chapterLabelCommands(bridge, h),
    ...bookNameCommands(bridge, h),
    ...actionPages(),
  ];

  return () => {
    for (const unregister of registrations) unregister();
  };
};
