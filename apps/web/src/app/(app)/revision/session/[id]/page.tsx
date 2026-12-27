import { notFound, redirect } from "next/navigation";
import { ErrorPanel } from "@/components/ErrorPanel";
import { SessionPlayer } from "@/components/revision/SessionPlayer";
import { ApiError } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import type { RevisionSession } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let session: RevisionSession;
  try {
    session = (await serverApi<{ session: RevisionSession }>(`/revision/sessions/${id}`)).session;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    return <ErrorPanel embedded title="We couldn't load this session" />;
  }
  if (session.status === "finished" || session.status === "abandoned") redirect(`/revision/session/${id}/recap`);
  return <SessionPlayer session={session} />;
}
