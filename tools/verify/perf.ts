// pnpm verify:perf [--chars N] [--runs K] [--views usfm,reading,form] [--throttle X] [--headed]: types in each view at each recording level, prints one JSON line of costs.

import { createWriteStream, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

import { chromium, type Browser, type Page } from "playwright";

import { freePort, newRun, sleep, spawnVite, waitForReady } from "./devServer.ts";

const LEVELS = ["off", "verdicts", "spans", "all"] as const;
type Level = (typeof LEVELS)[number];

/** How the book shows while typing: USFM, Refine's reading view, or Form Mode (one verse per box). */
/** small-nt's Open project: `?fixture=1` seeds the proofreading demo beside it. */
const smallNt = (page: Page) =>
  page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: "small-nt", exact: true }) })
    .getByRole("button", { name: /^open project$/i });

const VIEWS = ["usfm", "reading", "form"] as const;
type View = (typeof VIEWS)[number];

const RING_CAPACITY = 2000;

const TEXT = "the quick brown fox jumps over the lazy dog and then rests a while ";

interface Options {
  readonly chars: number;
  readonly runs: number;
  readonly warmup: number;
  readonly cadence: number;
  readonly levels: readonly Level[];
  readonly views: readonly View[];
  /** Chrome's CPU slowdown, 1 for none; 4 is the documented "feels slow" setting. */
  readonly throttle: number;
  readonly headed: boolean;
}

const isView = (value: string): value is View => VIEWS.some((view) => view === value);

const isLevel = (value: string): value is Level => LEVELS.some((level) => level === value);

const parseOptions = (argv: readonly string[]): Options => {
  let chars = 200;
  let runs = 3;
  let warmup = 20;
  let cadence = 150;
  let levels: readonly Level[] = ["off", "all"];
  let views: readonly View[] = VIEWS;
  let throttle = 1;
  let headed = false;
  const count = (value: string | undefined, flag: string): number => {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1)
      throw new Error(`${flag} wants a positive integer`);
    return parsed;
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--headed") headed = true;
    else if (argument === "--chars") chars = count(argv[(index += 1)], argument);
    else if (argument === "--runs") runs = count(argv[(index += 1)], argument);
    else if (argument === "--warmup") warmup = count(argv[(index += 1)], argument);
    else if (argument === "--cadence") cadence = count(argv[(index += 1)], argument);
    else if (argument === "--levels") {
      const asked = (argv[(index += 1)] ?? "").split(",");
      if (!asked.every(isLevel)) throw new Error(`--levels takes ${LEVELS.join(",")}`);
      levels = asked;
    } else if (argument === "--views") {
      const asked = (argv[(index += 1)] ?? "").split(",");
      if (!asked.every(isView)) throw new Error(`--views takes ${VIEWS.join(",")}`);
      views = asked;
    } else if (argument === "--throttle") throttle = count(argv[(index += 1)], argument);
    else throw new Error(`unknown argument: ${String(argument)}`);
  }
  return { chars, runs, warmup, cadence, levels, views, throttle, headed };
};

const percentile = (values: readonly number[], percent: number): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return (
    sorted[Math.min(sorted.length - 1, Math.ceil((percent / 100) * sorted.length) - 1)] ?? null
  );
};

const median = (values: readonly (number | null)[]): number | null => {
  const present = values.filter((value): value is number => value !== null);
  return present.length === 0 ? null : percentile(present, 50);
};

const round = (value: number | null, places = 1): number | null =>
  value === null ? null : Number(value.toFixed(places));

interface Timed {
  readonly name: string;
  readonly start: number;
  readonly processing: number;
  readonly duration: number;
}

interface Probe {
  readonly entries: Timed[];
  readonly paints: number[];
}

declare global {
  var __perfProbe: Probe | undefined;
}

const installProbe = (): void => {
  const probe: Probe = { entries: [], paints: [] };
  globalThis.__perfProbe = probe;
  const init: PerformanceObserverInit & { durationThreshold: number } = {
    type: "event",
    durationThreshold: 16,
  };
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (!(entry instanceof PerformanceEventTiming)) continue;
      probe.entries.push({
        name: entry.name,
        start: entry.startTime,
        processing: entry.processingEnd - entry.processingStart,
        duration: entry.duration,
      });
    }
  }).observe(init);
  window.addEventListener(
    "keydown",
    () => {
      const began = performance.now();
      requestAnimationFrame(() => {
        setTimeout(() => {
          probe.paints.push(performance.now() - began);
        }, 0);
      });
    },
    { capture: true },
  );
};

