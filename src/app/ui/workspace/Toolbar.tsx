import MoreVertical from "lucide-solid/icons/more-vertical";
import Pilcrow from "lucide-solid/icons/pilcrow";
import Search from "lucide-solid/icons/search";
import { Show, createMemo, createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";
import { proofCheckOf } from "#core/findings/proofreading";

import { findCommand, runCommandAndWait } from "../../commands";
import { useShell } from "../../ProjectContext";
import { openFind } from "../find/findState";
import { Button, IconButton, Popover, Switch, Tooltip } from "../primitives";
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
  const ROW = "min-h-12 w-full justify-between rounded-lg px-3 hover:bg-surface-secondary";
  const usfmErrors = useUsfmErrors();
  return (
    <Popover
      label={m.workspace_book_actions()}
      side="bottom"
      align="end"
      class="w-64 p-1"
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
      {/* Actions first; each closes the menu (Thomas, 2026-12-10). */}
      <Button
        variant="tertiary"
        class="w-full justify-start"
        data-testid="refine-search"
        icon={<Search aria-hidden="true" />}
        onClick={() => {
          props.onOpenChange(false);
          openFind("", undefined);
        }}
      >
        {m.refine_search_words()}
      </Button>
      <MatchFormatting
        matching={matching()}
        onMatch={(source) => {
          props.onOpenChange(false);
          setMatching(true);
          void runCommandAndWait("overlay.project", source).finally(() => setMatching(false));
        }}
      />
      <div class="my-1 border-t border-surface-border" />
      {/* How the book shows: switches, so the menu stays open while they flip. Form
          mode left the bar for here (Thomas, 2026-12-09). */}
      <Switch
        class="min-h-12 w-full justify-between rounded-lg px-3 hover:bg-surface-secondary"
        labelFirst
        label={m.workspace_form_mode()}
        checked={shell.lineByLine()}
        onChange={(on) => shell.setLineByLine(on)}
      />
      <div class="relative">
        <Switch
          class="min-h-12 w-full justify-between rounded-lg px-3 hover:bg-surface-secondary"
          labelFirst
          label="USFM"
          aria-label={usfmErrors() ? `USFM: ${m.proof_usfm_errors()}` : "USFM"}
          checked={shell.mode() === "usfm"}
          onChange={(on) => shell.setMode(on ? "usfm" : "default")}
        />
        {/* The markup's own errors show only in USFM mode; the dot says they are there. */}
        <Show when={usfmErrors()}>
          <ErrorDot class="pointer-events-none absolute start-15 top-1/2 -translate-y-1/2" />
        </Show>
      </div>
      <Show when={props.reference}>
        {(reference) => (
          <Switch
            class={ROW}
            labelFirst
            label={m.refine_show_reference()}
            checked={reference().shown}
            onChange={(on) => reference().set(on)}
          />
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
      class="w-full justify-start"
      data-testid="toolbar-overlay"
      icon={<Pilcrow aria-hidden="true" />}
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
export function BookTools(props: { readonly reference?: ResourcesSwitch }) {
  const [menuOpen, setMenuOpen] = createSignal(false, { name: "toolbarMenu" });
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
