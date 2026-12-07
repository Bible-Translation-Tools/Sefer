import { useNavigate } from "@tanstack/solid-router";
import { Effect, Fiber, Stream } from "effect";
import ArrowDown from "lucide-solid/icons/arrow-down";
import ArrowUp from "lucide-solid/icons/arrow-up";
import Download from "lucide-solid/icons/download";
import Filter from "lucide-solid/icons/filter";
import SearchIcon from "lucide-solid/icons/search";
import X from "lucide-solid/icons/x";
import { For, Show, createEffect, createSignal, onCleanup } from "solid-js";

import { sourceKey } from "#core/project/shareLink";
import { through } from "#core/remote/transport";

import { catalogueFor, type CatalogueEntry } from "../../catalogue";
import { downloadRuns } from "../../downloadRuns";
import { transportFor } from "../../endpoints";
import { chooseWorkOffline } from "../../network";
import { onboarding } from "../../onboarding";
import { m } from "../../paraglide/messages";
import { useShell } from "../../ProjectContext";
import { shellKeys } from "../../settings";
import { syncStatus } from "../../syncStatus";
import { WriterTable } from "../migrate/WriterLanguages";
import {
  Coachmark,
  Button,
  Card,
  Input,
  Menu,
  MenuCheckbox,
  MenuLabel,
  MenuRadio,
  MenuSeparator,
  PanelHeader,
  SegmentedControl,
  Tooltip,
  VirtualList,
  ariaSortOf,
  cx,
  sortIcon,
} from "../primitives";
import { downloadEntry } from "./catalogueDownload";
import {
  SORTABLE,
  createCatalogueEntries,
  createCatalogueFilters,
  createCatalogueRows,
  sortChoices,
  type CatalogueRow,
  type Column,
} from "./catalogueView";
import type { PendingDownload } from "./downloads";
import { CloneFromUrl, ImportHub } from "./ImportHub";
import { RegionIcon } from "./RegionIcon";
import { formatDate, listProjects, projectIndexRevision } from "./summaries";

const COLUMNS =
  "grid grid-cols-[min(var(--code-column),5rem)_minmax(0,1fr)_8rem_8rem_9rem] items-center gap-x-8 px-8 text-body";

const HOLE = "\u0000";

/**
 * A search that starts with `http` is an address, not a language: when it
 * parses as a URL it is offered as a clone instead of matched. Whether a
 * repository answers there is the clone's to find out, as Migrate's
 * "From a URL" leaves it to the remote's probe.
 */
const repositoryUrl = (query: string): string | undefined => {
  const typed = query.trim();
  if (!typed.startsWith("http")) return undefined;
  try {
    return new URL(typed).href;
  } catch {
    return undefined;
  }
};

const CloneOffer = (props: { readonly url: string }) => (
  <div
    data-testid="catalogue-clone"
    class="mx-auto flex max-w-2xl flex-col items-center gap-4 px-8 py-12 text-center"
  >
    <h3 class="text-h4 font-bold text-on-surface-primary">{m.landing_clone_from_link()}</h3>
    <p class="break-all text-body text-on-surface-secondary">{props.url}</p>
    <CloneFromUrl url={props.url} />
  </div>
);

type Filters = ReturnType<typeof createCatalogueFilters>;

const ActiveFilters = (props: {
  readonly regions: readonly string[];
  readonly onDropRegion: (region: string) => void;
}) => (
  <div class="flex flex-wrap items-center justify-center gap-4">
    <span class="text-body font-medium text-on-surface-primary">{m.landing_filters_active()}</span>
    <For each={props.regions}>
      {(region) => (
        <button
          type="button"
          class="inline-flex cursor-pointer items-center gap-2 rounded-full bg-surface-canvas px-4 py-2 text-body font-medium text-on-surface-primary transition-colors hover:bg-surface-tertiary"
          aria-label={m.landing_remove_the_region_filter({ region })}
          onClick={() => props.onDropRegion(region)}
        >
          {region}
          <X size={16} strokeWidth={2.5} aria-hidden="true" />
        </button>
      )}
    </For>
  </div>
);

