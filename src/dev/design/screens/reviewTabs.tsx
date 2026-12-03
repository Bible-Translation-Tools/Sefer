import type { JSX } from "@solidjs/web";
import Check from "lucide-solid/icons/check";
import X from "lucide-solid/icons/x";
import { For, Match, Show, Switch, createSignal } from "solid-js";

import { Button, SegmentedControl } from "#app/ui/primitives";

import type { Screen } from "../screen";

/**
 * Will, 2026-12-03: Review and publish keeps its own panel, the cards beside
 * the text, and that panel gets tabs. The editor and its books sidebar are not
 * touched.
 *
 * - Changes: how many there are, and the cards, as Review has them now.
 * - History: the versions; picking one marks what it changed in the text.
 * - Suggestions: others' to review, and yours, which you can withdraw.
 *
 * Mocked: the lists (we are looking at where they sit, not what they say).
 * Real: the shape of the text, Genesis 1 in the BSB, which is public domain.
 */

type Tab = "changes" | "history" | "suggestions";

interface Mark {
  readonly verse: number;
  readonly removed: string;
  readonly added: string;
}

interface Row {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly marks: readonly Mark[];
  readonly mine?: boolean;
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
    detail: "You · 22 minutes ago · not sent yet",
    marks: [{ verse: 1, removed: "the heavens", added: "the heavens and the earth" }],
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
    title: "“Day one” for “the first day”",
    detail: "From Ana · 1 change",
    marks: [{ verse: 5, removed: "the first day", added: "day one" }],
  },
  {
    id: "s2",
    title: "Smoother wording in the creation days",
    detail: "Yours · sent Dec 2 · waiting for review",
    mine: true,
    marks: [{ verse: 3, removed: "Let there be light", added: "Let light be" }],
  },
];

