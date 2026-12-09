import { ErrorPanel } from "@/components/ErrorPanel";
import { TrashList } from "@/components/notes/TrashList";
import { loadOrNull } from "@/components/settings/SettingsPage";
import { serverApi } from "@/lib/server-api";
import type { NoteCard } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function TrashPage() {
  const data = await loadOrNull(() => serverApi<{ notes: NoteCard[] }>("/notes?deleted=true"));
  if (data === null) return <ErrorPanel embedded title="We couldn't load your trash" />;
  return <TrashList notes={data.notes} />;
}
