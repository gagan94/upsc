"use client";

import { useRef, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";

export function ReviewsRemoval() {
  const [bookingId, setBookingId] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function remove() {
    const id = bookingId.trim();
    if (!id || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setResult(null);
    try {
      await apiFetch(`/admin/mentors/reviews/${encodeURIComponent(id)}`, { method: "DELETE" });
      setResult({ ok: true, text: `Review removed for booking ${id}.` });
      setBookingId("");
    } catch (e) {
      setResult({ ok: false, text: e instanceof ApiError ? e.message : "Something went wrong. Please try again." });
    } finally {
      busyRef.current = false;
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <section aria-labelledby="remove-review" className="mt-8 rounded-card border border-border bg-surface p-4">
      <h2 id="remove-review" className="text-lg font-bold">Remove a review</h2>
      <p className="mt-1 text-sm text-muted">Takes a student review off the mentor&apos;s public profile. Enter the booking id.</p>
      <div className="mt-3 max-w-md">
        <Field
          label="Booking id"
          value={bookingId}
          onChange={(e) => {
            setBookingId(e.target.value);
            setConfirming(false);
          }}
        />
      </div>
      <div className="mt-3 flex gap-2">
        {confirming ? (
          <>
            <Button variant="danger" loading={busy} onClick={() => void remove()}>Confirm remove</Button>
            <Button variant="secondary" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
          </>
        ) : (
          <Button variant="danger" disabled={!bookingId.trim()} onClick={() => setConfirming(true)}>Remove</Button>
        )}
      </div>
      {result && (
        <p
          role={result.ok ? "status" : "alert"}
          className={`mt-3 text-sm ${result.ok ? "text-text" : "text-danger"}`}
        >
          {result.text}
        </p>
      )}
    </section>
  );
}
