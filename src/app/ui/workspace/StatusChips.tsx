import type { JSX } from "@solidjs/web";
import { Effect } from "effect";
import CircleAlert from "lucide-solid/icons/circle-exclamation-point";
import Save from "lucide-solid/icons/save";
import Wifi from "lucide-solid/icons/wifi";
import WifiOff from "lucide-solid/icons/wifi-off";
import { For, createEffect, createSignal, onCleanup, untrack } from "solid-js";

import type { ExternalChange } from "#core/project/project";

import { runCommand } from "../../commands";
import { chooseWorkOffline } from "../../network";
import { m } from "../../paraglide/messages";
import { useShell, type Shell } from "../../ProjectContext";
import { syncPopoverAsked } from "../../syncPopover";
import { syncStatus } from "../../syncStatus";
import { Button, Popover, SegmentedControl, Tooltip, cx, toasts } from "../primitives";
import { bookName } from "./books";

/**
 * A book's file changed outside Sefer, so autosave stopped writing it rather
 * than overwrite that change. One toast per book until it is answered: Keep
 * mine writes the editor's text over it; reopening the project takes the file.
 */
const offerConflict = (shell: Shell, change: ExternalChange): void => {
  const id = `autosave-conflict-${change.bookId}`;
  toasts.error({
    id,
    title: m.status_changed_outside_sefer({ book: bookName(change.bookId, shell.metadata()) }),
    message: m.status_changed_outside_sefer_body(),
    action: {
      label: m.status_keep_mine(),
      onPress: () => {
        toasts.dismiss(id);
        void shell.services.run(
          Effect.flatMap(
            shell.services.save.resolve(change, "keepMine"),
            () => shell.services.autosave.flush,
          ),
        );
      },
    },
  });
};

/**
 * The app bar's Save changes button, in the save model's own terms: "Saving
 * changes…" while autosave has an edit waiting, "Save" (with a warning) when a
 * write failed. Pressing it writes what autosave is holding, as Mod-S, and
 * opens nothing: Review and publish is in the ☰ menu.
 */
export function SaveButton() {
  const shell = useShell();
  const unsaved = (): boolean =>
    shell.project()?.books.some((book) => shell.unsaved(book)) === true;
  const saving = (): boolean => shell.backup().kind === "saving";
  const failed = (): boolean => shell.backup().kind === "failed";
  // A press always answers: "Saving…" for at least a moment, then, once
  // the write is done, a note that nothing needs pressing, since autosave
  // writes every change on its own.
  const [pressed, setPressed] = createSignal(false, { name: "saveButtonPressed" });
  const [done, setDone] = createSignal(false, { name: "saveButtonDone" });
  let release: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(release));
  const settle = (): void => {
    if (saving()) {
      release = setTimeout(settle, 150);
      return;
    }
    setPressed(false);
    setDone(true);
    release = setTimeout(() => setDone(false), 1500);
  };
  const label = (): string => {
    if (failed()) return m.status_save();
    return saving() || pressed() ? m.status_saving() : m.app_bar_save_changes();
  };
  const explained = (): string => {
    if (failed()) return m.status_backup_failed_body();
    return m.app_bar_save_tooltip();
  };
  createEffect(
    () => shell.backup().kind,
    (kind) => {
      if (kind === "failed")
        for (const change of shell.services.save.conflicted()) offerConflict(shell, change);
    },
  );

  return (
    // Drawn through the tooltip's portal: the app bar clips anything hung below it.
    <Tooltip
      label={done() ? m.app_bar_autosaved() : explained()}
      side="bottom"
      open={done() ? true : pressed() ? false : undefined}
    >
      <Button
        variant="accent"
        data-testid="app-bar-save"
        data-backup={shell.backup().kind}
        data-unsaved={unsaved()}
        aria-live="polite"
        class={cx(
          "shrink-0 border-transparent! disabled:opacity-100!",
          failed() && "text-on-surface-warning",
        )}
        icon={<Save aria-hidden="true" />}
        onClick={() => {
          runCommand("book.save");
          setPressed(true);
          setDone(false);
          clearTimeout(release);
          release = setTimeout(settle, 800);
        }}
      >
        {/* Every label drawn in one cell, only the current one visible, so the
            button keeps the widest one's width and the bar never shifts. */}
        <span class="inline-grid whitespace-nowrap">
          <For each={[...new Set([m.app_bar_save_changes(), m.status_saving(), m.status_save()])]}>
            {(text) => (
              <span
                class={cx("col-start-1 row-start-1", text !== label() && "invisible")}
                aria-hidden={text === label() ? undefined : "true"}
              >
                {text}
              </span>
            )}
          </For>
        </span>
      </Button>
    </Tooltip>
  );
}

