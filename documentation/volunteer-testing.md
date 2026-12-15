# Sefer V1 testing checklist

For Volunteer testing (Q2 FY2027). Work through each section in the app the way a translator would. Use a **full New Testament** project unless a step says otherwise. Mark each box:

🟢 OK
❌ Not OK (write down what you did, what you expected, and what happened)
➖ Could not test (say why)

Items marked **Web** or **Desktop** apply only there; everything else applies to both. The `REQ-` and `SC-` numbers point to the approved _Sefer V1 Feature Scope_; put them in bug reports.

### About this run

- Tester:
- Date:
- Build (Settings → About → Version and Build):
- Web browser and version, or Desktop operating system:
- Project used:

---

## Success criteria (pass or fail)

Complete these at the end, from what the sections below found.

- [ ] SC-01 Someone who has never used Sefer opens it and reaches the point of importing a project without help
- [ ] SC-02 Import a consolidated Bible project from WACS while online
- [ ] SC-03 Import a Bible project from a zip file or a folder while offline
- [ ] SC-04 Search across several books and go straight to a result
- [ ] SC-05 Edit translation text and have it saved on this device
- [ ] SC-06 Sign in to WACS and upload work to the right repository
- [ ] SC-07 Use the spiritual terms (STET) support without leaving Sefer
- [ ] SC-08 Proofreading points out real problems that need review
- [ ] SC-09 The interface is in each gateway language Field Operations prioritised
- [ ] SC-10 What Sefer saves is well-formed USFM, with the manifest files a project needs

---

## Getting started (REQ-13, REQ-14, SC-01)

- [ ] Web: Sefer opens in Chrome
  - [ ] in Edge
  - [ ] in Firefox
  - [ ] in Safari
- [ ] Desktop: installs and launches
  - [ ] on Windows
  - [ ] on macOS
  - [ ] on Linux
- [ ] Web: "Download desktop version" offers the installer for your computer
- [ ] The "Getting started" hints on the projects page lead you to find a project on WACS

- [ ] Desktop: Settings → About → Check for updates reports the version, or offers a newer one
  - [ ] Install and relaunch updates the app

## Interface language (SC-09)

- [ ] Settings → Language: choosing Spanish changes menus, buttons and messages straight away, with no reload
  - [ ] French
  - [ ] Portuguese (Brazil)
  - [ ] Back to English
- [ ] Changing the interface language does not change the text of your project
- [ ] Note any screen still in English while another language is chosen

## Signing in to WACS (REQ-19)

- [ ] Account (top right) → Sign in…
  - [ ] with your username (or)
  - [ ] with your email address
  - [ ] pressing Enter/clicking signs in
- [ ] Show password / Hide password
- [ ] A wrong password says "Incorrect username or password"
- [ ] "Forgot password?" and "Create new account" open WACS in your browser
- [ ] The Account button shows "Signed in as …" once signed in
- [ ] Sign out, then sign back in
- [ ] Close and reopen Sefer: you are still signed in

## Getting a project into Sefer (REQ-15, REQ-17, REQ-18, SC-02, SC-03)

### From WACS

- [ ] Search for a language by name ("english") or code ("axd")
  - [ ] Filter by region, and remove the filter again
  - [ ] Sort the columns
  - [ ] With Settings → Consolidating Writer repos on, "Migrate from Writer" lists the languages with Writer projects
- [ ] Download a consolidated project: progress shows the whole way, then Open
- [ ] Paste a repository link from wacs into the search box and download it
- [ ] Downloading a project you already have says it is already on this device, and offers that one
- [ ] Offline: When offline is toggled, searching WACS is turned off and says so, with "Go online"

### From your computer

- [ ] Import a zip of a consolidated project
- [ ] Import a Scripture Burrito project
- [ ] Import a Resource Container project
- [ ] Import a project folder by choosing it
  - [ ] by dragging it onto the projects page
- [ ] Do all of the above with the network turned off
- [ ] Dropping something that is not a bible project says "Not a project"

### From BTT Writer (REQ-18) (requires tech setting turned on)

- [ ] Import → Migrate from Writer, from a folder of Writer projects
  - [ ] from a zip
  - [ ] from "Writer projects on WACS", searching by language
  - [ ] with the network off (folder or zip)
