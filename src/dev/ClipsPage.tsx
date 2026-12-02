import { getRouteApi, useNavigate } from "@tanstack/solid-router";
import ExternalLink from "lucide-solid/icons/external-link";
import { For, Show, createEffect, createMemo, createSignal, untrack } from "solid-js";

import { ButtonLink, cx } from "#app/ui/primitives";

import manifest from "../../documentation/clips/manifest.json";

/**
 * The recorded clips (`documentation/clips`, `pnpm clips`) as ONE video with
 * a chapter per clip, for a tester to watch a task and then try it. Design
 * builds only: the videos are pulled in here and nowhere else, so production
 * carries none of them.
 *
 * The clips are joined in the browser, not in the repository: each is
 * appended in order to one MediaSource in "sequence" mode, so the video's
 * own scrubber runs across all of them and re-recording one clip changes one
 * file. That needs fragmented MP4, which the recorder writes. "Try it" opens
 * the clip's starting place over the in-memory fixture in a new tab, so the
 * video keeps its place and every try starts from the same text.
 */

const Route = getRouteApi("/tutorial");

const SENTINEL = "__sefer_tutorial_surface__";

/** Every clip is H.264 High 3.2 (the recorder's one encode, tools/clips/record.ts). */
const CODEC = 'video/mp4; codecs="avc1.640020"';

