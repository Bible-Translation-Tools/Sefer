# Tutorial videos

Five recordings of the real app, a few minutes each, so a translator, a volunteer tester or the product owner can watch how Sefer is used before trying it. Each video follows one section of the [V1 testing checklist](../volunteer-testing.md), so a tester can watch it before working through that section. They replace the in-app tutorials: a video needs no maintaining inside the app, and it can be watched before Sefer is installed.

- **English picture, translatable captions.** The captions are WebVTT beside each video (`<video>.vtt`), never drawn into the picture, so they can be translated without recording again. `<video>.chapters.vtt` holds the chapter titles.
- **Chapters, then clips.** A video is chapters, each opening on a title card; a chapter is clips, one task each. Whatever a chapter needs set up happens behind its card and is cut, so the card reads as one card across the cut.
- **One browser session per person.** A video plays on from one task to the next. A chapter can name a `computer` (a browser of its own, a person's own device), which is how two people work on one project in one video.

These are recording scripts, not tests: they are not in CI and assert nothing about behaviour. A video that fails to record usually means a screen changed; fix the script, record it again and look at it.

## Watching them in the app

`/tutorial`, in design builds only (`pnpm dev` and the `dev` channel, <https://sefer-dev.bttdev.org/tutorial>). The chapter list beside the video jumps to a chapter or a clip, and the playing chapter's captions are listed as steps. Space plays and pauses, and the arrow keys jump five seconds, repeating while held. Production carries neither the page nor the videos (`pnpm verify:design`).

## The videos

| Video                                                      | Chapters                                                                                                                        | Server     |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| [Getting started](./getting-started.mp4)                   | A first look (interface language); A project from WACS; A project from a zip; Moving around; Settings                           | local WACS |
| [Editing](./editing.mp4)                                   | Changing the text (a verse, line types, a footnote); Verse numbers (change, insert); Working in USFM                            | none       |
| [Search, source texts and notes](./search-and-sources.mp4) | Finding across books (and replace); Source texts (a gateway ULB); Translation Notes                                             | local WACS |
| [Checking](./checking.mp4)                                 | Spiritual terms; Proofreading in the text (marks, Mark fine here); The Findings list (filter, Find other examples)              | none       |
| [Saving and working with a team](./saving-and-team.mp4)    | Saving your work (save and send); History; A teammate; Your own copy (offer changes); Receiving updates; Reviewing a suggestion | local WACS |

Lengths and the commit each was recorded at are in `manifest.json`.

## Recording

`pnpm clips` records every video; `pnpm clips <video> [<video>…]` records only those, and the manifest keeps the others. It needs Chromium for Playwright and `ffmpeg` on the `PATH`, and starts its own dev server on a free port. The scripts are [`tools/clips/clips.ts`](../../tools/clips/clips.ts) (the clips, then the `videos` that arrange them into chapters); what a script can do (glide the cursor to a control, ring a control without clicking, right-click, hover, the command palette, a caption) is [`tools/clips/kit.ts`](../../tools/clips/kit.ts).

A run writes `<video>.mp4`, `<video>.vtt`, `<video>.chapters.vtt` and `manifest.json` here, and its working pieces to `.verify/<runId>/`. A clip that fails leaves `<clip>-failed.png` there showing where it stopped, keeps the video's last good recording, and the run exits non-zero naming it.

`pnpm clips --captions [video…]` draws the captions into the picture as well, for a review copy to watch or send round. Those stay in `.verify/<runId>/` and never replace the kept ones.

### The local WACS

Videos marked `server: "wacs"` run against the local WACS in Docker ([`tools/wacs`](../../tools/wacs/README.md)), on a second dev server built the way `pnpm dev:wacs` builds it. Start it first:

```sh
pnpm wacs:up      # Docker must be running
pnpm clips getting-started saving-and-team
```

They use only the seeded local accounts (`alice`, `bob`), never a real one. Before recording, [`tools/clips/teamProject.ts`](../../tools/clips/teamProject.ts) deletes and recreates the team project `wa-local/en_ulb` (and Bob's and Alice's copies of it), so every run starts from the same server; and it mirrors the Latin American Spanish ULB and Translation Notes into `WA-Catalog` from content.bibletranslationtools.org the first time, because Sefer downloads gateway resources from that org. That first mirror needs the internet; later runs do not.

## Not recorded yet

| Checklist section                                                                                              | Why later                                                                                                        |
| -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Getting started: browsers, desktop install and launch, updates, "Download desktop version"                     | Desktop only, or a matter of which browser rather than how to use Sefer.                                         |
| From WACS: search by language, filter by region, sort, "already on this device"                                | The WACS list is the published catalogue on the internet, not the local server; the video pastes a link instead. |
| From your computer: Scripture Burrito, Resource Container, a folder, dragging; from BTT Writer                 | Only the zip is recorded.                                                                                        |
| Your projects: rename, export, delete, a shared project link                                                   | Not recorded yet.                                                                                                |
| Editing: Undo and Redo on camera, paste from Word, Words of Jesus, book names, chapter labels, verse shortcuts | Pasting needs a real clipboard; the rest not recorded yet.                                                       |
| Bigger changes: Word round trip, Format this book, Match formatting from source                                | Not recorded yet.                                                                                                |
| Search: match case, accents, whole word, regular expression                                                    | Not recorded yet.                                                                                                |
| Spiritual terms: filter by typing, approve with edits, "Text changed since last approved"                      | Not recorded yet.                                                                                                |
| Proofreading: Always allow, turning a check off, proofreading settings                                         | Not recorded yet.                                                                                                |
| Online and offline; a conflict with a teammate; upload errors                                                  | Not recorded yet.                                                                                                |
| Your language's writing system, right to left, keyboard only                                                   | Needs a project in such a language and a real input method.                                                      |
| What Sefer saves (SC-10)                                                                                       | Checked in other tools, not in Sefer.                                                                            |