const rowsOf = (tab: Tab): readonly Row[] => {
  if (tab === "changes") return CHANGES;
  if (tab === "history") return VERSIONS;
  return SUGGESTIONS;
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
        "rounded-md px-2 py-1 text-body leading-relaxed",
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

function RowCard(props: {
  readonly row: Row;
  readonly picked: boolean;
  readonly onPick: () => void;
  readonly children: JSX.Element;
}) {
  return (
    <div
      role="button"
      tabindex={0}
      onClick={() => props.onPick()}
      class={[
        "flex cursor-pointer flex-col gap-1 rounded-lg border px-3 py-2 text-start",
        props.picked
          ? "border-brand bg-surface-primary"
          : "border-surface-border hover:bg-surface-secondary",
      ]}
    >
      <span class="text-small font-medium text-on-surface-primary">{props.row.title}</span>
      <span class="text-smallest text-on-surface-secondary">{props.row.detail}</span>
      <Show when={props.picked}>
        <span class="mt-1 flex flex-wrap gap-2">{props.children}</span>
      </Show>
    </div>
  );
}

function Lead(props: { readonly children: JSX.Element }) {
  return <p class="px-1 pt-1 text-smallest text-on-surface-secondary">{props.children}</p>;
}

export const reviewTabsScreen: Screen = {
  id: "review-tabs",
  title: "Review panel tabs",
  blurb:
    "Review and publish keeps its panel beside the text, now with tabs: Changes, History, Suggestions. Pick a row; it is marked in the text.",
  tweaks: [{ key: "counts", label: "Counts on tabs", kind: "toggle", initial: true }],
  variants: [
    { id: "segmented", label: "Segmented" },
    { id: "underline", label: "Underlined tabs" },
  ],
  view: (props) => {
    const [tab, setTab] = createSignal<Tab>("changes");
    const [picked, setPicked] = createSignal<string | undefined>("c1");
    const choose = (next: Tab): void => {
      setTab(next);
      setPicked(rowsOf(next)[0]?.id);
    };
    const markFor = (verse: number): Mark | undefined =>
      rowsOf(tab())
        .find((row) => row.id === picked())
        ?.marks.find((mark) => mark.verse === verse);
    const counted = (label: string, count: number): string =>
      props.on("counts") ? `${label} ${count}` : label;
    const tabs = (): readonly { readonly value: Tab; readonly label: string }[] => [
      { value: "changes", label: counted("Changes", CHANGES.length) },
      { value: "history", label: "History" },
      { value: "suggestions", label: counted("Suggestions", 1) },
    ];
    const card = (row: Row, actions: JSX.Element): JSX.Element => (
      <RowCard row={row} picked={picked() === row.id} onPick={() => setPicked(row.id)}>
        {actions}
      </RowCard>
    );

    return (
      <div class="flex min-h-[36rem] overflow-hidden rounded-xl border border-surface-border bg-surface-canvas">
        <main class="flex min-w-0 flex-1 justify-center overflow-y-auto p-6">
          <article class="w-full max-w-2xl space-y-1 rounded-xl bg-surface-primary p-8">
            <h2 class="pb-4 text-center text-h3 text-on-surface-primary">Genesis 1</h2>
            <For each={VERSES}>
              {(text, index) => <Verse n={index() + 1} text={text} mark={markFor(index() + 1)} />}
            </For>
          </article>
        </main>
        <aside class="flex w-96 shrink-0 flex-col gap-3 border-s border-surface-border p-3">
          <h1 class="text-h4 font-semibold text-on-surface-primary">Review and publish</h1>
          <Switch>
            <Match when={props.variant() === "underline"}>
              <div role="tablist" class="flex gap-4 border-b border-surface-border">
                <For each={tabs()}>
                  {(item) => (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={tab() === item.value ? "true" : "false"}
                      onClick={() => choose(item.value)}
                      class={[
                        "-mb-px border-b-2 pb-2 text-small",
                        tab() === item.value
                          ? "border-brand text-on-surface-primary"
                          : "border-transparent text-on-surface-secondary hover:text-on-surface-primary",
                      ]}
                    >
                      {item.label}
                    </button>
                  )}
                </For>
              </div>
            </Match>
            <Match when={props.variant() !== "underline"}>
              <SegmentedControl
                label="Review"
                size="sm"
                tone="light"
                items={tabs()}
                value={tab()}
                onChange={choose}
              />
            </Match>
          </Switch>
          <div class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
            <Switch>
              <Match when={tab() === "changes"}>
                <Lead>Your changes since you last saved · Dec 3, 11:40</Lead>
                <For each={CHANGES}>
                  {(row) =>
                    card(
                      row,
                      <>
                        <Button size="sm" variant="secondary" icon={<Check />}>
                          Accept
                        </Button>
                        <Button size="sm" variant="secondary" icon={<X />}>
                          Reject
                        </Button>
                      </>,
                    )
                  }
                </For>
              </Match>
              <Match when={tab() === "history"}>
                <Lead>Pick a version to see what it changed.</Lead>
                <For each={VERSIONS}>
                  {(row) =>
                    card(
                      row,
                      <Button size="sm" variant="secondary">
                        Compare with now
                      </Button>,
                    )
                  }
                </For>
              </Match>
              <Match when={tab() === "suggestions"}>
                <Lead>To review</Lead>
                <For each={SUGGESTIONS.filter((row) => row.mine !== true)}>
                  {(row) =>
                    card(
                      row,
                      <Button size="sm" variant="primary">
                        Review
                      </Button>,
                    )
                  }
                </For>
                <Lead>Yours</Lead>
                <For each={SUGGESTIONS.filter((row) => row.mine === true)}>
                  {(row) =>
                    card(
                      row,
                      <Button size="sm" variant="secondary">
                        Withdraw
                      </Button>,
                    )
                  }
                </For>
              </Match>
            </Switch>
          </div>
          <Show when={tab() === "changes"}>
            <div class="flex gap-2">
              <Button size="md" variant="primary" class="flex-1">
                Save
              </Button>
              <Button size="md" variant="secondary">
                Cancel
              </Button>
            </div>
          </Show>
        </aside>
      </div>
    );
  },
};
