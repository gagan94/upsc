import { ErrorPanel } from "@/components/ErrorPanel";
import { NotesOverview } from "@/components/notes/NotesOverview";
import { loadOrNull } from "@/components/settings/SettingsPage";
import { isNoteSort, notesQueryString, type NotesQuery } from "@/lib/notes-views";
import { serverApi } from "@/lib/server-api";
import type { NoteCard, Notebook } from "@/lib/types";

export const dynamic = "force-dynamic";

type Data = { notebooks: Notebook[]; notes: NoteCard[]; nextCursor: string | null };

export default async function NotesPage({ searchParams }: { searchParams: Promise<{ notebook?: string; subject?: string; topic?: string; tag?: string; hasSources?: string; q?: string; sort?: string }> }) {
  const sp = await searchParams;
  const query: NotesQuery = {
    notebook: sp.notebook || undefined,
    subject: sp.subject || undefined,
    topic: sp.topic || undefined,
    tag: sp.tag || undefined,
    hasSources: sp.hasSources === "true" || undefined,
    q: sp.q?.trim() || undefined,
    sort: isNoteSort(sp.sort) ? sp.sort : undefined,
  };
  const data = await loadOrNull<Data>(async () => {
    const { notebooks } = await serverApi<{ notebooks: Notebook[] }>("/notebooks");
    const { notes, nextCursor } = await serverApi<{ notes: NoteCard[]; nextCursor: string | null }>(`/notes${notesQueryString(query)}`);
    return { notebooks, notes, nextCursor };
  });
  if (data === null) return <ErrorPanel embedded title="We couldn't load your notes" />;
  return <NotesOverview key={notesQueryString(query)} notebooks={data.notebooks} notes={data.notes} nextCursor={data.nextCursor} query={query} />;
}
