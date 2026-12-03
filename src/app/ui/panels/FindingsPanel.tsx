import type { BookId } from "@wycliffeassociates/sefer-text/book";
import CircleCheck from "lucide-solid/icons/circle-check";
import Ellipsis from "lucide-solid/icons/ellipsis";
import { For, Show, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";

import { m } from "#app/paraglide/messages";
import * as Filter from "#core/findings/filter";
import type { Finding } from "#core/findings/finding";
import * as Findings from "#core/findings/findings";

import { useShell, type Shell } from "../../ProjectContext";
import { REVIEW_CARDS_WIDTH } from "../../settings";
import { checkSwitchOf } from "../../sousSettings";
import { allow, checkLabel, flaggedText, turnOff } from "../../suppressAnswers";
import {
  Badge,
  DelayedSpinner,
  EmptyState,
  IconButton,
  Menu,
  MenuItem,
  Resizable,
  cx,
} from "../primitives";
import { findingMessage } from "../rules/labelMessages";
import { SearchDialog } from "../search/SearchDialog";
import { EditorPanel } from "../workspace/EditorPanel";
import { claimSidebar } from "../workspace/sidebarSlot";
import { createFindingsFeed, foldRuns, type FindingsRow } from "./findingsFeed";
import { createFindingsFilter, type FindingsFilterState } from "./findingsFilter";
import { FindingsFilters } from "./FindingsFilters";
import { FindingsSidebar } from "./FindingsSidebar";
import { SousSentence } from "./SousSentence";

const createFindingsPool = (shell: Shell, filters: FindingsFilterState) => {
  const pool = createMemo(
    (): readonly Finding[] => (shell.project() === undefined ? [] : shell.findings()),
    { name: "findingsPool" },
  );
  const revisions = createMemo(
    (): Readonly<Record<BookId, number>> => {
      const out: Record<BookId, number> = {};
      for (const book of shell.project()?.books ?? []) {
        const stamp = shell.stampOf(book.id);
        if (stamp !== undefined) out[book.id] = stamp.revision;
      }
      return out;
    },
    { name: "bookRevisions" },
  );
  const isStale = (finding: Finding): boolean => {
    const revision = revisions()[finding.bookId];
    return revision === undefined || revision !== finding.stamp.revision;
  };
  const summary = createMemo(() => Filter.summarise(pool(), filters.filter(), isStale), {
    name: "findingsSummary",
  });
  const shown = createMemo(
    (): readonly Finding[] =>
      Filter.applyFilter(Findings.list({ findings: pool }), filters.filter(), isStale),
    { name: "findingsShown" },
  );
  return { summary, shown };
};

/** One issue on the list: where, what, and a tag only when it is surely wrong. */
interface Issue {
  readonly key: string;
  readonly row: FindingsRow;
  readonly finding: Finding;
}

const placeOf = (row: FindingsRow): string =>
  row.front
    ? m.findings_book_front_matter({ book: row.bookName })
    : row.excerpt.label.startsWith(row.bookName)
      ? row.excerpt.label
      : `${row.bookName} ${row.excerpt.label}`;

/**
 * The issue's ⋯ menu: Paisano's answers to a finding, held out of the way
 * (find the form elsewhere, always allow it, turn the check off).
 */
function IssueMenu(props: { readonly finding: Finding }) {
  const shell = useShell();
  const [searching, setSearching] = createSignal(false, { name: "issueSearching" });
  const searchable = (): boolean =>
    props.finding.comparison?.some((query) => query.purpose === "this") === true;
  const allowable = (): boolean => props.finding.suppression?.everywhere !== undefined;
  const switchable = (): boolean => checkSwitchOf(props.finding.code) !== undefined;
  const check = (): string => checkLabel(props.finding) ?? "";
  return (
    <Show when={searchable() || allowable() || switchable()}>
      <Menu
        label={m.findings_issue_actions()}
        side="bottom"
        align="end"
        class="w-80"
        trigger={
          <IconButton
            label={m.findings_issue_actions()}
            size="md"
            icon={<Ellipsis />}
            // Above the row's own button, which covers the row.
            class="relative shrink-0"
            data-issue-menu
          />
        }
      >
        <Show when={searchable()}>
          <MenuItem onSelect={() => setSearching(true)} data-testid="issue-find-others">
            {m.findings_find_other_examples()}
          </MenuItem>
        </Show>
        <Show when={allowable()}>
          <MenuItem onSelect={() => allow(shell, props.finding)} data-testid="suppress-allow">
            <span class="flex flex-col gap-0.5">
              {/* The flagged text as written: Title Case would turn "jesus" into "Jesus". */}
              <span data-keep-case>
                {m.common_always_allow_text({ text: flaggedText(shell, props.finding) })}
              </span>
              <span class="text-smallest font-normal text-on-surface-tertiary">
                {m.findings_never_flag_this_in_this({ check: check() })}
              </span>
            </span>
          </MenuItem>
        </Show>
        <Show when={switchable()}>
          <MenuItem onSelect={() => turnOff(shell, props.finding)} data-testid="suppress-turn-off">
            <span class="flex flex-col gap-0.5">
              <span>{m.common_turn_off_check({ check: check() })}</span>
              <span class="text-smallest font-normal text-on-surface-tertiary">
                {m.findings_stop_this_check_in_every()}
              </span>
            </span>
          </MenuItem>
        </Show>
      </Menu>
      <Show when={props.finding.comparison}>
        {(queries) => (
          <SearchDialog queries={queries()} open={searching()} onOpenChange={setSearching} />
        )}
      </Show>
    </Show>
  );
}

function IssueRow(props: {
  readonly issue: Issue;
  readonly active: boolean;
  readonly onPick: () => void;
}) {
  return (
    <li
      data-finding={props.issue.finding.id}
      data-code={props.issue.finding.code}
      data-severity={props.issue.finding.severity}
      data-active={props.active ? "" : undefined}
      class="relative flex items-start gap-2 rounded-xl bg-surface-primary py-3 ps-4 pe-2 transition-shadow data-active:shadow-medium"
    >
      {/* The whole row picks it: a real button laid over it; the menu sits above (`relative`). */}
      <button
        type="button"
        aria-label={placeOf(props.issue.row)}
        class="absolute inset-0 cursor-pointer rounded-xl"
        data-issue-pick
        onClick={() => props.onPick()}
      />
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <div class="flex min-w-0 items-center gap-2">
          <span class="min-w-0 truncate text-small font-semibold text-on-surface-primary">
            {placeOf(props.issue.row)}
          </span>
          <Show when={props.issue.finding.severity === "error"}>
            <Badge tone="warning" data-issue-warning>
              {m.findings_warning()}
            </Badge>
          </Show>
        </div>
        <p class="text-small text-on-surface-secondary">
          <Show when={props.issue.finding.described} fallback={findingMessage(props.issue.finding)}>
            {(described) => <SousSentence message={described()} tier="headline" />}
          </Show>
        </p>
      </div>
      <IssueMenu finding={props.issue.finding} />
    </li>
  );
}

/**
 * Findings, laid out as Review is: the project's text on the left, in the real
 * editor, and on the right the list of what to address. Picking an issue opens
 * its book and puts the text there. One filter (the kinds listed, with how many
 * are showing); everything else is in each issue's ⋯ menu.
 */
export function FindingsPanel() {
  const shell = useShell();
  const filters = createFindingsFilter(shell.services);
  const { summary, shown } = createFindingsPool(shell, filters);
  const feed = createFindingsFeed({ findings: shown, view: () => "book" });
  const listWidth = untrack(() => shell.reviewCardsWidth());

  const issues = createMemo(
    (): readonly Issue[] =>
      feed.rows().flatMap((row) =>
        foldRuns(row.findings).map((run) => ({
          key: `${row.key}|${run.head.id}`,
          row,
          finding: run.head,
        })),
      ),
    { name: "findingsIssues" },
  );
  const [active, setActive] = createSignal<string | undefined>(undefined, {
    name: "findingsActive",
  });

  const pick = (issue: Issue): void => {
    setActive(issue.key);
    const { bookId, from, to } = issue.finding;
    void shell.focus(bookId).then(() => shell.aim(bookId, from, to));
  };

  // A book on the left from the start: the one open, else the first with an issue.
  createEffect(
    () => issues()[0]?.finding.bookId ?? shell.project()?.books[0]?.id,
    (first) => {
      if (first !== undefined && untrack(() => shell.focused()) === undefined)
        void shell.focus(first);
    },
  );

  let list: HTMLDivElement | undefined;
  onCleanup(
    claimSidebar(
      () => (
        <FindingsSidebar
          rows={feed.rows()}
          onGo={(key) => {
            const found = issues().find((issue) => issue.row.key === key);
            if (found === undefined) return;
            pick(found);
            list
              ?.querySelector(`[data-finding="${CSS.escape(found.finding.id)}"]`)
              ?.scrollIntoView({ block: "nearest" });
          }}
        />
      ),
      { show: m.sidebar_show_books(), hide: m.sidebar_hide_books() },
    ),
  );

  return (
    <main class="flex h-full min-h-0 min-w-0 flex-col bg-surface-canvas p-6" data-findings-panel>
      <Resizable.Root
        class="min-h-0 flex-1"
        onSizesChange={(sizes) => {
          const right = sizes[1];
          if (right !== undefined) shell.setReviewCardsWidth(right);
        }}
      >
        <Resizable.Panel class="flex min-h-0 min-w-0 justify-center pe-2">
          <Show when={shell.focused()} fallback={<DelayedSpinner />}>
            {(book) => <EditorPanel book={book()} split reference={false} />}
          </Show>
        </Resizable.Panel>
        <Resizable.Handle label={m.findings_resize_columns()} />
        <Resizable.Panel
          initialSize={listWidth}
          minSize={REVIEW_CARDS_WIDTH.min}
          maxSize={REVIEW_CARDS_WIDTH.max}
          minPixels={() => 280}
          class="flex min-h-0 flex-col"
        >
          <aside class="flex min-h-0 w-full flex-1 flex-col" data-findings={summary().shown}>
            <div class="flex flex-col gap-3 px-3 pt-3 pb-2">
              <h1 class="text-h3 font-semibold text-on-surface-primary">{m.common_findings()}</h1>
              <div class="flex items-center gap-2">
                <FindingsFilters
                  state={filters}
                  facets={summary().facets}
                  shown={issues().length}
                />
              </div>
            </div>
            <div
              ref={(element) => {
                list = element;
              }}
              class={cx(
                "min-h-0 flex-1 overflow-y-auto px-3 pt-1 pb-6 transition-opacity duration-150",
                shell.findingsPending() && "opacity-60",
              )}
              aria-busy={shell.findingsPending() ? "true" : undefined}
            >
              <Show
                when={issues().length > 0}
                fallback={
                  <EmptyState icon={<CircleCheck size={22} />} title={m.findings_nothing_left()} />
                }
              >
                <ul class="flex flex-col gap-2" data-findings-list>
                  <For each={issues()}>
                    {(issue) => (
                      <IssueRow
                        issue={issue}
                        active={active() === issue.key}
                        onPick={() => pick(issue)}
                      />
                    )}
                  </For>
                </ul>
              </Show>
            </div>
          </aside>
        </Resizable.Panel>
      </Resizable.Root>
    </main>
  );
}
