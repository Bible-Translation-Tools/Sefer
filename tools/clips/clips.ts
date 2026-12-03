// The tutorial videos and the clips they are made of. A video is one section
// of the V1 testing checklist (documentation/volunteer-testing.md), a few
// minutes long; its chapters open on a title card, and its clips, one idea
// each, are the chapters' subchapters. `pnpm clips getting-started` records
// one video; documentation/clips/README.md is the index.
//
// A clip that opens a chapter starts from the fixture's projects page and gets
// to its place in `setup`, behind the card. A clip that follows another in
// its chapter starts where that one ended, and `lead` gets it on camera to
// where it begins.
//
// Captions are for translators: short, plain, and saying why as well as
// what. They become WebVTT, never pixels, so they can be translated.
//
// Handles are roles, names and data-testids, so the scripts outlive a change
// of look. A clip's setup is trimmed off the video: it may take shortcuts a
// person would not (an API call standing in for a teammate), its run may not.

import type { Page } from "playwright";

import { LOCAL_WACS } from "../../src/core/remote/channels.ts";
import { ACCOUNTS, type Account } from "../wacs/accounts.ts";
import type { Clip, Kit, Video } from "./kit.ts";
import { GATEWAY, TEAM_REPO, projectZip } from "./teamProject.ts";

const EDITOR = "[data-testid=editor-host] .cm-content";

// --- Getting to a starting place (trimmed off the video) -------------------

const openCard = async (page: Page, heading: string): Promise<void> => {
  await page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: heading, exact: true }) })
    .getByRole("button", { name: "Open project" })
    .click();
  await page.locator(EDITOR).waitFor();
  await page.waitForTimeout(1000);
};

const openSmall = (page: Page): Promise<void> => openCard(page, "small-nt");

/**
 * The English New Testament's card. A video's computer holds it once, from
 * WACS or from the zip, never both, so its title finds it.
 */
const englishCard = (page: Page) =>
  page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: "English", exact: true }) })
    .filter({ has: page.getByRole("button", { name: "Open project" }) })
    .first();

/** Brings the English New Testament in from its zip, unless this browser has it already. */
const bringEnglish = async (page: Page): Promise<void> => {
  if ((await englishCard(page).count()) > 0) return;
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "zip", exact: true }).click();
  await (await chooser).setFiles(projectZip());
  await page.getByRole("button", { name: "Close" }).click();
  await englishCard(page).waitFor();
};

const openEnglish = async (page: Page): Promise<void> => {
  await bringEnglish(page);
  await englishCard(page).getByRole("button", { name: "Open project" }).click();
  await page.locator(EDITOR).waitFor();
  await page.waitForTimeout(1000);
};

/** Goes to a place the way a person would, through the palette. */
const goTo = async (page: Page, place: string): Promise<void> => {
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("palette-input").fill(place);
  await page.waitForTimeout(400);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(1500);
};

/** Opens the app bar's menu and picks an item. */
const fromMenu = async (page: Page, item: string | RegExp): Promise<void> => {
  await page.getByTestId("app-bar-menu").click();
  await page.getByRole("menuitem", { name: item }).click();
};

const chapterOf = async (page: Page, book: string, chapter: string): Promise<void> => {
  const books = page.getByRole("navigation", { name: "Books" });
  await books.getByRole("button", { name: book, exact: true }).click();
  await page.waitForTimeout(400);
  await books
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: book, exact: true }) })
    .getByRole("button", { name: chapter, exact: true })
    .click();
  await page.locator(EDITOR).waitFor();
  await page.waitForTimeout(800);
};

/** Leaves a little room above the verse the palette scrolled to the top. */
const breathe = async (page: Page): Promise<void> => {
  await page.mouse.move(760, 420);
  await page.mouse.wheel(0, -170);
  await page.waitForTimeout(600);
};