- [ ] A book with more than one copy shows who made each, its status and when it was last updated
  - [ ] "Compare" shows the copies side by side
  - [ ] "Use the recommended one" picks for every book
- [ ] Assemble makes one project with every chosen book
- [ ] History in the new project shows the Writer saves, with each translator's name and date
- [ ] Books → "Add a book…" adds another Writer book to the project

### Your projects

- [ ] Open a project from the list
- [ ] Rename a project
- [ ] Export a project as a zip (REQ-23)
  - [ ] The exported zip imports again, on another computer or browser (private tab works)
- [ ] Delete a project
- [ ] A shared project link sent by a teammate opens that project at the place it names

## Reading the text (REQ-01)

Check each of these shows as formatted text, with no backslash markers in the normal view.

- [ ] Book title, running head and chapter numbers
- [ ] Verse numbers
- [ ] Section headings, parallel references, descriptive titles (Psalms) and speaker lines
- [ ] Paragraphs, margin paragraphs, indented paragraphs and list items
- [ ] Poetry lines at levels 1 to 4, and blank lines between stanzas
- [ ] Footnotes

### Text, not used in our ecosystem but supported and in the requirements doc

- [ ] Cross-references
- [ ] Quotations, Words of Jesus, added words and the name of God (qt, wj, add, nd)
- [ ] Toggle USFM shows the same chapter as raw USFM, and toggling back returns to the formatted view

### Moving around

- [ ] Pick a book and chapter from the project panel
- [ ] "Search for book and chapter" in the panel finds them as you type
- [ ] Command palette: typing a place such as "Mat 5:3" goes there
- [ ] Open books one chapter at a time (Settings), and Show the whole book
- [ ] Next and previous chapter
- [ ] Hide and show the project panel; resize it

## Editing (REQ-02, REQ-04, REQ-05, REQ-06)

- [ ] Type in a verse; the change appears at once
- [ ] Undo and Redo
- [ ] Edit verses in at least three different books in one session
- [ ] Paste text copied from Word or a web page into a verse (write down what it does with the formatting)
- [ ] Copy text out of Sefer into Word: it keeps its formatting

### Formatting without USFM (REQ-04)

- [ ] Line type menu: change a line to Paragraph, Poetry 1–4, Margin, Indented paragraph, List item, Section header
- [ ] Add paragraph
- [ ] Add line break
- [ ] Add margin
- [ ] Add a footnote, type it, and see it in the text
  - [ ] Edit an existing footnote
  - [ ] Delete a footnote
- [ ] Select words in one verse and style them as Words of Jesus
- [ ] Show empty paragraph markers (Settings) makes an empty paragraph visible
- [ ] Spaces that indent a line (Settings): typing that many spaces at the start of a line makes it a poetry line
- [ ] Book names: edit a book's long name, short name, abbreviation and running head (REQ-02)
  - [ ] Fill in a name that was missing
  - [ ] "Use the book's own name in the project list" fixes a mismatch
- [ ] Chapter labels: add a word such as "Chapter" to every book
  - [ ] Standardize makes every book use the same word
  - [ ] A label with the wrong chapter number is offered "Use {number}" (to make one, give chapter 4 the label "Chapter 5")

### Verse numbers (REQ-06)

- [ ] Click a verse number: Change number
  - [ ] Remove verse marker
  - [ ] Add verse after
- [ ] Insert verse (command palette)
- [ ] Verse shortcuts (Settings): typing "v5", "verse 5" or "5" and a space starts verse 5
- [ ] In the normal view you cannot delete a verse number by accident with Backspace or Delete

### Formatting by hand in USFM (REQ-05) (not usually done in our ecosystem, but in mvp doc)

- [ ] In USFM mode, add a section heading (\s), parallel reference (\r), descriptive title (\d) and speaker (\sp)
- [ ] Add a cross-reference (\x)
- [ ] Add qt, add and nd character markers
- [ ] Each shows correctly when you switch back to the normal view
- [ ] Typing a backslash in the normal view offers "Switch to USFM"

### Bigger changes

- [ ] Import from Word or LibreOffice: a .docx into a chapter range of the open book
  - [ ] The preview shows Before and After import
  - [ ] Turning poetry, headings, footnotes, italic and bold on and off changes the preview
  - [ ] One Undo takes the whole import back
  - [ ] Repeat with a .odt
