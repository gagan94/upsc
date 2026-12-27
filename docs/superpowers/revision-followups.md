# Revision: left for later

Built and tested: cards (Q&A, fill the blank, mistake), scheduler v1, sessions with undo and offline queue, from-source suggestions, mistake cards, trends, Home card, Settings limits.

## Decided, but smaller than the original design
- **No separate `revision.analytics` plan key.** Trends use the same `revision.basic` key. Add the key and gate `GET /revision/trends` when plans are priced.
- **No AI cards.** Suggestions are rules only (a recall question plus up to two fill-the-blank cards per passage). An AI suggester can replace `suggester.ts` later without API changes.
- **Mistake cards are made automatically.** They are the student's own errors; all other cards need confirmation.
- **Reminders are stored, not sent.** The reminder time in Settings has no delivery yet.
- **Bulk actions** (suspend, archive, delete many at once) are API-only; the UI works one card at a time.
- **Live check.** Nothing has been run against the deployed site or a real browser.

## Added after the first pass (matches the Figma more closely)
- "Add to revision" now exists in: Notes editor header, **Save & add to revision** at the bottom of a note, each saved passage, each lesson paragraph and an end-of-lesson panel, each practice question review, and each mistake in the mistake notebook.
- Card dialog: where it came from, **Open source**, **Source changed** (Update card from source / Keep as is) and **Source unavailable**, Pause card, Archive, Delete (asks first) and Move to a day.
- Card list: search, type and subject filters, Show more.
- Start dialog: today's cards, my mistakes, bookmarked questions, selected notes, one subject. Pause asks first. Open source link in a session.
- Still not built: the lesson-complete toggle and "revision due" in Learn (comes with Learn), card types Mains outline / Current affairs / handwritten-page recall (need Mains, Current Affairs and handwriting), AI-written cards, Ask AI "Flashcards" action, reminders delivery.
