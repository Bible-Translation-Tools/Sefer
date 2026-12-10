import type { JSX } from "@solidjs/web";
import ClipboardPaste from "lucide-solid/icons/clipboard-paste";
import Columns2 from "lucide-solid/icons/columns-2";
import ListOrdered from "lucide-solid/icons/list-ordered";
import MoreVertical from "lucide-solid/icons/more-vertical";
import Search from "lucide-solid/icons/search";
import SquareSlash from "lucide-solid/icons/square-slash";
import { Show, createMemo, createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";
import { proofCheckOf } from "#core/findings/proofreading";

import { findCommand, runCommandAndWait } from "../../commands";
import { useShell } from "../../ProjectContext";
import { openFind } from "../find/findState";
import { Button, IconButton, Popover, SwitchTrack, Tooltip } from "../primitives";
import { bookName } from "./books";
import { shownSource } from "./shownSource";

/**
 * How the book shows, and its formatting (Thomas, 2026-11-16): Save & Review is
 * the app bar's Save; formatting from the source moves to the reference side,
 * where it is clear which text it means; export and rename
 * live elsewhere. The commands stay in the palette.
 */
function KebabMenu(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reference: ResourcesSwitch | undefined;
}) {
  const shell = useShell();
  const [matching, setMatching] = createSignal(false, { name: "kebabMatching" });
  const usfmErrors = useUsfmErrors();
  return (
    <Popover
      label={m.workspace_book_actions()}
      side="bottom"
      align="end"
      class="w-80 rounded-[24px]! px-0 py-6"
      open={props.open}
      onOpenChange={props.onOpenChange}
      trigger={
        <span class="relative inline-flex">
          <IconButton data-testid="toolbar-kebab" label={m.common_more()} icon={<MoreVertical />} />
          <Show when={usfmErrors() && shell.mode() !== "usfm"}>
            <ErrorDot class="absolute end-1.5 top-1.5" />
          </Show>
        </span>
      }
    >
      {/* Thomas's layout (2026-12-10): Find and replace, then View options, then
          Resources. Actions close the menu; switches keep it open while they flip. */}
      <Button
        variant="tertiary"
        class="w-full justify-start gap-3 rounded-none px-6"
        data-testid="refine-search"
        icon={<Search aria-hidden="true" />}
        onClick={() => {
          props.onOpenChange(false);
          openFind("", undefined);
        }}
      >
        {m.refine_search_words()}
      </Button>
      <MenuHeading>{m.refine_view_options()}</MenuHeading>
      <IconSwitch
        icon={<SquareSlash aria-hidden="true" />}
        label={m.refine_show_usfm()}
        aria-label={usfmErrors() ? `${m.refine_show_usfm()}: ${m.proof_usfm_errors()}` : undefined}
        // The markup's own errors show only in USFM mode; the dot says they are there.
        after={
          <Show when={usfmErrors()}>
            <ErrorDot class="pointer-events-none" />
          </Show>
        }
        checked={shell.mode() === "usfm"}
        onChange={(on) => shell.setMode(on ? "usfm" : "default")}
      />
      <IconSwitch
        icon={<ListOrdered aria-hidden="true" />}
        label={m.workspace_form_mode()}
        checked={shell.lineByLine()}
        onChange={(on) => shell.setLineByLine(on)}
      />
      <Show when={props.reference}>
        {(reference) => (
          <>
            <MenuHeading>{m.refine_resources_heading()}</MenuHeading>
            <IconSwitch
              icon={<Columns2 aria-hidden="true" />}
              label={m.refine_show_reference()}
              checked={reference().shown}
              onChange={(on) => reference().set(on)}
            />
            <MatchFormatting
              matching={matching()}
              onMatch={(source) => {
                props.onOpenChange(false);
                setMatching(true);
                void runCommandAndWait("overlay.project", source).finally(() => setMatching(false));
              }}
            />
          </>
        )}
      </Show>
    </Popover>
  );
}

/**
 * Match formatting to the Bible open in the resource column; grey, with why,
 * when none is open (Thomas, 2026-12-10). Was the ¶ in the resource column.
 */
