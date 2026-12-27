import { RevisionPrefsForm } from "@/components/settings/RevisionPrefsForm";
import { loadOrNull, SectionError, SectionShell } from "@/components/settings/SettingsPage";
import { serverApi } from "@/lib/server-api";
import type { RevisionPrefs } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function RevisionSettingsPage() {
  const data = await loadOrNull(() => serverApi<{ prefs: RevisionPrefs }>("/revision/prefs"));
  return (
    <SectionShell title="Revision" description="How many cards you see each day.">
      {data ? <RevisionPrefsForm initial={data.prefs} /> : <SectionError href="/settings/revision" />}
    </SectionShell>
  );
}
