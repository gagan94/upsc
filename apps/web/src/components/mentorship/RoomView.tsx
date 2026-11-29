"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PlaceholderCall } from "@/components/mentorship/PlaceholderCall";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { apiFetch } from "@/lib/api";
import { formatSessionTime } from "@/lib/mentorship-format";
import { roomTimerLabel } from "@/lib/room-timer";
import type { RoomView as RoomData } from "@/lib/types";

export function RoomView({ room, role }: { room: RoomData; role: "student" | "mentor" }) {
  const router = useRouter();
  const { booking } = room;
  // Offset between the server clock and this device, so the timer follows server time.
  const offset = useRef(Date.parse(room.now) - Date.now());
  const [nowMs, setNowMs] = useState(() => Date.parse(room.now));
  const [confirming, setConfirming] = useState(false);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endingRef = useRef(false);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now() + offset.current), 1000);
    return () => clearInterval(id);
  }, []);

  // The server's flag is a snapshot; also allow ending once the ticking clock passes the start.
  const canEnd = room.canEnd || (booking.status === "confirmed" && nowMs >= Date.parse(booking.startAt));

  const end = async () => {
    if (endingRef.current) return;
    endingRef.current = true;
    setEnding(true);
    setError(null);
    try {
      await apiFetch(`/bookings/${encodeURIComponent(booking.id)}/end`, { method: "POST" });
      router.push(role === "mentor" ? "/mentorship/workspace?view=log" : `/mentorship/sessions/${booking.id}`);
    } catch {
      endingRef.current = false;
      setEnding(false);
      setConfirming(false);
      setError("We couldn't end the session. Please try again.");
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-text">Session room</h1>
          <p className="text-sm text-muted">
            Mentor: <span className="font-semibold text-text">{booking.mentor.name}</span> · Student:{" "}
            <span className="font-semibold text-text">{booking.student.name}</span>
          </p>
          <p className="text-sm text-text">{formatSessionTime(booking.startAt)}</p>
        </div>
        <p role="timer" aria-live="off" className="rounded-control border border-border bg-surface px-3 py-1.5 text-sm font-bold tabular-nums text-text">
          {roomTimerLabel(booking.startAt, nowMs)}
        </p>
      </header>
      {error ? <Banner tone="error">{error}</Banner> : null}
      <PlaceholderCall video={room.video} />
      {canEnd ? (
        <div>
          <Button variant="danger" onClick={() => setConfirming(true)}>
            End session
          </Button>
        </div>
      ) : null}
      <Modal open={confirming} onClose={() => (ending ? undefined : setConfirming(false))} title="End this session?">
        <p className="text-sm text-muted">Ending the session marks it as completed for both of you. This can&apos;t be undone.</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirming(false)} disabled={ending}>
            Keep session open
          </Button>
          <Button variant="danger" onClick={() => void end()} loading={ending}>
            End session now
          </Button>
        </div>
      </Modal>
    </div>
  );
}