function NoMatch(props: {
  readonly query: string;
  readonly regions: readonly string[];
  readonly onDropRegion: (region: string) => void;
}) {
  const said = (): readonly string[] =>
    m.landing_nothing_matched_your_search_for({ query: HOLE }).split(HOLE);
  return (
    <div
      data-testid="catalogue-empty"
      class="mx-auto flex max-w-2xl flex-col items-center gap-6 px-8 py-12 text-center"
    >
      <div class="flex flex-col gap-2">
        <h3 class="text-h4 font-bold text-on-surface-primary">{m.landing_no_languages_match()}</h3>
        <p class="text-body text-on-surface-primary">
          <Show when={props.query !== ""} fallback={m.landing_no_languages_match_the_filters()}>
            {said()[0]}
            <strong class="font-bold">{props.query}</strong>
            {said()[1]}
          </Show>
        </p>
      </div>

      <Show when={props.regions.length > 0}>
        <ActiveFilters regions={props.regions} onDropRegion={props.onDropRegion} />
      </Show>

      <div class="flex w-full items-center gap-6 text-body font-medium text-on-surface-tertiary">
        <span class="h-px flex-1 bg-surface-border" />
        {m.landing_or()}
        <span class="h-px flex-1 bg-surface-border" />
      </div>

      <div class="flex flex-col items-center gap-2">
        <h3 class="text-h4 font-bold text-on-surface-primary">{m.landing_import_project()}</h3>
        <p class="text-body text-on-surface-primary">{m.landing_you_can_also_import_a()}</p>
      </div>

      <ImportHub variant="buttons" />
    </div>
  );
}

export interface DownloadTracker {
  readonly start: (download: PendingDownload, from: DOMRect) => void;
  readonly update: (id: string, patch: Partial<PendingDownload>) => void;
}

const SortRadios = (props: { readonly column: Column; readonly filters: Filters }) => (
  <For each={sortChoices(props.column)}>
    {([choice, text]) => (
      <MenuRadio
        checked={props.filters.sortOf(props.column) === choice}
        icon={
          choice === "asc" ? (
            <ArrowUp size={16} aria-hidden="true" class="shrink-0" />
          ) : (
            <ArrowDown size={16} aria-hidden="true" class="shrink-0" />
          )
        }
        onSelect={() => {
          props.filters.setColumn(props.column);
          props.filters.setDirection(choice);
        }}
      >
        {text}
      </MenuRadio>
    )}
  </For>
);

const RegionFilters = (props: { readonly filters: Filters; readonly total: number }) => (
  <>
    <MenuSeparator />
    <MenuLabel>{m.landing_filter()}</MenuLabel>
    <For each={props.filters.regions()}>
      {([name, count]) => (
        <MenuCheckbox
          checked={props.filters.regionFilter().has(name)}
          icon={<RegionIcon region={name} />}
          onChange={(on) => props.filters.toggleRegion(name, on)}
        >
          {name}
          <span class="ms-2 text-smallest font-semibold tabular-nums text-on-surface-secondary">
            {count}
          </span>
        </MenuCheckbox>
      )}
    </For>
    <MenuCheckbox
      checked={props.filters.regionFilter().size === 0}
      icon={<RegionIcon region="" />}
      onChange={() => props.filters.setRegionFilter(new Set<string>())}
    >
      {m.landing_all_regions()}
      <span class="ms-2 text-smallest font-semibold tabular-nums text-on-surface-secondary">
        {props.total}
      </span>
    </MenuCheckbox>
  </>
);

const ColumnHeader = (props: {
  readonly column: Column;
  readonly label: string;
  readonly filters: Filters;
  readonly total: number;
}) => (
  <div
    role="columnheader"
    aria-sort={ariaSortOf(props.filters.sortOf(props.column))}
    class="h-full"
  >
    <Menu
      size="lg"
      label={m.landing_column_options({ column: props.label })}
      side="bottom"
      align="start"
      class="w-60"
      fitViewport
      triggerClass={
        props.column === "code"
          ? "-ms-8 -me-4 flex h-full w-[calc(100%+3rem)]"
          : "-mx-4 flex h-full w-[calc(100%+2rem)]"
      }
      open={props.filters.menuFor() === props.column}
      onOpenChange={(open) => props.filters.setMenuFor(open ? props.column : "")}
      trigger={
        <button
          type="button"
          data-column={props.column}
          data-first={props.column === "code" ? "" : undefined}
          class="flex w-full cursor-pointer items-center gap-1.5 p-4 text-start data-first:ps-8 font-medium text-inherit transition-colors hover:bg-surface-tertiary hover:text-on-surface-primary data-open:bg-surface-tertiary"
          data-open={props.filters.menuFor() === props.column ? "" : undefined}
        >
          <span class="min-w-0 flex-1 truncate">{props.label}</span>
          {sortIcon(props.filters.sortOf(props.column), 14)}
          <Show when={props.column === "region" && props.filters.regionFilter().size > 0}>
            <Filter size={14} aria-label={m.landing_filtered()} class="text-brand" />
          </Show>
        </button>
      }
    >
      <MenuLabel>{m.landing_sort()}</MenuLabel>
      <SortRadios column={props.column} filters={props.filters} />
      <Show when={props.column === "region" && props.filters.regions().length > 0}>
        <RegionFilters filters={props.filters} total={props.total} />
      </Show>
    </Menu>
  </div>
);

