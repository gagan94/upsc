import { SearchPageClient } from "@/components/search/SearchPageClient";
import { isSearchType } from "@/lib/search-format";

export const dynamic = "force-dynamic";

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string; type?: string; subject?: string }> }) {
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const type = isSearchType(sp.type) ? sp.type : "all";
  // The subject is not in the key: choosing a subject chip must not remount the page and lose the chip list.
  return <SearchPageClient key={`${q}|${type}`} initialQuery={q} initialType={type} initialSubject={sp.subject || undefined} />;
}
