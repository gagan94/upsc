import Link from "next/link";
import { notFound } from "next/navigation";
import { ErrorPanel } from "@/components/ErrorPanel";
import { RoomView } from "@/components/mentorship/RoomView";
import { ApiError } from "@/lib/api";
import { formatSessionTime } from "@/lib/mentorship-format";
import { serverApi } from "@/lib/server-api";
import type { RoomView as RoomData, UserView } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let room: RoomData;
  let userId: string;
  try {
    const [me, r] = await Promise.all([
      serverApi<{ user: UserView }>("/me"),
      serverApi<RoomData>(`/bookings/${encodeURIComponent(id)}/room`),
    ]);
    userId = me.user.id;
    room = r;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    if (e instanceof ApiError && e.status === 409 && e.code === "room_not_open") {
      const opensAt = typeof e.details.opensAt === "string" ? e.details.opensAt : null;
      return (
        <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-card border border-border bg-surface p-8 text-center">
          <h1 className="text-xl font-bold text-text">
            {opensAt ? `This session opens at ${formatSessionTime(opensAt)}` : "This session hasn't opened yet"}
          </h1>
          <p className="text-sm text-muted">Come back then to join the room.</p>
          <Link href="/mentorship" className="text-sm font-semibold text-primary hover:underline">
            ← Back to mentorship
          </Link>
        </div>
      );
    }
    return <ErrorPanel embedded title="We couldn't load this room" />;
  }
  return <RoomView room={room} role={room.booking.mentor.id === userId ? "mentor" : "student"} />;
}