interface Held {
  readonly root: string;
  readonly name: string;
}

interface RowActions {
  readonly onDownload: (entry: CatalogueEntry, from: DOMRect) => void;
  readonly heldFor: (entry: CatalogueEntry) => Held | undefined;
  readonly onOpen: (root: string) => void;
}

const DownloadCell = (props: { readonly item: CatalogueRow; readonly actions: RowActions }) => (
  <div role="cell" class="text-end">
    <Show
      when={props.actions.heldFor(props.item.entry)}
      fallback={<DownloadButton item={props.item} onDownload={props.actions.onDownload} />}
    >
      {(held) => (
        <Tooltip label={m.landing_on_this_device_as_name({ name: held().name })}>
          <Button
            variant="link"
            size="flush"
            data-held={held().root}
            onClick={() => props.actions.onOpen(held().root)}
          >
            {m.landing_open()}
          </Button>
        </Tooltip>
      )}
    </Show>
  </div>
);

const DownloadButton = (props: {
  readonly item: CatalogueRow;
  readonly onDownload: (entry: CatalogueEntry, from: DOMRect) => void;
}) => (
  <>
    <Show
      when={props.item.refusal === ""}
      fallback={
        <Tooltip label={props.item.refusal}>
          <Button
            variant="link"
            size="flush"
            aria-disabled="true"
            class="opacity-60"
            icon={<Download size={16} aria-hidden="true" />}
          >
            {m.common_download()}
          </Button>
        </Tooltip>
      }
    >
      {/* Inside the window nothing has been asked of the network, and Cancel is where the
          person's pointer already is: the button they just pressed. */}
      <Show
        when={downloadRuns.of(props.item.entry.id).kind === "pending"}
        fallback={
          <Button
            variant="link"
            size="flush"
            loading={props.item.downloading}
            icon={<Download size={16} aria-hidden="true" />}
            onClick={(event) =>
              props.onDownload(
                props.item.entry,
                (
                  event.currentTarget.closest("[role=row]") ?? event.currentTarget
                ).getBoundingClientRect(),
              )
            }
          >
            {m.common_download()}
          </Button>
        }
      >
        <Button
          variant="link"
          size="flush"
          data-testid="download-cancel"
          icon={<X size={16} aria-hidden="true" />}
          onClick={() => downloadRuns.cancel(props.item.entry.id)}
        >
          {m.common_cancel()}
        </Button>
      </Show>
    </Show>
  </>
);

const CatalogueRowView = (props: {
  readonly item: CatalogueRow;
  readonly index: number;
  readonly actions: RowActions;
}) => (
  <div
    role="row"
    aria-rowindex={props.index + 2}
    data-entry={props.item.entry.id}
    class={cx(
      COLUMNS,
      "border-b border-surface-border py-4 transition-colors hover:bg-surface-secondary",
    )}
  >
    <div role="cell" class="truncate text-on-surface-secondary" title={props.item.entry.code}>
      {props.item.entry.code}
    </div>
    {/* A single word longer than the column breaks rather than running into Region. */}
    <div role="cell" class="min-w-0 break-words">
      <strong class="font-medium text-on-surface-primary">{props.item.name}</strong>
      <Show when={props.item.english !== ""}>
        {/* The gap is a margin, not a space: without this the two names are one unbreakable run. */}
        <wbr />
        <span class="ms-2 text-on-surface-tertiary">{props.item.english}</span>
      </Show>

      <div class="truncate font-mono text-smallest text-on-surface-tertiary">
        {props.item.entry.id}
      </div>
    </div>
    <div role="cell" class="text-on-surface-secondary">
      {props.item.entry.region ?? "—"}
    </div>
    <div role="cell" class="text-on-surface-secondary">
      {formatDate(props.item.updated) || "—"}
    </div>
    <DownloadCell item={props.item} actions={props.actions} />
  </div>
);

type Repos = "consolidated" | "writer" | "gateway";

