import { SearchPageClient } from "@/components/search/SearchPageClient";
import { isSearchType } from "@/lib/search-format";

export const dynamic = "force-dynamic";

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string; type?: string }> }) {
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const type = isSearchType(sp.type) ? sp.type : "all";
  return <SearchPageClient key={`${q}|${type}`} initialQuery={q} initialType={type} />;
}