type Connection = "online" | "offline";

/**
 * The Online / Offline chip. The person can choose to work offline (Sefer
 * then reaches no server). Under the switch, the popover says where the work
 * stands with WACS and what to do next (`body`, from the sync chip).
 */
export function NetworkChip(props: {
  /** A short problem the person has not looked at yet ("Upload failed"); the pill adds an alert icon and tells screen readers. */
  readonly warning: string | undefined;
  readonly onOpenChange: (open: boolean) => void;
  /** What sits under the switch: the WACS state online, what waits offline. */
  readonly body: (close: () => void) => JSX.Element;
}) {
  const shell = useShell();
  const [open, setOpen] = createSignal(false, { name: "networkOpen" });
  // The menu's Review and publish, when the popover holds the next step (put the
  // project online, see what came in). Only a request made after this pill
  // mounted: an old one must not reopen it on every route that remounts the bar.
  const askedBefore = untrack(syncPopoverAsked);
  createEffect(syncPopoverAsked, (count) => {
    if (count === askedBefore) return;
    // After the menu has closed and put focus back on its button, which would
    // otherwise count as a press outside the popover and close it again.
    setTimeout(() => {
      setOpen(true);
      props.onOpenChange(true);
    }, 0);
  });

  const connected = (): boolean => syncStatus.online();
  const warned = (): boolean => props.warning !== undefined && !syncStatus.workOffline();
  const choose = (next: Connection): void => {
    chooseWorkOffline(shell.services, next === "offline");
  };
  return (
    <Popover
      label={m.network_connection()}
      side="bottom"
      align="start"
      fitViewport
      class="w-[min(420px,92vw)] rounded-[12px]! p-3!"
      open={open()}
      onOpenChange={(next) => {
        setOpen(next);
        props.onOpenChange(next);
      }}
      trigger={
        <Button
          variant="secondary"
          class={cx(
            "relative h-8! shrink-0 gap-1.5! rounded-full! px-3! text-small! [&>svg]:size-5!",
            // Open, the pill keeps its own colour rather than the buttons' blue
            // pressed look: dark green online, the hover grey offline.
            connected()
              ? "border-transparent! bg-surface-success text-on-surface-success hover:not-disabled:bg-on-surface-success! hover:not-disabled:text-button-primary-on-surface! aria-pressed:bg-on-surface-success! aria-pressed:text-button-primary-on-surface!"
              : "aria-pressed:border-button-secondary-border! aria-pressed:bg-button-secondary-surface-hover! aria-pressed:text-button-secondary-on-surface!",
          )}
          icon={connected() ? <Wifi size={20} /> : <WifiOff size={20} />}
          aria-pressed={open() ? "true" : "false"}
          data-testid="app-bar-network"
          data-online={connected() ? "true" : "false"}
        >
          {/* The pill only ever says Online or Offline; something waiting on
              the person adds an alert icon, and says what it is to a screen reader. */}
          <span class="whitespace-nowrap">
            {connected() ? m.network_online() : m.network_offline()}
          </span>
          {warned() ? <CircleAlert size={20} aria-hidden="true" data-attention /> : undefined}
          {warned() ? <span class="sr-only">{props.warning}</span> : undefined}
        </Button>
      }
    >
      <div class="space-y-4" data-status="network">
        <div class="space-y-1 text-center">
          <h2 class="text-h4 font-semibold text-on-surface-primary">
            {syncStatus.workOffline() ? m.network_you_are_offline() : m.network_you_are_online()}
          </h2>
        </div>
        <SegmentedControl<Connection>
          label={m.network_connection()}
          size="lg"
          class="w-full"
          value={syncStatus.workOffline() ? "offline" : "online"}
          onChange={choose}
          items={[
            { value: "online", label: m.network_online(), icon: <Wifi aria-hidden="true" /> },
            {
              value: "offline",
              label: m.network_offline(),
              icon: <WifiOff aria-hidden="true" />,
            },
          ]}
        />
        {props.body(() => setOpen(false))}
      </div>
    </Popover>
  );
}
