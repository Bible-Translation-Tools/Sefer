// The clips, in the order the stitched video plays them. Each starts from the
// fixture's projects page in a fresh browser, so any one can be recorded
// again alone (`pnpm clips edit-a-verse`) and the video stitched again.
// Captions name what a person sees, in plain words; they become WebVTT, never
// pixels.

import type { Clip } from "./kit.ts";

const EDITOR = "[data-testid=editor-host] .cm-content";

const openProject = async (page: Parameters<NonNullable<Clip["setup"]>>[0]): Promise<void> => {
  await page.getByRole("button", { name: "Open project" }).first().click();
  await page.locator(EDITOR).waitFor();
  await page.waitForTimeout(600);
};

export const clips: readonly Clip[] = [
  {
    name: "open-a-project",
    title: "Opening a project",
    async run(t) {
      await t.caption("Projects you have loaded are listed here");
      await t.ring(t.page.getByRole("listitem").filter({ hasText: "small-nt" }));
      await t.caption("Open one to start working");
      await t.click(t.page.getByRole("button", { name: "Open project" }), 1500);
      await t.caption("Books are on the left; the text opens beside them");
      await t.ring(t.page.getByRole("navigation", { name: "Books" }), 1600);
      await t.caption("Pick a chapter to go to it");
      await t.click(t.page.getByRole("button", { name: "2", exact: true }), 1400);
      await t.caption("");
    },
  },
  {
    name: "edit-a-verse",
    title: "Changing a verse",
    setup: openProject,
    async run(t) {
      await t.caption("Click in a verse and type, like any document");
      await t.click(await t.after(EDITOR, "Blessed is the man"), 300);
      await t.page.keyboard.type(", the one", { delay: 70 });
      await t.wait(400);
      await t.caption("Sefer saves to this device as you type");
      await t.ring(
        t.page
          .getByRole("navigation", { name: "Sefer" })
          .getByRole("button", { name: /^(Saved|Unsaved|Saving)/u }),
        2200,
      );
      await t.caption("Undo takes a change back");
      await t.click(t.page.getByRole("button", { name: "Undo" }), 1500);
      await t.caption("");
    },
  },
];
