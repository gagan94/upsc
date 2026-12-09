import { notFound } from "next/navigation";
import { DigestView } from "@/components/affairs/DigestView";
import { ErrorPanel } from "@/components/ErrorPanel";
import { ApiError } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import type { DigestView as Digest } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function DigestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    return <DigestView data={await serverApi<Digest>(`/affairs/digests/${encodeURIComponent(id)}`)} />;
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    return <ErrorPanel embedded title="We couldn't load this digest" />;
  }
}
