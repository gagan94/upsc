# Revision: left for later

Built and tested: cards (Q&A, fill the blank, mistake), scheduler v1, sessions with undo and offline queue, from-source suggestions, mistake cards, trends, Home card, Settings limits.

## Decided, but smaller than the original design
- **No separate `revision.analytics` plan key.** Trends use the same `revision.basic` key. Add the key and gate `GET /revision/trends` when plans are priced.
- **No AI cards.** Suggestions are rules only (a recall question plus up to two fill-the-blank cards per passage). An AI suggester can replace `suggester.ts` later without API changes.
- **Mistake cards are made automatically.** They are the student's own errors; all other cards need confirmation.
- **Reminders are stored, not sent.** The reminder time in Settings has no delivery yet.
- **Bulk actions** (suspend, archive, delete many at once) are API-only; the UI works one card at a time.
- **Live check.** Deployed 2027-01-02; smoke test and a short headless pass (pages load) done. The full e2e scripts have not been run.

## Added after the first pass (matches the Figma more closely)
- "Add to revision" now exists in: Notes editor header, **Save & add to revision** at the bottom of a note, each saved passage, each lesson paragraph and an end-of-lesson panel, each practice question review, and each mistake in the mistake notebook.
- Card dialog: where it came from, **Open source**, **Source changed** (Update card from source / Keep as is) and **Source unavailable**, Pause card, Archive, Delete (asks first) and Move to a day.
- Card list: search, type and subject filters, Show more.
- Start dialog: today's cards, my mistakes, bookmarked questions, selected notes, one subject. Pause asks first. Open source link in a session.
- Still not built: the lesson-complete toggle and "revision due" in Learn (comes with Learn), card types Mains outline / Current affairs / handwritten-page recall (need Mains, Current Affairs and handwriting), AI-written cards, Ask AI "Flashcards" action, reminders delivery.

## Wire in when the other areas are built
Each item is part of the named phase's work: that phase is not done until its row is.

| When this is built | Add to Revision | Status (2027-01-02) |
|---|---|---|
| Learn (Phase 8, plan tasks L7/L9) | "Add to revision" toggle on Lesson complete (first review next day); "Revision due" on the module recap and inside Learn; revision queue filtered to a lesson or module | Done 2027-01-02 (revision due and per-lesson queue on the module recap; no per-module queue yet) |
| Mains writing (Phase 4) | `mains_outline` card type; cards from feedback and weak areas | Not started |
| Current Affairs (branch `claude/current-affairs`) | "Add to revision" on an article (2-5 cards); `current_affairs` card type | Area is built on its branch, not merged; cards not wired |
| Ask AI / AI core (Phase 3) | "Flashcards" action; AI card suggester replacing the rules in `suggester.ts` | Plan drafted, not approved |
| Handwritten notes (Notes part 2) | "Save page as revision" (`note_recall` card) | Not started |
| Notifications (Phase 7) | Send the revision reminder at the time saved in Settings | Not started |
