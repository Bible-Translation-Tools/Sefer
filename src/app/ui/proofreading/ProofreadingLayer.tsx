import type { BookEditorMount } from "@wycliffeassociates/sefer-editor";
import type { BookId } from "@wycliffeassociates/sefer-text/book";
import { Option } from "effect";
import { Show, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";

import { m } from "#app/paraglide/messages";
import { useShell } from "#app/ProjectContext";
import { shellKeys } from "#app/settings";
import { settingSignal } from "#app/settingSignal";
import type { Finding } from "#core/findings/finding";
import type { ProofCheck } from "#core/findings/proofreading";

import { allow, checkLabel, fineHere, flaggedText, turnOff } from "../../suppressAnswers";
import { type PopoverAnchor } from "../primitives";
import { ProofPopup } from "./ProofPopup";
import {
  checkOfMark,
  groupName,
  proofreadingFor,
  type IgnoredMark,
  type ProofMark,
} from "./proofreading";

/** About how wide the card draws, and its gap from the words. */
const CARD_WIDTH = 420;
const GAP = 8;
/** The app bar's own side padding (`px-4`): the card keeps the same distance from the window's edge. */
const EDGE = 16;

/**
 * How far to slide the editor left so the card fits to the right of the words:
 * no further than the page's spare room on the editor's left. Zero when it fits.
 */
const slideFor = (words: DOMRect, panel: HTMLElement): number => {
  const short = words.right + GAP + CARD_WIDTH + EDGE - globalThis.innerWidth;
  if (short <= 0) return 0;
  const room =
    panel.getBoundingClientRect().left - (panel.parentElement?.getBoundingClientRect().left ?? 0);
  return Math.max(0, Math.min(short, room - GAP));
};

interface Opened {
  readonly mark: ProofMark;
  readonly check: ProofCheck;
  readonly finding: Finding | undefined;
  readonly anchor: PopoverAnchor;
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
  // stored answers: every card offers Always allow and Turn off (Thomas, 2026-12-10).
  const [off, setOff] = createSignal<ReadonlySet<string>>(new Set(), { name: "proofreadingOff" });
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
      off: off(),
    }),
    (view) => {
      props.editor.setProofreading(proofreadingFor(view, props.findingOf));
    },
  );
  onCleanup(() => props.editor.setProofreading(null));

  // A click on a mark opens its popup; a click anywhere else lets the editor have it.
  const onClick = (event: MouseEvent): void => {
    const at = props.editor.offsetAt({ x: event.clientX, y: event.clientY });
    if (at === undefined) return;
    const mark = props.editor.proofAt(at);
    if (mark === undefined) return;
    const check = checkOfMark(mark, props.findingOf);
    if (check === undefined) return;
    // The card sits to the right of the squiggled words (Thomas, 2026-12-11), on
    // the line that was clicked: a verse that wraps has one box per line.
    const drawn = event.target instanceof Element ? event.target.closest(".proof-mark") : null;
    const line = (): DOMRect | undefined =>
      drawn?.isConnected === true
        ? ([...drawn.getClientRects()].find((rect) => rect.top <= y && rect.bottom >= y) ??
          drawn.getBoundingClientRect())
        : undefined;
    const y = event.clientY;
    const at0 = line() ?? new DOMRect(event.clientX, event.clientY, 0, 0);
    let last = at0;
    const box = (): DOMRect => {
      // Follows the words while the editor slides; the click's line moves with it.
      const now = line();
      if (now !== undefined) last = now;
      return last;
    };
    // Short of room on the right: slide the editor left into the page's spare
    // room first, then open the card once it has moved.
    const panel = props.host.closest<HTMLElement>("[data-testid=refine-editor]");
    const shift = panel === null ? 0 : slideFor(at0, panel);
    const show = (): void => {
      setOpened({
        mark,
        check,
        finding: mark.id === undefined ? undefined : props.findingOf(mark.id),
        // Pushed as far right as it goes, level with the clicked line (Thomas,
        // 2026-12-11): a point at the window's right edge, less the app bar's
        // padding, at the line's top. The card opens to its left.
        anchor: {
          getBoundingClientRect: () => new DOMRect(globalThis.innerWidth - EDGE, box().top, 0, 0),
        },
      });
    };
    if (panel === null || shift === 0) {
      show();
      return;
    }
    panel.style.transition = "translate 150ms ease-out";
    panel.style.translate = `${-shift}px 0`;
    slid = panel;
    setTimeout(show, 160);
  };
  // The editor slid for the card goes back when the card closes.
  let slid: HTMLElement | undefined;
  const slideBack = (): void => {
    if (slid !== undefined) slid.style.translate = "";
    slid = undefined;
  };
  onCleanup(slideBack);
  createEffect(
    () => props.host,
    (host) => {
      host.addEventListener("click", onClick);
      return () => host.removeEventListener("click", onClick);
    },
  );

  // The verse the mark is in, in the project's own book names ("Mateo 2:1"),
  // read from the analysis only while it still measures this revision.
  const placeOf = (offset: number): string | undefined => {
    const held = Option.getOrUndefined(services.projectAnalysis.analysis(props.bookId));
    if (held === undefined) return undefined;
    try {
      const address = held.analysis.addressAt(props.bookId, offset);
      return address === undefined ? undefined : shell.location.label(address);
    } catch {
      // An analysis the engine has already freed (a book re-measured, a hot reload)
      // throws instead of answering; the card then names the group, not the verse.
      return undefined;
    }
  };

  return (
    <Show when={opened()} keyed>
      {(at) => (
        <ProofPopup
          mark={at.mark}
          check={at.check}
          finding={at.finding}
          anchor={at.anchor}
          place={placeOf(at.mark.from)}
          onClose={() => {
            setOpened(undefined);
            slideBack();
          }}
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
          turnOff={(() => {
            const check = at.finding === undefined ? undefined : checkLabel(at.finding);
            return check === undefined
              ? {
                  label: m.common_turn_off_check({ check: groupName(at.check.group) }),
                  run: () => setOff(new Set([...untrack(off), at.mark.source])),
                }
              : {
                  label: m.common_turn_off_check({ check }),
                  run: () => turnOff(shell, at.finding!),
                };
          })()}
        />
      )}
    </Show>
  );
}
