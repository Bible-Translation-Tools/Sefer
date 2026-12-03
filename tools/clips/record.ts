// `pnpm clips [--captions] [video…]` records the tutorial videos: a few
// minutes each, one section of the testing checklist
// (documentation/volunteer-testing.md) each, played in one browser session so
// it runs on from one task to the next. A video is chapters, each opening on
// a title card, and each chapter is clips (clips.ts), which are its
// subchapters. Whatever has to be reset or set up for a chapter happens
// behind its card and is cut, so the card reads as one card across the cut.
//
// What it writes, in documentation/clips/: <video>.mp4, its captions as
// <video>.vtt, and manifest.json, naming the commit each video was recorded
// at, with its chapters, clips and captions on its own timeline. Naming
// videos records only those; the manifest keeps the others.
//
// A video marked `server: "wacs"` runs on a second dev server built the way
// `pnpm dev:wacs` builds it, against the local WACS (`pnpm wacs:up`), which
// must already be running. A chapter's `computer` is a browser of its own (a
// person's own device), so two people can work on one project in one video.
//
// --captions draws each caption on the page as well, for a copy to review or
// send round. Those videos stay in .verify/<runId>/ and never replace the
// kept ones, whose words must stay out of the picture to be translatable.

import { execFileSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

import { type BrowserContext, type Page, chromium } from "playwright";

import { LOCAL_WACS, WEB_TRANSPORT_SPEC } from "../../src/core/remote/channels.ts";
import { freePort, newRun, spawnVite, waitForReady } from "../verify/devServer.ts";
import { clips, videos } from "./clips.ts";
import { type Cue, firstRunShown, hideCard, makeKit, showCard } from "./kit.ts";
import { ensureTeamProject } from "./teamProject.ts";

const VIEWPORT = { width: 1280, height: 800 };
const SETTLE_MS = 800;
const TAIL_MS = 700;

const stamp = (seconds: number): string => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor(ms / 60_000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  const pad = (n: number, w = 2): string => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms % 1000, 3)}`;
};

const vtt = (cues: readonly Cue[]): string =>
  `WEBVTT\n\n${cues.map((c) => `${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join("\n")}`;

const ffmpeg = (args: readonly string[]): void => {
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: "inherit" });
};

interface Span {
  readonly start: number;
  readonly end: number;
}

interface KeptClip extends Span {
  readonly name: string;
  readonly title: string;
  readonly tryAt?: string;
}

interface KeptChapter extends Span {
  readonly title: string;
  readonly clips: readonly KeptClip[];
}

interface Kept {
  readonly name: string;
  readonly title: string;
  readonly commit: string;
  readonly recorded: string;
  readonly length: number;
  readonly chapters: readonly KeptChapter[];
  readonly captions: readonly Cue[];
}

const KEPT_DIR = path.join("documentation", "clips");
const CARD_MS = 2400;
const AFTER_CUT_MS = 400;

// The commit a video shows, so it can be matched to a build. "-dirty" when the
// working tree differs from it.
const commit = (): string => {
  try {
    const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const dirty =
      execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], {
        encoding: "utf8",
      }).trim() !== "";
    return dirty ? `${sha}-dirty` : sha;
  } catch {
    return "unknown";
  }
};

const readManifest = (file: string): Map<string, Kept> => {
  if (!existsSync(file)) return new Map();
  // SAFETY: only this script writes the manifest, in this shape; an older one has no `videos`.
  const parsed = JSON.parse(readFileSync(file, "utf8")) as { videos?: readonly Kept[] };
  return new Map((parsed.videos ?? []).map((video) => [video.name, video]));
};

/** A browser of its own: a person's device, recorded from the moment it opens. */
interface Computer {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly began: number;
}

/** A stretch of one computer's recording that is kept, in seconds from its start. */
interface Stretch {
  readonly computer: string;
  readonly from: number;
  readonly to: number;
}

/** A moment on one computer, placed on the video's timeline once the cuts are known. */
interface Moment {
  readonly computer: string;
  readonly at: number;
}

const byName = new Map(clips.map((clip) => [clip.name, clip]));

