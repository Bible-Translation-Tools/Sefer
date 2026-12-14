import type { BookEditorMount, EditorBook } from "@wycliffeassociates/sefer-editor";
import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { Option } from "effect";
import { Show, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";

import { m } from "#app/paraglide/messages";
import { useShell } from "#app/ProjectContext";
import { shellKeys } from "#app/settings";
import { settingSignal } from "#app/settingSignal";
import type { Finding } from "#core/findings/finding";
import type { ProofCheck } from "#core/findings/proofreading";

import { registerCommand } from "../../commands";
import { allow, fineHere, flaggedText } from "../../suppressAnswers";
import { type PopoverAnchor } from "../primitives";
import { ProofPopup } from "./ProofPopup";
import { checkOfMark, proofreadingFor, type IgnoredMark, type ProofMark } from "./proofreading";

/** A screen box, as the editor reports one for a document position. */
interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * The squiggle's part on the line at `offset`: the card is placed against it,
 * below when it fits and above when not (the popover flips and shifts it into
 * view). The line, not the whole squiggle: a verse-wide mark wraps over several
 * lines, and its box would put the card far from the line that was clicked.
 */
const lineBox = (
  editor: BookEditorMount,
  mark: { readonly from: number; readonly to: number },
  offset: number,
  content: DOMRect,
): DOMRect | undefined => {
  const at = Math.min(Math.max(offset, mark.from), mark.to);
  const here = editor.coordsAt(at) ?? editor.coordsAt(at, -1);
  if (here === null) return undefined;
  const sameLine = (box: Box | null): box is Box =>
    box !== null && Math.abs(box.top - here.top) < (here.bottom - here.top) / 2;
  const start = editor.coordsAt(mark.from, 1);
  const end = editor.coordsAt(mark.to, -1);
  const left = sameLine(start) ? start.left : content.left;
  const right = sameLine(end) ? end.right : content.right;
  return new DOMRect(left, here.top, Math.max(0, right - left), here.bottom - here.top);
};

/** Each open book's way to open its card from the keyboard, by book. */
const openers = new Map<BookId, (offset: number) => boolean>();
let unregisterShowHere: (() => void) | undefined;

/** One command for every open book: the card for the mark at the focused book's caret. */
const registerShowHere = (focused: () => EditorBook | undefined, on: () => boolean): (() => void) =>
  registerCommand({
    id: "proofreading.showHere",
    title: m.proof_show_here,
    keys: "Mod-.",
    when: () => on() && focused() !== undefined,
    run: () => {
      const book = focused();
      const at = book?.selection();
      if (book === undefined || at === undefined) return;
      openers.get(book.id)?.(at.from);
    },
  });

interface Opened {
  readonly mark: ProofMark;
  readonly check: ProofCheck;
  readonly finding: Finding | undefined;
  readonly anchor: PopoverAnchor;
  readonly fromKeyboard: boolean;
}

/**
 * Proofreading over one book's editor: tells it which marks to show and in
 * which colour (the menu's switch, the mode, the groups hidden in this
 * project), and opens a mark's popup when it is clicked.
 */
export function ProofreadingLayer(props: {
  readonly bookId: BookId;
  readonly textBetween: (from: number, to: number) => string;
  readonly editor: BookEditorMount;
  readonly host: HTMLElement;
  readonly findingOf: (id: string) => Finding | undefined;
}) {
  const shell = useShell();
  const services = shell.services;
  const keys = shellKeys(services.settings);
  const on = settingSignal(services, keys.proofreading);
  const hiddenAll = settingSignal(services, keys.hiddenProofGroups);
  const [ignored, setIgnored] = createSignal<readonly IgnoredMark[]>([], {
    name: "proofreadingIgnored",
  });
  // Stand-ins for the engine's own marks (verse numbers, markup), which carry no
  // stored answers: every card offers Always allow (Thomas, 2026-12-10). Turning a check
  // off is in Settings only (Thomas, 2026-12-11), so nothing is switched off here.
  const [opened, setOpened] = createSignal<Opened | undefined>(undefined, {
    name: "proofreadingOpened",
  });

  const root = (): string => shell.project()?.root ?? "";
  const hidden = createMemo(() => new Set(hiddenAll()[root()] ?? []), { name: "proofHidden" });

  createEffect(
    () => ({
      on: on(),
      usfm: shell.mode() === "usfm",
      hidden: hidden(),
      ignored: ignored(),
      off: new Set<string>(),
      active: opened()?.mark,
    }),
    (view) => {
      props.editor.setProofreading(proofreadingFor(view, props.findingOf));
    },
  );
  onCleanup(() => props.editor.setProofreading(null));

  /** Opens the card for the mark at a document position; false when there is none. */
  const openAt = (offset: number, fromKeyboard: boolean): boolean => {
    const mark = props.editor.proofAt(offset);
    if (mark === undefined) return false;
    const check = checkOfMark(mark, props.findingOf);
    if (check === undefined) return false;
    const content = (): DOMRect =>
      (props.host.querySelector(".cm-content") ?? props.host).getBoundingClientRect();
    let last = lineBox(props.editor, mark, offset, content()) ?? new DOMRect();
    setOpened({
      mark,
      check,
      finding: mark.id === undefined ? undefined : props.findingOf(mark.id),
      fromKeyboard,
      // Read again as the editor scrolls; kept where it was while the line is not drawn.
      anchor: {
        getBoundingClientRect: () => {
          last = lineBox(props.editor, mark, offset, content()) ?? last;
          return last;
        },
      },
    });
    return true;
  };
  // A click on a mark opens its popup; a click anywhere else lets the editor have it.
  const onClick = (event: MouseEvent): void => {
    const at = props.editor.offsetAt({ x: event.clientX, y: event.clientY });
    if (at !== undefined) openAt(at, false);
  };
  // From the keyboard: the mark at the caret (Mod-.), in whichever book has focus.
  createEffect(
    () => props.bookId,
    (bookId) => {
      const openFromKeys = (offset: number): boolean => openAt(offset, true);
      openers.set(bookId, openFromKeys);
      unregisterShowHere ??= registerShowHere(shell.focused, on);
      return () => {
        if (openers.get(bookId) === openFromKeys) openers.delete(bookId);
        if (openers.size > 0) return;
        unregisterShowHere?.();
        unregisterShowHere = undefined;
      };
    },
  );
  // While a card is open the text greys, all but its squiggle (Thomas, 2026-12-11),
  // so the eye goes straight to it: `proof-focus` here, `proof-active` on the mark
  // through the editor's own markClass (`proofreadingFor`), so a redraw keeps it.
  createEffect(opened, (now) => {
    if (now === undefined) return;
    const { host } = props;
    host.classList.add("proof-focus");
    return () => {
      host.classList.remove("proof-focus");
    };
  });
  createEffect(
    () => props.host,
    (host) => {
      host.addEventListener("click", onClick);
      return () => host.removeEventListener("click", onClick);
    },
  );

  // The verse the mark is in, in the project's own book names ("Mateo 2:1"),
  // read from the analysis only while it still measures this revision.
  const placeOf = (mark: { readonly from: number; readonly to: number }): string | undefined => {
    const held = Option.getOrUndefined(services.projectAnalysis.analysis(props.bookId));
    if (held === undefined) return undefined;
    // A mark on a verse number starts on its marker, which belongs to no verse
    // yet: ask a little way in, then at its end, so the card names the verse.
    const points = [mark.from, mark.from + 1, Math.max(mark.from, mark.to - 1), mark.to];
    for (const offset of points) {
      try {
        const address = held.analysis.addressAt(props.bookId, offset);
        if (address !== undefined) return shell.location.label(address);
      } catch {
        // An analysis the engine has already freed (a book re-measured, a hot reload)
        // throws instead of answering; the card then names the group, not the verse.
        return undefined;
      }
    }
    return undefined;
  };

  return (
    <Show when={opened()} keyed>
      {(at) => (
        <ProofPopup
          mark={at.mark}
          check={at.check}
          finding={at.finding}
          anchor={at.anchor}
          fromKeyboard={at.fromKeyboard}
          place={placeOf(at.mark)}
          onClose={() => setOpened(undefined)}
          onIgnore={() => {
            if (at.finding?.suppression?.here !== undefined) fineHere(shell, at.finding);
            else setIgnored([...untrack(ignored), at.mark]);
          }}
          allow={
            at.finding?.suppression?.everywhere === undefined
              ? (() => {
                  const text = props.textBetween(at.mark.from, at.mark.to);
                  return {
                    // A verse-wide mark would quote the whole verse; past a few words, the plain answer.
                    label:
                      text.length <= 24 && !text.includes("\n")
                        ? m.common_always_allow_text({ text })
                        : m.proof_always_allow(),
                    // The engine gives no stable key for "this kind of thing", so this
                    // stand-in allows the one place, as OK here does.
                    run: () => setIgnored([...untrack(ignored), at.mark]),
                  };
                })()
              : {
                  label: m.common_always_allow_text({ text: flaggedText(shell, at.finding) }),
                  run: () => allow(shell, at.finding!),
                }
          }
        />
      )}
    </Show>
  );
}
