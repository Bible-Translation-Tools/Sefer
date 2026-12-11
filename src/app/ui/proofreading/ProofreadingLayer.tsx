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

/**
 * The card's widest (its `max-w-[280px]` in `ProofPopup`; keep the two together),
 * and its gap from the words. A guess here let a wide card spill back over the text.
 */
const CARD_WIDTH = 280;
const GAP = 8;
/** The books column, put away while a card needs its room (`app.css`, `proof-books-away`). */
const booksAway = (): boolean => document.documentElement.classList.contains("proof-books-away");
const putBooksAway = (away: boolean): void => {
  document.documentElement.classList.toggle("proof-books-away", away);
};

/** The app bar's own side padding (`px-4`): the card keeps the same distance from the window's edge. */
const EDGE = 16;

type Placement =
  | { readonly kind: "right"; readonly slide: number }
  | { readonly kind: "top" | "bottom" };

/**
 * Where the card goes (Thomas, 2026-12-11). Floated to the window's right edge
 * whenever it can sit clear of the editor's text, the editor sliding left into
 * the page's spare room if that is what it takes: the default, over any other. When other panels leave no such room, centred
 * across the editor above or below the squiggle, whichever side has more space.
 */
const placementFor = (
  words: DOMRect,
  panel: HTMLElement | null,
  editor: DOMRect,
  /** How far the editor is slid left right now, so its spare room is measured unslid. */
  slid: number,
): Placement => {
  // Clear of the whole editor, not only the squiggle: the card must cover no text.
  const textRight = panel === null ? words.right : panel.getBoundingClientRect().right + slid;
  const short = textRight + GAP + CARD_WIDTH + EDGE - globalThis.innerWidth;
  if (short <= 0) return { kind: "right", slide: 0 };
  const room =
    panel === null
      ? 0
      : panel.getBoundingClientRect().left +
        slid -
        (panel.parentElement?.getBoundingClientRect().left ?? 0) -
        GAP;
  if (room >= short) return { kind: "right", slide: short };
  const above = words.top - Math.max(editor.top, 0);
  const below = Math.min(editor.bottom, globalThis.innerHeight) - words.bottom;
  return { kind: above > below ? "top" : "bottom" };
};

interface Opened {
  readonly mark: ProofMark;
  readonly check: ProofCheck;
  readonly finding: Finding | undefined;
  readonly anchor: PopoverAnchor;
  readonly side: "left" | "top" | "bottom";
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
      active: opened()?.mark,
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
    // The card is placed against the whole squiggle, not the click: wherever on a
    // wrapped verse it is clicked, the card lands in the same place (Thomas, 2026-12-11).
    const drawn = event.target instanceof Element ? event.target.closest(".proof-mark") : null;
    const at0 = drawn?.getBoundingClientRect() ?? new DOMRect(event.clientX, event.clientY, 0, 0);
    let last = at0;
    const box = (): DOMRect => {
      // Follows the words while the editor slides or scrolls. A redraw (opening the
      // card is one) replaces the drawing; the editor marks the new one active.
      const now =
        drawn?.isConnected === true ? drawn : props.host.querySelector(".proof-mark.proof-active");
      if (now !== null) last = now.getBoundingClientRect();
      return last;
    };
    const panel = props.host.closest<HTMLElement>("[data-testid=refine-editor]");
    // Placed from where things sit with the editor unslid: a slide left over from
    // the last card would otherwise count twice (2026-12-11).
    const was = panel === null ? 0 : parseFloat(panel.style.translate) || 0;
    const unslid = (rect: DOMRect): DOMRect =>
      new DOMRect(rect.x - was, rect.y, rect.width, rect.height);
    const place = (): Placement =>
      placementFor(unslid(at0), panel, unslid(props.host.getBoundingClientRect()), -was);
    let placement = place();
    // Still short of room: try with the books column put away (Thomas, 2026-12-11,
    // for a 1280px window). Kept away only if that lets the card float right.
    if (placement.kind !== "right" && !booksAway()) {
      putBooksAway(true);
      placement = place();
      if (placement.kind !== "right") putBooksAway(false);
    }
    const show = (): void => {
      setOpened({
        mark,
        check,
        finding: mark.id === undefined ? undefined : props.findingOf(mark.id),
        ...(placement.kind === "right"
          ? {
              // A point at the window's right edge, less the app bar's padding,
              // level with the squiggle's top; the card opens to its left.
              anchor: {
                getBoundingClientRect: () =>
                  new DOMRect(globalThis.innerWidth - EDGE, box().top, 0, 0),
              },
              side: "left" as const,
            }
          : {
              // Over the editor: centred across it, just above or below the
              // squiggle, so only the side it opens on ever changes.
              anchor: {
                getBoundingClientRect: () => {
                  const words = box();
                  const editor = (panel ?? props.host).getBoundingClientRect();
                  return new DOMRect(editor.left + editor.width / 2, words.top, 0, words.height);
                },
              },
              side: placement.kind,
            }),
      });
    };
    const slide = placement.kind === "right" ? placement.slide : 0;
    if (panel === null || -slide === was) {
      show();
      return;
    }
    panel.style.transition = "translate 150ms ease-out";
    panel.style.translate = slide === 0 ? "" : `${-slide}px 0`;
    slid = panel;
    // Opened once the slide has landed, so the card is placed against where the
    // words end up; a busy or background tab can stretch 150ms a long way.
    let shown = false;
    const once = (): void => {
      if (shown) return;
      shown = true;
      show();
    };
    panel.addEventListener("transitionend", once, { once: true });
    setTimeout(once, 600);
  };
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
  // The editor slid for the card goes back when the card closes, and the books
  // column put away for it comes back.
  let slid: HTMLElement | undefined;
  const slideBack = (): void => {
    if (slid !== undefined) slid.style.translate = "";
    slid = undefined;
    putBooksAway(false);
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
          side={at.side}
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
