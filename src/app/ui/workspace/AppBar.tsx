import type { JSX } from "@solidjs/web";
import { useNavigate, useRouterState } from "@tanstack/solid-router";
import { Effect } from "effect";
import Bell from "lucide-solid/icons/bell";
import BookType from "lucide-solid/icons/book-type";
import CloudUpload from "lucide-solid/icons/cloud-upload";
import FileText from "lucide-solid/icons/file-text";
import GitCompare from "lucide-solid/icons/git-compare";
import ListChecks from "lucide-solid/icons/list-checks";
import LogIn from "lucide-solid/icons/log-in";
import MenuIcon from "lucide-solid/icons/menu";
import Redo2 from "lucide-solid/icons/redo-2";
import HistoryIcon from "lucide-solid/icons/rotate-ccw-clock";
import SettingsIcon from "lucide-solid/icons/settings";
import Share2 from "lucide-solid/icons/share-2";
import Undo2 from "lucide-solid/icons/undo-2";
import UserIcon from "lucide-solid/icons/user";
import { For, Show, createSignal } from "solid-js";

import { findCommand, runCommand } from "../../commands";
import { m } from "../../paraglide/messages";
import { useShell } from "../../ProjectContext";
import { shellKeys } from "../../settings";
import { settingSignal } from "../../settingSignal";
import { syncWatch } from "../../syncWatch";
import { createAccount } from "../cloud/account";
import { SyncChip } from "../cloud/SyncButton";
import {
  Button,
  IconButton,
  Kbd,
  Menu,
  MenuItem,
  MenuSeparator,
  SegmentedControl,
  Switch,
} from "../primitives";
import { AccountButton } from "./AccountButton";
import { NetworkChip, SaveButton } from "./StatusChips";

function BarButton(props: {
  readonly label: string;
  readonly testId: string;
  readonly icon: JSX.Element;
  readonly pressed?: "true" | "false";
  readonly disabled?: boolean;
  readonly title?: string;
  readonly onClick?: () => void;
}) {
  return (
    <IconButton
      label={props.label}
      data-testid={props.testId}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      title={props.title}
      tooltipSide="bottom"
      icon={props.icon}
      onClick={() => props.onClick?.()}
    />
  );
}

/** Refine is the editor (Form mode is a switch in its ⋯ menu); Spiritual terms is its own page. */
type Mode = "refine" | "terms";

/**
 * Keys the editor handles itself rather than through a registered command
 * (`packages/editor/src/surfaces/satellite.ts`), so the menu can still show them.
 */
const EDITOR_KEYS: Readonly<Record<string, string>> = {
  "book.undo": "Mod-z",
  "book.redo": "Mod-Shift-z",
};

const ORDER = ["Ctrl", "Alt", "Shift", "Mod"];

/**
 * A command's shortcut as the person's keyboard says it, one key per box:
 * ⇧ ⌘ Z on a Mac (Apple's order, Shift before Command), Ctrl Shift Z elsewhere.
 */
const shortcut = (id: string): readonly string[] => {
  const keys = findCommand(id)?.keys ?? EDITOR_KEYS[id];
  if (keys === undefined) return [];
  const mac = typeof navigator === "object" && /Mac|iPhone|iPad/u.test(navigator.platform);
  const parts = keys.split("-");
  const key = parts.pop() ?? "";
  const modifiers = mac ? [...parts].sort((x, y) => ORDER.indexOf(x) - ORDER.indexOf(y)) : parts;
  return [
    ...modifiers.map((part) => {
      if (part === "Mod") return mac ? "⌘" : "Ctrl";
      if (part === "Shift") return mac ? "⇧" : "Shift";
      if (part === "Alt") return mac ? "⌥" : "Alt";
      return part;
    }),
    key.toUpperCase(),
  ];
};

/** The ☰ menu's rows: 24px at the sides, 12px between icon and words. */
const MENU_ROW = "gap-3! px-6!";

const can = (id: string): boolean => findCommand(id)?.available() === true;

function CommandItem(props: {
  readonly id: string;
  readonly label: string;
  readonly icon: JSX.Element;
  readonly testId: string;
  /** Why the row is greyed out, as its tooltip, when the command is not available. */
  readonly disabledHint?: string;
  readonly children?: JSX.Element;
}) {
  return (
    <MenuItem
      class={MENU_ROW}
      data-testid={props.testId}
      disabled={!can(props.id)}
      title={can(props.id) ? undefined : props.disabledHint}
      icon={props.icon}
      onSelect={() => runCommand(props.id)}
    >
      <span class="flex-1">{props.label}</span>
      {props.children}
      <Show when={shortcut(props.id).length > 0}>
        <span class="ms-auto flex shrink-0 items-center gap-1" aria-hidden="true">
          <For each={shortcut(props.id)}>
            {(key) => (
              <Kbd class="h-6 min-w-6 justify-center rounded-md border-transparent px-1.5 font-sans font-semibold">
                {key}
              </Kbd>
            )}
          </For>
        </span>
      </Show>
    </MenuItem>
  );
}

