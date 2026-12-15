import { For, Show, createMemo } from "solid-js";

import { m } from "#app/paraglide/messages";

import { useShell } from "../../ProjectContext";
import { bringBack, flaggedText } from "../../suppressAnswers";
import { Button, Dialog } from "../primitives";
import { codeLabel } from "./findingLabels";
import { createFindingsFeed, foldRuns, placeOf } from "./findingsFeed";

/**
 * The warnings hidden on this device (OK here, Always allow), from the palette:
 * where each is, what flagged it, and Show again or Stop allowing. The list the
 * Findings panel's "N marked fine" used to open, before that screen was made
 * simpler (2026-12-03); nowhere else lists them. Mounted only while open.
 */
export function HiddenWarningsDialog(props: { readonly onOpenChange: (open: boolean) => void }) {
  const shell = useShell();
  const feed = createFindingsFeed({ findings: shell.suppressedFindings, view: () => "book" });
  const hidden = createMemo(() =>
    feed
      .rows()
      .flatMap((row) =>
        foldRuns(row.findings).map((run) => ({ place: placeOf(row), finding: run.head })),
      ),
  );
  return (
    <Dialog
      open
      onOpenChange={props.onOpenChange}
      title={m.hidden_warnings_title()}
      description={m.findings_findings_you_marked_fine_on()}
      class="w-[min(36rem,92vw)]"
      footer={
        <Button variant="tertiary" onClick={() => props.onOpenChange(false)}>
          {m.common_close()}
        </Button>
      }
    >
      <Show
        when={hidden().length > 0}
        fallback={<p class="text-on-surface-secondary">{m.hidden_warnings_none()}</p>}
      >
        <ul class="flex max-h-[60vh] flex-col overflow-y-auto" data-testid="hidden-warnings">
          <For each={hidden()}>
            {(item) => {
              const everywhere = () => shell.suppressedBy(item.finding) === "everywhere";
              const text = () => flaggedText(shell, item.finding);
              return (
                <li
                  class="flex items-center gap-3 border-t border-surface-border py-3 first:border-t-0"
                  data-finding={item.finding.id}
                >
                  <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span class="truncate text-small font-semibold text-on-surface-primary">
                      {item.place}
                    </span>
                    <span class="text-small text-on-surface-secondary">
                      {codeLabel(item.finding.code)}
                      <Show when={text() !== ""}> · “{text()}”</Show>
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="tertiary"
                    title={
                      everywhere()
                        ? m.findings_allowed_everywhere_in_this_project()
                        : m.findings_marked_fine_here_2()
                    }
                    onClick={() => bringBack(shell, item.finding)}
                  >
                    {everywhere() ? m.findings_stop_allowing() : m.findings_show_again()}
                  </Button>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>
    </Dialog>
  );
}