/** Places the caret right after `text` with a real click, then types. */
const typeAfter = async (page: Page, text: string, typed: string): Promise<void> => {
  const point = await page.evaluate(
    ({ selector, text }) => {
      const root = document.querySelector(selector);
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
    { selector: EDITOR, text },
  );
  if (point === undefined) throw new Error(`no "${text}" in the editor`);
  await page.mouse.click(point.x, point.y);
  await page.keyboard.type(typed);
  await page.waitForTimeout(2500);
};

const saveButtonOf = (page: Page) =>
  page
    .getByRole("navigation", { name: "Sefer" })
    .getByRole("button", { name: /^(Save changes|Saving)/u });

/** Records a version through Review, then goes back to the book. */
const recordVersion = async (page: Page, message: string): Promise<void> => {
  await saveButtonOf(page).click();
  await page.locator("[data-review-record]").click();
  const name = page.getByRole("textbox", { name: /your name/iu });
  if ((await name.count()) > 0) await name.fill("Ruth");
  await page.getByRole("textbox", { name: /what did you change/iu }).fill(message);
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await page.locator("[data-review-record-done]").click();
  await page.getByRole("button", { name: /^Back to /u }).click();
  await page.locator(EDITOR).waitFor();
  await page.waitForTimeout(800);
};

// --- The local WACS (clips with server: "wacs") -----------------------------

const WACS = LOCAL_WACS.contentHost;

const basic = (account: Account): Record<string, string> => ({
  Authorization: `Basic ${Buffer.from(`${account.username}:${account.password}`).toString("base64")}`,
});

const signIn = async (page: Page, account: Account): Promise<void> => {
  await page.getByRole("button", { name: "Sign in…" }).first().click();
  const user = page.getByRole("textbox", { name: "Email or username" });
  const password = page.getByRole("textbox", { name: "Password", exact: true });
  // The form can still be settling as it opens; fill until both fields hold.
  for (let tries = 0; tries < 5; tries++) {
    await page.waitForTimeout(300);
    await user.fill(account.username);
    await password.fill(account.password);
    if ((await user.inputValue()) === account.username) break;
  }
  await password.press("Enter");
  await page
    .getByRole("button", { name: `Signed in as ${account.username}` })
    .first()
    .waitFor();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
};

const cloneByLink = async (page: Page, repo: string): Promise<void> => {
  await page.getByRole("searchbox", { name: /paste a repository link/u }).fill(`${WACS}/${repo}`);
  await page.getByRole("button", { name: "Clone this repository" }).click();
  await page.getByRole("button", { name: "Close" }).click();
};

/** A repository a clip creates, removed first so the clip can run again. */
const removeRepo = async (repo: string, account: Account): Promise<void> => {
  await fetch(`${WACS}/api/v1/repos/${repo}`, { method: "DELETE", headers: basic(account) });
};

/** A teammate's edit on the server: Bob rewords 3 John 1:1 (and back, the next time). */
const teammateEdits = async (repo: string): Promise<void> => {
  const api = `${WACS}/api/v1/repos/${repo}/contents/65-3JN.usfm`;
  // SAFETY: Forgejo's contents API answers a file with this shape.
  const got = (await (await fetch(api, { headers: basic(ACCOUNTS.bob) })).json()) as {
    readonly content: string;
    readonly sha: string;
  };
  const text = Buffer.from(got.content, "base64").toString("utf8");
  const next = text.includes("beloved Gaius")
    ? text.replace("beloved Gaius", "dear Gaius")
    : text.replace("dear Gaius", "beloved Gaius");
  const put = await fetch(api, {
    method: "PUT",
    headers: { ...basic(ACCOUNTS.bob), "Content-Type": "application/json" },
    body: JSON.stringify({
      sha: got.sha,
      content: Buffer.from(next).toString("base64"),
      message: "3 John 1:1: wording",
    }),
  });
  if (!put.ok) throw new Error(`Bob's edit was refused: ${String(put.status)}`);
};

// --- Small pieces the clips share -----------------------------------------

const saveButton = (t: Kit) => saveButtonOf(t.page);

const undoButton = (t: Kit) =>
  t.page.getByRole("navigation", { name: "Sefer" }).getByRole("button", { name: "Undo" });

const menuItem = async (t: Kit, item: string | RegExp): Promise<void> => {
  await t.click(t.page.getByTestId("app-bar-menu"), 900);
  await t.click(t.page.getByRole("menuitem", { name: item }), 1800);
};

const line = (t: Kit, text: string) => t.page.locator(`${EDITOR} .cm-line`, { hasText: text });

const bookRow = (t: Kit, book: string) =>
  t.page
    .getByRole("navigation", { name: "Books" })
    .getByRole("listitem")
    .filter({ has: t.page.getByRole("button", { name: book, exact: true }) });

export const clips: readonly Clip[] = [
  {
    name: "first-look",
    title: "Sefer the first time",
    async run(t) {
      await t.caption("The first time, Sefer has no projects in it yet");
      await t.ring(t.page.getByText(/^Drop a project folder/u).first(), 2600);
      await t.caption("Bring one in from WACS, or from a zip or folder on your computer");
      await t.ring(t.page.getByRole("table", { name: "Projects available on WACS" }), 2800);
      await t.caption("");
    },
  },
  {
    name: "open-a-project",
    title: "Opening a project",
    async run(t) {
      const card = t.page.getByRole("listitem").filter({ hasText: "small-nt" });
      await t.caption("Projects already on this device are listed here");
      await t.ring(card, 2400);
      await t.caption("Open one to start working on it");
      await t.click(card.getByRole("button", { name: "Open project" }), 2000);
      await t.caption("The books are on the left, the text beside them");
      await t.ring(t.page.getByRole("navigation", { name: "Books" }), 2400);
      await t.caption("Pick a chapter to go straight to it");
      await t.click(t.page.getByRole("button", { name: "2", exact: true }), 2200);
      await t.caption("");
    },
  },
  {
    name: "interface-language",
    title: "Interface language",
    async run(t) {
      const field = t.page.getByTestId("palette-input");
      await t.caption("Choose the language of Sefer's menus and buttons");
      // "espa" finds Change language…, whose Enter opens the list of languages.
      await t.palette("espa");
      await t.wait(700);
      await t.key("Enter");
      await t.wait(900);
      await field.pressSequentially("espa", { delay: 90 });
      await t.wait(700);
      await t.key("Enter");
      await t.wait(2000);
      await t.caption("It changes at once; your projects' text never does");
      await t.ring(t.page.getByRole("navigation", { name: "Sefer" }), 2600);
      await t.wait(1200);
      await t.caption("Change it back the same way");
      await t.palette("idioma");
      await t.wait(700);
      await t.key("Enter");
      await t.wait(900);
      await field.pressSequentially("english", { delay: 90 });
      await t.wait(700);
      // "Automático (English)" comes first; English itself is the next.
      await t.key("ArrowDown");
      await t.wait(400);
      await t.key("Enter");
      await t.wait(2000);
      await t.caption("");
    },
  },
  {
    name: "wacs-sign-in",
    title: "Signing in to WACS",
    server: "wacs",
    async run(t) {
      await t.caption("Sign in with your WACS account to share your work");
      await t.click(t.page.getByRole("button", { name: "Sign in…" }), 1400);
      await t.caption("Your username or email, and your password");
      await t.type(t.page.getByRole("textbox", { name: "Email or username" }), "alice");
      await t.type(t.page.getByRole("textbox", { name: "Password", exact: true }), "alice-local");
      await t.wait(500);
      await t.click(t.page.getByRole("button", { name: "Sign in", exact: true }), 2200);
      await t.caption("The account button shows who is signed in");
      await t.key("Escape");
      await t.ring(t.page.getByRole("button", { name: "Signed in as alice" }).first(), 2400);
      await t.caption("");
    },
  },
  {
    name: "wacs-download",
    title: "Downloading a project from WACS",
    server: "wacs",
    async setup(page) {
      await signIn(page, ACCOUNTS.alice);
    },
    async run(t) {
      await t.caption("Projects on WACS are listed here; search by language");
      await t.ring(t.page.getByRole("table", { name: "Projects available on WACS" }), 2400);
      await t.caption("Or paste the link a teammate sent you");
      await t.click(t.page.getByRole("searchbox", { name: /paste a repository link/u }), 300);
      await t.page.keyboard.insertText(`${WACS}/${TEAM_REPO}`);
      await t.wait(1200);
      await t.click(t.page.getByRole("button", { name: "Clone this repository" }), 3000);
      await t.click(t.page.getByRole("button", { name: "Close" }), 1200);
      await t.caption("It is now on this device, ready to open");
      await t.ring(englishCard(t.page), 2400);
      await t.caption("");
    },
  },
  {
    name: "import-a-zip",
    title: "Importing a project from a zip",
    async run(t) {
      await t.caption("No internet? A zip brings a project in from your computer");
      await t.ring(t.page.getByRole("button", { name: "zip", exact: true }), 2200);
      await t.caption("Choose the zip a teammate gave you");
      const chooser = t.page.waitForEvent("filechooser");
      await t.click(t.page.getByRole("button", { name: "zip", exact: true }), 300);
      await (await chooser).setFiles(projectZip());
      await t.wait(3000);
      await t.caption("Sefer reads it and adds it to your projects");
      await t.click(t.page.getByRole("button", { name: "Close" }), 1200);
      await t.ring(englishCard(t.page), 2400);
      await t.caption("");
    },
  },
  {
    name: "move-around",
    title: "Moving around a project",
    setup: openEnglish,
    async lead(t) {
      await t.caption("Open a project to start reading");
      await t.click(englishCard(t.page).getByRole("button", { name: "Open project" }), 2000);
      await t.page.locator(EDITOR).waitFor();
    },
    async run(t) {
      const books = t.page.getByRole("navigation", { name: "Books" });
      await t.caption("Open a book, then pick one of its chapters");
      await t.click(books.getByRole("button", { name: "Mark", exact: true }), 900);
      await t.click(bookRow(t, "Mark").getByRole("button", { name: "4", exact: true }), 2000);
      await t.caption("Or type a book's name to find it");
      await t.type(t.page.getByRole("searchbox", { name: "Search for book and chapter" }), "gal");
      await t.wait(1200);
      await t.click(books.getByRole("button", { name: "Galatians", exact: true }), 900);
      await t.click(bookRow(t, "Galatians").getByRole("button", { name: "5", exact: true }), 2000);
      await t.caption("Ctrl+K opens the command palette; type a reference");
      await t.palette("Mat 5:3");
      await t.wait(900);
      await t.key("Enter");
      await t.wait(2200);
      await t.caption("Hide the book list to give the text more room");
      await t.click(t.page.getByRole("button", { name: "Hide books" }), 2000);
      await t.click(t.page.getByRole("button", { name: /Show books/u }), 1500);
      await t.caption("");
    },
  },
  {
    name: "edit-a-verse",
    title: "Changing a verse",
    async setup(page) {
      await openEnglish(page);
      await chapterOf(page, "Philemon", "1");
    },
    async run(t) {
      await t.caption("Click in a verse and type, like any document");
      await t.click(await t.after(EDITOR, "when I mention you in my prayers"), 300);
      await t.page.keyboard.type(" every day", { delay: 90 });
      await t.wait(800);
      await t.caption("Sefer saves to this device as you type");
      await t.ring(saveButton(t), 3000);
      await t.caption("Undo takes a change back");
      await t.click(undoButton(t), 2000);
      await t.caption("Redo, in the menu, brings it back");
      await menuItem(t, "Redo");
      await t.caption("");
    },
  },
  {
    name: "line-types",
    title: "Changing a line's type",
    async setup(page) {
      await openEnglish(page);
      await chapterOf(page, "Philemon", "1");
    },
    async run(t) {
      await t.caption("Right-click a line to see what it can become");
      await t.rightClick(await t.after(EDITOR, "I always thank my God"), 1800);
      await t.caption("Make it poetry, a heading, or another kind of line");
      await t.click(t.page.getByRole("menuitemradio", { name: "Poetry 1" }), 2200);
      await t.caption("Add paragraph starts a new paragraph at that point");
      await t.rightClick(await t.after(EDITOR, "the love you have for all his holy people."), 1200);
      await t.click(t.page.getByTestId("line-menu-group-spacing"), 1000);
      await t.click(t.page.getByTestId("line-menu-insert.paragraph"), 2200);
      await t.caption("No backslash markers needed; Undo takes either back");
      await t.wait(2400);
      await t.caption("");
    },
  },
  {
    name: "add-a-footnote",
    title: "Adding a footnote",
    async setup(page) {
      await openEnglish(page);
      await chapterOf(page, "Philemon", "1");
    },
    async run(t) {
      await t.caption("Right-click where the footnote belongs");
      await t.rightClick(await t.after(EDITOR, "our dear friend"), 1600);
      await t.caption("Choose Footnote, type the note, and add it");
      await t.click(t.page.getByTestId("line-menu-footnote-open"), 900);
      await t.type(t.page.getByTestId("line-menu-footnote-text"), "Or: our beloved friend");
      await t.wait(600);
      await t.click(t.page.getByTestId("line-menu-footnote"), 1800);
      await t.caption("Its mark now sits in the verse, where you put it");
      await t.ring(line(t, "our dear friend").first(), 2800);
      await t.caption("");
    },
  },
  {
    name: "verse-numbers",
    title: "Correcting a verse number",
    async setup(page) {
      await openEnglish(page);
      await goTo(page, "2 Th 2:5");
      await breathe(page);
    },
    async run(t) {
      await t.caption("Here verse 5 is written twice");
      await t.ring(
        line(t, "Do you not remember").locator(".usfm-num-v", { hasText: /^5$/u }).last(),
        2200,
      );
      await t.caption("Click a verse number to change it");
      await t.click(
        line(t, "Do you not remember").locator(".usfm-num-v", { hasText: /^5$/u }).last(),
        1400,
      );
      await t.caption("Type the right number and press Enter");
      await t.click(t.page.getByRole("textbox", { name: "Verse number" }), 300);
      await t.key("ControlOrMeta+a");
      await t.page.keyboard.type("6", { delay: 120 });
      await t.wait(500);
      await t.key("Enter");
      await t.wait(2000);
      await t.caption("Backspace never deletes a verse number by accident");
      await t.wait(2400);
      await t.caption("");
    },
  },
  {
    name: "insert-a-verse",
    title: "Inserting a missing verse",
    async setup(page) {
      await openEnglish(page);
      await goTo(page, "Php 4:4");
      await breathe(page);
    },
    async lead(t) {
      await t.caption("Ctrl+K and a reference goes straight there");
      await t.palette("Php 4:4");
      await t.key("Enter");
      await t.wait(1500);
      await breathe(t.page);
    },
    async run(t) {
      await t.caption("Verse 5 has no number: it runs into verse 4");
      await t.ring(line(t, "Let your gentleness").first(), 2400);
      await t.caption("Put the cursor where the verse starts");
      await t.click(await t.after(EDITOR, "Again I will say, rejoice."), 800);
      await t.caption("In the command palette, run Insert verse");
      await t.palette("insert verse");
      await t.key("Enter");
      await t.wait(2200);
      await t.caption("Sefer gives it the next number");
      await t.ring(line(t, "Let your gentleness").first(), 2600);
      await t.caption("");
    },
  },
  {
    name: "usfm-mode",
    title: "Working in USFM",
    async setup(page) {
      await openEnglish(page);
      await chapterOf(page, "Philemon", "1");
    },
    async run(t) {
      await t.caption("USFM markers can be typed straight into the text");
      await t.click(await t.after(EDITOR, "meets in your"), 300);
      await t.key("End");
      await t.wait(300);
      await t.page.keyboard.type("\\s ", { delay: 160 });
      await t.page.keyboard.type("Grace and peace", { delay: 80 });
      await t.wait(1200);
      await t.caption("Sefer offers USFM mode, which shows every marker");
      await t.click(t.page.getByRole("button", { name: "Switch to USFM" }), 2200);
      await t.ring(line(t, "Grace and peace").first(), 2200);
      await t.caption("The book's menu switches back to formatted text");
      await t.click(t.page.getByTestId("toolbar-kebab"), 1000);
      await t.click(t.page.getByRole("switch", { name: "USFM" }), 1400);
      await t.key("Escape");
      await t.ring(line(t, "Grace and peace").first(), 2400);
      await t.caption("");
    },
  },
  {
    name: "save-and-review",
    title: "Saving and recording a version",
    setup: openSmall,
    async run(t) {
      await t.caption("Your edits are saved on this device as you type");
      await t.click(await t.after(EDITOR, "Blessed is the man"), 300);
      await t.page.keyboard.type(", the one", { delay: 90 });
      await t.wait(2600);
      await t.caption("Save shows every change since your last version");
      await t.click(saveButton(t), 2200);
      await t.caption("Keep each change, or take back the old wording");
      await t.ring(t.page.getByRole("button", { name: "Keep the editor's" }).first(), 2200);
      await t.caption("Save records a version, with your name and a note");
      await t.click(t.page.locator("[data-review-record]"), 1000);
      await t.type(t.page.getByRole("textbox", { name: /your name/iu }), "Ruth");
      await t.type(
        t.page.getByRole("textbox", { name: /what did you change/iu }),
        "Psalm 1 wording",
      );
      await t.wait(500);
      await t.click(t.page.getByRole("dialog").getByRole("button", { name: "Save" }), 2200);
      await t.caption("The version is kept in History");
      await t.click(t.page.locator("[data-review-record-done]"), 1000);
      await t.click(t.page.getByRole("link", { name: "History" }), 2400);
      await t.caption("");
    },
  },
  {
    name: "history",
    title: "History",
    async setup(page) {
      await openSmall(page);
      await typeAfter(page, "Blessed is the man", ", the one");
      await recordVersion(page, "Psalm 1:1 wording");
      await typeAfter(page, "he meditates day and night", " always");
      await recordVersion(page, "Psalm 1:2 wording");
      await typeAfter(page, "he meditates day and night always", " and ever");
    },
    async run(t) {
      await t.caption("History lists every version recorded, newest first");
      await menuItem(t, "History");
      await t.caption("Choose a version to see what changed in it");
      await t.click(t.page.locator("[data-commit]").first(), 2600);
      await t.caption("Yours differs shows your text now beside it");
      await t.click(t.page.getByRole("button", { name: "Yours differs" }).first(), 2800);
      await t.caption("Adopt brings that version's wording back");
      await t.ring(t.page.getByRole("button", { name: /^Adopt/u }).last(), 2400);
      await t.caption("");
    },
  },
  {
    name: "find-across-books",
    title: "Finding a word across books",
    setup: openEnglish,
    async run(t) {
      await t.caption("Find in project searches every book at once");
      await t.palette("find in project");
      await t.key("Enter");
      await t.wait(1200);
      await t.type(t.page.getByPlaceholder("Find in project"), "shepherd");
      await t.key("Enter");
      await t.wait(1800);
      await t.caption("Each result is a verse card, grouped by book");
      await t.ring(t.page.getByRole("navigation").filter({ hasText: "Matthew" }).last(), 2400);
      await t.caption("Show more of the text around a result");
      await t.click(t.page.getByRole("button", { name: /^Show verse/iu }).first(), 2200);
      await t.caption("Click the reference to open that verse in the book");
      await t.click(t.page.locator("[data-card-title-link]").first(), 2400);
      await t.caption("");
    },
  },
  {
    name: "find-and-replace",
    title: "Replacing one match at a time",
    setup: openEnglish,
    async run(t) {
      await t.caption("Type a word to find, and what should replace it");
      await t.palette("find in project");
      await t.key("Enter");
      await t.wait(1200);
      await t.type(t.page.getByPlaceholder("Find in project"), "thousands");
      await t.key("Enter");
      await t.wait(1400);
      await t.type(t.page.getByTestId("find-replacement"), "myriads");
      await t.wait(1000);
      await t.caption("Each click of Replace changes one match, no more");
      await t.click(t.page.locator("[data-card-action=replace]").first(), 1200);
      // The message closes itself after five seconds; resting the mouse on it holds it.
      await t.caption("Changed your mind? Undo on the message puts it back");
      const notice = t.page.getByRole("region", { name: "Notifications" });
      await t.hover(notice.getByText("Replaced one match."), 1400);
      await t.click(notice.getByRole("button", { name: "Undo" }), 2600);
      await t.caption("");
    },
  },
  {
    name: "source-text",
    title: "A source text beside yours",
    server: "wacs",
    async setup(page) {
      await openEnglish(page);
      await chapterOf(page, "Philemon", "1");
    },
    async run(t) {
      const resources = t.page.locator("[data-references]").first();
      await t.caption("Show resources opens a column beside your text");
      await t.click(t.page.getByRole("button", { name: "Show resources" }), 1600);
      await t.caption("Choose a language to download its ULB");
      await t.click(t.page.getByRole("button", { name: /Choose a language/u }).first(), 1400);
      await t.click(t.page.getByText("Latin American Spanish (es-419)"), 1200);
      await t.click(t.page.getByTestId(`reference-fetch-${GATEWAY.org}/${GATEWAY.ulb}`), 300);
      await t.caption("It downloads once, and stays on this device");
      await t.page
        .getByText("Installed on device", { exact: true })
        .first()
        .waitFor({ timeout: 120_000 });
      await t.wait(800);
      await t.click(t.page.getByText("Español Latino Americano ULB").first(), 1800);
      await t.caption("Now the source reads beside your translation");
      await t.ring(resources, 2400);
      await t.caption("Click in a verse, and the source follows it");
      await t.click(await t.after(EDITOR, "I appeal to you instead"), 2400);
      await t.caption("");
    },
  },
  {
    name: "translation-notes",
    title: "Translation Notes",
    server: "wacs",
    async run(t) {
      await t.caption("Translation Notes come from the same list");
      await t.click(t.page.getByRole("button", { name: /Latin American Spanish/u }).first(), 1400);
      await t.click(t.page.getByTestId(`reference-fetch-${GATEWAY.org}/${GATEWAY.notes}`), 300);
      await t.caption("A bar shows the download running");
      await t.page
        .locator("[data-references]")
        .getByText("Read only")
        .waitFor({ timeout: 180_000 })
        .catch(async () => {
          await t.page.keyboard.press("Escape");
        });
      await t.wait(800);
      if (
        await t.page
          .getByRole("button", { name: /Latin American Spanish/u })
          .first()
          .isVisible()
      )
        await t.key("Escape");
      await t.caption("The notes follow the verse your cursor is in");
      await t.click(await t.after(EDITOR, "I pray that the sharing"), 2600);
      await t.click(await t.after(EDITOR, "For he once was useless"), 2600);
      await t.caption("");
    },
  },
  {
    name: "key-terms",
    title: "Spiritual terms",
    setup: openEnglish,
    async run(t) {
      const terms = t.page.getByRole("navigation", { name: "Spiritual terms" });
      await t.caption("Spiritual terms lists the key terms to check");
      await t.click(t.page.getByRole("radio", { name: "Spiritual terms" }), 2200);
      await t.caption("Choose a term: each verse it is in is a card");
      await t.click(terms.getByRole("button", { name: /^adoption/u }), 2400);
      await t.caption("Read your verse beside the guide, then approve it");
      await t.click(t.page.getByRole("button", { name: "Approve", exact: true }).first(), 2200);
      await t.caption("The count shows how many of its verses are approved");
      await t.ring(terms.getByRole("button", { name: /^adoption/u }), 2400);
      await t.caption("");
    },
  },
  {
    name: "proofreading-marks",
    title: "Proofreading marks in the text",
    async setup(page) {
      await openEnglish(page);
      await goTo(page, "Rom 3:20");
      await breathe(page);
    },
    async run(t) {
      const mark = t.page.locator(".cm-lintRange", { hasText: "the the" }).first();
      await t.caption("Sefer underlines what may be a mistake");
      await t.ring(mark, 2400);
      await t.caption("A dot at the left edge marks the line too");
      await t.wait(1800);
      await t.caption("Rest the mouse on it to see why");
      await t.hover(mark, 3000);
      await t.caption("Correct the text, and the mark goes away");
      await t.click(await t.after(EDITOR, "the the"), 300);
      for (let i = 0; i < 4; i++) {
        await t.key("Backspace");
        await t.wait(150);
      }
      await t.page.mouse.move(760, 640);
      await t.wait(2600);
      await t.caption("");
    },
  },
  {
    name: "fine-here",
    title: "Marking a finding fine",
    async setup(page) {
      await openEnglish(page);
      await goTo(page, "Mat 1:23");
      await breathe(page);
    },
    async lead(t) {
      await t.palette("Mat 1:23");
      await t.key("Enter");
      await t.wait(1500);
      await breathe(t.page);
    },
    async run(t) {
      const mark = t.page.locator(".cm-lintRange").filter({ hasText: "—" }).first();
      await t.caption("Not every mark is a mistake");
      await t.hover(mark, 3000);
      await t.caption("Fine here hides it in this one place");
      await t.click(t.page.getByRole("button", { name: "Action: Fine here." }), 2200);
      await t.caption("It comes back if the text there changes");
      await t.wait(2600);
      await t.caption("");
    },
  },
  {
    name: "findings-list",
    title: "The Findings list",
    async setup(page) {
      await openEnglish(page);
      await goTo(page, "Mrk 1:1");
    },
    async run(t) {
      const issue = (place: string) =>
        t.page.locator("[data-issue-pick]").locator("xpath=..").filter({ hasText: place }).first();
      await t.caption("Alerts lists every finding, with the text beside it");
      await menuItem(t, /Alerts/u);
      await t.caption("Filter turns each kind of finding on or off");
      await t.click(t.page.getByRole("button", { name: /^Filter/u }).first(), 1400);
      await t.click(t.page.getByRole("switch", { name: /^Empty paragraph/u }), 1600);
      await t.key("Escape");
      await t.wait(600);
      await t.caption("Pick one to go to that place in your text");
      await t.click(issue("Mark 1:9").locator("[data-issue-pick]"), 2400);
      await t.caption("The menu compares it with the rest of the project");
      await t.click(issue("Mark 1:9").locator("[data-issue-menu]"), 1200);
      await t.click(t.page.getByTestId("issue-find-others"), 3600);
      await t.key("Escape");
      await t.wait(600);
      await t.caption("It can also allow a word, or turn a check off");
      await t.click(issue("Mark 1:9").locator("[data-issue-menu]"), 2600);
      await t.key("Escape");
      await t.caption("");
    },
  },
  {
    name: "wacs-put-online",
    title: "Putting a project on WACS",
    server: "wacs",
    async setup(page) {
      await removeRepo("alice/small-nt", ACCOUNTS.alice);
      await signIn(page, ACCOUNTS.alice);
      await openSmall(page);
      await typeAfter(page, "Blessed is the man", ", the one");
      await recordVersion(page, "Psalm 1 wording");
    },
    async run(t) {
      await t.caption("This project is only on this device so far");
      await t.click(t.page.getByRole("button", { name: "Online" }).first(), 2600);
      await t.caption("Review and upload puts it in your WACS account");
      await t.click(
        t.page.getByRole("dialog", { name: "Connection" }).getByRole("button", {
          name: "Review and upload",
        }),
        3200,
      );
      await t.caption("Now it is on WACS, at this address");
      await t.ring(t.page.getByText(`${WACS}/alice/small-nt`).first(), 2600);
      await t.caption("");
    },
  },
  {
    name: "wacs-upload",
    title: "Uploading your work",
    server: "wacs",
    async setup(page) {
      await signIn(page, ACCOUNTS.alice);
      await cloneByLink(page, "alice/en_small-nt");
      await openCard(page, "en_small-nt");
      await typeAfter(page, "Blessed is the man", ", the one");
    },
    async run(t) {
      await t.caption("Record a version of your work as usual");
      await t.click(saveButton(t), 2000);
      await t.click(t.page.locator("[data-review-record]"), 1000);
      await t.type(
        t.page.getByRole("textbox", { name: /what did you change/iu }),
        "Psalm 1 wording",
      );
      await t.click(t.page.getByRole("dialog").getByRole("button", { name: "Save" }), 2400);
      await t.caption("It is kept on this device; Send now uploads it");
      await t.click(t.page.locator("[data-receipt-action]"), 3200);
      await t.click(t.page.locator("[data-review-record-done]"), 1000);
      await t.caption("The connection chip says what is on WACS");
      await t.click(t.page.getByRole("button", { name: /^Online/u }).first(), 2800);
      await t.caption("");
    },
  },
  {
    name: "wacs-receive-updates",
    title: "Receiving a teammate's work",
    server: "wacs",
    async setup(page) {
      await signIn(page, ACCOUNTS.alice);
      await cloneByLink(page, "wa-local/en_shared");
      await openCard(page, "en_shared");
      await teammateEdits("wa-local/en_shared");
      await page.waitForTimeout(1500);
      await fromMenu(page, "Check for updates");
      await page.getByRole("button", { name: "Check for changes" }).click();
      await page
        .getByText(/to receive/u)
        .first()
        .waitFor();
      await page.getByRole("button", { name: /^Back to /u }).click();
      await page.locator(EDITOR).waitFor();
    },
    async run(t) {
      await t.caption("Sefer checks WACS for your team's work");
      await t.ring(t.page.getByRole("button", { name: /Updates to receive/u }).first(), 2400);
      await t.click(t.page.getByRole("button", { name: /Updates to receive/u }).first(), 2000);
      await t.caption("Review the update before it comes into your text");
      await t.click(t.page.getByRole("button", { name: "Review update" }), 2800);
      await t.caption("Each change is yours to take or leave");
      await t.ring(
        t.page.getByRole("button", { name: "Taken from the shared project" }).first(),
        2400,
      );
      await t.caption("Save brings in what you took");
      await t.click(
        t.page.locator("main").getByRole("button", { name: "Save", exact: true }),
        1600,
      );
      await t.click(t.page.getByRole("dialog").getByRole("button", { name: "Save" }), 3000);
      await t.caption("");
    },
  },
  {
    name: "wacs-suggestion",
    title: "Reviewing a suggestion",
    server: "wacs",
    async setup(page) {
      await signIn(page, ACCOUNTS.alice);
      await cloneByLink(page, "alice/en_small-nt");
      await openCard(page, "en_small-nt");
    },
    async run(t) {
      await t.caption("A teammate working in their own copy offered changes");
      await t.click(t.page.getByRole("button", { name: "Online" }).first(), 2000);
      await t.ring(t.page.getByRole("button", { name: "See them" }), 1800);
      await t.click(t.page.getByRole("button", { name: "See them" }), 2200);
      await t.caption("Review it; nothing changes until an editor accepts");
      await t.click(t.page.getByRole("button", { name: "Review", exact: true }), 3000);
      await t.caption("Take each change, or keep what the project has");
      await t.ring(t.page.getByRole("button", { name: "Keep the shared project's" }).first(), 2600);
      await t.caption("");
    },
  },
  {
    name: "team-save",
    title: "Saving and recording a version",
    server: "wacs",
    async setup(page) {
      await signIn(page, ACCOUNTS.alice);
      await cloneByLink(page, TEAM_REPO);
      await openEnglish(page);
      await chapterOf(page, "Philemon", "1");
    },
    async run(t) {
      await t.caption("Alice edits a verse; Sefer saves it on this device as she types");
      await t.click(await t.after(EDITOR, "when I mention you in my prayers"), 300);
      await t.page.keyboard.type(" every day", { delay: 90 });
      await t.wait(600);
      await t.ring(saveButton(t), 2400);
      await t.caption("Review and publish shows what changed since her last version");
      await menuItem(t, "Review and publish");
      await t.wait(800);
      await t.caption("She accepts each change she means to keep");
      await t.click(t.page.getByRole("button", { name: "Accept" }).first(), 1400);
      await t.caption("Save keeps them as a version, with a note for the team");
      await t.click(t.page.getByRole("button", { name: "Save", exact: true }).first(), 1000);
      const dialog = t.page.getByRole("dialog");
      await t.type(dialog.getByRole("textbox"), "Philemon 1:4 wording");
      await t.caption("And sends it to the shared project on WACS");
      await t.click(dialog.getByRole("switch", { name: /Also send/u }), 1000);
      await t.click(dialog.getByRole("button", { name: /^Save and send/u }), 300);
      await dialog.getByText("Sent to the shared project").waitFor({ timeout: 60_000 });
      await t.wait(2600);
      await t.click(dialog.getByRole("button", { name: "Done" }), 1000);
      await t.caption("");
    },
  },
  {
    name: "team-history",
    title: "History",
    server: "wacs",
    async run(t) {
      await t.caption("History lists every version, newest first");
      await menuItem(t, "History");
      await t.wait(600);
      await t.caption("Choose one to see what changed in it, and who changed it");
      await t.click(t.page.locator("[data-commit]").first(), 3000);
      await t.caption("");
    },
  },
  {
    name: "team-teammate",
    title: "A teammate's work",
    server: "wacs",
    async setup(page) {
      await signIn(page, ACCOUNTS.bob);
      await cloneByLink(page, TEAM_REPO);
      await openEnglish(page);
      await chapterOf(page, "Philemon", "1");
    },
    async run(t) {
      await t.caption("Bob, on his own computer, downloaded the same project");
      await t.ring(line(t, "every day").first(), 2400);
      await t.caption("Alice's change is already there. He edits another verse");
      await t.click(await t.after(EDITOR, "I have had much joy and comfort"), 300);
      await t.page.keyboard.type(" in the Lord", { delay: 90 });
      await t.wait(1200);
      await t.caption("And reviews, saves and sends it the same way");
      await menuItem(t, "Review and publish");
      await t.click(t.page.getByRole("button", { name: "Accept" }).first(), 900);
      await t.click(t.page.getByRole("button", { name: "Save", exact: true }).first(), 900);
      const dialog = t.page.getByRole("dialog");
      await t.type(dialog.getByRole("textbox"), "Philemon 1:7 wording");
      await t.click(dialog.getByRole("switch", { name: /Also send/u }), 700);
      await t.click(dialog.getByRole("button", { name: /^Save and send/u }), 300);
      await dialog.getByText("Sent to the shared project").waitFor({ timeout: 60_000 });
      await t.wait(1600);
      await t.click(dialog.getByRole("button", { name: "Done" }), 800);
      await t.caption("");
    },
  },
  {
    name: "team-receive",
    title: "Receiving a teammate's work",
    server: "wacs",
    async lead(t) {
      // Opening the project asks the shared project what has changed.
      await t.page.goto(t.page.url().replace(/\/history.*$/u, "/book/PHM"));
      await t.page.locator(EDITOR).waitFor();
      await t.wait(1500);
    },
    async run(t) {
      const chip = t.page.getByRole("button", { name: /^Online/u }).first();
      await t.caption("Back on Alice's computer, the connection chip says there is an update");
      await t.page
        .getByRole("button", { name: /Updates to receive/u })
        .first()
        .waitFor({ timeout: 60_000 })
        .catch(() => undefined);
      await t.ring(chip, 1800);
      await t.click(chip, 1600);
      await t.caption("Nothing comes into her text until she reviews it");
      await t.click(t.page.getByRole("button", { name: "Review update" }), 2600);
      await t.click(t.page.getByRole("button", { name: "Accept" }).first(), 1400);
      await t.caption("Save brings in what she accepted");
      await t.click(t.page.getByRole("button", { name: "Save", exact: true }).first(), 1000);
      const dialog = t.page.getByRole("dialog");
      await t.click(dialog.getByRole("button", { name: /^Save/u }).last(), 2600);
      const done = dialog.getByRole("button", { name: "Done" });
      if (await done.isVisible()) await t.click(done, 800);
      await t.caption("");
    },
  },
  {
    name: "team-own-copy",
    title: "Offering changes from your own copy",
    server: "wacs",
    async lead(t) {
      await t.page
        .getByRole("button", { name: /Back to /u })
        .first()
        .click()
        .catch(() => undefined);
      await t.wait(600);
    },
    async run(t) {
      await t.caption("Bob can also work in his own copy, and offer changes");
      await menuItem(t, "Settings");
      await t.click(t.page.getByRole("radio", { name: /In my own copy/u }), 2400);
      await t.caption("He edits, then saves to his copy");
      await t.click(
        t.page
          .getByRole("button", { name: /^Back to /u })
          .or(t.page.getByRole("link", { name: /^Back to /u }))
          .first(),
        1000,
      );
      await t.page.locator(EDITOR).waitFor();
      await t.click(await t.after(EDITOR, "a beloved brother"), 300);
      await t.page.keyboard.type(" in the faith", { delay: 90 });
      await t.wait(1000);
      await menuItem(t, "Review and publish");
      await t.click(t.page.getByRole("button", { name: "Accept" }).first(), 900);
      await t.click(t.page.getByRole("button", { name: "Save", exact: true }).first(), 900);
      const dialog = t.page.getByRole("dialog");
      await t.type(dialog.getByRole("textbox"), "Philemon 1:16 wording");
      const send = dialog.getByRole("switch", { name: /Also send/u });
      if ((await send.getAttribute("aria-checked")) !== "true") await t.click(send, 600);
      await t.click(dialog.getByRole("button", { name: /^Save and send/u }), 300);
      await t.caption("When it is ready, he offers it to the shared project");
      const offer = dialog.getByRole("button", { name: "Offer these changes" });
      await offer.waitFor({ timeout: 60_000 });
      await t.click(offer, 300);
      await dialog.getByText("Offered to the shared project").waitFor({ timeout: 60_000 });
      await t.wait(2400);
      await t.click(dialog.getByRole("button", { name: "Done" }), 800);
      await t.caption("");
    },
  },
  {
    name: "team-suggestion",
    title: "Reviewing a suggestion",
    server: "wacs",
    async run(t) {
      await t.caption("Alice, an editor, finds Bob's offer under Suggestions");
      await menuItem(t, "History");
      await t.click(
        t.page
          .getByRole("tab", { name: /^Suggestions/u })
          .or(t.page.getByRole("link", { name: /^Suggestions/u }))
          .or(t.page.getByRole("button", { name: /^Suggestions/u }))
          .first(),
        1400,
      );
      const check = t.page.getByRole("button", { name: "Check for suggestions" });
      if (await check.isVisible()) await t.click(check, 1600);
      await t.caption("Nothing changes until she accepts");
      await t.click(t.page.getByRole("button", { name: "Review", exact: true }).first(), 2600);
      await t.click(t.page.getByRole("button", { name: "Accept" }).first(), 1400);
      await t.caption("Save brings it into the shared project");
      await t.ring(t.page.getByRole("button", { name: "Save", exact: true }).first(), 2200);
      await t.caption("");
    },
  },
  {
    name: "settings-from-the-palette",
    title: "Settings from the command palette",
    setup: openSmall,
    async run(t) {
      const field = t.page.getByTestId("palette-input");
      // Types into the open palette, the field emptied first.
      const retype = async (text: string): Promise<void> => {
        await field.fill("");
        await field.pressSequentially(text, { delay: 90 });
        await t.wait(700);
      };
      await t.caption("Any setting can be changed from the command palette");
      await t.palette("dark");
      await t.wait(700);
      await t.key("Enter");
      await t.wait(1800);
      await t.caption("The palette stays open; the arrow keys move the choice");
      await t.key("ArrowLeft");
      await t.wait(1400);
      await t.key("ArrowRight");
      await t.wait(1600);
      await t.caption("A switch flips where it is");
      await retype("empty par");
      await t.key("Enter");
      await t.wait(1400);
      await t.key("Enter");
      await t.wait(1400);
      await t.caption("A longer choice opens a list of its own");
      await retype("lang");
      await t.key("Enter");
      await t.wait(2000);
      await t.caption("Backspace goes back");
      await t.key("Backspace");
      await t.wait(1600);
      await t.caption("One chapter at a time is always in the list");
      await field.fill("");
      await t.wait(1400);
      await retype("one chapter");
      await t.key("Enter");
      await t.wait(1800);
      await t.key("Enter");
      await t.wait(1400);
      // The first Escape empties the palette's field; the second closes it.
      await t.key("Escape");
      await t.wait(200);
      if (await t.page.getByTestId("palette").isVisible()) await t.key("Escape");
      await t.caption("Every setting is also in Settings, in the menu");
      await menuItem(t, "Settings");
      await t.wait(600);
      await t.caption("Display mode goes back to light here");
      await t.click(t.page.getByRole("radio", { name: "Light" }).first(), 2200);
      await t.caption("");
    },
  },
];

export const videos: readonly Video[] = [
  {
    name: "getting-started",
    title: "Getting started",
    server: "wacs",
    chapters: [
      { title: "A first look", firstRun: true, clips: ["first-look", "interface-language"] },
      {
        title: "A project from WACS",
        continues: true,
        clips: ["wacs-sign-in", "wacs-download"],
      },
      { title: "A project from a zip", computer: "offline", clips: ["import-a-zip"] },
      { title: "Moving around", continues: true, computer: "offline", clips: ["move-around"] },
      {
        title: "Settings",
        continues: true,
        computer: "offline",
        clips: ["settings-from-the-palette"],
      },
    ],
  },
  {
    name: "editing",
    title: "Editing",
    chapters: [
      { title: "Changing the text", clips: ["edit-a-verse", "line-types", "add-a-footnote"] },
      { title: "Verse numbers", clips: ["verse-numbers", "insert-a-verse"] },
      { title: "Working in USFM", clips: ["usfm-mode"] },
    ],
  },
  {
    name: "search-and-sources",
    title: "Search, source texts and notes",
    server: "wacs",
    chapters: [
      { title: "Finding across books", clips: ["find-across-books", "find-and-replace"] },
      { title: "Source texts", clips: ["source-text"] },
      { title: "Translation Notes", continues: true, clips: ["translation-notes"] },
    ],
  },
  {
    name: "checking",
    title: "Checking",
    chapters: [
      { title: "Spiritual terms", clips: ["key-terms"] },
      { title: "Proofreading in the text", clips: ["proofreading-marks", "fine-here"] },
      { title: "The Findings list", clips: ["findings-list"] },
    ],
  },
  {
    name: "saving-and-team",
    title: "Saving and working with a team",
    server: "wacs",
    chapters: [
      { title: "Saving your work", computer: "alice", clips: ["team-save"] },
      { title: "History", continues: true, computer: "alice", clips: ["team-history"] },
      { title: "A teammate", computer: "bob", clips: ["team-teammate"] },
      {
        title: "Your own copy",
        continues: true,
        computer: "bob",
        clips: ["team-own-copy"],
      },
      {
        title: "Receiving updates",
        continues: true,
        computer: "alice",
        clips: ["team-receive"],
      },
      {
        title: "Reviewing a suggestion",
        continues: true,
        computer: "alice",
        clips: ["team-suggestion"],
      },
    ],
  },
];
