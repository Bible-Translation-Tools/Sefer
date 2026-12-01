// `pnpm clips [--captions] [name…]` records short clips of the real app and
// stitches them into one video with chapters. Every clip starts from the same
// place — a fresh browser context on the fixture's projects page — so one
// clip can be recorded again on its own and dropped back in. Loading is
// trimmed off the front, so a clip opens on a settled page.
//
// The kept clips live in documentation/clips/: <name>.mp4, its captions as
// <name>.vtt, and manifest.json naming the commit each clip was recorded at.
// Naming clips records only those; the stitch always takes every kept clip,
// in the order clips.ts lists them. The stitched full.mp4 (chapters
// embedded), full.vtt and chapters.vtt go to .verify/<runId>/, since they
// are rebuilt from the clips at any time.
//
// --captions draws each caption on the page as well, for a copy to review or
// send round. Those clips stay in .verify/<runId>/ and never replace the kept
// ones, whose words must stay out of the picture to be translatable.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

import { chromium } from "playwright";

import { freePort, newRun, spawnVite, waitForReady } from "../verify/devServer.ts";
import { clips } from "./clips.ts";
import { type Cue, makeKit } from "./kit.ts";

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

const duration = (file: string): number =>
  Number(
    execFileSync(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file],
      {
        encoding: "utf8",
      },
    ).trim(),
  );

const ffmpeg = (args: readonly string[]): void => {
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: "inherit" });
};

interface Kept {
  readonly name: string;
  readonly title: string;
  readonly commit: string;
  readonly recorded: string;
  readonly captions: readonly Cue[];
}

const KEPT_DIR = path.join("documentation", "clips");

// The commit a clip shows, so it can be matched to a build. "-dirty" when the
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
  // SAFETY: only this script writes the manifest, in exactly this shape.
  const parsed = JSON.parse(readFileSync(file, "utf8")) as { clips: readonly Kept[] };
  return new Map(parsed.clips.map((clip) => [clip.name, clip]));
};

const main = async (): Promise<void> => {
  const args = process.argv.slice(2);
  const burn = args.includes("--captions");
  const wanted = args.filter((arg) => arg !== "--captions");
  const unknown = wanted.filter((name) => !clips.some((clip) => clip.name === name));
  if (unknown.length > 0)
    throw new Error(
      `no clip called ${unknown.join(", ")}; have ${clips.map((c) => c.name).join(", ")}`,
    );
  const chosen = wanted.length === 0 ? clips : clips.filter((clip) => wanted.includes(clip.name));

  const root = process.cwd();
  const { runId, runDir } = newRun(root);
  const outDir = burn ? path.join(runDir, "clips") : path.join(root, KEPT_DIR);
  const rawDir = path.join(runDir, "raw");
  mkdirSync(outDir, { recursive: true });
  const manifestFile = path.join(outDir, "manifest.json");
  const kept = readManifest(manifestFile);
  const at = commit();

  const port = await freePort();
  const base = `http://localhost:${String(port)}`;
  const server = spawnVite(root, port);
  const browser = await chromium.launch();

  try {
    await waitForReady(`${base}/dev/fixture`, server);
    for (const clip of chosen) {
      process.stderr.write(`recording ${clip.name}\n`);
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
      const began = Date.now();
      const page = await context.newPage();
      await page.goto(`${base}/projects?fixture=1`);
      await page.getByRole("button", { name: "Open project" }).first().waitFor();
      await clip.setup?.(page);
      await page.waitForTimeout(SETTLE_MS);
      const ready = Date.now();
      const cues: Cue[] = [];
      const { kit, finish } = makeKit(page, () => (Date.now() - ready) / 1000, cues, burn);
      try {
        await clip.run(kit);
        await page.waitForTimeout(TAIL_MS);
        finish();
      } finally {
        await context.close();
      }
      const raw = await page.video()?.path();
      if (raw === undefined) throw new Error(`no video for ${clip.name}`);
      ffmpeg([
        "-ss",
        String((ready - began) / 1000),
        "-i",
        raw,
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
        "-movflags",
        "+faststart",
        "-an",
        path.join(outDir, `${clip.name}.mp4`),
      ]);
      writeFileSync(path.join(outDir, `${clip.name}.vtt`), vtt(cues));
      kept.set(clip.name, {
        name: clip.name,
        title: clip.title,
        commit: at,
        recorded: new Date().toISOString(),
        captions: cues,
      });
    }
  } finally {
    await browser.close();
    if (server.exitCode === null) server.kill("SIGTERM");
  }

  // The manifest keeps clips.ts's order and drops clips no longer listed.
  const present = clips.flatMap((clip) => {
    const entry = kept.get(clip.name);
    const file = path.join(outDir, `${clip.name}.mp4`);
    return entry !== undefined && existsSync(file) ? [{ ...entry, title: clip.title, file }] : [];
  });
  writeFileSync(
    manifestFile,
    `${JSON.stringify(
      { clips: present.map(({ file: _file, ...entry }) => entry) },
      undefined,
      2,
    )}\n`,
  );

  // Stitch: the clips share a codec, size and rate, so they join without
  // re-encoding, and each chapter starts where its clip does.
  let offset = 0;
  const chapters = present.map((clip) => {
    const length = duration(clip.file);
    const chapter = { ...clip, start: offset, end: offset + length };
    offset += length;
    return chapter;
  });
  const list = path.join(runDir, "concat.txt");
  writeFileSync(list, chapters.map((c) => `file '${c.file}'\n`).join(""));
  const joined = path.join(runDir, "joined.mp4");
  ffmpeg(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", joined]);
  const meta = path.join(runDir, "chapters.ffmeta");
  writeFileSync(
    meta,
    `;FFMETADATA1\n${chapters
      .map(
        (c) =>
          `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${String(Math.round(c.start * 1000))}\nEND=${String(Math.round(c.end * 1000))}\ntitle=${c.title}\n`,
      )
      .join("")}`,
  );
  const full = path.join(runDir, "full.mp4");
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
    full,
  ]);
  writeFileSync(
    path.join(runDir, "chapters.vtt"),
    vtt(chapters.map((c) => ({ start: c.start, end: c.end, text: c.title }))),
  );
  writeFileSync(
    path.join(runDir, "full.vtt"),
    vtt(
      chapters.flatMap((c) =>
        c.captions.map((cue) => ({ ...cue, start: cue.start + c.start, end: cue.end + c.start })),
      ),
    ),
  );
  process.stdout.write(
    `${JSON.stringify({ runId, clipsDir: outDir, full, recorded: chosen.map((c) => c.name), stitched: chapters.map((c) => c.name) })}\n`,
  );
};

if (import.meta.main) await main();