/**
 * The app bar's one menu (☰): what used to sit on the bar as separate buttons
 * — Redo, History, sending and receiving, Save, Share, Items to Review, Settings —
 * in the designer's order. Undo stays on the bar as well.
 */
function MainMenu() {
  const navigate = useNavigate();
  const shell = useShell();
  const [open, setOpen] = createSignal(false, { name: "appBarMenuOpen" });
  const attention = (): number => shell.findingCounts().errors + shell.findingCounts().warnings;
  const go = (to: "/project/$slug/review"): void =>
    void navigate({ to, params: { slug: shell.slug() }, search: {} });

  return (
    <Menu
      label={m.menu_main()}
      side="bottom"
      align="end"
      open={open()}
      onOpenChange={setOpen}
      class="w-72 rounded-[12px]! py-3!"
      trigger={
        <Button
          variant="tertiary"
          data-testid="app-bar-menu"
          aria-pressed={open() ? "true" : "false"}
          icon={<MenuIcon size={20} />}
        >
          <span class="whitespace-nowrap max-md:sr-only">{m.menu_main()}</span>
        </Button>
      }
    >
      <CommandItem id="book.undo" testId="menu-undo" label={m.common_undo()} icon={<Undo2 />} />
      <CommandItem id="book.redo" testId="menu-redo" label={m.common_redo()} icon={<Redo2 />} />
      <CommandItem
        id="git.history"
        testId="menu-history"
        label={m.common_history()}
        icon={<HistoryIcon />}
      />
      <MenuSeparator />
      {/* One item for keeping and sending work (autosave writes the files): Review, then
      publish. Checking for updates is the cloud pill's, which fetches on its own. */}
      <CommandItem
        id="remote.push"
        testId="menu-publish"
        label={m.menu_review_and_publish()}
        disabledHint={
          syncWatch.sync(shell.project()?.root)?.reading.signedIn === true
            ? m.cloud_everything_is_on_wacs()
            : m.menu_nothing_new_since_last_version()
        }
        icon={<CloudUpload />}
      />
      <CommandItem
        id="project.copyLink"
        testId="menu-share"
        label={m.menu_share_project()}
        icon={<Share2 />}
      />
      <MenuSeparator />
      <MenuItem
        class={MENU_ROW}
        data-testid="menu-compare"
        disabled={shell.project() === undefined}
        icon={<GitCompare />}
        onSelect={() => go("/project/$slug/review")}
      >
        {m.common_compare()}
      </MenuItem>
      <CommandItem
        id="bookNames.open"
        testId="menu-book-names"
        label={m.book_names_open()}
        icon={<BookType />}
      />
      <MenuSeparator />
      {/* Every card in the project as one list, filterable by check (Will, 2026-12-14):
          the editor's switch shows them one at a time; this is the list to work through. */}
      <CommandItem id="findings.open" testId="menu-alerts" label={m.proof_mode()} icon={<Bell />}>
        <Show when={attention() > 0}>
          <span class="min-w-6 rounded-full bg-surface-error px-1.5 text-center text-smallest leading-5 font-semibold text-on-surface-error">
            {attention() > 999 ? "999+" : attention()}
          </span>
        </Show>
      </CommandItem>
      <CommandItem
        id="project.settings"
        testId="menu-settings"
        label={m.common_settings()}
        icon={<SettingsIcon />}
      />
      <AccountRow />
    </Menu>
  );
}

function HomeButton() {
  const navigate = useNavigate();
  const shell = useShell();
  const goHome = (): void => {
    if (shell.project() !== undefined)
      void navigate({ to: "/project/$slug", params: { slug: shell.slug() } });
    else void navigate({ to: "/" });
  };

  return (
    <div class="flex shrink-0 items-center gap-2">
      <button
        type="button"
        data-testid="app-bar-home"
        aria-label={m.workspace_home()}
        title={m.workspace_home()}
        class="flex h-12 shrink-0 cursor-pointer items-center gap-3 rounded-lg px-2 transition-colors hover:bg-surface-secondary"
        onClick={goHome}
      >
        <span
          aria-hidden="true"
          class="size-8 bg-on-surface-primary"
          style={{
            "mask-image": "url(/sefer.svg)",
            "mask-size": "contain",
            "mask-repeat": "no-repeat",
            "mask-position": "center",
          }}
        />
        <span
          aria-hidden="true"
          class="text-h4 font-semibold text-on-surface-primary max-md:sr-only"
        >
          {m.common_sefer()}
        </span>
      </button>
    </div>
  );
}

function ModeControl(props: {
  mode: Mode | undefined;
  open: boolean;
  onChange: (next: Mode) => void;
}) {
  return (
    <div class="mx-2 flex min-w-0 flex-1 justify-center max-md:flex-none">
      <SegmentedControl<Mode>
        label={m.workspace_mode()}
        iconsWhenNarrow
        class="w-full max-w-[calc(30rem+9px)] max-md:w-auto md:*:flex-1 md:*:basis-0"
        value={props.mode}
        onChange={props.onChange}
        items={[
          {
            value: "refine",
            label: m.workspace_refine(),
            icon: <FileText aria-hidden="true" />,
            disabled: !props.open,
          },
          {
            value: "terms",
            label: m.common_spiritual_terms(),
            icon: <ListChecks aria-hidden="true" />,
            disabled: !props.open,
          },
        ]}
      />
    </div>
  );
}

