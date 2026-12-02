import { createFileRoute, redirect, useNavigate } from "@tanstack/solid-router";
import SearchIcon from "lucide-solid/icons/search";
import { Show, createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";
import { useShell } from "#app/ProjectContext";
import { createExcerptFeed, excerptCard, ExcerptList } from "#app/ui/excerpts";
import { createFindBooks } from "#app/ui/find/createFindBooks";
import { createFindCursor } from "#app/ui/find/createFindCursor";
import { createFindExpect } from "#app/ui/find/createFindExpect";
import { createFindMatches } from "#app/ui/find/createFindMatches";
import { createFindPairing } from "#app/ui/find/createFindPairing";
import { createFindQuery } from "#app/ui/find/createFindQuery";
import { createFindResults } from "#app/ui/find/createFindResults";
import { createFindSearch } from "#app/ui/find/createFindSearch";
import { createFindSources } from "#app/ui/find/createFindSources";
import { createFindTriggers } from "#app/ui/find/createFindTriggers";
import { FindExpectCard } from "#app/ui/find/FindExpectCard";
import { FindScopeRow } from "#app/ui/find/FindScopeRow";
import { FindSearchBar } from "#app/ui/find/FindSearchBar";
import type { FindSearch, Scope } from "#app/ui/find/helpers";
import { replaceMatch } from "#app/ui/find/replace";
import type { CardAction } from "#app/ui/multibuffer/CardAction";
import { Card, EmptyState, Input, PanelHeader } from "#app/ui/primitives";
import { ShellGate } from "#app/ui/ShellGate";
import type { Excerpt } from "#core/excerpts/excerpts";
import type * as Search from "#core/search/search";

type Params = ReturnType<typeof Route.useSearch>;

function createFindModel(
  shell: ReturnType<typeof useShell>,
  navigate: ReturnType<typeof useNavigate>,
  params: Params,
) {
  const scope = (): Scope => params().scope ?? "project";
  const asked = (): string => params().q ?? "";

  const updateSearch = (next: FindSearch): void => {
    void navigate({
      to: "/project/$slug/find",
      params: { slug: shell.slug() },
      search: { ...params(), ...next },
      replace: true,
    });
  };

  const query = createFindQuery(asked);
  const results = createFindResults();
  const sources = createFindSources(shell);
  const books = createFindBooks({ shell, scope, markup: query.markup });
  const search = createFindSearch({ shell, scope, query, results, sources, books });
  const { commit } = createFindTriggers({
    asked,
    scope,
    query,
    books,
    sources,
    run: search.run,
    updateSearch,
  });
  const expect = createFindExpect({
    shell,
    params,
    scope,
    results,
    sources,
    updateSearch,
  });
  const { feedHits } = createFindMatches({ scope, results, sources, expect });

  const feed = createExcerptFeed({
    hits: feedHits,
    name: "find",
    onEdited: () => {
      void search.run();
    },
    retake: (bookId) => search.retake(bookId),
  });

  const { feedPairedOf } = createFindPairing({ shell, scope, results, sources });
  const { cursorSid, cursorAt, step } = createFindCursor({ results, feedHits, feed });

  const mode = (): "regular" | "usfm" => (shell.mode() === "usfm" ? "usfm" : "regular");

  // The default replace term: nothing changes until a result's own Replace is clicked.
  const [replacement, setReplacement] = createSignal("", { name: "findReplacement" });
  const replaces = (): boolean => scope() !== "reference";
  // One click replaces the card's first remaining match, in reading order;
  // the card stays while it has more and drops out after its last.
  const replaceResult = (excerpt: Excerpt): void => {
    const first = results
      .hits()
      .filter(
        (hit) =>
          hit.bookId === excerpt.bookId &&
          excerpt.hits.some((own) => own.from === hit.from && own.to === hit.to),
      )
      .reduce<Search.Hit | undefined>(
        (earliest, hit) => (earliest === undefined || hit.from < earliest.from ? hit : earliest),
        undefined,
      );
    if (
      first !== undefined &&
      replaceMatch(shell, first, replacement(), () => search.retake(excerpt.bookId))
    )
      search.retake(excerpt.bookId);
  };
  const replaceActions = (excerpt: Excerpt): readonly CardAction[] =>
    replacement() === "" || !replaces()
      ? []
      : [
          {
            kind: "button",
            id: "replace",
            label: m.find_replace_with_term({ replacement: replacement() }),
            emphasis: "secondary",
            onPress: () => replaceResult(excerpt),
          },
        ];

  // The key terms card: one click edits in place, the gutter widens the
  // context (from the "Context around a result" setting) up to the chapter,
  // and the title opens the place in the editor.
  const card = excerptCard(
    { kind: "chapter", from: feed.initial, step: feed.expand },
    { kind: "editor", to: feed.openInEditor },
    { edit: { kind: "direct" }, actions: replaceActions },
  );

  return {
    shell,
    params,
    scope,
    asked,
    updateSearch,
    query,
    results,
    sources,
    books,
    replacement,
    setReplacement,
    replaces,
    commit,
    expect,
    feedHits,
    feed,
    feedPairedOf,
    cursorSid,
    cursorAt,
    step,
    mode,
    card,
  };
}

type FindModel = ReturnType<typeof createFindModel>;

function FindControls(props: { readonly model: FindModel }) {
  return (
    <Card>
      <div class="flex flex-col gap-3">
        <FindSearchBar query={props.model.query} commit={props.model.commit} />
        <Show when={props.model.replaces()}>
          <Input
            data-testid="find-replacement"
            aria-label={m.find_replace_with()}
            placeholder={m.find_replace_placeholder()}
            value={props.model.replacement()}
            onInput={(event) => props.model.setReplacement(event.currentTarget.value)}
          />
        </Show>
        <FindScopeRow
          shell={props.model.shell}
          scope={props.model.scope}
          updateSearch={props.model.updateSearch}
          books={props.model.books}
          sources={props.model.sources}
          expect={props.model.expect}
          results={props.model.results}
          feedHits={props.model.feedHits}
          step={props.model.step}
        />
      </div>
    </Card>
  );
}

function FindNotices(props: { readonly model: FindModel }) {
  return (
    <>
      <Show when={props.model.scope() === "reference" && props.model.expect.expectShown()}>
        <FindExpectCard
          params={props.model.params}
          updateSearch={props.model.updateSearch}
          expect={props.model.expect}
        />
      </Show>

      <Show when={props.model.results.problem() !== ""}>
        <p class="rounded-md bg-surface-error px-4 py-3 text-small text-on-surface-error">
          {props.model.results.problem()}
        </p>
      </Show>
    </>
  );
}

function FindResultsList(props: { readonly model: FindModel }) {
  return (
    <ExcerptList
      goneLabel={m.find_no_longer_matches()}
      resultsKey={props.model.asked()}
      groups={props.model.feed.groups()}
      views={props.model.feed.views}
      outline={props.model.feed.outline()}
      card={props.model.card}
      seat={props.model.feed.seat}
      seatedOf={props.model.feed.seatedOf}
      shownOf={props.model.feed.shownOf}
      analyze={props.model.feed.analyze}
      onEdited={props.model.feed.edited}
      focus={props.model.cursorSid()}
      activeHit={props.model.cursorAt()}
      mode={props.model.mode()}
      pairedOf={props.model.feedPairedOf()}
      empty={
        <EmptyState
          icon={<SearchIcon size={22} />}
          title={
            props.model.feedHits().length === 0 && props.model.query.text() !== ""
              ? m.find_no_matches()
              : m.find_nothing_searched_yet()
          }
          description={
            props.model.scope() === "reference"
              ? m.find_searching_count_reference_books({
                  count: props.model.sources.bound().ids.length,
                })
              : m.find_results_are_grouped_by_verse()
          }
        />
      }
    />
  );
}

function Find() {
  const shell = useShell();
  const navigate = useNavigate();
  const params = Route.useSearch();
  const model = createFindModel(shell, navigate, params);

  return (
    <main class="flex h-full min-w-0 flex-col gap-4 p-6">
      <PanelHeader title={m.common_find()} />

      <Show
        when={shell.project()}
        fallback={
          <p class="text-small text-on-surface-tertiary">{m.common_open_a_project_first()}</p>
        }
      >
        <FindControls model={model} />
        <FindNotices model={model} />
        <FindResultsList model={model} />
      </Show>
    </main>
  );
}

export const Route = createFileRoute("/_app/project/$slug/find")({
  validateSearch: (search: Record<string, unknown>): FindSearch => ({
    ...(typeof search["q"] === "string" && search["q"] !== "" ? { q: search["q"] } : {}),
    ...(search["scope"] === "book" ||
    search["scope"] === "ot" ||
    search["scope"] === "nt" ||
    search["scope"] === "custom" ||
    search["scope"] === "reference"
      ? { scope: search["scope"] }
      : {}),
    ...((typeof search["expect"] === "string" && search["expect"] !== "") ||
    typeof search["expect"] === "number"
      ? { expect: String(search["expect"]) }
      : {}),
    ...(search["show"] === "with" || search["show"] === "all" || search["show"] === "without"
      ? { show: search["show"] }
      : {}),
  }),
  beforeLoad: ({ location, params }) => {
    if (new URLSearchParams(location.searchStr).get("mode") === "stet")
      throw redirect({ to: "/project/$slug/terms", params: { slug: params.slug }, search: {} });
  },
  head: () => ({ meta: [{ title: m.page_title({ page: m.common_find() }) }] }),
  component: () => <ShellGate>{() => <Find />}</ShellGate>,
});
