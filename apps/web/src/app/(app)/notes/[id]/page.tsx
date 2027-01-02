import { notFound } from "next/navigation";
import { ErrorPanel } from "@/components/ErrorPanel";
import { NoteEditor } from "@/components/notes/NoteEditor";
import { loadOrNull } from "@/components/settings/SettingsPage";
import { ApiError } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import type { NoteDetail, Notebook } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function NotePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ section?: string; source?: string; new?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  let missing = false;
  const data = await loadOrNull(async () => {
    try {
      const [{ note }, { notebooks }] = await Promise.all([
        serverApi<{ note: NoteDetail }>(`/notes/${encodeURIComponent(id)}`),
        serverApi<{ notebooks: Notebook[] }>("/notebooks"),
      ]);
      return { note, notebooks };
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        missing = true;
        return null as never;
      }
      throw e;
    }
  });
  if (missing) notFound();
  if (data === null) return <ErrorPanel embedded title="We couldn't load this note" />;
  return <NoteEditor key={data.note.id} note={data.note} notebooks={data.notebooks} focusSectionId={sp.section ?? null} focusSourceId={sp.source ?? null} isNew={sp.new === "1"} />;
}
