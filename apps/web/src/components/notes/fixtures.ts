import type { NoteCard, Notebook } from "@/lib/types";

export const notebooks: Notebook[] = [
  { id: "nb-polity", name: "Indian Polity", kind: "subject", syllabusNodeId: "n1", noteCount: 2 },
  { id: "nb-unfiled", name: "Unfiled", kind: "system", syllabusNodeId: null, noteCount: 1 },
];

export const card = (id: string, o: Partial<NoteCard> = {}): NoteCard => ({
  id,
  title: `Note ${id}`,
  notebook: { id: "nb-polity", name: "Indian Polity" },
  syllabusNodeId: null,
  tags: [],
  snippet: "",
  kind: "typed",
  pinned: false,
  updatedAt: "2026-12-08T10:00:00Z",
  deletedAt: null,
  ...o,
});