- [ ] Format this book, and Format every book
- [ ] Match formatting from source: this chapter, this book, every book (needs a source text shown beside the project)

### Keeping what Sefer does not show (REQ-08)

- [ ] Take a book with markers Sefer does not draw (such as \rem, \s5 or \ip). Edit one verse, then export. Only that verse differs from the original file.

## Saving, versions and review (REQ-07, REQ-21, REQ-22, SC-05)

- [ ] After typing stops, the status shows Saved
- [ ] Close the tab or window straight after an edit (or quit the browser, or restart the computer), reopen: the edit is there
- [ ] Save & Review shows each change since your last version, verse by verse, across every book
  - [ ] Switch between split and unified
  - [ ] Switch between verse by verse and the whole book
  - [ ] Keep or undo a single change, a whole book, and Decide all
  - [ ] Next and previous change
  - [ ] Record a version: it appears in History
- [ ] History: the list of versions, newest first
  - [ ] Choose a version to see what changed in it
  - [ ] "Your text against this version"
  - [ ] Adopt brings an older wording back into your text
  - [ ] Load more / Load all brings older history
- [ ] Compare (More menu): compare the project with a zip, a folder or an earlier version
- [ ] Settings → Save work after: a longer pause before saving is honoured

## Search across books (REQ-03, SC-04)

- [ ] Find a word across the whole project: results come as verse cards grouped by book
  - [ ] in this book only
  - [ ] in chosen books
- [ ] Match case, Match accents and Whole word each change the results
  - [ ] Tech and project manager mode only: Regular expression (for example `Jesus|Christ` finds either word)
- [ ] A one-character search asks for more, except a punctuation mark such as "—"
- [ ] Previous and next match
- [ ] Show more / Show less context on a card; "Show the whole chapter"
- [ ] Clicking a card's reference (such as "Matthew 5:4") goes to that verse in the editor
- [ ] Click into a verse inside a result card and edit it; the change is in the book, and the verse number cannot be changed there
- [ ] Search the source text, and see the matching verse beside yours
- [ ] Expect…: give the word your text should use where the source has another; Sefer lists the verses with it and without it
- [ ] Type a replacement: each result card offers Replace, which changes one match per click (a verse with two matches needs two clicks); nothing changes until you click it
  - [ ] Undo on the "Replaced one match" message puts the old words back

## Source texts and Translation Notes (REQ-09, REQ-26)

- [ ] Show reference: a source text appears beside your text, verse lined up with verse
- [ ] Choose a language and download a gateway ULB
- [ ] The reference follows the book and chapter you are reading
- [ ] Highlight the same paragraph in references (Settings)
- [ ] Resize the reference panel; Hide reference
- [ ] Download Translation Notes: progress shows, then the notes follow the verse your cursor is in
- [ ] Remove Translation Notes from this device
- [ ] Settings → Source texts on this device lists what you have downloaded
  - [ ] "Edit as your own project" moves one into your projects

## Spiritual terms, STET (REQ-24 to REQ-28, SC-07)

- [ ] Open Key terms: the list of spiritual terms appears
- [ ] Filter the list by typing
- [ ] Choose a term: each verse it appears in is a card, with the guide and source text beside your translation
- [ ] Show more verses, or the whole list where there are more
- [ ] Edit a verse in a card, then Approve with edits
- [ ] Approve a verse unchanged
- [ ] Edit an approved verse later: it shows "Text changed since last approved"
  - [ ] Undoing that edit shows it approved again
- [ ] The term's count shows how many of its verses are approved
- [ ] Spiritual terms source language: English
  - [ ] Spanish
  - [ ] Portuguese
- [ ] Approvals are still there after closing and reopening the project

## Proofreading (REQ-29 to REQ-33, SC-08)

### It finds real problems

Make each of these mistakes in a copy of a project and check that Sefer points it out.

- [ ] A doubled word ("the the")
- [ ] A word doubled with punctuation between ("Moses, Moses")
- [ ] A missing or doubled punctuation mark (",," or "?,")
- [ ] A sentence that starts with a lower-case letter
- [ ] A name capitalised differently from everywhere else
- [ ] A very long run-together word
- [ ] A letter typed many times in a row
- [ ] An unusual character (a stray symbol, or a quotation mark of the wrong kind)
- [ ] A missing verse number
- [ ] A repeated verse number
- [ ] A verse number out of order
- [ ] An empty verse

