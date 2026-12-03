import type { JSX } from "@solidjs/web";
import BookOpen from "lucide-solid/icons/book-open";
import Check from "lucide-solid/icons/check";
import GitCompare from "lucide-solid/icons/git-compare";
import History from "lucide-solid/icons/history";
import MessageSquare from "lucide-solid/icons/message-square";
import X from "lucide-solid/icons/x";
import { For, Match, Show, Switch, createSignal } from "solid-js";

import { Button, SegmentedControl } from "#app/ui/primitives";

import type { Screen } from "../screen";

/**
 * Will, 2026-12-03 (two Scrawl captures): Review and History read as other
 * places, not as the editor. The question here is structural: the editor's own
 * surface stays where it is, and what is now a screen of its own becomes a tab
 * of the sidebar the books already live in. Picking a change, a version or a
 * suggestion marks it in the text that is already open.
 *
 * Mocked: the lists (we are looking at where they sit, not what they say).
 * Real: the shape of the text, Genesis 1 in the BSB, which is public domain.
 */

type Tab = "books" | "changes" | "history" | "suggestions";

interface Mark {
  readonly verse: number;
  readonly removed?: string;
  readonly added?: string;
}

interface Row {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly marks: readonly Mark[];
}

const VERSES: readonly string[] = [
  "In the beginning God created the heavens and the earth.",
  "Now the earth was formless and void, and darkness was over the surface of the deep. And the Spirit of God was hovering over the surface of the waters.",
  "And God said, “Let there be light,” and there was light.",
  "And God saw that the light was good, and He separated the light from the darkness.",
  "God called the light “day,” and the darkness He called “night.” And there was evening, and there was morning—the first day.",
];

const CHANGES: readonly Row[] = [
  {
    id: "c1",
    title: "You · Genesis 1:2",
    detail: "Replace “formless and void” with “without form and empty”",
    marks: [{ verse: 2, removed: "formless and void", added: "without form and empty" }],
  },
  {
    id: "c2",
    title: "You · Genesis 1:4",
    detail: "Replace “separated” with “divided”",
    marks: [{ verse: 4, removed: "separated", added: "divided" }],
  },
];

const VERSIONS: readonly Row[] = [
  {
    id: "v1",
    title: "Edited Genesis",
    detail: "You · 22 minutes ago",
    marks: [{ verse: 1, removed: "heavens", added: "heavens" }],
  },
  {
    id: "v2",
    title: "Checked chapter 1",
    detail: "Ana · Dec 2",
    marks: [{ verse: 5, removed: "evening", added: "evening" }],
  },
  { id: "v3", title: "Imported", detail: "Sefer · Nov 28", marks: [] },
];

const SUGGESTIONS: readonly Row[] = [
  {
    id: "s1",
    title: "From Ana · 2 changes",
    detail: "“Smoother wording in the creation days”",
    marks: [
      { verse: 3, removed: "Let there be light", added: "Let light be" },
      { verse: 5, removed: "the first day", added: "day one" },
    ],
  },
];

const TABS = [
  { value: "books", label: "Books", icon: <BookOpen aria-hidden="true" /> },
  { value: "changes", label: "Changes", icon: <GitCompare aria-hidden="true" /> },
  { value: "history", label: "History", icon: <History aria-hidden="true" /> },
  { value: "suggestions", label: "Suggestions", icon: <MessageSquare aria-hidden="true" /> },
] as const;

const rowsOf = (tab: Tab): readonly Row[] => {
  if (tab === "changes") return CHANGES;
  if (tab === "history") return VERSIONS;
  if (tab === "suggestions") return SUGGESTIONS;
  return [];
};

/** One verse, with the picked row's change drawn in it: struck out, then the new words. */
function Verse(props: { readonly n: number; readonly text: string; readonly mark?: Mark }) {
  const parts = (): readonly [string, string] | undefined => {
    const removed = props.mark?.removed;
    if (removed === undefined) return undefined;
    const at = props.text.indexOf(removed);
    return at < 0 ? undefined : [props.text.slice(0, at), props.text.slice(at + removed.length)];
  };
  return (
    <p
      class={[
        "rounded-md px-2 py-1 font-serif text-body leading-relaxed",
        props.mark === undefined ? "" : "bg-brand-light/40",
      ]}
    >
      <sup class="me-1 text-smallest text-on-surface-tertiary">{props.n}</sup>
      <Show when={parts()} fallback={props.text}>
        {(around) => (
          <>
            {around()[0]}
            <Show when={props.mark?.removed !== props.mark?.added}>
              <del class="text-on-surface-error">{props.mark?.removed}</del>{" "}
            </Show>
            <ins class="text-brand no-underline">{props.mark?.added}</ins>
            {around()[1]}
          </>
        )}
      </Show>
    </p>
  );
}