interface Cue {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

interface Clip {
  readonly name: string;
  readonly title: string;
  readonly tryAt?: string;
  readonly captions: readonly Cue[];
}

/** A clip placed on the joined video's timeline. */
interface Placed {
  readonly start: number;
  readonly end: number;
}

const videos = import.meta.glob<string>("../../documentation/clips/*.mp4", {
  query: "?url",
  import: "default",
  eager: true,
});

const videoOf = (name: string): string | undefined =>
  videos[`../../documentation/clips/${name}.mp4`];

const clips: readonly Clip[] = manifest.clips.filter((clip) => videoOf(clip.name) !== undefined);

/**
 * iPhone Safari has no MediaSource, only ManagedMediaSource (iOS 17.1+), the
 * same API where the system decides when to buffer; prefer it where it exists.
 */
// SAFETY: names one optional global; read as possibly undefined and only used when present.
const managed = (globalThis as { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource;
const Source = managed ?? globalThis.MediaSource;

const appended = (buffer: SourceBuffer, bytes: ArrayBuffer): Promise<void> =>
  new Promise((resolve, reject) => {
    buffer.addEventListener("updateend", () => resolve(), { once: true });
    buffer.addEventListener("error", () => reject(new Error("append failed")), { once: true });
    buffer.appendBuffer(bytes);
  });

const clock = (seconds: number): string => {
  const whole = Math.floor(seconds);
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
};

export function ClipsPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [time, setTime] = createSignal(0, { name: "tutorialTime" });
  const [placed, setPlaced] = createSignal<readonly Placed[]>([], { name: "tutorialPlaced" });
  const [failed, setFailed] = createSignal<string | undefined>(undefined, {
    name: "tutorialFailed",
  });
  let video: HTMLVideoElement | undefined;
  let list: HTMLElement | undefined;
  const wanted = untrack(() => search().clip);

  const total = createMemo(() => placed().at(-1)?.end ?? 0, { name: "tutorialTotal" });
  const index = createMemo(
    () => {
      const now = time() + 0.05;
      return Math.max(
        0,
        placed().findLastIndex((clip) => clip.start <= now),
      );
    },
    { name: "tutorialIndex" },
  );
  const current = createMemo(() => clips[index()], { name: "tutorialCurrent" });
  const offset = createMemo(() => placed()[index()]?.start ?? 0, { name: "tutorialOffset" });

  const seek = (to: number): void => {
    if (video === undefined) return;
    video.currentTime = to;
    void video.play();
  };

  const choose = (at: number): void => {
    const clip = clips[at];
    const where = placed()[at];
    if (clip === undefined || where === undefined) return;
    void navigate({ to: "/tutorial", search: { clip: clip.name }, replace: true });
    seek(where.start);
  };

  const join = async (element: HTMLVideoElement): Promise<void> => {
    const source = new Source();
    // ManagedMediaSource plays only with AirPlay off or given another source.
    if (managed !== undefined) element.disableRemotePlayback = true;
    const url = URL.createObjectURL(source);
    element.src = url;
    await new Promise((resolve) => source.addEventListener("sourceopen", resolve, { once: true }));
    URL.revokeObjectURL(url);
    const buffer = source.addSourceBuffer(CODEC);
    buffer.mode = "sequence";
    const track = element.addTextTrack("captions", "English", "en");
    track.mode = "showing";
    // Fetch all at once, append in order: the downloads overlap, the
    // timeline keeps the checklist's order.
    const bytes = clips.map((clip) =>
      fetch(videoOf(clip.name) ?? "").then((response) => response.arrayBuffer()),
    );
    const done: Placed[] = [];
    for (const [at, clip] of clips.entries()) {
      const start = done.at(-1)?.end ?? 0;
      const next = bytes[at];
      if (next === undefined) break;
      await appended(buffer, await next);
      const end = buffer.buffered.end(buffer.buffered.length - 1);
      done.push({ start, end });
      for (const cue of clip.captions) {
        track.addCue(new VTTCue(start + cue.start, Math.min(end, start + cue.end), cue.text));
      }
      setPlaced([...done]);
      if (clip.name === wanted) element.currentTime = start;
    }
    source.endOfStream();
  };

  // Playing through moves down the list; keep the playing chapter in view.
  createEffect(
    () => index(),
    () => {
      list?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
    },
  );

  return (
    <div
      class="grid h-dvh grid-cols-[1fr_22rem] bg-surface-secondary text-on-surface-primary"
      data-tutorial-surface={SENTINEL}
    >
      <main class="flex min-w-0 flex-col gap-3 p-6">
        <h1 class="text-h4 font-semibold">
          {current()?.title}
          <span class="ml-3 text-small font-normal text-on-surface-tertiary">
            {index() + 1} of {clips.length}
          </span>
        </h1>
        <video
          ref={(element) => {
            video = element;
            join(element).catch((error: unknown) => setFailed(String(error)));
          }}
          class="min-h-0 w-full flex-1 rounded-lg bg-black object-contain"
          controls
          playsinline
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
          onSeeked={(event) => setTime(event.currentTarget.currentTime)}
        />
        <Show when={failed()}>
          {(why) => (
            <p class="text-small text-on-surface-error">Could not join the clips: {why()}</p>
          )}
        </Show>
        <div class="flex h-2 gap-px overflow-hidden rounded-full">
          <For each={placed()}>
            {(clip, at) => (
              <button
                type="button"
                tabindex={-1}
                aria-label={clips[at()]?.title}
                class={cx(
                  "h-full",
                  at() === index() ? "bg-on-surface-primary" : "bg-surface-border",
                )}
                style={{ "flex-grow": clip.end - clip.start }}
                title={clips[at()]?.title}
                onClick={() => choose(at())}
              />
            )}
          </For>
        </div>
      </main>
      <nav
        ref={(element) => {
          list = element;
        }}
        aria-label="Chapters"
        class="flex min-h-0 flex-col overflow-y-auto border-l border-surface-border bg-surface-primary"
      >
        <p class="px-3 py-2 text-smallest text-on-surface-tertiary">
          {placed().length < clips.length
            ? `Loading ${String(placed().length)} of ${String(clips.length)}…`
            : `${String(clips.length)} chapters, ${clock(total())}`}
        </p>
        <ol>
          <For each={clips}>
            {(clip, at) => {
              const active = (): boolean => at() === index();
              const where = (): Placed | undefined => placed()[at()];
              return (
                <li class={cx("border-b border-surface-border", active() && "bg-surface-tertiary")}>
                  <div class="flex items-center gap-2 px-3 py-2">
                    <button
                      type="button"
                      class="flex min-w-0 flex-1 items-baseline gap-2 text-left text-small disabled:opacity-50"
                      aria-current={active() ? "true" : undefined}
                      disabled={where() === undefined}
                      onClick={() => choose(at())}
                    >
                      <span class="w-9 shrink-0 text-smallest text-on-surface-tertiary tabular-nums">
                        {clock(where()?.start ?? 0)}
                      </span>
                      <span class={cx("min-w-0 flex-1", active() && "font-semibold")}>
                        {clip.title}
                      </span>
                    </button>
                    <Show
                      when={clip.tryAt}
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
                    <ol class="pb-2 pl-14 pr-3">
                      <For each={clip.captions}>
                        {(cue) => {
                          const on = (): boolean =>
                            time() >= offset() + cue.start && time() < offset() + cue.end;
                          return (
                            <li>
                              <button
                                type="button"
                                class={cx(
                                  "w-full py-0.5 text-left text-smallest",
                                  on() ? "text-on-surface-primary" : "text-on-surface-tertiary",
                                )}
                                onClick={() => seek(offset() + cue.start)}
                              >
                                {cue.text}
                              </button>
                            </li>
                          );
                        }}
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
