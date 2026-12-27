# Revision: left for later

Built and tested: cards (Q&A, fill the blank, mistake), scheduler v1, sessions with undo and offline queue, from-source suggestions, mistake cards, trends, Home card, Settings limits.

## Decided, but smaller than the original design
- **No separate `revision.analytics` plan key.** Trends use the same `revision.basic` key. Add the key and gate `GET /revision/trends` when plans are priced.
- **No AI cards.** Suggestions are rules only (a recall question plus up to two fill-the-blank cards per passage). An AI suggester can replace `suggester.ts` later without API changes.
- **Mistake cards are made automatically.** They are the student's own errors; all other cards need confirmation.
- **Reminders are stored, not sent.** The reminder time in Settings has no delivery yet.
- **Question and mistake sources:** the API supports drafting cards from a practice question or a mistake (`POST /revision/from-source`), but no button for them exists in the practice review screens yet. Mistake cards cover the common case.
- **Note passage button.** "Add to revision" works per note section and per lesson paragraph; a button on a single saved passage card is not added yet (the API supports `note_source`).
- **Card list.** One page of up to 25 cards per filter; no "load more", search box or subject/type filters in the UI yet (the API supports `q`, `type`, `subject`, `cursor`). Bulk actions (suspend, archive, delete many) are API-only.
- **Source link on a card.** Cards show where they came from; a link back to the exact lesson or note is not added yet.
- **Live check.** Nothing has been run against the deployed site or a real browser.