const presses = (entries: readonly Timed[]): { handlers: number[]; input: number[] } => {
  const byStart = new Map<number, Timed[]>();
  for (const entry of entries) {
    if (entry.name === "keyup") continue;
    byStart.set(entry.start, [...(byStart.get(entry.start) ?? []), entry]);
  }
  const groups = [...byStart.values()].filter((group) =>
    group.some((one) => one.name === "keydown"),
  );
  return {
    handlers: groups.map((group) => group.reduce((total, one) => total + one.processing, 0)),
    input: groups.map((group) => Math.max(...group.map((one) => one.duration))),
  };
};

const drain = (page: Page, after: number): Promise<string[]> =>
  page.evaluate(
    (last) =>
      (globalThis.__sefer?.observability?.export() ?? "")
        .split("\n")
        .filter((line) => Number(/^\{"seq":(\d+)/u.exec(line)?.[1] ?? -1) > last),
    after,
  );

const seqOf = (line: string): number => Number(/^\{"seq":(\d+)/u.exec(line)?.[1] ?? -1);

const lastSeq = (lines: readonly string[], fallback: number): number =>
  lines.length === 0 ? fallback : seqOf(lines.at(-1) ?? "");

// The book's length, read off the editor's own view (the status bar's "N chars" is gone).
const charCount = (page: Page): Promise<number> =>
  page.evaluate(() => {
    // SAFETY: CodeMirror hangs its view on .cm-content as cmTile; a missing one reads as NaN below.
    const content = document.querySelector("[data-testid=editor-host] .cm-content") as
      | (Element & { cmTile?: { view?: { state: { doc: { length: number } } } } })
      | null;
    return content?.cmTile?.view?.state.doc.length ?? Number.NaN;
  });

interface Tails {
  readonly p50: number | null;
  readonly p95: number | null;
  readonly p99: number | null;
}

interface Measurement {
  readonly view: View;
  readonly level: Level;
  readonly run: number;
  readonly typed: number;
  readonly inserted: number;
  readonly seconds: number;
  readonly meter: {
    readonly samples: number;
    readonly gesture: Tails;
    readonly browserInput: Tails;
    readonly unaccounted: Tails;
    readonly render: Tails;
    readonly renderSource: Record<string, number>;
  };
  readonly probe: {
    readonly presses: number;
    readonly handlers: Tails;
    readonly input: Tails;
    readonly paint: Tails;
  };
  readonly heapMB: number;
  readonly events: number;
  readonly eventsPerMin: number;
  readonly bytesPerMin: number;
  readonly ringMinutes: number | null;
  readonly failures: number;
  readonly errors: number;
  readonly projectOpenMs: number;
  readonly compareMs: number | null;
}

const tails = (values: readonly number[]): Tails => ({
  p50: round(percentile(values, 50)),
  p95: round(percentile(values, 95)),
  p99: round(percentile(values, 99)),
});

const typeAt = async (
  page: Page,
  count: number,
  cadence: number,
  onEvery?: () => Promise<void>,
) => {
  const started = performance.now();
  for (let index = 0; index < count; index += 1) {
    await page.keyboard.press(TEXT[index % TEXT.length] ?? "x");
    if (onEvery !== undefined && index % 25 === 24) await onEvery();
    const due = started + (index + 1) * cadence;
    await sleep(Math.max(0, due - performance.now()));
  }
};

const measure = async (
  browser: Browser,
  base: string,
  view: View,
  level: Level,
  run: number,
  options: Options,
  runDir: string,
): Promise<Measurement> => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(installProbe);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  if (options.throttle > 1)
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: options.throttle });
  try {
    await page.goto(`${base}/projects?fixture=1`);
    const open = smallNt(page);
    await open.waitFor();
    const set = await page.evaluate((next) => {
      const surface = globalThis.__sefer?.observability;
      surface?.setLevel(next);
      return surface?.level();
    }, level);
    if (set !== level) throw new Error(`could not set level ${level}: is this the dev server?`);

    const openStarted = performance.now();
    await open.click();
    await page.waitForURL("**/project/small-nt/book/PSA");
    await page.locator(".cm-editor").first().waitFor();
    const projectOpenMs = performance.now() - openStarted;

    // Refine's reading view is where a book opens. USFM and Form Mode are switches in
    // the book's ⋯ menu; Escape closes it.
    if (view !== "reading") {
      await page.getByTestId("toolbar-kebab").click();
      await page.getByRole("switch", { name: view === "usfm" ? "Show USFM" : "Form Mode" }).click();
      await page.keyboard.press("Escape");
    }
    await page.locator(".cm-line:has-text('meditates day and night')").click();
    await page.keyboard.press("End");
    await typeAt(page, options.warmup, options.cadence);
    await sleep(1000);

    const before = await charCount(page);
    let seq = lastSeq(await drain(page, -1), -1);
    const out = createWriteStream(path.join(runDir, `${view}-${level}-${String(run)}.jsonl`));
    const lines: string[] = [];
    const take = async (): Promise<void> => {
      const fresh = await drain(page, seq);
      seq = lastSeq(fresh, seq);
      for (const line of fresh) {
        lines.push(line);
        out.write(`${line}\n`);
      }
    };
    await page.evaluate(() => {
      globalThis.__perfProbe?.entries.splice(0);
      globalThis.__perfProbe?.paints.splice(0);
    });

    const started = performance.now();
    await typeAt(page, options.chars, options.cadence, take);
    await sleep(1000);
    await take();
    const seconds = (performance.now() - started) / 1000;
    out.end();
    const inserted = (await charCount(page)) - before;

    const probe = await page.evaluate(() => globalThis.__perfProbe ?? { entries: [], paints: [] });
    const pressed = presses(probe.entries);
    const counts = await page.evaluate(() => ({
      failures: globalThis.__sefer?.observability?.failures().length ?? 0,
      errors: globalThis.__sefer?.observability?.errors().length ?? 0,
    }));
    await cdp.send("HeapProfiler.collectGarbage");
    const metrics = await cdp.send("Performance.getMetrics");
    const heap = metrics.metrics.find((metric) => metric.name === "JSHeapUsedSize")?.value ?? 0;

    const compareStarted = performance.now();
    // Compare is in the app bar's ☰ menu; Review is ready when its record row shows.
    await page.getByTestId("app-bar-menu").click();
    await page.getByTestId("menu-compare").click();
    const differ = page.locator("[data-review-record]");
    const compared = await differ.waitFor({ timeout: 15_000 }).then(
      () => true,
      () => false,
    );
    const compareMs = compared ? performance.now() - compareStarted : null;

    // SAFETY: every line is the ring's own `eventLine` output, drained above.
    const mutations = lines
      .map((line) => JSON.parse(line) as { name: string; attrs?: Record<string, unknown> })
      .filter(
        (event) =>
          event.name === "editor.mutation" && event.attrs?.["editor.gesture_ms"] !== undefined,
      );
    const numeric = (key: string) =>
      mutations
        .map((event) => event.attrs?.[key])
        .filter((value): value is number => typeof value === "number");
    const renderSource: Record<string, number> = {};
    for (const event of mutations) {
      const source = String(event.attrs?.["editor.to_paint_source"] ?? "none");
      renderSource[source] = (renderSource[source] ?? 0) + 1;
    }
    const minutes = seconds / 60;
    const bytes = lines.reduce((total, line) => total + Buffer.byteLength(line) + 1, 0);
    const eventsPerMin = lines.length / minutes;
    return {
      view,
      level,
      run,
      typed: options.chars,
      inserted,
      seconds: Number(seconds.toFixed(1)),
      meter: {
        samples: mutations.length,
        gesture: tails(numeric("editor.gesture_ms")),
        browserInput: tails(numeric("editor.browser_input_ms")),
        unaccounted: tails(numeric("editor.unaccounted_ms")),
        render: tails(numeric("editor.to_paint_ms")),
        renderSource,
      },
      probe: {
        presses: pressed.handlers.length,
        handlers: tails(pressed.handlers),
        input: tails(pressed.input),
        paint: tails(probe.paints),
      },
      heapMB: Number((heap / 1024 / 1024).toFixed(1)),
      events: lines.length,
      eventsPerMin: Math.round(eventsPerMin),
      bytesPerMin: Math.round(bytes / minutes),
      ringMinutes: eventsPerMin === 0 ? null : Number((RING_CAPACITY / eventsPerMin).toFixed(2)),
      failures: counts.failures,
      errors: counts.errors,
      projectOpenMs: Math.round(projectOpenMs),
      compareMs: compareMs === null ? null : Math.round(compareMs),
    };
  } finally {
    await page.close();
    await context.close();
  }
};

