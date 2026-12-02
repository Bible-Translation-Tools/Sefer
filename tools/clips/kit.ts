// The recording kit: what a clip script can do on the page, and the overlay
// that shows it. The overlay is two elements injected into the page — a
// cursor that glides to each control, and a ring that circles one — so the
// app itself carries nothing for recording. Captions are never drawn on the
// page: each caption() is a cue, written beside the video as WebVTT, so the
// words can be translated without recording again.

import type { Locator, Page } from "playwright";

export interface Cue {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface Clip {
  /** The file name and the chapter's id. */
  readonly name: string;
  /**
   * Which dev server the clip runs on. "fixture" (the default) is the plain
   * dev server; "wacs" is the one `pnpm dev:wacs` starts, talking to the
   * local WACS (`pnpm wacs:up`). Both start on `/projects?fixture=1`.
   */
  readonly server?: "fixture" | "wacs";
  /** The chapter's title in the stitched video. */
  readonly title: string;
  /**
   * Where a person can try it themselves: an app path, which the in-app
   * clips page (`/tutorial`, design builds only) opens with `?fixture=1`.
   * None for the WACS clips, which need the local WACS.
   */
  readonly tryAt?: string;
  /**
   * Gets from the common start (the fixture's projects page) to where the
   * clip begins. Not in the video: it is trimmed off with the loading.
   */
  readonly setup?: (page: Page) => Promise<void>;
  readonly run: (kit: Kit) => Promise<void>;
}

export interface Kit {
  readonly page: Page;
  /**
   * Starts a caption cue; the previous one ends here. An empty string ends it
   * without a new one. Drawn on the page only when recording with --captions.
   */
  caption(text: string): Promise<void>;
  /** Glides the cursor to the element without clicking. */
  point(target: Target): Promise<void>;
  /** Circles the element (and dims the rest) for `ms`, without clicking. */
  ring(target: Target, ms?: number): Promise<void>;
  click(target: Target, waitAfterMs?: number): Promise<void>;
  /** A right-click, for the editor's Line type menu. */
  rightClick(target: Target, waitAfterMs?: number): Promise<void>;
  /** Glides there and rests the real mouse on it, so hover popups open. */
  hover(target: Target, waitAfterMs?: number): Promise<void>;
  /** Opens the command palette (Ctrl/Cmd+K) and types into it; Enter is the caller's. */
  palette(text: string): Promise<void>;
  type(target: Target, text: string): Promise<void>;
  key(name: string): Promise<void>;
  wait(ms: number): Promise<void>;
  /** The point just after `text` inside `container`, for placing a caret. */
  after(container: string, text: string): Promise<Point>;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

type Target = string | Locator | Point;

const ACCENT = "#e0457b";
const GLIDE_MS = 450;
const KEY_DELAY_MS = 70;

// The overlay's three elements are manual popovers, so they sit in the top
// layer: the app's dialogs, menus and toasts are popovers too, and anything
// outside the top layer is drawn under them. A popover shown later is drawn
// above, so the overlay is shown again each time it is used, which puts it
// back on top of whatever the app opened since.
const OVERLAY = ({ accent, glide }: { accent: string; glide: number }): void => {
  const ids = ["clip-ring", "clip-cursor", "clip-caption"];
  const reset = "inset:auto;margin:0;overflow:visible;color:inherit;";
  if (document.getElementById("clip-cursor") === null) {
    const cursor = document.createElement("div");
    cursor.id = "clip-cursor";
    cursor.style.cssText = `${reset}position:fixed;z-index:2147483647;left:-40px;top:-40px;width:22px;height:22px;padding:0;border-radius:50%;background:${accent}d9;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.4);pointer-events:none;transform:translate(-50%,-50%);transition:left ${String(glide)}ms ease,top ${String(glide)}ms ease,transform .15s`;
    const ring = document.createElement("div");
    ring.id = "clip-ring";
    ring.style.cssText = `${reset}position:fixed;z-index:2147483646;padding:0;background:transparent;pointer-events:none;border:3px solid ${accent};border-radius:10px;box-shadow:0 0 0 9999px rgba(0,0,0,.35);opacity:0;transition:opacity .25s,left .3s,top .3s,width .3s,height .3s`;
    const caption = document.createElement("div");
    caption.id = "clip-caption";
    caption.style.cssText = `${reset}position:fixed;z-index:2147483647;left:50%;top:auto;bottom:28px;transform:translateX(-50%);max-width:80%;padding:10px 18px;border:0;border-radius:10px;background:rgba(15,15,20,.85);color:#fff;font:600 20px/1.35 system-ui,sans-serif;text-align:center;pointer-events:none;opacity:0;transition:opacity .2s`;
    for (const element of [ring, cursor, caption]) element.popover = "manual";
    document.body.append(ring, cursor, caption);
  }
  for (const id of ids) {
    const element = document.getElementById(id);
    if (element === null) continue;
    if (element.matches(":popover-open")) element.hidePopover();
    element.showPopover();
    element.getBoundingClientRect();
  }
};

export const makeKit = (
  page: Page,
  now: () => number,
  cues: Cue[],
  burn: boolean,
): { readonly kit: Kit; readonly finish: () => void } => {
  let open: { start: number; text: string } | undefined;
  const closeCue = (): void => {
    if (open !== undefined) cues.push({ ...open, end: now() });
    open = undefined;
  };

  const locate = (target: string | Locator): Locator =>
    typeof target === "string" ? page.locator(target).first() : target.first();

  const overlay = (): Promise<void> => page.evaluate(OVERLAY, { accent: ACCENT, glide: GLIDE_MS });

  const box = async (target: Target) => {
    if (typeof target === "object" && "x" in target) return { ...target, width: 0, height: 0 };
    const element = locate(target);
    await element.waitFor({ state: "visible" });
    await element.scrollIntoViewIfNeeded();
    const found = await element.boundingBox();
    if (found === null) throw new Error(`no box for ${String(target)}`);
    return found;
  };

  const moveCursor = (at: Point): Promise<void> =>
    page.evaluate(({ x, y }) => {
      const cursor = document.getElementById("clip-cursor");
      if (cursor !== null)
        Object.assign(cursor.style, { left: `${String(x)}px`, top: `${String(y)}px` });
    }, at);

  // Waits (up to 2 s) for the target to stop moving: a menu still opening
  // or a group still expanding reports where it is passing through.
  const centre = async (target: Target): Promise<Point> => {
    let b = await box(target);
    for (let tries = 0; tries < 20; tries++) {
      await page.waitForTimeout(100);
      const next = await box(target);
      const still = Math.abs(next.x - b.x) + Math.abs(next.y - b.y) < 1;
      b = next;
      if (still) break;
    }
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };

  // Measured again once the cursor arrives: a menu that was still opening or
  // a group still expanding has moved the target in the meantime.
  const glide = async (target: Target): Promise<Point> => {
    await overlay();
    const first = await centre(target);
    await moveCursor(first);
    await page.waitForTimeout(GLIDE_MS + 100);
    const at = await centre(target);
    if (Math.abs(at.x - first.x) + Math.abs(at.y - first.y) > 2) {
      await moveCursor(at);
      await page.waitForTimeout(GLIDE_MS);
    }
    return at;
  };

  const press = (scale: string): Promise<void> =>
    page.evaluate((s) => {
      const cursor = document.getElementById("clip-cursor");
      if (cursor !== null) cursor.style.transform = `translate(-50%,-50%) scale(${s})`;
    }, scale);

  const kit: Kit = {
    page,
    async caption(text) {
      closeCue();
      if (text !== "") open = { start: now(), text };
      if (!burn) return;
      await overlay();
      await page.evaluate((words) => {
        const bar = document.getElementById("clip-caption");
        if (bar === null) return;
        if (words !== "") bar.textContent = words;
        bar.style.opacity = words === "" ? "0" : "1";
      }, text);
    },
    async point(target) {
      await glide(target);
    },
    async ring(target, ms = 1800) {
      await glide(target);
      const b = await box(target);
      const pad = 6;
      await page.evaluate(
        ({ x, y, w, h }) => {
          const ring = document.getElementById("clip-ring");
          if (ring === null) return;
          Object.assign(ring.style, {
            left: `${String(x)}px`,
            top: `${String(y)}px`,
            width: `${String(w)}px`,
            height: `${String(h)}px`,
            opacity: "1",
          });
        },
        { x: b.x - pad, y: b.y - pad, w: b.width + pad * 2, h: b.height + pad * 2 },
      );
      await page.waitForTimeout(ms);
      await page.evaluate(() => {
        const ring = document.getElementById("clip-ring");
        if (ring !== null) ring.style.opacity = "0";
      });
      await page.waitForTimeout(300);
    },
    async click(target, waitAfterMs = 900) {
      const at = await glide(target);
      await press("0.75");
      // An element is clicked through Playwright, which finds it where it is
      // now; only a bare point (a caret in the text) is clicked by position.
      if (typeof target === "object" && "x" in target) await page.mouse.click(at.x, at.y);
      else await locate(target).click();
      await press("1");
      await page.waitForTimeout(waitAfterMs);
    },
    async rightClick(target, waitAfterMs = 900) {
      const at = await glide(target);
      await press("0.75");
      await page.mouse.click(at.x, at.y, { button: "right" });
      await press("1");
      await page.waitForTimeout(waitAfterMs);
    },
    async hover(target, waitAfterMs = 1500) {
      const at = await glide(target);
      await page.mouse.move(at.x, at.y);
      await page.waitForTimeout(waitAfterMs);
    },
    async palette(text) {
      await page.keyboard.press("ControlOrMeta+k");
      const input = page.getByTestId("palette-input");
      await input.waitFor();
      await page.waitForTimeout(400);
      await input.pressSequentially(text, { delay: KEY_DELAY_MS });
      await page.waitForTimeout(700);
    },
    async type(target, text) {
      await kit.click(target, 200);
      await page.keyboard.type(text, { delay: KEY_DELAY_MS });
    },
    async key(name) {
      await page.keyboard.press(name);
    },
    wait: (ms) => page.waitForTimeout(ms),
    async after(container, text) {
      const found = await page.evaluate(
        ({ container, text }) => {
          const root = document.querySelector(container);
          if (root === null) return undefined;
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            const at = node.textContent?.indexOf(text) ?? -1;
            if (at < 0) continue;
            const range = document.createRange();
            range.setStart(node, at + text.length);
            range.setEnd(node, at + text.length);
            const rect = range.getBoundingClientRect();
            return { x: rect.x + 1, y: rect.y + rect.height / 2 };
          }
          return undefined;
        },
        { container, text },
      );
      if (found === undefined) throw new Error(`no "${text}" in ${container}`);
      return found;
    },
  };
  return { kit, finish: closeCue };
};
