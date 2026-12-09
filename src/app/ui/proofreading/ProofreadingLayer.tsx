import { useNavigate } from "@tanstack/solid-router";
import type { BookEditorMount } from "@wycliffeassociates/sefer-editor";
import { Effect } from "effect";
import { Show, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";

import { m } from "#app/paraglide/messages";
import { useShell } from "#app/ProjectContext";
import { shellKeys } from "#app/settings";
import { settingSignal } from "#app/settingSignal";
import type { Finding } from "#core/findings/finding";
import type { ProofCheck } from "#core/findings/proofreading";

import { allow, checkLabel, fineHere, flaggedText, turnOff } from "../../suppressAnswers";
import { toasts, type PopoverAnchor } from "../primitives";
import { ProofPopup } from "./ProofPopup";
import { checkOfMark, groupName, ignoreKey, proofreadingFor, type ProofMark } from "./proofreading";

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
  readonly editor: BookEditorMount;
  readonly host: HTMLElement;
  readonly findingOf: (id: string) => Finding | undefined;
}) {
  const shell = useShell();
  const navigate = useNavigate();
  const services = shell.services;
  const keys = shellKeys(services.settings);
  const on = settingSignal(services, keys.proofreading);
  const hiddenAll = settingSignal(services, keys.hiddenProofGroups);
  const [ignored, setIgnored] = createSignal<ReadonlySet<string>>(new Set(), {
    name: "proofreadingIgnored",
  });
  const [opened, setOpened] = createSignal<Opened | undefined>(undefined, {
    name: "proofreadingOpened",
  });

  const root = (): string => shell.project()?.root ?? "";
  const hidden = createMemo(() => new Set(hiddenAll()[root()] ?? []), { name: "proofHidden" });

  createEffect(
    () => ({ on: on(), usfm: shell.mode() === "usfm", hidden: hidden(), ignored: ignored() }),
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
    const x = event.clientX;
    const y = event.clientY;
    setOpened({
      mark,
      check,
      finding: mark.id === undefined ? undefined : props.findingOf(mark.id),
      anchor: { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) },
    });
  };
  createEffect(
    () => props.host,
    (host) => {
      host.addEventListener("click", onClick);
      return () => host.removeEventListener("click", onClick);
    },
  );

  const hideGroup = (group: ProofCheck["group"]): void => {
    const key = keys.hiddenProofGroups;
    const before = services.settings.get(key);
    const here = root();
    const next = { ...before, [here]: [...new Set([...(before[here] ?? []), group])] };
    void services.run(Effect.ignore(services.settings.set(key, next)));
    toasts.info({
      title: m.proof_group_hidden({ group: groupName(group) }),
      action: {
        label: m.common_undo(),
        onPress: () => void services.run(Effect.ignore(services.settings.set(key, before))),
      },
    });
  };

  return (
    <Show when={opened()} keyed>
      {(at) => (
        <ProofPopup
          mark={at.mark}
          check={at.check}
          finding={at.finding}
          anchor={at.anchor}
          onClose={() => setOpened(undefined)}
          onIgnore={() => {
            if (at.finding?.suppression?.here !== undefined) fineHere(shell, at.finding);
            else setIgnored(new Set([...untrack(ignored), ignoreKey(at.mark)]));
          }}
          onHideThis={
            at.finding?.suppression?.everywhere === undefined
              ? undefined
              : () => allow(shell, at.finding!)
          }
          allow={
            at.finding?.suppression?.everywhere === undefined
              ? undefined
              : {
                  label: m.common_always_allow_text({ text: flaggedText(shell, at.finding) }),
                  run: () => allow(shell, at.finding!),
                }
          }
          turnOff={(() => {
            const check = at.finding === undefined ? undefined : checkLabel(at.finding);
            return check === undefined
              ? undefined
              : {
                  label: m.common_turn_off_check({ check }),
                  run: () => turnOff(shell, at.finding!),
                };
          })()}
          onHideGroup={() => hideGroup(at.check.group)}
          onShowAll={() => {
            const slash = at.mark.source.indexOf("/");
            const code = at.finding?.code ?? at.mark.source.slice(slash + 1);
            void navigate({
              to: "/project/$slug/findings",
              params: { slug: shell.slug() },
              search: { code },
            });
          }}
          onSettings={() =>
            void navigate({ to: "/project/$slug/settings", params: { slug: shell.slug() } })
          }
        />
      )}
    </Show>
  );
}