const CatalogueToolbar = (props: {
  readonly gatewaysOffered: boolean;
  /** Writer repos are for tech and project managers (`techMode`). */
  readonly writerOffered: boolean;
  readonly filters: Filters;
  readonly repos: Repos;
  readonly onRepos: (repos: Repos) => void;
}) => (
  <div class="flex flex-wrap items-center gap-3">
    <PanelHeader title={m.common_projects_available_on_wacs()} />
    <SegmentedControl
      size="md"
      label={m.landing_repos_label()}
      items={[
        { value: "consolidated", label: m.landing_repos_consolidated() },
        ...(props.writerOffered
          ? [{ value: "writer" as const, label: m.landing_repos_writer() }]
          : []),
        ...(props.gatewaysOffered
          ? [{ value: "gateway" as const, label: m.landing_gateway_languages() }]
          : []),
      ]}
      value={props.repos}
      onChange={props.onRepos}
    />
    <Coachmark
      show={onboarding.step("projects") === "search"}
      title={m.onboarding_search_title()}
      body={m.onboarding_search_body()}
      side="bottom"
      class="flex w-full min-w-64 sm:w-auto sm:flex-1"
      testId="onboarding-search"
    >
      <Input
        type="search"
        size="lg"
        wrapperClass="w-full"
        class="w-full"
        icon={<SearchIcon size={20} aria-hidden="true" />}
        aria-label={
          props.repos === "writer"
            ? m.common_search_writer_projects_by_language()
            : m.landing_search_or_link()
        }
        placeholder={
          props.repos === "writer"
            ? m.writer_languages_placeholder()
            : m.landing_search_english_or_axd()
        }
        value={props.filters.query()}
        onInput={(event) => props.filters.setQuery(event.currentTarget.value)}
      />
    </Coachmark>
  </div>
);

const TableHead = (props: {
  readonly filters: Filters;
  readonly count: number;
  readonly total: number;
}) => (
  <div
    role="rowgroup"
    class="scrollbar-subtle shrink-0 overflow-hidden [scrollbar-gutter:stable] border-b border-surface-border"
  >
    <div
      role="row"
      aria-rowindex={1}
      data-catalogue={props.count}
      class={cx(COLUMNS, "text-on-surface-secondary")}
    >
      <For each={SORTABLE}>
        {([column, label]) => (
          <ColumnHeader
            column={column}
            label={label()}
            filters={props.filters}
            total={props.total}
          />
        )}
      </For>
      <div role="columnheader">
        <span class="sr-only">{m.common_download()}</span>
      </div>
    </div>
  </div>
);

const TableBody = (props: {
  readonly filters: Filters;
  readonly onGoOnline: () => void;
  readonly entries: readonly CatalogueEntry[] | undefined;
  readonly virtualRows: readonly { key: string; item: CatalogueRow; estimate: number }[];
  readonly rowIndex: ReadonlyMap<string, number>;
  readonly actions: RowActions;
}) => (
  <VirtualList<CatalogueRow>
    role="rowgroup"
    class="scrollbar-subtle min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]"
    sections={
      props.virtualRows.length > 0 && repositoryUrl(props.filters.query()) === undefined
        ? [{ key: "catalogue", rows: props.virtualRows }]
        : []
    }
    empty={
      <Show
        when={repositoryUrl(props.filters.query())}
        fallback={
          <Show
            when={props.entries}
            fallback={
              <Show
                when={syncStatus.workOffline()}
                fallback={
                  <p class="py-8 text-center text-body text-on-surface-tertiary">
                    {m.landing_loading_projects()}
                  </p>
                }
              >
                <div
                  data-testid="catalogue-offline"
                  class="flex flex-col items-center gap-3 py-8 text-center text-body text-on-surface-tertiary"
                >
                  <p>{m.landing_searching_is_off_while_offline()}</p>
                  <Button variant="secondary" onClick={props.onGoOnline}>
                    {m.landing_go_online()}
                  </Button>
                </div>
              </Show>
            }
          >
            <NoMatch
              query={props.filters.query().trim()}
              regions={[...props.filters.regionFilter()]}
              onDropRegion={(name) => props.filters.toggleRegion(name, false)}
            />
          </Show>
        }
      >
        {(url) => <CloneOffer url={url()} />}
      </Show>
    }
    row={(item) => (
      <CatalogueRowView
        item={item()}
        index={props.rowIndex.get(item().entry.id) ?? 0}
        actions={props.actions}
      />
    )}
  />
);

/**
 * Which repositories a project on this device already tracks, from the
 * projects index's `remotes`: one read for the whole list, again whenever
 * the index changes, never a git open per row.
 */
