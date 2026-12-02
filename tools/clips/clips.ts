// The clips, in the order the stitched video plays them, which is the order
// of the V1 testing checklist (documentation/volunteer-testing.md). Each
// starts from the fixture's projects page in a fresh browser, so any one can
// be recorded again alone (`pnpm clips edit-a-verse`) and the video stitched
// again. One clip, one idea; documentation/clips/README.md is the index.
//
// Captions are for translators: short, plain, and saying why as well as
// what. They become WebVTT, never pixels, so they can be translated.
//
// Handles are roles, names and data-testids, so the scripts outlive a change
// of look. A clip's setup is trimmed off the video: it may take shortcuts a
// person would not (an API call standing in for a teammate), its run may not.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { Page } from "playwright";

import { LOCAL_WACS } from "../../src/core/remote/channels.ts";
import { ACCOUNTS, type Account } from "../wacs/accounts.ts";
import type { Clip, Kit } from "./kit.ts";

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
const openEnglish = (page: Page): Promise<void> => openCard(page, "English");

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
    .getByRole("button", { name: /^(Saved|Unsaved|Saving)/u });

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
    name: "open-a-project",
    title: "Opening a project",
    tryAt: "/projects",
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
    tryAt: "/project/small-nt",
    setup: openSmall,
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
      await t.caption("It changes at once; your project's text does not");
      await t.ring(t.page.getByRole("navigation", { name: "Sefer" }), 2600);
      await t.ring(t.page.locator(EDITOR), 2200);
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
      await t.page.keyboard.insertText(`${WACS}/alice/en_small-nt`);
      await t.wait(1200);
      await t.click(t.page.getByRole("button", { name: "Clone this repository" }), 3000);
      await t.click(t.page.getByRole("button", { name: "Close" }), 1200);
      await t.caption("It is now on this device, ready to open");
      await t.ring(t.page.getByRole("listitem").filter({ hasText: "en_small-nt" }).first(), 2400);
      await t.caption("");
    },
  },
  {
    name: "import-a-zip",
    title: "Importing a project from a zip",
    tryAt: "/projects",
    async run(t) {
      const dir = mkdtempSync(path.join(tmpdir(), "sefer-clip-"));
      const zip = path.join(dir, "en-ulb-seeded.zip");
      execFileSync("node", ["tools/fixtures/enUlbZip.ts", zip], { stdio: "ignore" });
      await t.caption("A project in a zip file comes in from your computer");
      await t.ring(t.page.getByRole("button", { name: "zip", exact: true }), 2200);
      await t.caption("Choose the zip; no internet is needed");
      const chooser = t.page.waitForEvent("filechooser");
      await t.click(t.page.getByRole("button", { name: "zip", exact: true }), 300);
      await (await chooser).setFiles(zip);
      await t.wait(3000);
      await t.caption("Sefer reads it and adds it to your projects");
      await t.click(t.page.getByRole("button", { name: "Close" }), 1200);
      await t.ring(t.page.getByRole("listitem").filter({ hasText: "English" }).first(), 2400);
      await t.caption("");
    },
  },
  {
    name: "move-around",
    title: "Moving around a project",
    tryAt: "/project/en-ulb-seeded/book/MRK",
    setup: openEnglish,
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
    tryAt: "/project/small-nt",
    setup: openSmall,
    async run(t) {
      await t.caption("Click in a verse and type, like any document");
      await t.click(await t.after(EDITOR, "Blessed is the man"), 300);
      await t.page.keyboard.type(", the one", { delay: 90 });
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
    tryAt: "/project/small-nt/book/PHM",
    async setup(page) {
      await openSmall(page);
      await chapterOf(page, "Philemon", "1");
    },
    async run(t) {
      await t.caption("Right-click a line to see what it can become");
      await t.rightClick(await t.after(EDITOR, "I always thank my God"), 1800);
      await t.caption("Make it poetry, a heading, or another kind of line");
      await t.click(t.page.getByRole("menuitemradio", { name: "Poetry 1" }), 2200);
      await t.caption("Add paragraph starts a new paragraph at that point");
      await t.rightClick(await t.after(EDITOR, "Therefore, although I have"), 1200);
      await t.click(t.page.getByRole("menuitem", { name: /^Spacing/u }), 1000);
      await t.click(t.page.getByRole("menuitem", { name: "Add paragraph" }), 2200);
      await t.caption("No backslash markers needed; Undo takes either back");
      await t.wait(2400);
      await t.caption("");
    },
  },
  {
    name: "add-a-footnote",
    title: "Adding a footnote",
    tryAt: "/project/small-nt/book/PHM",
    async setup(page) {
      await openSmall(page);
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
    tryAt: "/project/en-ulb-seeded/book/2TH",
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
    tryAt: "/project/en-ulb-seeded/book/PHP",
    async setup(page) {
      await openEnglish(page);
      await goTo(page, "Php 4:4");
      await breathe(page);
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
    tryAt: "/project/small-nt/book/PHM",
    async setup(page) {
      await openSmall(page);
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
    name: "word-round-trip",
    title: "Editing a book in Word",
    tryAt: "/project/small-nt/book/PHM",
    async setup(page) {
      await openSmall(page);
      await chapterOf(page, "Philemon", "1");
    },
    async run(t) {
      await t.caption("Export a book to Word to work on it there");
      await t.palette("export this book");
      const download = t.page.waitForEvent("download");
      await t.key("Enter");
      const file = await download;
      await t.wait(1800);
      // Stands in for the translator's own edit in Word: one word changed.
      const dir = mkdtempSync(path.join(tmpdir(), "sefer-clip-"));
      const exported = path.join(dir, "Philemon.docx");
      await file.saveAs(exported);
      const entries = unzipSync(readFileSync(exported));
      const body = entries["word/document.xml"];
      if (body === undefined) throw new Error("no word/document.xml in the export");
      entries["word/document.xml"] = strToU8(
        strFromU8(body).replace("dear friend", "much loved friend"),
      );
      const edited = path.join(dir, "Philemon edited.docx");
      writeFileSync(edited, zipSync(entries));
      await t.caption("Bring it back with Import from Word or LibreOffice");
      await t.palette("import from word");
      await t.key("Enter");
      await t.wait(1400);
      await t.page.locator("[data-import-document-file]").setInputFiles(edited);
      await t.wait(2200);
      await t.caption("Changes shows what the import will do to the book");
      await t.click(t.page.getByRole("dialog").getByRole("radio", { name: "Changes" }), 2800);
      await t.caption("Import, and one Undo takes it all back");
      await t.click(t.page.locator("[data-import-document-confirm]"), 2400);
      await t.caption("");
    },
  },
  {
    name: "word-template",
    title: "A Word template for a new book",
    tryAt: "/project/small-nt",
    setup: openSmall,
    async run(t) {
      await t.caption("Writing a new book in Word? Start from the template");
      await t.palette("import from word");
      await t.key("Enter");
      await t.wait(1600);
      await t.caption("Its styles carry every marker, so nothing is guessed");
      await t.ring(t.page.getByRole("button", { name: "Download Word template" }), 2800);
      await t.caption("The book you have open can be exported the same way");
      await t.ring(t.page.getByRole("button", { name: /^Export .* to Word$/u }), 2400);
      await t.caption("");
    },
  },
  {
    name: "save-and-review",
    title: "Saving and recording a version",
    tryAt: "/project/small-nt",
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
    tryAt: "/project/small-nt",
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
    tryAt: "/project/en-ulb-seeded/find",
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
    tryAt: "/project/small-nt/book/JUD",
    setup: openSmall,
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
    name: "key-terms",
    title: "Spiritual terms",
    tryAt: "/project/en-ulb-seeded/terms",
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
    tryAt: "/project/en-ulb-seeded/book/ROM",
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
    tryAt: "/project/en-ulb-seeded/book/MAT",
    async setup(page) {
      await openEnglish(page);
      await goTo(page, "Mat 1:23");
      await breathe(page);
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
    tryAt: "/project/en-ulb-seeded/findings",
    setup: openEnglish,
    async run(t) {
      await t.caption("Alerts lists every finding in the project");
      await menuItem(t, /Alerts/u);
      await t.caption("Pick a book on the left to go to its findings");
      await t.click(t.page.getByRole("button", { name: /^Romans/u }).first(), 2200);
      await t.caption("Hide the notes, to see errors and warnings only");
      await t.click(t.page.getByRole("button", { name: /^info/u }), 2400);
      await t.caption("Or list them by the kind of problem");
      await t.click(t.page.getByRole("radio", { name: "By code" }), 2600);
      await t.caption("Codes picks which kinds to show; Clear all, then tick one");
      await t.click(t.page.locator("[data-filter-group=code]"), 1200);
      const codes = t.page.getByRole("listbox", { name: "Codes" });
      await t.click(codes.getByRole("option", { name: "Clear all" }), 1400);
      await t.click(codes.getByRole("option", { name: /^Verse missing in sequence/u }), 2000);
      await t.key("Escape");
      await t.wait(1400);
      await t.caption("");
    },
  },
  {
    name: "apply-a-fix",
    title: "Applying a fix",
    tryAt: "/project/en-ulb-seeded/findings",
    async setup(page) {
      await openEnglish(page);
      await fromMenu(page, /Alerts/u);
      await page.getByRole("searchbox", { name: "Filter findings" }).waitFor();
    },
    async run(t) {
      await t.caption("Type in the filter to find one kind of finding");
      await t.type(t.page.getByRole("searchbox", { name: "Filter findings" }), "empty");
      await t.wait(1800);
      await t.caption("Where Sefer knows the answer, it offers a fix");
      await t.ring(t.page.locator("main").getByRole("button", { name: "Fix" }).first(), 2200);
      await t.click(t.page.locator("main").getByRole("button", { name: "Fix" }).first(), 1800);
      await t.caption("It says what it will do; Apply does it");
      await t.click(
        t.page.locator("main").getByRole("button", { name: "Apply", exact: true }),
        2600,
      );
      await t.caption("");
    },
  },
  {
    name: "findings-why",
    title: "Comparing with the rest of the project",
    tryAt: "/project/en-ulb-seeded/findings",
    async setup(page) {
      await openEnglish(page);
      await fromMenu(page, /Alerts/u);
      await page.getByRole("searchbox", { name: "Filter findings" }).fill("jesus");
      await page.getByRole("button", { name: "Why?" }).first().waitFor();
    },
    async run(t) {
      await t.caption("Some marks compare this place with the whole project");
      await t.ring(t.page.getByRole("listitem").filter({ hasText: "jesus" }).first(), 2600);
      await t.caption("The magnifying glass shows where each spelling is used");
      await t.click(t.page.getByRole("button", { name: /^Search the project for/u }).first(), 3600);
      await t.key("Escape");
      await t.wait(600);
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
    name: "settings-from-the-palette",
    title: "Settings from the command palette",
    tryAt: "/project/small-nt",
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
