"use client";

import { useOpenAskAi } from "@/components/AskAiContext";
import type { SearchType } from "@/lib/search-format";
import { SearchResults } from "./SearchResults";

export function SearchPageClient({
  initialQuery,
  initialType,
  initialSubject,
}: {
  initialQuery: string;
  initialType: SearchType;
  initialSubject?: string;
}) {
  const openAskAi = useOpenAskAi();
  return (
    <SearchResults
      initialQuery={initialQuery}
      initialType={initialType}
      initialSubject={initialSubject}
      onAskAi={openAskAi}
    />
  );
}