const createHeldProjects = (services: ReturnType<typeof useShell>["services"]) => {
  const [held, setHeld] = createSignal<ReadonlyMap<string, Held>>(new Map(), {
    name: "catalogueHeld",
  });
  createEffect(
    () => projectIndexRevision(),
    () => {
      const recent = services.settings.get(shellKeys(services.settings).recentProjects);
      void services.run(listProjects(services.projectsRoot, undefined, recent)).then((rows) => {
        setHeld(
          new Map(
            rows.flatMap((row) =>
              row.remotes.map((key) => [key, { root: row.root, name: row.name }] as const),
            ),
          ),
        );
      });
    },
  );
  return held;
};

const downloadReasonFor = (services: ReturnType<typeof useShell>["services"]) => {
  const transport = transportFor(services.settings, services.hostInfo.kind());
  const reachable = (url: string): boolean =>
    services.hostInfo.kind() !== "web" || through(transport, url) !== url;
  return (entry: CatalogueEntry): string => {
    if (entry.gitUrl === "") return m.landing_sample_data_this_row_names();
    if (!reachable(entry.gitUrl)) return m.landing_this_browser_has_no_way();
    return "";
  };
};

export function WacsProjects(props: { readonly downloads: DownloadTracker }) {
  const shell = useShell();
  const { services } = shell;
  const catalogue = catalogueFor(services.settings);
  const gatewaysOffered = services.settings.get(shellKeys(services.settings).showGatewayProjects);
  // Live, so the Writer tutorial can switch tech mode on from this page.
  const techKey = shellKeys(services.settings).techMode;
  const [writerOffered, setWriterOffered] = createSignal(services.settings.get(techKey), {
    name: "catalogueWriterOffered",
  });
  const techChanges = services.runtime.runFork(
    Stream.runForEach(services.settings.changes(techKey), (on) =>
      Effect.sync(() => setWriterOffered(on)),
    ),
  );
  onCleanup(() => {
    Effect.runFork(Fiber.interrupt(techChanges));
  });

  const downloadReason = downloadReasonFor(services);
  const navigate = useNavigate();
  const open = (root: string): void =>
    void navigate({ to: "/project/$slug", params: { slug: shell.slugFor(root) } });

  const { entries, problem } = createCatalogueEntries(services, catalogue);
  const filters = createCatalogueFilters(entries);

  const { rows, rowIndex, virtualRows, codeColumn } = createCatalogueRows(
    entries,
    filters,
    downloadReason,
  );

  const held = createHeldProjects(services);
  const heldFor = (entry: CatalogueEntry): Held | undefined => {
    if (entry.type === "gateway") return undefined;
    const key = sourceKey(entry.gitUrl);
    return key === undefined ? undefined : held().get(key);
  };
  const [repos, setRepos] = createSignal<Repos>("consolidated", { name: "catalogueRepos" });

  const download = (entry: CatalogueEntry, from: DOMRect): void => {
    // Untracked on purpose: a one-time read, not a dependency (Solid 2: STRICT_READ_UNTRACKED).
    const { downloads } = props;
    downloadEntry(services, downloads, entry, from, open);
  };

  return (
    <section class="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      <CatalogueToolbar
        gatewaysOffered={gatewaysOffered}
        writerOffered={writerOffered()}
        filters={filters}
        repos={repos()}
        onRepos={(next) => {
          setRepos(next);
          if (next !== "writer") filters.setKind(next === "gateway" ? "gateway" : "translation");
        }}
      />

      <Show when={repos() === "writer"}>
        <WriterTable
          query={filters.query()}
          class="flex-1"
          onPick={(language) => void navigate({ to: "/migrate", search: { language } })}
        />
      </Show>

      <div
        class={cx("flex min-h-0 min-w-0 flex-1 flex-col gap-3", repos() === "writer" && "hidden")}
      >
        <Show when={problem() !== ""}>
          <p class="rounded-md bg-surface-error px-3 py-2 text-small text-on-surface-error">
            {problem()}
          </p>
        </Show>

        <Card
          padded={false}
          role="table"
          aria-label={m.common_projects_available_on_wacs()}
          aria-rowcount={rows().length + 1}
          class="flex min-h-0 flex-1 flex-col overflow-hidden"
          style={{ "--code-column": codeColumn() }}
        >
          <TableHead filters={filters} count={rows().length} total={(entries() ?? []).length} />
          <TableBody
            filters={filters}
            entries={entries()}
            onGoOnline={() => chooseWorkOffline(services, false)}
            virtualRows={virtualRows()}
            rowIndex={rowIndex()}
            actions={{ onDownload: download, heldFor, onOpen: open }}
          />
        </Card>
      </div>
    </section>
  );
}
