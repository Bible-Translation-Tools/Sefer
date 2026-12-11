import {
  annotateRepaint,
  DEFAULT_PREFERENCES,
  gestureTrace,
  editorFeatures,
  editorPolicy,
  mountBookEditor,
  revealEditorInBand,
  type BookEditorMount,
  type CorpusAction,
  type CorpusFinding,
  type EditorBook,
} from "@wycliffeassociates/sefer-editor";
import type { SourceStamp } from "@wycliffeassociates/sefer-text/source";
import { Effect, Fiber, Stream } from "effect";
import { Show, createEffect, createRenderEffect, createSignal, untrack } from "solid-js";

import { m } from "#app/paraglide/messages";
import { stale, type Finding } from "#core/findings/finding";

import { editorWords } from "../editorWords";
import { reportEdits } from "../editReports";
import { textDirection } from "../language";
import { useShell } from "../ProjectContext";
import { shellKeys } from "../settings";
import { fineHere } from "../suppressAnswers";
import { FindBox } from "./find/FindBox";
import { findBox } from "./find/findState";
import { heldMark } from "./heldMark";
import { LineMenu, type LineMenuAt } from "./LineMenu";
import { sousSentenceNode } from "./panels/SousSentence";
import { toasts } from "./primitives";
import { ProofreadingLayer } from "./proofreading/ProofreadingLayer";
import { takeOwnNames } from "./rules/BookNames";
import { findingMessage } from "./rules/labelMessages";
import { useAlignedGroup } from "./workspace/aligned";
import { nameBlock } from "./workspace/blockNames";
import { expectedVersesFor } from "./workspace/expectedVerses";
import { metadataOf } from "./workspace/project";

import "@wycliffeassociates/sefer-editor/editor.css";

export interface BookEditorProps {
  readonly book: EditorBook;
}

type Shell = ReturnType<typeof useShell>;

/** Once a session: someone typing USFM into Refine is told USFM mode is there. */
let suggestedUsfm = false;
const suggestUsfmMode = (shell: Shell): void => {
  if (suggestedUsfm) return;
  suggestedUsfm = true;
  toasts.info({
    title: m.typed_usfm_title(),
    message: m.typed_usfm_message(),
    action: { label: m.typed_usfm_switch(), onPress: () => shell.setMode("usfm") },
  });
};

/** A differing chapter label's answers: the dialog, or fine here, or its word fine in every book. */
function labelAnswers(shell: Shell, finding: Finding, openLabels: () => void): CorpusAction[] {
  const word = finding.values?.word ?? "";
  return [
    { name: m.chapter_labels_review(), run: openLabels },
    { name: m.common_fine_here(), run: () => fineHere(shell, finding) },
    ...(finding.suppression?.everywhere === undefined
      ? []
      : [
          {
            name: m.chapter_labels_fine_everywhere({ word }),
            run: () => {
              const id = finding.suppression?.everywhere;
              if (id === undefined) return;
              void shell.suppress(finding, "everywhere").then((saved) => {
                if (!saved) return;
                toasts.info({
                  title: m.chapter_labels_fine_everywhere({ word }),
                  message: m.chapter_labels_fine_saved(),
                  action: { label: m.common_undo(), onPress: () => void shell.unsuppress(id) },
                });
              });
            },
          },
        ]),
  ];
}

/** A book-names mark's answers: the project list takes the book's own name, the dialog, or fine here. */
function nameAnswers(shell: Shell, finding: Finding): CorpusAction[] {
  const short = finding.values?.short ?? "";
  const project = shell.project();
  return [
    ...(finding.code === "bookName.manifest" && short !== "" && project !== undefined
      ? [
          {
            name: m.book_names_use_own({ short }),
            run: () => takeOwnNames(shell, [finding.bookId]),
          },
        ]
      : []),
    { name: m.book_names_review(), run: () => shell.setBookNamesOpen(true) },
    { name: m.common_fine_here(), run: () => fineHere(shell, finding) },
  ];
}

