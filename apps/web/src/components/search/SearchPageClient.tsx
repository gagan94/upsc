"use client";

import { useOpenAskAi } from "@/components/AskAiContext";
import type { SearchType } from "@/lib/search-format";
import { SearchResults } from "./SearchResults";

export function SearchPageClient({
  initialQuery,
  initialType,
}: {
  initialQuery: string;
  initialType: SearchType;
}) {
  const openAskAi = useOpenAskAi();
  return (
    <SearchResults
      initialQuery={initialQuery}
      initialType={initialType}
      onAskAi={openAskAi}
    />
  );
}