/**
 * The ☰ menu's last row, under Settings: "Sign in…" when signed out, else the
 * person's name and email; either opens the account panel. An icon, never a
 * picture (Thomas, 2026-12-10).
 */
function AccountRow() {
  const account = createAccount(useShell());
  return (
    <MenuItem
      class={MENU_ROW}
      data-testid="app-bar-account"
      icon={
        <Show when={account.session()} fallback={<LogIn />}>
          <UserIcon />
        </Show>
      }
      // After the menu has closed, so the panel's focus is not taken back.
      onSelect={() => setTimeout(() => account.setPanelOpen(true))}
    >
      <Show when={account.session()} fallback={m.account_sign_in_button()}>
        {(held) => (
          <span class="flex min-w-0 flex-col">
            <span class="truncate" data-keep-case>
              {account.profile()?.fullName || held().username}
            </span>
            <span
              class="truncate text-smallest font-normal text-on-surface-tertiary"
              data-keep-case
            >
              {account.profile()?.email || `@${held().username}`}
            </span>
          </span>
        )}
      </Show>
    </MenuItem>
  );
}

export function AppBar() {
  const navigate = useNavigate();
  const shell = useShell();
  let menuAt: HTMLSpanElement | undefined;

  const path = useRouterState({ select: (state) => state.location.pathname });
  const within = (): string => path().replace(/^\/project\/[^/]+/, "");
  const at = (prefix: string): "true" | "false" => (within().startsWith(prefix) ? "true" : "false");
  const open = (): boolean => shell.project() !== undefined;

  const refining = (): "true" | "false" =>
    path().startsWith("/project/") &&
    !within().startsWith("/terms") &&
    !within().startsWith("/review") &&
    // Findings is a page of its own: no mode is it, and picking one leaves it.
    !within().startsWith("/findings")
      ? "true"
      : "false";
  const terms = (): "true" | "false" => at("/terms");

  const proofreading = settingSignal(
    shell.services,
    shellKeys(shell.services.settings).proofreading,
  );
  const setProofreading = (on: boolean): void =>
    void shell.services.run(
      Effect.ignore(
        shell.services.settings.set(shellKeys(shell.services.settings).proofreading, on),
      ),
    );
  const mode = (): Mode | undefined => {
    if (terms() === "true") return "terms";
    if (refining() !== "true") return undefined;
    return "refine";
  };
  const goTo = (next: Mode): void => {
    if (next === "refine") {
      // Refine is the editor; Form mode and USFM are switches in its ⋯ menu (Thomas, 2026-12-09).
      if (refining() !== "true")
        void navigate({ to: "/project/$slug", params: { slug: shell.slug() } });
    } else if (next === "terms")
      void navigate({ to: "/project/$slug/terms", params: { slug: shell.slug() }, search: {} });
  };

  return (
    <nav
      data-testid="app-bar"
      aria-label={m.common_sefer()}
      class="scrollbar-subtle flex h-18 w-full shrink-0 items-center gap-4 overflow-x-auto overflow-y-hidden border-b border-surface-border bg-surface-primary px-4 py-2"
    >
      <HomeButton />

      {/* Before a project is open, the pill only switches online and offline. */}
      <div class="flex shrink-0 items-center gap-2">
        <Show
          when={open()}
          fallback={
            <NetworkChip
              warning={undefined}
              onOpenChange={() => undefined}
              body={() => undefined}
            />
          }
        >
          <SyncChip />
        </Show>
      </div>

      <ModeControl mode={mode()} open={open()} onChange={goTo} />

      <div class="flex shrink-0 items-center gap-2">
        <Show when={open()}>
          {/* Proofreading's squiggles, left of Save: on or off, in any view (Thomas, 2026-12-09). */}
          <Switch
            class="h-12 shrink-0 px-2 whitespace-nowrap"
            label={m.proof_mode()}
            labelFirst
            checked={proofreading()}
            onChange={setProofreading}
          />
          <SaveButton />
          <BarButton
            label={m.common_undo()}
            testId="toolbar-undo"
            icon={<Undo2 size={20} />}
            disabled={!can("book.undo")}
            onClick={() => runCommand("book.undo")}
          />
        </Show>
        <span ref={(element) => (menuAt = element)} class="inline-flex">
          <MainMenu />
        </span>
        {/* The account panel hangs off the ☰ button; its row is the menu's last (Thomas, 2026-12-10). */}
        <AccountButton
          anchor={{
            getBoundingClientRect: () => menuAt?.getBoundingClientRect() ?? new DOMRect(),
          }}
        />
      </div>
    </nav>
  );
}