const summarise = (measurements: readonly Measurement[], view: View, level: Level) => {
  const mine = measurements.filter((one) => one.view === view && one.level === level);
  const pick = (read: (one: Measurement) => number | null) => round(median(mine.map(read)), 2);
  return {
    runs: mine.length,
    meter: {
      gesture: {
        p50: pick((one) => one.meter.gesture.p50),
        p95: pick((one) => one.meter.gesture.p95),
        p99: pick((one) => one.meter.gesture.p99),
      },
      render: { p95: pick((one) => one.meter.render.p95) },
    },
    probe: {
      handlers: {
        p50: pick((one) => one.probe.handlers.p50),
        p95: pick((one) => one.probe.handlers.p95),
        p99: pick((one) => one.probe.handlers.p99),
      },
      input: { p95: pick((one) => one.probe.input.p95), p99: pick((one) => one.probe.input.p99) },
      paint: { p95: pick((one) => one.probe.paint.p95), p99: pick((one) => one.probe.paint.p99) },
    },
    heapMB: pick((one) => one.heapMB),
    eventsPerMin: pick((one) => one.eventsPerMin),
    bytesPerMin: pick((one) => one.bytesPerMin),
    ringMinutes: pick((one) => one.ringMinutes),
    failures: pick((one) => one.failures),
    projectOpenMs: pick((one) => one.projectOpenMs),
    compareMs: pick((one) => one.compareMs),
  };
};

