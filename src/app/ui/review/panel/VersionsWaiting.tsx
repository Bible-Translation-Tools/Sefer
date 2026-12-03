import CloudUpload from "lucide-solid/icons/cloud-upload";
import { For, Show, createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";

import { useShell } from "../../../ProjectContext";
import { sendNow } from "../../../syncActions";
import { syncWatch } from "../../../syncWatch";
import { sendOutcomeCopy } from "../../cloud/copy";
import { ago } from "../../panels/format";
import { Button, EmptyState } from "../../primitives";

/**
 * Review opened from "Review and upload" with nothing to decide, but versions
 * this device saved that WACS does not have yet: what will go, and Upload.
 * The upload's outcome stays on screen, as a save's receipt does.
 */
export function VersionsWaiting() {
  const shell = useShell();
  const waiting = () => syncWatch.sync(shell.project()?.root)?.reading.ahead ?? [];
  const [sending, setSending] = createSignal(false, { name: "versionsWaitingSending" });
  const [said, setSaid] = createSignal<{ title: string; detail: string } | undefined>(undefined, {
    name: "versionsWaitingSaid",
  });

  const upload = (): void => {
    const project = shell.project();
    if (project === undefined || sending()) return;
    setSending(true);
    void sendNow(shell.services, project)
      .then((outcome) => {
        const copy = sendOutcomeCopy(outcome, syncWatch.sync(project.root)?.state);
        setSaid({ title: copy.title, detail: copy.detail });
      })
      .finally(() => setSending(false));
  };

  return (
    <div
      class="flex flex-col items-center gap-4 px-4 pt-9 text-center"
      data-review-versions-waiting
    >
      <Show
        when={said()}
        fallback={
          <>
            <EmptyState
              icon={<CloudUpload size={20} />}
              title={m.review_versions_waiting_title({ count: waiting().length })}
              description={m.review_versions_waiting_detail({ count: waiting().length })}
            />
            <ul class="w-full max-w-md space-y-1 text-start text-small">
              <For each={waiting()}>
                {(commit) => (
                  <li class="flex items-baseline gap-3 rounded-lg bg-surface-secondary px-3 py-2">
                    <span class="min-w-0 flex-1 truncate">
                      {commit.message.split("\n")[0] ?? ""}
                    </span>
                    <span class="shrink-0 text-smallest text-on-surface-tertiary">
                      {ago(commit.at)}
                    </span>
                  </li>
                )}
              </For>
            </ul>
            <Button
              variant="primary"
              icon={<CloudUpload size={20} />}
              disabled={sending()}
              onClick={upload}
              data-review-upload
            >
              {sending() ? m.review_versions_uploading() : m.review_versions_upload()}
            </Button>
          </>
        }
      >
        {(copy) => <EmptyState title={copy().title} description={copy().detail} />}
      </Show>
    </div>
  );
}
