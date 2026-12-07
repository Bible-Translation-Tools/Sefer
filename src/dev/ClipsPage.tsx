import { getRouteApi, useNavigate } from "@tanstack/solid-router";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";

import { Kbd, cx, useShortcut } from "#app/ui/primitives";

import manifest from "../../documentation/clips/manifest.json";

/**
 * The tutorial videos (`documentation/clips`, `pnpm clips`): a few minutes
 * each, one section of the testing checklist each, with chapters and, inside
 * them, a clip per task. Design builds only: the videos are pulled in here and
 * nowhere else, so production carries none of them.
 *
 * The chapter list beside the video jumps to a chapter or a clip. Space plays
 * and pauses, and the arrow keys jump five seconds, repeating while held.
 */

const Route = getRouteApi("/tutorial");

const SENTINEL = "__sefer_tutorial_surface__";

interface Span {
  readonly start: number;
  readonly end: number;
}

interface Clip extends Span {
  readonly name: string;
  readonly title: string;
}

interface Chapter extends Span {
  readonly title: string;
  readonly clips: readonly Clip[];
}

interface Cue extends Span {
  readonly text: string;
}

interface Video {
  readonly name: string;
  readonly title: string;
  readonly length: number;
  readonly chapters: readonly Chapter[];
  readonly captions: readonly Cue[];
}

const files = import.meta.glob<string>("../../documentation/clips/*.mp4", {
  query: "?url",
  import: "default",
  eager: true,
});

const fileOf = (name: string): string | undefined => files[`../../documentation/clips/${name}.mp4`];

const videos: readonly Video[] = manifest.videos.filter(
  (video) => fileOf(video.name) !== undefined,
);

const clock = (seconds: number): string => {
  const whole = Math.floor(seconds);
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
};

const JUMP_SECONDS = 5;

const within = (span: Span, at: number): boolean => span.start <= at && at < span.end;

export function ClipsPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [time, setTime] = createSignal(0, { name: "tutorialTime" });
  let element: HTMLVideoElement | undefined;

  const video = createMemo(() => videos.find((one) => one.name === search().clip) ?? videos[0], {
    name: "tutorialVideo",
  });
  const now = (): number => time() + 0.05;

  const seek = (to: number): void => {
    if (element === undefined) return;
    element.currentTime = to;
    void element.play();
  };

  const nudge = (by: number): void => {
    if (element === undefined) return;
    element.currentTime = Math.min(Math.max(element.currentTime + by, 0), element.duration || 0);
  };

  const toggle = (): void => {
    if (element === undefined) return;
    if (element.paused) void element.play();
    else element.pause();
  };

  useShortcut("space", toggle, { description: "Play or pause" });
  useShortcut("left", () => nudge(-JUMP_SECONDS), { repeat: true, description: "Back 5 seconds" });
  useShortcut("right", () => nudge(JUMP_SECONDS), {
    repeat: true,
    description: "Forward 5 seconds",
  });

  const choose = (name: string): void => {
    void navigate({ to: "/tutorial", search: { clip: name }, replace: true });
    setTime(0);
  };

  // A new video gets its own captions: the cues are in the manifest, not a file.
  createEffect(
    () => video(),
    (shown) => {
      if (element === undefined || shown === undefined) return;
      for (const old of element.textTracks) old.mode = "disabled";
      const track = element.addTextTrack("captions", "English", "en");
      for (const cue of shown.captions) track.addCue(new VTTCue(cue.start, cue.end, cue.text));
      track.mode = "showing";
    },
  );

  return (
    <div
      class="flex h-dvh gap-4 overflow-hidden bg-surface-secondary px-6 py-4 text-on-surface-primary"
      data-tutorial-surface={SENTINEL}
    >
      <div class="flex min-w-0 flex-1 flex-col gap-3">
        <nav aria-label="Videos" class="flex shrink-0 gap-2 overflow-x-auto">
          <For each={videos}>
            {(one) => (
              <button
                type="button"
                aria-current={one.name === video()?.name ? "page" : undefined}
                class={cx(
                  "shrink-0 rounded-lg border px-3 py-1.5 text-small",
                  one.name === video()?.name
                    ? "border-on-surface-primary bg-surface-primary font-semibold"
                    : "border-surface-border bg-surface-primary/60",
                )}
                onClick={() => choose(one.name)}
              >
                {one.title}
                <span class="ml-2 text-smallest text-on-surface-tertiary tabular-nums">
                  {clock(one.length)}
                </span>
              </button>
            )}
          </For>
        </nav>
        <Show when={video()} fallback={<p class="text-small">No videos recorded yet.</p>}>
          {(shown) => (
            <video
              ref={(el) => {
                element = el;
              }}
              src={fileOf(shown().name)}
              class="min-h-0 w-full flex-1 rounded-lg bg-black object-contain"
              controls
              playsinline
              onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
              onSeeked={(event) => setTime(event.currentTarget.currentTime)}
            />
          )}
        </Show>
        <p class="flex shrink-0 items-center gap-4 text-smallest text-on-surface-tertiary">
          <span class="flex items-center gap-1.5">
            <Kbd>Space</Kbd> play or pause
          </span>
          <span class="flex items-center gap-1.5">
            <Kbd>←</Kbd>
            <Kbd>→</Kbd> 5 seconds back or forward, held to keep going
          </span>
        </p>
      </div>
      <nav aria-label="Chapters" class="w-80 shrink-0 overflow-y-auto">
        <ol class="flex flex-col gap-3">
          <For each={video()?.chapters ?? []}>
            {(chapter) => (
              <li class="flex flex-col gap-1">
                <button
                  type="button"
                  class={cx(
                    "flex items-baseline gap-2 text-left text-small font-semibold",
                    within(chapter, now())
                      ? "text-on-surface-primary"
                      : "text-on-surface-secondary",
                  )}
                  onClick={() => seek(chapter.start)}
                >
                  <span class="text-smallest font-normal text-on-surface-tertiary tabular-nums">
                    {clock(chapter.start)}
                  </span>
                  {chapter.title}
                </button>
                <ol class="flex flex-col gap-1 border-l border-surface-border pl-3">
                  <For each={chapter.clips}>
                    {(clip) => (
                      <li
                        class={cx(
                          "rounded-md px-2 py-1",
                          within(clip, now()) && "bg-surface-primary",
                        )}
                      >
                        <button
                          type="button"
                          class="flex items-baseline gap-2 text-left text-small"
                          aria-current={within(clip, now()) ? "true" : undefined}
                          onClick={() => seek(clip.start)}
                        >
                          <span class="text-smallest text-on-surface-tertiary tabular-nums">
                            {clock(clip.start)}
                          </span>
                          {clip.title}
                        </button>
                      </li>
                    )}
                  </For>
                </ol>
              </li>
            )}
          </For>
        </ol>
      </nav>
    </div>
  );
}
