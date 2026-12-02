import { getRouteApi, useNavigate } from "@tanstack/solid-router";
import ExternalLink from "lucide-solid/icons/external-link";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";

import { ButtonLink, cx } from "#app/ui/primitives";

import manifest from "../../documentation/clips/manifest.json";

/**
 * The recorded clips (`documentation/clips`, `pnpm clips`) as one video with
 * chapters, for a tester to watch a task and then try it. Design builds only:
 * the videos are pulled in here and nowhere else, so production carries none
 * of them. Each chapter is its own file, played in the checklist's order; one
 * ending starts the next. "Try it" opens the clip's starting place over the
 * in-memory fixture in a new tab, so the video keeps its place and every try
 * starts from the same text.
 */

const Route = getRouteApi("/tutorial");

const SENTINEL = "__sefer_tutorial_surface__";

interface Cue {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

interface Chapter {
  readonly name: string;
  readonly title: string;
  readonly tryAt?: string;
  readonly captions: readonly Cue[];
}

const videos = import.meta.glob<string>("../../documentation/clips/*.mp4", {
  query: "?url",
  import: "default",
  eager: true,
});

const videoOf = (name: string): string | undefined =>
  videos[`../../documentation/clips/${name}.mp4`];

const chapters: readonly Chapter[] = manifest.clips.filter(
  (clip) => videoOf(clip.name) !== undefined,
);

const seconds = (chapter: Chapter): number => Math.round(chapter.captions.at(-1)?.end ?? 0);

export function ClipsPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [time, setTime] = createSignal(0, { name: "clipTime" });
  let video: HTMLVideoElement | undefined;
  // Where the next clip should start once its file has loaded; undefined on
  // the first load, so the page never plays by itself.
  let pendingStart: number | undefined;

  const index = createMemo(
    () =>
      Math.max(
        0,
        chapters.findIndex((chapter) => chapter.name === search().clip),
      ),
    { name: "clipIndex" },
  );
  const current = createMemo(() => chapters[index()], { name: "clipCurrent" });
  const caption = createMemo(
    () => current()?.captions.find((cue) => cue.start <= time() && time() < cue.end)?.text,
    { name: "clipCaption" },
  );

  let list: HTMLElement | undefined;
  // Playing through moves down the list; keep the playing chapter in view.
  createEffect(
    () => index(),
    () => {
      list?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
    },
  );

  const choose = (at: number, from = 0): void => {
    const chapter = chapters[at];
    if (chapter === undefined) return;
    setTime(from);
    if (at === index() && video !== undefined) {
      video.currentTime = from;
      void video.play();
      return;
    }
    pendingStart = from;
    void navigate({ to: "/tutorial", search: { clip: chapter.name }, replace: true });
  };

  return (
    <div
      class="grid h-dvh grid-cols-[1fr_22rem] bg-surface-secondary text-on-surface-primary"
      data-tutorial-surface={SENTINEL}
    >
      <main class="flex min-w-0 flex-col gap-3 p-6">
        <h1 class="text-h4 font-semibold">{current()?.title}</h1>
        <div class="relative min-h-0 flex-1">
          <video
            ref={(element) => {
              video = element;
            }}
            class="size-full rounded-lg bg-black object-contain"
            src={videoOf(current()?.name ?? "")}
            controls
            playsinline
            onLoadedMetadata={(event) => {
              if (pendingStart === undefined) return;
              event.currentTarget.currentTime = pendingStart;
              pendingStart = undefined;
              void event.currentTarget.play();
            }}
            onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
            onEnded={() => choose(index() + 1)}
          />
          <Show when={caption()}>
            {(text) => (
              <p class="pointer-events-none absolute inset-x-0 bottom-16 mx-auto w-fit max-w-[80%] rounded-md bg-black/75 px-3 py-1.5 text-center text-white">
                {text()}
              </p>
            )}
          </Show>
        </div>
        <p class="text-small text-on-surface-tertiary">
          Chapter {index() + 1} of {chapters.length}. Recorded on the fixture projects; captions are
          the clip's own (`documentation/clips/{current()?.name}.vtt`).
        </p>
      </main>
      <nav
        ref={(element) => {
          list = element;
        }}
        aria-label="Chapters"
        class="flex min-h-0 flex-col overflow-y-auto border-l border-surface-border bg-surface-primary"
      >
        <ol>
          <For each={chapters}>
            {(chapter, at) => {
              const active = (): boolean => at() === index();
              return (
                <li class={cx("border-b border-surface-border", active() && "bg-surface-tertiary")}>
                  <div class="flex items-center gap-2 px-3 py-2">
                    <button
                      type="button"
                      class="flex min-w-0 flex-1 items-baseline gap-2 text-left text-small"
                      aria-current={active() ? "true" : undefined}
                      onClick={() => choose(at())}
                    >
                      <span class="w-5 shrink-0 text-smallest text-on-surface-tertiary">
                        {at() + 1}
                      </span>
                      <span class={cx("min-w-0 flex-1", active() && "font-semibold")}>
                        {chapter.title}
                      </span>
                      <span class="text-smallest text-on-surface-tertiary">
                        {seconds(chapter)} s
                      </span>
                    </button>
                    <Show
                      when={chapter.tryAt}
                      fallback={
                        <span
                          class="text-smallest text-on-surface-tertiary"
                          title="Needs the local WACS (pnpm wacs:up)"
                        >
                          WACS
                        </span>
                      }
                    >
                      {(path) => (
                        <ButtonLink
                          size="sm"
                          href={`${path()}?fixture=1`}
                          target="_blank"
                          rel="noopener"
                          icon={<ExternalLink />}
                        >
                          Try it
                        </ButtonLink>
                      )}
                    </Show>
                  </div>
                  <Show when={active()}>
                    <ol class="pb-2 pl-10 pr-3">
                      <For each={chapter.captions}>
                        {(cue) => (
                          <li>
                            <button
                              type="button"
                              class={cx(
                                "w-full py-0.5 text-left text-smallest",
                                cue.text === caption()
                                  ? "text-on-surface-primary"
                                  : "text-on-surface-tertiary",
                              )}
                              onClick={() => choose(at(), cue.start)}
                            >
                              {cue.text}
                            </button>
                          </li>
                        )}
                      </For>
                    </ol>
                  </Show>
                </li>
              );
            }}
          </For>
        </ol>
      </nav>
    </div>
  );
}