const main = async (): Promise<void> => {
  const args = process.argv.slice(2);
  const burn = args.includes("--captions");
  const wanted = args.filter((arg) => arg !== "--captions");
  const unknown = wanted.filter((name) => !videos.some((video) => video.name === name));
  if (unknown.length > 0)
    throw new Error(
      `no video called ${unknown.join(", ")}; have ${videos.map((v) => v.name).join(", ")}`,
    );
  for (const video of videos)
    for (const chapter of video.chapters)
      for (const name of chapter.clips)
        if (!byName.has(name)) throw new Error(`${video.name} names no clip called ${name}`);
  const chosen =
    wanted.length === 0 ? videos : videos.filter((video) => wanted.includes(video.name));

  const root = process.cwd();
  const { runId, runDir } = newRun(root);
  const outDir = burn ? path.join(runDir, "videos") : path.join(root, KEPT_DIR);
  mkdirSync(outDir, { recursive: true });
  const manifestFile = path.join(root, KEPT_DIR, "manifest.json");
  const kept = readManifest(manifestFile);
  const at = commit();

  // One dev server per kind, started the first time a video asks for it.
  const servers = new Map<"fixture" | "wacs", { base: string; child: ChildProcess }>();
  const serverFor = async (kind: "fixture" | "wacs"): Promise<string> => {
    const running = servers.get(kind);
    if (running !== undefined) return running.base;
    if (kind === "wacs") {
      const up = await fetch(`${LOCAL_WACS.contentHost}/api/v1/version`).catch(() => undefined);
      if (up?.ok !== true)
        throw new Error(`no local WACS at ${LOCAL_WACS.contentHost}; run pnpm wacs:up first`);
      await ensureTeamProject();
    }
    const port = await freePort();
    const base = `http://localhost:${String(port)}`;
    const child = spawnVite(
      root,
      port,
      kind === "wacs"
        ? {
            ...process.env,
            VITE_SEFER_CONTENT_HOST: LOCAL_WACS.contentHost,
            VITE_SEFER_CATALOGUE_URL: LOCAL_WACS.catalogueUrl,
            VITE_SEFER_WEB_TRANSPORT: WEB_TRANSPORT_SPEC,
          }
        : process.env,
    );
    servers.set(kind, { base, child });
    await waitForReady(`${base}/dev/fixture`, child);
    return base;
  };
  const browser = await chromium.launch();
  const failed: string[] = [];
  const done: string[] = [];

  try {
    for (const video of chosen) {
      const base = await serverFor(video.server ?? "fixture");
      const rawDir = path.join(runDir, "raw", video.name);
      process.stderr.write(`recording ${video.name}\n`);
      const computers = new Map<string, Computer>();
      const fresh = async (page: Page): Promise<void> => {
        await page.goto(`${base}/projects`);
        await page.getByRole("button", { name: "zip", exact: true }).waitFor();
      };
      const computerFor = async (name: string): Promise<{ computer: Computer; isNew: boolean }> => {
        const known = computers.get(name);
        if (known !== undefined) return { computer: known, isNew: false };
        const context = await browser.newContext({
          viewport: VIEWPORT,
          recordVideo: { dir: rawDir, size: VIEWPORT },
        });
        // The dev server is the only build with the fixture, and it carries the
        // design panel; keep it out of the picture.
        await context.addInitScript(() => {
          const hide = (): void => {
            const style = document.createElement("style");
            style.textContent = "[data-sefer-annotate]{display:none!important}";
            document.head.append(style);
          };
          if (document.head === null) document.addEventListener("DOMContentLoaded", hide);
          else hide();
        });
        // First run's pointers, as the chapter left them (kit.ts, firstRunShown).
        await context.addInitScript(() => {
          if (sessionStorage.getItem("clip-first-run") === "on") return;
          const quiet = (): void => {
            const style = document.createElement("style");
            style.id = "clip-quiet";
            style.textContent = "[data-testid^=onboarding-]{display:none!important}";
            document.head.append(style);
          };
          if (document.head === null) document.addEventListener("DOMContentLoaded", quiet);
          else quiet();
        });
        const began = Date.now();
        const page = await context.newPage();
        await fresh(page);
        await page.waitForTimeout(SETTLE_MS);
        const computer = { context, page, began };
        computers.set(name, computer);
        return { computer, isNew: true };
      };
      const clock = (computer: Computer): number => (Date.now() - computer.began) / 1000;

      const stretches: Stretch[] = [];
      let open: { computer: string; from: number } | undefined;
      const begin = (name: string, from: number): void => {
        open = { computer: name, from };
      };
      const end = (to: number): void => {
        if (open !== undefined && to > open.from) stretches.push({ ...open, to });
        open = undefined;
      };
      const chapterMoments: {
        title: string;
        at: Moment;
        clips: { name: string; at: Moment; end: Moment }[];
        end?: Moment;
      }[] = [];
      const cues: { computer: string; cue: Cue }[] = [];
      let current: string | undefined;

      try {
        for (const [index, chapter] of video.chapters.entries()) {
          const name = chapter.computer ?? "main";
          const { computer, isNew } = await computerFor(name);
          const { page } = computer;
          const first = byName.get(chapter.clips[0] ?? "");
          const big = index === 0 ? video.title : chapter.title;
          const small = index === 0 ? chapter.title : video.title;
          // Another computer: cut to it, card first.
          if (current !== undefined && current !== name && open !== undefined) {
            end(clock(computers.get(current) ?? computer));
          }
          current = name;
          await firstRunShown(page, chapter.firstRun === true);
          await showCard(page, big, small);
          await page.waitForTimeout(150);
          if (open === undefined) begin(name, clock(computer));
          const record: (typeof chapterMoments)[number] = {
            title: chapter.title,
            at: { computer: name, at: clock(computer) },
            clips: [],
          };
          chapterMoments.push(record);
          await page.waitForTimeout(CARD_MS);
          // A computer opened just now is already on a fresh projects page.
          const restart = chapter.continues !== true && !isNew;
          const needsSetup = chapter.continues !== true && first?.setup !== undefined;
          if (restart || needsSetup) {
            end(clock(computer));
            if (restart && !isNew) await fresh(page);
            await first?.setup?.(page);
            await page.waitForTimeout(SETTLE_MS);
            await showCard(page, big, small);
            await page.waitForTimeout(150);
            begin(name, clock(computer));
            await page.waitForTimeout(AFTER_CUT_MS);
          }
          await hideCard(page);
          for (const [at, clipName] of chapter.clips.entries()) {
            const clip = byName.get(clipName);
            if (clip === undefined) continue;
            const from: Moment = { computer: name, at: clock(computer) };
            const clipCues: Cue[] = [];
            const { kit, finish } = makeKit(page, () => clock(computer), clipCues, burn);
            if (at > 0 || chapter.continues === true) await clip.lead?.(kit);
            await clip.run(kit);
            await page.waitForTimeout(TAIL_MS);
            finish();
            for (const cue of clipCues) cues.push({ computer: name, cue });
            record.clips.push({
              name: clipName,
              at: from,
              end: { computer: name, at: clock(computer) },
            });
          }
          record.end = { computer: name, at: clock(computer) };
        }
        const last = computers.get(current ?? "main");
        if (last !== undefined) end(clock(last));
      } catch (error) {
        const page = computers.get(current ?? "main")?.page;
        const shot = path.join(runDir, `${video.name}-failed.png`);
        await page?.screenshot({ path: shot }).catch(() => undefined);
        process.stderr.write(`FAILED ${video.name}: ${String(error)}\n  ${shot}\n`);
        failed.push(video.name);
        for (const { context } of computers.values()) await context.close();
        continue;
      }

      const raws = new Map<string, string>();
      for (const [name, { context, page }] of computers) {
        await context.close();
        const raw = await page.video()?.path();
        if (raw === undefined) throw new Error(`no recording of ${name}`);
        raws.set(name, raw);
      }

      // The timeline: each kept stretch after the last.
      const placed = stretches.map((stretch, i) => ({
        ...stretch,
        offset: stretches.slice(0, i).reduce((sum, s) => sum + (s.to - s.from), 0),
      }));
      const length = placed.reduce((sum, s) => sum + (s.to - s.from), 0);
      const place = (moment: Moment): number => {
        const inside = placed.findLast(
          (s) =>
            s.computer === moment.computer &&
            s.from <= moment.at + 0.001 &&
            moment.at <= s.to + 0.001,
        );
        if (inside !== undefined) return inside.offset + (moment.at - inside.from);
        // In a cut: where the next kept stretch on that computer starts.
        const next = placed.find((s) => s.computer === moment.computer && s.from >= moment.at);
        return next?.offset ?? length;
      };
      const round = (n: number): number => Math.round(n * 1000) / 1000;

      const pieces = placed.map((stretch, i) => {
        const piece = path.join(runDir, `${video.name}-${String(i).padStart(2, "0")}.mp4`);
        ffmpeg([
          "-ss",
          String(stretch.from),
          "-to",
          String(stretch.to),
          "-i",
          raws.get(stretch.computer) ?? "",
          "-c:v",
          "libx264",
          "-preset",
          "slow",
          "-crf",
          "26",
          "-pix_fmt",
          "yuv420p",
          "-r",
          "25",
          "-an",
          piece,
        ]);
        return piece;
      });
      const list = path.join(runDir, `${video.name}-concat.txt`);
      writeFileSync(list, pieces.map((piece) => `file '${piece}'\n`).join(""));
      const joined = path.join(runDir, `${video.name}-joined.mp4`);
      ffmpeg(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", joined]);

      const chapters: KeptChapter[] = chapterMoments.map((chapter, i) => {
        const startAt = place(chapter.at);
        const next = chapterMoments[i + 1];
        const endAt = next === undefined ? length : place(next.at);
        return {
          title: chapter.title,
          start: round(startAt),
          end: round(endAt),
          clips: chapter.clips.map((clip, j) => {
            const meta = byName.get(clip.name);
            const following = chapter.clips[j + 1];
            return {
              name: clip.name,
              title: meta?.title ?? clip.name,
              ...(meta?.tryAt === undefined ? {} : { tryAt: meta.tryAt }),
              // The first clip takes in its chapter's card.
              start: round(j === 0 ? startAt : place(clip.at)),
              end: round(following === undefined ? endAt : place(following.at)),
            };
          }),
        };
      });
      const captions = cues
        .map(({ computer, cue }) => ({
          start: round(place({ computer, at: cue.start })),
          end: round(place({ computer, at: cue.end })),
          text: cue.text,
        }))
        .filter((cue) => cue.end > cue.start);

      // Chapters embedded in the file: one per clip, named with its chapter.
      const meta = path.join(runDir, `${video.name}.ffmeta`);
      writeFileSync(
        meta,
        `;FFMETADATA1\ntitle=${video.title}\n${chapters
          .flatMap((chapter) =>
            chapter.clips.map(
              (clip) =>
                `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${String(Math.round(clip.start * 1000))}\nEND=${String(Math.round(clip.end * 1000))}\ntitle=${chapter.title}: ${clip.title}\n`,
            ),
          )
          .join("")}`,
      );
      ffmpeg([
        "-i",
        joined,
        "-i",
        meta,
        "-map_metadata",
        "1",
        "-map_chapters",
        "1",
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        path.join(outDir, `${video.name}.mp4`),
      ]);
      writeFileSync(path.join(outDir, `${video.name}.vtt`), vtt(captions));
      writeFileSync(
        path.join(outDir, `${video.name}.chapters.vtt`),
        vtt(
          chapters.flatMap((chapter) =>
            chapter.clips.map((clip) => ({
              start: clip.start,
              end: clip.end,
              text: `${chapter.title} › ${clip.title}`,
            })),
          ),
        ),
      );
      if (!burn)
        kept.set(video.name, {
          name: video.name,
          title: video.title,
          commit: at,
          recorded: new Date().toISOString(),
          length: round(length),
          chapters,
          captions,
        });
      done.push(video.name);
    }
  } finally {
    await browser.close();
    for (const { child } of servers.values()) if (child.exitCode === null) child.kill("SIGTERM");
  }

  // The manifest keeps videos.ts's order and drops videos no longer listed.
  const present = videos.flatMap((video) => {
    const entry = kept.get(video.name);
    return entry !== undefined && existsSync(path.join(root, KEPT_DIR, `${video.name}.mp4`))
      ? [{ ...entry, title: video.title }]
      : [];
  });
  if (!burn) writeFileSync(manifestFile, `${JSON.stringify({ videos: present }, undefined, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ runId, outDir, recorded: done, failed })}\n`);
  if (failed.length > 0) process.exitCode = 1;
};

if (import.meta.main) await main();