function watchCorpus(
  shell: Shell,
  editor: BookEditorMount,
  book: EditorBook,
  openLabels: () => void,
) {
  // A Sous mark's Ignore is the proofreading popup's own (ui/proofreading/ProofPopup.tsx).
  const byId = new Map<string, Finding>();
  const corpus = (): void => {
    const list: CorpusFinding[] = [];
    byId.clear();
    for (const finding of shell.services.projectAnalysis.crossBookOf(book.id))
      if (!stale(finding, book)) {
        const described = finding.described;
        byId.set(finding.id, finding);
        list.push({
          ...finding,
          ...(described === undefined
            ? {}
            : { renderMessage: () => sousSentenceNode(described, "headline") }),
        });
      }
    for (const finding of shell.services.projectAnalysis.chapterLabelsIn(book.id))
      if (!stale(finding, book)) {
        byId.set(finding.id, finding);
        list.push({
          ...finding,
          message: findingMessage(finding),
          actions: labelAnswers(shell, finding, openLabels),
        });
      }
    // The lines a book-names mark points at are shown only in USFM mode; elsewhere
    // the mark would sit beside nothing (Will, 2026-12-02: hide it there).
    const usfm = untrack(() => shell.mode()) === "usfm";
    for (const finding of usfm ? shell.services.projectAnalysis.bookNamesIn(book.id) : [])
      if (!stale(finding, book)) {
        byId.set(finding.id, finding);
        list.push({
          ...finding,
          message: findingMessage(finding),
          actions: nameAnswers(shell, finding),
        });
      }
    editor.setHostDiagnostics(list);
    annotateRepaint({
      "findings.shown": list.length,
      "book.id": book.id,
      "book.revision": book.source().stamp.revision,
    });
  };
  corpus();
  const watching = shell.services.runtime.runFork(
    Stream.runForEach(shell.services.projectAnalysis.watch(), () => Effect.sync(corpus)),
  );
  const unsuppressing = shell.services.projectAnalysis.onSuppressions(corpus);
  return { watching, unsuppressing, refresh: corpus, findingOf: (id: string) => byId.get(id) };
}

function watchSettings(shell: Shell, editor: BookEditorMount) {
  const ghostKey = shellKeys(shell.services.settings).annotateEmptyParagraphs;
  const ghosting = shell.services.runtime.runFork(
    Stream.runForEach(shell.services.settings.changes(ghostKey), (on) =>
      Effect.sync(() => {
        editor.setEmptyBlocks(on);
      }),
    ),
  );

  const pairKey = shellKeys(shell.services.settings).pairBlocks;
  const pairing = shell.services.runtime.runFork(
    Stream.runForEach(shell.services.settings.changes(pairKey), (on) =>
      Effect.sync(() => {
        editor.setPairBlocks(on);
      }),
    ),
  );
  const shortcutsKey = shellKeys(shell.services.settings).verseShortcuts;
  const shortcuts = shell.services.runtime.runFork(
    Stream.runForEach(shell.services.settings.changes(shortcutsKey), (on) =>
      Effect.sync(() => {
        editor.setPreferences({ verseShortcuts: on });
      }),
    ),
  );
  const indentKey = shellKeys(shell.services.settings).indentSpaces;
  const indenting = shell.services.runtime.runFork(
    Stream.runForEach(shell.services.settings.changes(indentKey), (spaces) =>
      Effect.sync(() => {
        editor.setPreferences({ indentSpaces: indentSpacesOf(spaces) });
      }),
    ),
  );
  return { ghosting, pairing, shortcuts, indenting };
}

/** The setting's choice as the editor's number; anything unreadable is the default. */
const indentSpacesOf = (value: string): number => {
  const spaces = Number(value);
  return Number.isInteger(spaces) && spaces >= 0 ? spaces : DEFAULT_PREFERENCES.indentSpaces;
};