function RowList(props: {
  readonly tab: Tab;
  readonly picked: string | undefined;
  readonly onPick: (id: string) => void;
}) {
  return (
    <div class="flex flex-col gap-2">
      <Show when={props.tab === "changes"}>
        <p class="px-1 text-smallest text-on-surface-secondary">
          Your changes since you last saved · Dec 3, 11:40
        </p>
      </Show>
      <For each={rowsOf(props.tab)}>
        {(row) => (
          <button
            type="button"
            onClick={() => props.onPick(row.id)}
            class={[
              "flex flex-col gap-1 rounded-lg border px-3 py-2 text-start",
              props.picked === row.id
                ? "border-brand bg-surface-primary"
                : "border-surface-border hover:bg-surface-secondary",
            ]}
          >
            <span class="text-small font-medium text-on-surface-primary">{row.title}</span>
            <span class="text-smallest text-on-surface-secondary">{row.detail}</span>
            <Show when={props.tab === "changes" && props.picked === row.id}>
              <span class="mt-1 flex gap-2">
                <Button size="sm" variant="secondary" icon={<Check />}>
                  Accept
                </Button>
                <Button size="sm" variant="secondary" icon={<X />}>
                  Reject
                </Button>
              </span>
            </Show>
          </button>
        )}
      </For>
      <Show when={props.tab === "changes"}>
        <Button size="md" variant="primary" class="mt-2">
          Save
        </Button>
      </Show>
    </div>
  );
}

function Books(): JSX.Element {
  return (
    <div class="flex flex-col gap-1 text-small">
      <span class="px-1 pt-1 text-smallest text-on-surface-tertiary">Old Testament</span>
      <For each={["Genesis", "Exodus", "Leviticus", "Numbers"]}>
        {(name, index) => (
          <span
            class={[
              "rounded-md px-2 py-1",
              index() === 0 ? "bg-brand-light text-brand" : "text-on-surface-primary",
            ]}
          >
            {name}
          </span>
        )}
      </For>
    </div>
  );
}

export const sidebarTabsScreen: Screen = {
  id: "sidebar-tabs",
  title: "Editor sidebar tabs",
  blurb:
    "Review, History and Suggestions as tabs beside the books, so the editor never goes away. Pick a row; it is marked in the text.",
  tweaks: [
    {
      key: "width",
      label: "Sidebar",
      kind: "choice",
      options: ["narrow", "wide"],
      initial: "wide",
    },
  ],
  variants: [
    { id: "tabs", label: "Tabs on top" },
    { id: "rail", label: "Icon rail" },
  ],
  view: (props) => {
    const [tab, setTab] = createSignal<Tab>("changes");
    const [picked, setPicked] = createSignal<string | undefined>("c1");
    const choose = (next: Tab): void => {
      setTab(next);
      setPicked(rowsOf(next)[0]?.id);
    };
    const marks = (): readonly Mark[] =>
      rowsOf(tab()).find((row) => row.id === picked())?.marks ?? [];
    const markFor = (verse: number): Mark | undefined =>
      marks().find((mark) => mark.verse === verse);
    const width = () => (props.tweak("width") === "narrow" ? "w-64" : "w-80");

    return (
      <div class="flex min-h-[36rem] overflow-hidden rounded-xl border border-surface-border bg-surface-canvas">
        <Show when={props.variant() === "rail"}>
          <nav
            class="flex flex-col gap-1 border-e border-surface-border p-1.5"
            aria-label="Sidebar"
          >
            <For each={TABS}>
              {(item) => (
                <button
                  type="button"
                  title={item.label}
                  aria-pressed={tab() === item.value ? "true" : "false"}
                  onClick={() => choose(item.value)}
                  class={[
                    "grid size-9 place-items-center rounded-lg [&>svg]:size-5",
                    tab() === item.value
                      ? "bg-brand-light text-brand"
                      : "text-on-surface-secondary hover:bg-surface-secondary",
                  ]}
                >
                  {item.icon}
                </button>
              )}
            </For>
          </nav>
        </Show>
        <aside class={["flex shrink-0 flex-col gap-3 border-e border-surface-border p-3", width()]}>
          <Show when={props.variant() !== "rail"}>
            <SegmentedControl
              label="Sidebar"
              size="sm"
              tone="light"
              items={TABS.map((item) => ({ value: item.value, label: item.label }))}
              value={tab()}
              onChange={choose}
            />
          </Show>
          <div class="min-h-0 flex-1 overflow-y-auto">
            <Switch>
              <Match when={tab() === "books"}>
                <Books />
              </Match>
              <Match when={tab() !== "books"}>
                <RowList tab={tab()} picked={picked()} onPick={setPicked} />
              </Match>
            </Switch>
          </div>
        </aside>
        <main class="flex min-w-0 flex-1 justify-center overflow-y-auto p-6">
          <article class="w-full max-w-2xl space-y-1 rounded-xl bg-surface-primary p-8">
            <h2 class="pb-4 text-center font-serif text-h3 text-on-surface-primary">Genesis 1</h2>
            <For each={VERSES}>
              {(text, index) => <Verse n={index() + 1} text={text} mark={markFor(index() + 1)} />}
            </For>
          </article>
        </main>
      </div>
    );
  },
};