const percentOver = (value: number | null, baseline: number | null): number | null =>
  value === null || baseline === null || baseline === 0
    ? null
    : round(((value - baseline) / baseline) * 100);

const main = async (): Promise<void> => {
  const options = parseOptions(process.argv.slice(2));
  const root = process.cwd();
  const { runId, runDir } = newRun(root);
  const port = await freePort();
  const base = `http://localhost:${String(port)}`;

  const env = { ...process.env };
  for (const key of ["SEFER_LOG", "VITE_SEFER_LOG", "VITE_SEFER_STREAM", "VITE_SEFER_OTLP_URL"])
    delete env[key];
  const child = spawnVite(root, port, env);
  const server = createWriteStream(path.join(runDir, "server.log"));
  child.stdout?.on("data", (chunk: Buffer) => server.write(chunk));
  child.stderr?.on("data", (chunk: Buffer) => server.write(chunk));

  let browser: Browser | undefined;
  try {
    await waitForReady(`${base}/projects`, child);
    browser = await chromium.launch({ headless: !options.headed });
    const warm = await browser.newPage();
    await warm.goto(`${base}/projects?fixture=1`);
    await smallNt(warm).waitFor();
    await warm.close();

    const measurements: Measurement[] = [];
    for (const view of options.views)
      for (let run = 0; run < options.runs; run += 1) {
        const order = run % 2 === 0 ? options.levels : [...options.levels].reverse();
        for (const level of order) {
          const measured = await measure(browser, base, view, level, run, options, runDir);
          measurements.push(measured);
          process.stderr.write(
            `${view} run ${String(run)} ${level}: probe handlers p95 ${String(measured.probe.handlers.p95)}ms (${String(measured.probe.presses)} presses), ` +
              `meter gesture p95 ${String(measured.meter.gesture.p95)}ms, ` +
              `${String(measured.eventsPerMin)} events/min, inserted ${String(measured.inserted)}/${String(measured.typed)}\n`,
          );
        }
      }

    const views = Object.fromEntries(
      options.views.map((view) => {
        const levels = Object.fromEntries(
          options.levels.map((level) => [level, summarise(measurements, view, level)]),
        );
        const off = levels.off;
        const all = levels.all;
        const delta =
          off === undefined || all === undefined
            ? undefined
            : {
                handlersP95: percentOver(all.probe.handlers.p95, off.probe.handlers.p95),
                handlersP99: percentOver(all.probe.handlers.p99, off.probe.handlers.p99),
                inputP95: percentOver(all.probe.input.p95, off.probe.input.p95),
                inputP99: percentOver(all.probe.input.p99, off.probe.input.p99),
                paintP95: percentOver(all.probe.paint.p95, off.probe.paint.p95),
                paintP99: percentOver(all.probe.paint.p99, off.probe.paint.p99),
              };
        return [view, { levels, ...(delta === undefined ? {} : { allVsOffPercent: delta }) }];
      }),
    );
    const summary = {
      runId,
      runDir,
      options: { ...options, headed: undefined },
      views,
    };
    writeFileSync(
      path.join(runDir, "summary.json"),
      `${JSON.stringify({ ...summary, measurements }, null, 2)}\n`,
    );
    process.stdout.write(`${JSON.stringify(summary)}\n`);
  } catch (error) {
    process.stderr.write(`${String(error)}\n`);
    process.exitCode = 1;
  } finally {
    await browser?.close();
    if (child.exitCode === null) child.kill("SIGTERM");
    server.end();
  }
};

if (import.meta.main) await main();
