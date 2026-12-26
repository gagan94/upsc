import type { NoteCard, NoteDetail, NoteSection, Notebook, SourceExcerpt } from "@/lib/types";

export const notebooks: Notebook[] = [
  { id: "nb-polity", name: "Indian Polity", kind: "subject", syllabusNodeId: "n1", noteCount: 2 },
  { id: "nb-unfiled", name: "Unfiled", kind: "system", syllabusNodeId: null, noteCount: 1 },
];

export const card = (id: string, o: Partial<NoteCard> = {}): NoteCard => ({
  id,
  title: `Note ${id}`,
  notebook: { id: "nb-polity", name: "Indian Polity" },
  syllabusNodeId: null,
  topic: null,
  subject: null,
  tags: [],
  snippet: "",
  sectionCount: 1,
  sourceCount: 0,
  pinned: false,
  updatedAt: "2026-12-08T10:00:00Z",
  deletedAt: null,
  ...o,
});

export const doc = (text: string) => ({ type: "doc" as const, content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

export const section = (id: string, o: Partial<NoteSection> = {}): NoteSection => ({
  id,
  noteId: "n1",
  title: `Section ${id}`,
  position: 0,
  doc: doc("hello"),
  version: 1,
  syllabusNodeId: null,
  topic: null,
  updatedAt: "2026-12-08T10:00:00Z",
  excerpts: [],
  ...o,
});

export const excerpt = (id: string, o: Partial<SourceExcerpt> = {}): SourceExcerpt => ({
  id,
  sectionId: "s1",
  sourceType: "lesson",
  sourceId: "lesson-1",
  quote: "The Preamble secures justice, liberty, equality and fraternity.",
  anchor: { blockId: "2", start: 0, end: 20 },
  status: "ok",
  lessonTitle: "The Company Rule",
  moduleTitle: "Historical Background",
  subject: { id: "sub-polity", title: "Indian Polity" },
  topic: { id: "topic-1", title: "Historical Background" },
  lessonSection: { index: 1, heading: "Compare and connect" },
  capturedAt: "2026-12-08T10:00:00Z",
  ...o,
});

export const noteDetail = (o: Partial<NoteDetail> = {}): NoteDetail => ({
  ...card("n1", { title: "Federalism", tags: ["polity"] }),
  version: 1,
  createdAt: "2026-12-08T09:00:00Z",
  sections: [section("s1", { title: "Basics" })],
  ...o,
});
