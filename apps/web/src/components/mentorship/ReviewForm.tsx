"use client";

import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { ApiError, apiFetch } from "@/lib/api";

const MAX = 1000;

export function ReviewForm({ bookingId }: { bookingId: string }) {
  const [stars, setStars] = useState(0);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<"thanks" | "already" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const valid = stars >= 1 && body.trim().length >= 1 && body.length <= MAX;

  if (done === "thanks") return <Banner tone="success">Thanks — your review is public</Banner>;
  if (done === "already") return <Banner tone="info">You&apos;ve already submitted a review for this session.</Banner>;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/bookings/${encodeURIComponent(bookingId)}/review`, { method: "POST", body: JSON.stringify({ stars, body: body.trim() }) });
      setDone("thanks");
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.code === "already_reviewed") setDone("already");
      else {
        setError("We couldn't submit your review. Please try again.");
        setBusy(false);
      }
    }
  };

  return (
    <form
      className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h2 className="text-base font-bold text-text">Review this session</h2>
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-semibold text-text">Your rating</legend>
        <div className="flex gap-3">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="flex cursor-pointer items-center gap-1 text-sm text-text">
              <input type="radio" name="stars" value={n} checked={stars === n} onChange={() => setStars(n)} aria-label={`${n} ${n === 1 ? "star" : "stars"}`} />
              <span aria-hidden="true">{n}★</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field multiline rows={4} label="Your review" value={body} maxLength={MAX} onChange={(e) => setBody(e.target.value)} />
      <p className="text-right text-xs text-muted" aria-live="polite">
        {body.length}/{MAX}
      </p>
      <p className="text-xs text-muted">Your review will be public on the mentor&apos;s profile</p>
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Button type="submit" disabled={!valid} loading={busy}>
        Submit review
      </Button>
    </form>
  );
}
