# Agent verification

Status: agreed workflow direction. The executable skill is [verify-sefer](../../agents/skills/verify-sefer/SKILL.md), which drives these tools and keeps the feature map; the Web edit-and-save path is proved through it (2026-10-27). The desktop driving recipe is proved (2026-10-12; "Driving the desktop app" below).

## What exists now

Status: this section describes code that exists.

- **The dev fixture route** is `/dev/fixture`, usable only under the dev server. It is an ordinary generated file route — `src/routes/_app/dev/fixture.tsx`, in `src/routeTree.gen.ts` like any other — but a thin shell: its `beforeLoad` throws `notFound()` when `!import.meta.env.DEV`, and its component is a `lazyRouteComponent` whose loader `import()`s the page only inside an `import.meta.env.DEV` branch. `import.meta.env.DEV` is a build-time constant, so a production build drops that branch and never bundles the page; production answers `/dev/fixture` through the root not-found boundary. The page itself is `src/dev/FixturePage.tsx` — not under `src/routes/`, so it is never a route file. After `pnpm build`, `grep -r small-nt dist/`, `grep -r usfm dist/`, `grep -r __sefer dist/`, and `grep -r FixturePage dist/` all come back empty; the literal `/dev/fixture` path string does appear, because the route is registered in every build.
- **What the page does.** It takes the one application composition from `useComposition()` and runs its listing Effect over `Layer.merge(composition.layer, FixtureFileSystemLive)` — the running application's own services with one addition, not a second boot — and renders the boot result, then every file of the `small-nt` project read back _through_ the `FileSystem` service with its byte length. `reset` reseeds a fresh in-memory Layer; `?keep=1` keeps the instance already seeded. The seeded project is in-memory and page-scoped: it lives in the Layer instance for the life of the page and a reload starts from the same bytes. The route emits one `fixture` `ready` note carrying `small-nt: <n> files`.
- **The fixture data** is `fixtures/small-nt/` — four real ULB books plus one deliberately malformed file — vendored and described in `fixtures/README.md`. `src/core/fixture/smallNt.ts` imports them with Vite `?raw` and exports `FixtureFileSystemLive`, the in-memory FileSystem Layer seeded under `/small-nt`.
- **`?fixture=1` reaches that module through a dynamic import**, in `src/app/services.ts`, gated on `__SEFER_DESIGN__ && options.fixture`. The build-time half of that condition is the load-bearing one: until 2026-09-22 the import was static, and a static import keeps a module in the graph however unreachable its caller is — a production `dist/` carried the whole twenty kilobytes of ULB inside `ProjectContext-*.js`, and the invariant above was false. Gating on the runtime flag alone would not have fixed it; rolldown would still emit the chunk. In a design build the fixture is now its own lazily fetched `smallNt-*.js`, requested only when the parameter is present.
- **Dev surfaces on `globalThis.__sefer`**, under the dev server only (`import.meta.env.DEV`; `pnpm build:dev` does not carry them): `observability` (`traces.recent()` and `traces.print()` for assembled operations, `logs.recent()` for loose events, `errors()` for every `failed` and `failures()` for the whole failure ring, `export()` (JSONL; `jq` recipes in [observability](../architecture/observability.md#reading-it-with-jq)), `level()`, `setLevel()`, `stream()`) and, once the fixture route has seeded, `state()` returning `{ boot, fixture: { project, files, seededAt }, observability }`, where `files` is `{ path, bytes }` per file and `observability` is the number of events currently in the ring.
- **The launch helper** is `pnpm verify:launch [--check]` (`tools/verify/launch.ts`, Node built-ins only). It picks a free port, creates `.verify/<runId>/` (gitignored), starts `vite --port <p> --strictPort` with `SEFER_LOG=1` and `VITE_SEFER_LOG=1`, tees the child's stderr into `<runDir>/observability.jsonl` (stdout goes to `<runDir>/server.log`), polls `http://localhost:<p>/dev/fixture` with an `accept: text/html` header until it answers 200 or 60 s pass, and prints exactly one JSON line to stdout:

```json
{
  "url": "http://localhost:60634/dev/fixture",
  "runId": "2026-09-06T21-52-51-542Z-9fdaca8a",
  "runDir": "/…/Sefer/.verify/2026-09-06T21-52-51-542Z-9fdaca8a",
  "pid": 9032
}
```

Without `--check` it stays up until SIGINT or SIGTERM, then kills the dev server and exits 0. With `--check` it exits as soon as the route is ready — readiness is around 1.7 s on a warm cache.

The `accept: text/html` header is not optional: `@solidjs/vite-plugin` runs in client mode with `appType: "custom"`, and its dev page middleware only answers requests that ask for HTML. A plain `curl` or `fetch` with `accept: */*` gets `Cannot GET /` from every path, including `/`.

What the artifact directory does _not_ yet contain is browser-side observability. `SEFER_LOG` reaches the Vite process, not the page; in a browser the ring mirrors `note` events to `console.debug` and is read through `__sefer.observability`. `observability.jsonl` currently holds the dev server's own stderr.

- **The desktop launcher** is `pnpm verify:desktop [--check] [--no-build] [--home <dir>]` (`tools/verify/desktop.ts` over `tools/verify/desktopApp.ts`, Node built-ins only): the debug app with WebdriverIO's embedded WebDriver server, Vite and the app on free ports, a scratch `HOME`, and one JSON line with the endpoint. `pnpm test:desktop` runs `e2e-desktop/` on the same pieces. Step by step in "Driving the desktop app" below.
- **The perf measurement** is `pnpm verify:perf [--chars N] [--runs K] [--headed]` (`tools/verify/perf.ts`; also `--warmup`, `--cadence <ms>`, `--levels off,all`, `--views usfm,reading,form` (all three by default; the summary is keyed by view), `--throttle X` (Chrome's CPU slowdown, 1 by default; 4 is the "feels slow" setting)). It shares `tools/verify/devServer.ts` with the launch helper, starts a dev server with no sink or stream variables, and drives Playwright's headless Chromium: for each run and level, a fresh page on `/projects?fixture=1`, the level set through `setLevel`, then only clicks — Open Project (timed to the editor; a fresh context lands on the fixture's first book, Psalms), the view (Show USFM and Form Mode are switches in the book's ⋯ menu; the reading view is where a book opens), a line — a warm-up, `N` characters at a fixed cadence (default 200 at 150 ms), and one Compare against the files (timed; the app bar's ☰ menu, to Review's record row). Two instruments, because the ring records nothing at `off`: **`meter`** is the keystroke meter's `editor.gesture_ms`, `editor.browser_input_ms`, `editor.unaccounted_ms` and `editor.to_paint_ms` off each `editor.mutation` (so `all` only), and **`probe`** is the script's own Event Timing observer — `handlers` (summed event processing per key press, the JS work), `input` (the browser's input-to-paint) — plus the frame trick as `paint`; the all-vs-off delta is on the probe. Also heap after a forced GC (CDP), events and bytes per minute of the typing window, how many minutes the 2,000-event ring covers at that rate, and the failure ring's size. `<runDir>/<level>-<run>.jsonl` holds every event of each typing window (drained as it goes, so a wrap loses nothing), `summary.json` every run, and stdout one JSON line of medians. Limits: the dev server, not a build; the fixture's Psalms is 3 KB, not en_ulb; and over the fixture the disk sink writes nothing, so its flush cost is not in these numbers.

## Exploration and regression tests have different jobs

Use exploration to investigate a change, try awkward interactions, inspect telemetry, and produce reviewable evidence. Exploration can be valuable without producing a committed test script.

Start with agent-browser and local Chrome as a lightweight agent-facing interface. Existing Playwright tooling is also a valid way to explore; do not add a second harness solely to satisfy the tool preference. Choose one working driving route for the task.

Use deterministic Playwright tests for selected repeatable Web journeys. An agent-browser session may reveal such a test, but its command transcript is not automatically a regression test. Avoid turning every exploratory action into permanent suite maintenance.

Defer Lightpanda for editor verification. Its lack of real rendering makes it unsuitable as proof for layout, selection geometry, scrolling, or visual correctness. Revisit only for a concrete DOM-only use case.

## A useful verification run

1. Identify the behavior being checked and the observable result that would prove or disprove it.
2. Launch or select an isolated instance with known fixture data. Confirm the checkout/build, host, process, and readiness before driving it. Do not use a person's active project as scratch state.
3. Exercise the user's entry point and actions. Fixture setup may establish preconditions; internal state setters must not stand in for the action being verified.
4. Inspect the UI and relevant side effects. For save, compare actual persisted bytes and reopen behavior, not just the displayed success message.
5. Preserve evidence in a per-run local artifact directory. Record the actual directory in the report. Clean up only processes and scratch resources owned by the run; retain the proof.

`pnpm verify:launch` covers the fixture case: a dev server on a free port against `/dev/fixture`, artifacts in `.verify/<runId>/`. Any route also takes `?fixture=1`, which composes over the seeded in-memory `fixtures/small-nt` instead of OPFS — enough to prove a screen renders, not enough to measure one. The same fixture lists `en-ulb-seeded`, the whole English ULB New Testament with seeded mistakes ([fixtures](../../fixtures/README.md)): enough text for the statistical checks, with a table of which seed raises which finding.

## The editor bench

`pnpm editor:bench` serves `packages/editor/bench/` on port 4410: `@wycliffeassociates/sefer-editor` mounted by a host that is not Sefer, over the galley wasm and nothing else. Use it when the question is the editor's alone (keys by mode, the caret, paste, a projection); a bug that shows here is the editor's or the engine's, and one that shows only in Sefer is in the wiring. Sefer's diagnostics, settings and composition are deliberately absent.

- **Scenarios** are tabs along the top. "Every marker" is generated from the engine's own catalogue (`MARKERS` in kitchen's `reader.ts`), so a kitchen bump that adds a marker adds it to the text; the footer names the rows it has no place for. "Layout edges" (`edges.usfm`) is the layouts a typist meets: a verse across paragraphs, poetry across verses, empty verses, a bridge, out-of-order numbers. "John 1" and "Psalm 23" put the ULB in the editor and the BSB beside it as a reference, for copying titles, poetry and notes across (`texts/`, one chapter each, attributed in its README). Any `.usfm` file opens too.
- **The panes.** The reference, when the scenario has one, drawn by `mountReference` as Sefer's reference pane is; the editor, with Reading, Line by line and USFM and a few presets; the USFM underneath, a `mountReader` following the same Book with the caret and selection drawn in red; and the clipboard, every MIME type the last copy, cut or paste carried and which pane it came from, invisibles drawn.
- **The gesture log** is the editor's own trace through `EditorObservability`: per gesture, the keys that landed in it, the edit the Book accepted (`− removed + inserted @offset`), the caret before and after, and each phase that refused or rewrote, by name. A row is drawn when the trace opens and updated in place, because a refused key dispatches nothing and its trace stays open until the next gesture; the keys after it join the same row.
- **Driving it.** `globalThis.__bench` has `caretAt(text, offset?)`, `copyFromReference(from, through)` (async: it selects from the start of one string to the end of the other and copies), `clip("copy" | "cut", pane?)` and `paste({ "text/plain": … })`, because a headless browser runs neither ⌘C nor ⌘V, plus the live `editor()`, `book()` and `reference()`. Start agent-browser with `--args "--disable-renderer-backgrounding,--disable-backgrounding-occluded-windows"`, or the hidden page paints no frames and the mirror never catches up.

## Driving a real project over CDP

A dedicated browser profile, so a person's own project is never scratch state. These commands were run, in this order, and work.

**1. Start the rig. `pnpm verify:chrome`, and never launch Chrome by hand.**

    pnpm verify:chrome            # headless, the default — start here
    pnpm verify:chrome --headed   # a window, to watch or to drive it yourself
    pnpm verify:chrome --status   # up? which mode? how many tabs?
    pnpm verify:chrome --stop     # quit it and give the port back

It prints one JSON line; `cdp` is the endpoint for `chromium.connectOverCDP(...)`. It tries both `127.0.0.1:9222` and `[::1]:9222`, because which one answers has changed between launches and the other refuses outright.

Chrome 136+ refuses remote debugging on the default data directory, which is also where a person's real browsing lives, so the rig has its own long-lived `--user-data-dir` at `~/.sefer-cdp-profile`. That directory is also where its OPFS lives — which is why the profile is named and kept: a corpus imported once is still there next week.

**Headless is the default because a visible rig steals the machine.** macOS activates an _application_, not a window: a headed Chrome driven by an agent raises `Google Chrome.app` and takes the keyboard away from whatever the person was doing in their own Chrome — a different profile, the same dock icon. Headless draws nothing, takes no focus, and OPFS, screenshots and tracing all work in it (verified: the imported `en_ulb` opens through Revelation headless).

**Close every page you open, and if `connectOverCDP` times out, restart the rig.** Playwright attaches to every target in the browser, so pages left behind by earlier runs accumulate and eventually make the connect hang — the websocket opens and then nothing answers. Twenty-five stale tabs was enough. `pnpm verify:chrome --status` counts them; `--stop` then a fresh start is the fix, and closing them through `/json/close/<id>` did NOT revive a browser that had already wedged. In a script: `await page.close()` before `browser.close()`, since `browser.close()` on a CDP connection only disconnects.

**Disable the HTTP cache before you trust a negative result.** The rig's profile is long-lived, so it holds a warm module cache, and Vite's dev server serves modules a browser is entitled to reuse. Three consecutive real fixes read as no-ops during one session because of this, including one where a `console.warn` added to the code under test never appeared — which is the tell: if instrumentation you just added does not run, you are looking at a stale bundle, not a stale hypothesis. Confirm with `curl -s http://localhost:<port>/src/path/to/file.ts | grep <your new symbol>` — if the server has it and the page does not, it is the cache. Then:

    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });

**Do not hand-launch a second Chrome, and do not copy the profile.** Both were tried in the same session and both cost more than they saved: a copy is ~800MB, it carries the stale cache described above, and it drifts from the rig's OPFS the moment either one is used. If the rig is unreachable, restart the rig.

Worse, launching Chrome while an instance with a _different_ `--user-data-dir` is already running does not start a second one — macOS activates the running process, so the person clicks Chrome and gets the rig's empty profile instead of their own, with no explanation. If someone says their profile has vanished, that is what happened: `pnpm verify:chrome --stop`, then reopen Chrome normally.

**Leave the desktop as you found it: `--stop` when the run is done, and close the tabs you opened.** `--status` lists them.

Use `--headed` when a person asks to watch, or wants to drive the app themselves and then have an agent read the traces. It is the exception, not the default.

**2. Import a corpus through the product's own door.** The profile starts with an empty OPFS. Do not hand-write storage; use the importer, so what is measured is what a person would have:

    delete globalThis.showDirectoryPicker   // in page.addInitScript

The web host prefers the File System Access picker, which is a native dialog no automation can drive, and falls back to a `webkitdirectory` input when it is absent (`platform/web/intake.ts`). Removing the global takes the fallback, and Playwright's `filechooser` event then accepts a DIRECTORY path. `../scripture-kitchen/testData/exampleCorpora/en_ulb` imports as 66 books at `/sefer/projects/en_ulb`.

**3. Measure the production build, not the dev server.** Vite dev serves every module as its own request — thirty of them for one route, in a four-level waterfall — which is real but is not what anyone ships. Serve the build on the SAME ORIGIN, or the profile's OPFS (and the project) will not be there:

    pnpm build && pnpm serve --port 3000 --strictPort   # the dev server's own port

**4. Prefer the longest task to the wall clock.** CDP `Tracing` with `devtools.timeline`, `performance.mark` either side of the interaction, then the top-level tasks in the window. A single 69ms task and two 34ms tasks take the same total time and do not feel the same; the second is the one that keeps typing responsive. A sampling profile (`Profiler.*`) correlated to a task's window by timestamp is what names the functions inside it — the timeline alone will only say `EventDispatch`.

## Driving against a local WACS

When a claim needs a server — publish, fork, a suggestion, sync, sign-in, a 401 — do not stop at "cannot prove without WACS access". `pnpm wacs:up` starts Forgejo and the browser git proxy in Docker with seeded accounts (`alice`, `bob`) and repos; `pnpm wacs:check` proves it whole; `pnpm dev:wacs` (or Settings → Network → Local WACS on a dev server) points the app at it. Desktop reaches the same Forgejo directly. What it cannot show is Cloudflare: production's challenges and 100 MB request limit. [`tools/wacs/README.md`](../../tools/wacs/README.md) has the accounts and repos.

## Driving the desktop app

The real Tauri app, driven over WebDriver the way the rig above drives Chrome. Proved on 2026-10-12 by importing a folder, editing, Undo, Translation Notes, a Writer migration with its history, a tutorial (since removed) and a share link, all in the desktop app ([desktop](../architecture/desktop.md), "Driving the app", says what the server is and why it cannot reach a release).

**1. Launch it. `pnpm verify:desktop`, and never run the binary by hand.**

    pnpm verify:desktop                 # build (incremental), launch, stay up until SIGTERM
    pnpm verify:desktop --check         # launch, open one session, report, stop
    pnpm verify:desktop --no-build      # reuse src-tauri/target/debug/sefer as it is
    pnpm verify:desktop --home <dir>    # keep the app's data across runs

It builds `cargo build --features webdriver` (about 8 minutes the first time; seconds after), starts Vite and the app on free ports, waits until the WebDriver server answers `/status`, and prints one JSON line: `webdriver` (`http://127.0.0.1:<port>`), `hostname`, `port`, `devUrl`, `home`, `runId`, `runDir`, `appPid`, `vitePid`. Logs are `<runDir>/cargo.log`, `vite.log` and `app.log`. Run it in the background and read the line from its output; stop it with SIGTERM to the `verify:desktop` process (`pkill -TERM -f tools/verify/desktop.ts`), which stops the app and Vite with it.

**The app's data is scratch.** `HOME` is `<tmp>/sefer-verify/<runId>/home` (`scratchHome`; or `--home`), with the XDG folders under it on Linux (`scratchEnv`; Windows is refused, because its app data folder comes from the Known Folders API and no variable moves it), so the Library, settings and projects land in `<home>/Library/Application Support/org.wycliffe.sefer`, never the person's own. It is in the system temp folder rather than `.verify/` because the fs scope's globs cross one hidden folder below `$APPDATA`, and a backup journal's path nests the project's absolute path inside app data: a `HOME` under `.claude/…/.verify/` made every journal write a forbidden path. A `--home` of your own must not sit under a hidden folder either. A file the app should import goes under that `HOME` too (`<home>/Documents/…`): the fs capability scope is `$HOME/**`, and `HOME` is what it resolves. `--home` keeps a profile across runs; the Library and the project index store absolute roots, so a profile cannot be copied to another path.

**Signing in works, the keychain is not involved.** A scratch `HOME` has no keychain, so the driven build keeps credentials in memory for the run ([desktop](../architecture/desktop.md), "Driving the app"): sign in through the cloud panel's own form (`[data-cloud='sign-in']`) once per run. Test credentials, if a task provides them, are read by the script and typed, never printed, logged, screenshotted while filled or committed; WebdriverIO prints a failing command's request body, so wrap the typing in a `try` that reports a fixed message.

**The window appears and is not headless.** A WKWebView has no headless mode. On a machine nobody is watching (display asleep, screen locked) the app still runs, but slowly: see "timings" below. Behind other windows the page is `hidden` even on an awake display; `browser.maximizeWindow()` brings it forward (`visibilityState` `visible`, frames firing).

**Keep the driven binary.** `cargo build` without the feature, or `pnpm dev:tauri`, replaces `src-tauri/target/debug/sefer` with a build that has no WebDriver server, and `--no-build` then fails with "no WebDriver answered". Check a plain build with `cargo check`, or let `verify:desktop` rebuild.

**2. Attach and read.** WebdriverIO's `remote` against that port; any W3C client works.

    import { remote } from "webdriverio";
    const browser = await remote({ hostname: "127.0.0.1", port, capabilities: {},
      connectionRetryTimeout: 1_200_000 });            // long scripts outlive the 120 s default
    await browser.setTimeout({ script: 600_000 });
    await browser.url(`${devUrl}projects`);           // no address bar: navigate the webview
    await browser.execute(() => globalThis.__sefer.observability.traces.recent());
    await browser.saveScreenshot(`${runDir}/01-projects.png`);
    await browser.deleteSession();                     // the app keeps running

Keep exploratory scripts under `.verify/` (uncommitted), screenshot each step and look at them. `globalThis.__sefer` is there because the webview runs the dev server: read `observability.traces.recent()`, `errors()` and `failures()` instead of adding logging. The driver's own injected scripts can throw "stale element reference" into the page after a navigation, which lands in the failure ring as `client.error`; that is the driver, not the app.

**3. Know what the driver can and cannot do.** It drives the page through JavaScript, not the OS:

- **Click** is `element.click()` plus `focus()`. Buttons and menu items work. It places no caret: an editor click needs a mousedown at a point.
- **Pointer and key actions** are untrusted synthetic events. CodeMirror's keymap answers a synthetic `keydown`, so Meta+Z (Control+Z off macOS) undoes, but a synthetic key inserts no text, some keys (End) do nothing, and the driver's mousedown carries `detail: 0`, which CodeMirror reads as a line selection. To place a caret, scroll the line into view, wait half a second (CodeMirror re-lays out after a scroll, and coordinates taken in the same task land a line or two off), measure the point with a DOM `Range`, and dispatch your own `mousedown`/`mouseup` with `detail: 1` there. `e2e-desktop/smoke.desktop.ts`'s `placeCaret` is the recipe.
- **Typing** is `element.addValue(text)`: `execCommand("insertText")` at the selection, which the editor receives as real `beforeinput`/`input`. Into an `<input>` it sets the value and fires `input`, which Solid hears.
- **Native dialogs cannot be driven.** Answer the dialog plugin in the page instead: Tauri posts every command through the global `fetch` to `ipc://localhost/<command>` (`__TAURI_INTERNALS__.invoke` is frozen), so wrapping `window.fetch` to answer `ipc://localhost/plugin%3Adialog%7Copen` with `{"content-type": "application/json", "Tauri-Response": "ok"}` and a JSON path is a picked folder (`answerDialogs` in the smoke spec). A navigation reloads the page and drops the wrapper, so install it after `url()`.
- **A click right after `url()` can land before the page is listening.** Wait for the thing you need, then pause a second, before the first click.
- **`url()` is a reload.** It drops an edit autosave has not written yet (a second or two after typing stops) and any `fetch` wrapper; move inside the app instead (a click, the Save button to the review, `history.pushState`) when the state matters. A `/project/<slug>` URL for a project never opened on this device draws an empty workspace: open it from the projects page once first.
- **Scroll by the target, not the line.** A wrapped paragraph can be taller than the viewport; measure the word's `Range` and move `.cm-scroller` until it is on screen before the mousedown.

**4. Timings on an unattended machine are not product timings.** With the display asleep (an agent's usual case), macOS throttles a window nobody can see. The driven build turns off WKWebView's background throttling and holds off App Nap, but a hidden page's timers still slip to about 200 ms, and the plugin's 50 ms run-loop pump bounds every IPC round trip. Measured 2026-10-12 with the display asleep for five hours: one `stat` 7–80 ms instead of about 1 ms; walking en_tn's Psalms (2,600 files, one `stat` each) took minutes. Use generous timeouts, assert outcomes, and measure performance only with the window visible on an awake display. Worse, **`requestAnimationFrame` never fires** while the display sleeps, so anything the app defers to a frame never appears: the Findings screen counted 28 findings and drew no cards for ten minutes (its list waits on `requestAnimationFrame`). That is the machine, not the app; check it before reporting a missing element (`requestAnimationFrame` in `browser.execute`, with a timeout). Note the HID idle time beside every timing (`ioreg -c IOHIDSystem | awk '/HIDIdleTime/ {print int($NF/1e9); exit}'`, seconds since the last keyboard or mouse input) so a reader knows which kind it is.

**5. Promote what earns it** into `e2e-desktop/` ([testing](../architecture/testing.md), "Desktop"), and run it with `pnpm test:desktop`.

## Measuring on a slow machine

CDP's `Emulation.setCPUThrottlingRate { rate: 4 }` makes the rig's main thread a cheap laptop's — and only that: GPU, memory and disk are untouched. 4× is slow enough to make a cost visible that a fast machine hides, which is what it is for: a debugging tool when something feels slow, not a target. The numbers it gave on 2026-10-05 are in [the editor](../architecture/editor.md#performance).

**Set up.** Steps 1–3 above: the rig, a corpus imported through the product's own door, and the production build on the SAME origin — `pnpm build --sourcemap`, then `pnpm serve --port <p> --strictPort`. The rig's OPFS is per origin, port included, so a corpus imported at one port is not there at another; use a port nobody else's dev server is holding (a person's `pnpm dev` is usually on 3000), and import there once. The imported en_ulb lists as "English" and opens at `/project/en-ulb`.

**One run, by phase.** Throttle, open the book, then per phase take `Performance.getMetrics` deltas (task, script, layout and style time and counts), a `longtask` observer's entries, and a `Profiler` sample: idle for ten seconds; a fling (150 random `scrollTop` jumps a frame apart, then 120 wheel ticks); typing 40 characters at a 150 ms cadence into a line mid-screen, then undoing until the document is what it was (`document.querySelector(".cm-content").cmTile.view.state.doc` — a line's DOM is replaced on redraw, so its `textContent` proves nothing); the same in USFM. Map each profile frame through the bundle's `.map` (`@jridgewell/trace-mapping`, already in `node_modules/.pnpm`) and key by bundle position as well as mapped name: native work (layout, style) is booked to the JS function that caused it.

**Key to frame, measured directly.** Event Timing collected by a `PerformanceObserver` and drained per phase reported 3–4 s p50 for regular-mode typing on Chrome 154 where the real figure was ~100 ms. Read it in the page instead, or time it yourself:

```js
addEventListener(
  "keydown",
  (e) => {
    const t0 = e.timeStamp;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => keyToFrame.push(performance.now() - t0)),
    );
  },
  true,
);
```

**A behaviour, counted.** When the question is "how many times does X happen per gesture" — window moves per scroll jump, builds per toggle — a temporary counter on `globalThis` in the code under test, read by the driving script and removed before commit, answers it in one run. Pair a visual claim with a probe that can fail: "no jump paints undecorated text" was counted as visible lines still showing `\v` on the first frame after a jump, and the probe was proven by running it in USFM mode, where every line shows them.

**A tab that never yields cannot be paused over CDP** — `Debugger.enable` never answers — and macOS `sample` on the renderer shows only stripped Chrome frames. What names a never-yielding microtask loop is a tripwire in `page.addInitScript`, read against `pnpm build --sourcemap`:

```js
let since = 0;
const beat = new MessageChannel();
beat.port1.onmessage = () => {
  since = 0;
  beat.port2.postMessage(0);
}; // any macrotask resets it
beat.port2.postMessage(0);
const qm = globalThis.queueMicrotask;
globalThis.queueMicrotask = (fn) => {
  if (globalThis.__armed && ++since > 5000) {
    console.error("TRIPWIRE\n" + new Error().stack); // reaches CDP before the throw
    throw new Error("tripwire"); // breaks the chain, so the page lives
  }
  return qm(fn);
};
```

**Pitfalls met.** A page the rig opens is 800 px wide unless `setViewportSize` says otherwise, which puts Review in its one-text layout. Several stray `vite` dev servers from one checkout share `node_modules/.vite/deps`, and one re-optimizing left another serving `504 Outdated Optimize Dep` on every module. Edits an earlier run made are in the rig's OPFS files (autosave writes them), so a run that edits should start from a fresh project or expect them. The "open books one chapter at a time" toggle is `[id="editor.preferChapterView"]`, and chapter view needs it on before a chapter tile clips rather than scrolls. Something in a person's checkout (an editor's git integration) can hold `.git/index.lock` for a moment; retry rather than delete it.

## Evidence that humans and agents can inspect

Keep a compact record of intent, fixture, build/revision (including dirty-tree status), platform, actions, observed result, and limits. Add screenshots or a trace where useful, console/errors, and relevant file/content checks. Evidence may show success or failure; a final screenshot alone rarely explains either.

Read what the application did from `globalThis.__sefer.state()` and `globalThis.__sefer.observability` rather than adding logging, and correlate those observations to the action under review. For a trace viewer, `VITE_SEFER_OTLP_URL=<collector> pnpm dev` forwards the ring to an OTLP collector ([observability](../architecture/observability.md)). These observations supplement external checks; app-reported success does not prove a disk write.

Keep artifacts local by default and use controlled fixtures. Verification must not depend on a hosted telemetry service or production phone-home behavior. Logging storage, Effect tracing, retention, and export design remain a separate decision; this document does not select a framework or authorize a replay engine.

## When exploration earns a test

Promote a finding when it protects a durable user promise, reproduces a consequential defect, or covers a repeated failure risk. Choose the owning seam from [testing](../architecture/testing.md).

A UI-discovered save race may belong in a deterministic Node test with controlled asynchronous completion. A rendering/selection bug belongs in a real browser test. A complete Web journey belongs in Playwright; an actual native filesystem/IPC defect needs desktop coverage.

When promoting a journey, distill the exploration into a minimal fixture, stable user-facing selectors, explicit actions, observable assertions, and reliable cleanup. Remove incidental navigation and timing sleeps. Where practical, demonstrate that the test fails for the original defect and passes with the fix. Do not commit generated scripts solely because the agent produced them.

## Grow the runbook from working features

The feature map is [verify-sefer](../../agents/skills/verify-sefer/SKILL.md) (2026-10-27): one file per user-facing feature in `agents/skills/verify-sefer/features/`, saying how a person reaches it, how to drive it with agent-browser, what proves it, and when it was last walked. This page stays the account of the tools; the skill points here rather than repeating it. When a feature is next verified and has no file, add one. Link existing automated tests instead of copying their steps into a second detailed specification.

References: [agent-browser](https://github.com/vercel-labs/agent-browser), and [the verification-skill pattern](https://github.com/cursor/plugins/blob/main/pstack/skills/create-verification-skill/SKILL.md).
