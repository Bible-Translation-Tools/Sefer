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

type ProofSide = "bottom" | "left" | "right" | "top";

/** About how big the card draws, to tell whether a side has room for it. */
const CARD = { width: 420, height: 220 };

/**
 * Where the card goes against the squiggled words (paisano, 2026-12-11): its top
 * against their bottom while that leaves it inside the view; else beside them,
 * on whichever side has more room; above only when neither side can hold it.
 */
const sideFor = (words: DOMRect, editor: DOMRect): ProofSide => {
  const bottom = Math.min(editor.bottom, globalThis.innerHeight);
  if (bottom - words.bottom >= CARD.height) return "bottom";
  const left = words.left - Math.max(editor.left, 0);
  const right = Math.min(editor.right, globalThis.innerWidth) - words.right;
  if (Math.max(left, right) >= CARD.width) return right >= left ? "right" : "left";
  return "top";
};

interface Opened {
  readonly mark: ProofMark;
  readonly check: ProofCheck;
  readonly finding: Finding | undefined;
  readonly anchor: PopoverAnchor;
  readonly side: ProofSide;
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
    // The card sits against the squiggled words, not the click (paisano, 2026-12-11):
    // the box around the clicked mark's drawing, which a wrapped verse spans whole.
    const drawn = event.target instanceof Element ? event.target.closest(".proof-mark") : null;
    const at0 = drawn?.getBoundingClientRect() ?? new DOMRect(event.clientX, event.clientY, 0, 0);
    const box = (): DOMRect => (drawn?.isConnected === true ? drawn.getBoundingClientRect() : at0);
    const side = sideFor(at0, props.host.getBoundingClientRect());
    setOpened({
      mark,
      check,
      finding: mark.id === undefined ? undefined : props.findingOf(mark.id),
      anchor: { getBoundingClientRect: box },
      side,
    });
  };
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