export function BookEditor(props: BookEditorProps) {
  const shell = useShell();
  const direction = (): "ltr" | "rtl" => textDirection(metadataOf(shell.project()));
  const bookId = untrack(() => props.book.id);
  const [stamp, setStamp] = createSignal<SourceStamp | undefined>(undefined, { name: "stamp" });
  const [bound, setBound] = createSignal<BookEditorMount | undefined>(undefined, {
    name: "boundView",
  });
  const aligned = useAlignedGroup();
  const [lineMenu, setLineMenu] = createSignal<LineMenuAt | undefined>(undefined, {
    name: "lineMenu",
  });
  const [host, setHost] = createSignal<HTMLDivElement | undefined>(undefined, {
    name: "editorHost",
  });
  /** Puts the corpus marks again; the mode decides whether book-names marks show. */
  let refreshCorpus: (() => void) | undefined;
  /** The host finding behind a mark, for proofreading's popup. */
  let findingOf: (id: string) => Finding | undefined = () => undefined;

  createEffect(
    () => host(),
    (parent) => {
      if (parent === undefined) return;
      const remembered = shell.resumePlace(bookId);
      // Untracked on purpose: a one-time read, not a dependency (Solid 2: STRICT_READ_UNTRACKED).
      const book = untrack(() => props.book);

      const settings = shell.services.settings;
      const keys = shellKeys(settings);
      const editor = mountBookEditor({
        parent,
        book,
        onCaret: (head) => shell.noteCaret(head),
        blockName: nameBlock,
        emptyBlocks: settings.get(keys.annotateEmptyParagraphs),
        pairBlocks: settings.get(keys.pairBlocks),
        preferences: {
          verseShortcuts: settings.get(keys.verseShortcuts),
          indentSpaces: indentSpacesOf(settings.get(keys.indentSpaces)),
        },
        features: editorFeatures(),
        words: editorWords,
      });

      const supply = (): void => {
        const analysis = book.structure().analysis;
        if (analysis !== null)
          shell.services.projectAnalysis.supply(book.id, analysis, gestureTrace());
      };
      supply();

      const releaseReports = reportEdits(book.id);
      const unsubscribe = book.changes((receipt) => {
        setStamp(receipt.after);
        supply();
        shell.changed({ kind: "book.apply", books: [book.id] });
      });

      const corpusWatch = watchCorpus(shell, editor, book, () => shell.setChapterLabelsOpen(true));
      const { watching, unsuppressing, refresh } = corpusWatch;
      refreshCorpus = refresh;
      findingOf = corpusWatch.findingOf;

      const { ghosting, pairing, shortcuts, indenting } = watchSettings(shell, editor);

      const untyped = editor.onTypedUsfm(() => suggestUsfmMode(shell));

      const unwatch = editor.onViewport((where) => {
        if (where !== null)
          shell.noteChapterAtTop(where.ordinal, {
            chapter: where.topChapter ?? where.label,
            offset: where.top,
            length: where.length,
            ...(where.hash === undefined ? {} : { hash: where.hash }),
            ...(where.verse === undefined ? {} : { verse: where.verse }),
          });
      });

      if (remembered !== undefined) editor.resume(remembered);

      // A chapter's title opens its labels, project-wide (ui/rules/ChapterLabels.tsx).
      const untitle = editor.onChapterTitle(() => shell.setChapterLabelsOpen(true));

      setBound(editor);

      const leave = aligned?.join({ editor, book: bookId });

      // Returned, not onCleanup: a Solid 2 effect's callback has no owner (NO_OWNER_CLEANUP).
      return () => {
        leave?.();
        refreshCorpus = undefined;
        untitle();
        untyped();
        unwatch();
        shell.noteCaret(undefined);
        Effect.runFork(Fiber.interrupt(ghosting));
        Effect.runFork(Fiber.interrupt(pairing));
        Effect.runFork(Fiber.interrupt(shortcuts));
        Effect.runFork(Fiber.interrupt(indenting));
        Effect.runFork(Fiber.interrupt(watching));
        unsuppressing();
        unsubscribe();
        releaseReports();
        editor.destroy();
        setBound(undefined);
      };
    },
  );

  createRenderEffect(
    () => ({
      editor: bound(),
      mode: shell.mode(),
      lines: shell.lineByLine(),
      chapter: shell.chapter(),
    }),
    ({ editor, mode, lines, chapter }) => {
      if (editor === undefined) return;
      if (mode === "usfm") editor.setPolicy(editorPolicy("usfm"));
      else if (lines) editor.setPolicy(editorPolicy("regular", "line-by-line"));
      else editor.setPolicy(editorPolicy("regular"));
      editor.setChapter(chapter);
      refreshCorpus?.();
    },
  );

  createEffect(
    () => ({ editor: bound(), expected: expectedVersesFor(bookId) }),
    ({ editor, expected }) => editor?.setExpectedVerses(expected ?? new Map()),
  );

  // A range another screen part holds lit (Findings' active card), while the
  // Find box, which draws with the same highlight, is closed.
  createEffect(
    () => ({ editor: bound(), held: heldMark(), finding: findBox.open() }),
    ({ editor, held, finding }) => {
      if (editor === undefined || finding) return;
      if (held === undefined || held.bookId !== bookId) {
        editor.setFindMarks(null);
        return;
      }
      editor.setFindMarks({ ranges: [{ from: held.from, to: held.to }], active: 0, line: true });
      return () => editor.setFindMarks(null);
    },
  );

  createEffect(
    () => ({ editor: bound(), aimed: shell.reveal() }),
    ({ editor, aimed }) => {
      if (editor === undefined || aimed === undefined || aimed.bookId !== bookId) return;
      if (aimed.caret === "keep") {
        // Only into view, and only when it is not already in the middle band:
        // the caret, and so the reference's pair, stay put.
        revealEditorInBand(editor, aimed.from);
        return;
      }
      const cancel = editor.jump(
        { from: aimed.from, ...(aimed.to === undefined ? {} : { to: aimed.to }) },
        aimed.at === "top" ? "top" : "center",
      );
      aligned?.lead(editor);
      return cancel;
    },
  );

  return (
    <div
      class="editor-host"
      data-bare=""
      data-testid="editor-card"
      data-mode={shell.mode()}
      data-revision={(stamp() ?? props.book.source().stamp).revision}
    >
      {/* Right-click on a line: its type and what it can turn into (Refine only;
          Form Mode and USFM keep the browser's own menu). */}
      <div
        class="cm-host"
        dir={direction()}
        data-testid="editor-host"
        ref={setHost}
        onContextMenu={(event) => {
          const editor = bound();
          if (editor === undefined) return;
          const offset = editor.offsetAt({ x: event.clientX, y: event.clientY });
          const line = offset === undefined ? null : editor.lineKindAt(offset);
          if (offset === undefined || line === null) return;
          event.preventDefault();
          setLineMenu({ x: event.clientX, y: event.clientY, offset, line });
        }}
      />
      <Show when={bound()}>
        {(editor) => (
          <Show when={lineMenu()} keyed>
            {(at) => <LineMenu editor={editor()} at={at} onClose={() => setLineMenu(undefined)} />}
          </Show>
        )}
      </Show>
      <Show when={bound() !== undefined && host() !== undefined}>
        <ProofreadingLayer
          bookId={bookId}
          textBetween={(from, to) => props.book.source().text.slice(from, to)}
          editor={bound()!}
          host={host()!}
          findingOf={(id) => findingOf(id)}
        />
      </Show>
      <Show when={bound() !== undefined && host() !== undefined && findBox.open()}>
        <FindBox editor={bound()!} book={props.book} host={host()!} />
      </Show>
    </div>
  );
}