### Working through findings

- [ ] Problems are underlined in the text, with a mark at the left edge of the line
- [ ] Hovering a mark explains it and offers a fix where there is one; Apply fix works
- [ ] Next finding / Previous finding
- [ ] The Findings list groups by book, by code and by severity, and flat
- [ ] Filter by severity, and by text
- [ ] Clear errors and likely issues look different (REQ-32)
- [ ] "Why?" shows the characters used here beside the ones the project usually uses
- [ ] Mark fine here: the finding goes, and comes back if that text changes
- [ ] Always allow: that word is never flagged again in this project
- [ ] Turn off a check: it stops in every project
- [ ] "Marked fine" list: Show again, Stop allowing
- [ ] Proofreading settings: turn checks on and off, change a threshold, Reset all (REQ-33)
- [ ] On a full New Testament, the number of findings feels workable, not overwhelming (REQ-31; write the count down)

## Online, offline and WACS (REQ-09 to REQ-12, REQ-20, REQ-22, SC-06)

- [ ] The connection chip says Online; turn the network off and it says Offline (REQ-12)
- [ ] Offline: keep editing, saving and searching; nothing is lost (REQ-11)
- [ ] Reconnect: it goes back to Online on its own
- [ ] Desktop: with no network at all, everything except fetching from the internet works: start Sefer, open, edit, save, record a version, search, proofread, key terms, import from a zip or folder, export
- [ ] A project that is only on this device says "Saved on this device only" (REQ-22)
- [ ] Publish a project that is only on this device to WACS
- [ ] Menu → Review and publish sends your recorded versions to WACS (REQ-20)
  - [ ] The repository on WACS has the change
- [ ] The cloud shows whether your latest work is on this device only, on WACS, or both (REQ-22)
- [ ] Check for changes picks up a change a teammate uploaded; Receive updates brings it in
- [ ] A teammate and you change the same book: Sefer asks you to review it, and never merges the text on its own
- [ ] Upload with the network off says "Can't reach WACS" or "Upload failed", and works once back online
- [ ] Uploading while signed out says "Sign in needed"
- [ ] Share project…: copy the link and open it on another computer

### Working in your own copy (needs two WACS accounts)

- [ ] Settings → Cloud: "Work in my own copy" makes a copy on WACS
- [ ] Offer your changes: the project's editors see a suggestion waiting
- [ ] As the editor: open the suggestion, take some changes and leave others
- [ ] As the editor: decline a suggestion
- [ ] As the suggester: Sefer says whether your suggestion was brought in or closed

## Settings and appearance

- [ ] Display mode: System, Light, Dark
  - [ ] System follows the computer's own dark mode
- [ ] Interface text size and Zoom
- [ ] Scripture text size changes only the text of the Bible
- [ ] Diff colours: Red and green, Blue and orange
- [ ] Removed words: struck through, underlined, colour only
- [ ] Context around a result
- [ ] Editor mode default: normal or USFM
- [ ] Settings → Advanced: Show and Hide advanced settings
- [ ] Settings → Diagnostics: Export diagnostics saves one file (attach it to bug reports)

## Your language's writing system

Testers who type a language other than English, please complete this. Nobody has tested it yet.

- [ ] Typing with your keyboard layout works in the normal view
  - [ ] in USFM mode
  - [ ] in a Find result card and a Key terms card
- [ ] Input methods that build a character from several keys (such as Amharic or Chinese) type correctly
- [ ] A right-to-left project (Arabic, Persian, Hebrew) reads, edits and moves the cursor correctly
- [ ] Keyboard only: you can reach every menu and button without a mouse

## What Sefer saves (SC-10)

- [ ] Export a project as a zip and open its USFM files in another USFM tool (such as Paratext or the Door43 USFM validator): no errors
- [ ] The export has its manifest (`metadata.json` or `manifest.yaml`)
- [ ] Upload to WACS, then download it into a fresh browser or computer: same text, same books
- [ ] The uploaded project opens in DOC for STET documents
