import { notFound } from "next/navigation";
import { ErrorPanel } from "@/components/ErrorPanel";
import { SessionRecap } from "@/components/revision/SessionRecap";
import { ApiError } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import type { SessionRecap as Recap } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function RecapPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    return <SessionRecap recap={await serverApi<Recap>(`/revision/sessions/${id}/recap`)} />;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    return <ErrorPanel embedded title="We couldn't load the results" />;
  }
}