function MatchFormatting(props: {
  readonly matching: boolean;
  readonly onMatch: (sourceId: string) => void;
}) {
  const ready = (): boolean =>
    shownSource() !== undefined && findCommand("overlay.project")?.available() === true;
  const button = (
    <Button
      variant="tertiary"
      // Disabled, only the text greys; the row keeps the menu's surface (Thomas, 2026-12-10).
      class="w-full justify-start gap-3 rounded-none px-6 disabled:border-transparent disabled:bg-transparent"
      data-testid="toolbar-overlay"
      icon={<ClipboardPaste aria-hidden="true" />}
      loading={props.matching}
      disabled={!ready() || props.matching}
      onClick={() => {
        const source = shownSource();
        if (source !== undefined) props.onMatch(source.id);
      }}
    >
      <span class="truncate">
        {shownSource() === undefined
          ? m.refine_match_formatting()
          : m.reference_match_formatting_to({ name: shownSource()!.title })}
      </span>
    </Button>
  );
  return (
    <Show when={!ready()} fallback={button}>
      <Tooltip label={m.refine_formatting_needs_resource()} side="left" block>
        {button}
      </Tooltip>
    </Show>
  );
}

function MenuHeading(props: { readonly children: string }) {
  return (
    <p class="px-6 pt-4 pb-1 text-small font-semibold text-on-surface-primary">{props.children}</p>
  );
}

/** One of the menu's switches: icon, label, the track at the end; the whole row is the control. */
function IconSwitch(props: {
  readonly icon: JSX.Element;
  readonly label: string;
  readonly "aria-label"?: string | undefined;
  readonly after?: JSX.Element;
  readonly checked: boolean;
  readonly onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.checked ? "true" : "false"}
      aria-label={props["aria-label"]}
      class="flex min-h-12 w-full cursor-pointer items-center gap-3 px-6 text-small font-medium text-on-surface-primary hover:bg-surface-secondary [&>svg]:size-5"
      onClick={() => props.onChange(!props.checked)}
    >
      {props.icon}
      <span>{props.label}</span>
      {props.after}
      <span class="ms-auto">
        <SwitchTrack checked={props.checked} />
      </span>
    </button>
  );
}

function ErrorDot(props: { readonly class: string }) {
  return (
    <span
      aria-hidden="true"
      data-testid="usfm-error-dot"
      class={`size-2.5 rounded-full bg-(--error-40) ring-2 ring-surface-primary ${props.class}`}
    />
  );
}

/** Whether the open book has markup problems: proofreading's `usfm` group, errors and warnings. */
function useUsfmErrors(): () => boolean {
  const shell = useShell();
  return createMemo(
    () => {
      // The counts change with every publication: the trigger to look again.
      shell.findingCounts();
      const book = shell.focused();
      if (book === undefined) return false;
      return shell.services.projectAnalysis
        .findings()
        .some(
          (finding) =>
            finding.bookId === book.id &&
            finding.severity !== "info" &&
            proofCheckOf(finding.producer, finding.code)?.group === "usfm",
        );
    },
    { name: "usfmErrors" },
  );
}

/**
 * The book's tools, at the end of the editor's own header: search, what the
 * header puts between (Show reference), and the book's kebab — the USFM and
 * One chapter switches, and Formatting.
 */
// Module-level, not per mount: turning Show resources on re-lays the workspace and
// remounts this header, and the menu should stay open across that.
const [menuOpen, setMenuOpen] = createSignal(false, { name: "toolbarMenu" });

export function BookTools(props: { readonly reference?: ResourcesSwitch }) {
  return <KebabMenu open={menuOpen()} onOpenChange={setMenuOpen} reference={props.reference} />;
}

/** Show resources, where the screen has a resource column to show. */
interface ResourcesSwitch {
  readonly shown: boolean;
  readonly set: (shown: boolean) => void;
}

/**
 * Where the reader is, at the head of the editor: the book, and the chapter
 * shown (One chapter) or the one at the top of the view — "Psalms 3".
 */
export function BookTitle() {
  const shell = useShell();
  const title = (): string => {
    const book = shell.focused();
    if (book === undefined) return "";
    const named = bookName(book.id, shell.metadata());
    const chapters = book.structure().chapters;
    const clipped = shell.chapter();
    const root = shell.project()?.root;
    const held = root === undefined ? undefined : shell.lastLocation(root);
    const at = clipped ?? (held?.bookId === book.id ? held.at : undefined);
    const label = at === undefined || at === 0 ? undefined : chapters[at]?.label;
    return label === undefined || label === "" ? named : `${named} ${label}`;
  };
  return (
    <strong
      class="block min-w-0 truncate text-h3 font-semibold text-on-surface-primary"
      data-workspace-title
    >
      {title()}
    </strong>
  );
}
