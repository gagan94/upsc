"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { apiFetch, ApiError } from "@/lib/api";
import type { RevisionOverview, RevisionSession } from "@/lib/types";

const SIZES = ["5", "10", "20", "30"];

/** Choose what to revise now: everything due, one subject, or the mistake cards. */
export function StartSessionDialog({ open, onClose, subjects, initialSubject }: { open: boolean; onClose: () => void; subjects: RevisionOverview["subjects"]; initialSubject?: string }) {
  const router = useRouter();
  const [what, setWhat] = useState(initialSubject ? "subject" : "due");
  const [subject, setSubject] = useState(initialSubject ?? subjects[0]?.id ?? "");
  const [size, setSize] = useState("10");
  const [notes, setNotes] = useState<{ id: string; title: string }[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (what !== "notes" || notes) return;
    apiFetch<{ notes: { id: string; title: string }[] }>("/notes")
      .then((r) => setNotes(r.notes))
      .catch(() => setError("We couldn't load your notes."));
  }, [what, notes]);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const body =
      what === "subject"
        ? { source: "subject", subjectNodeId: subject, size: Number(size) }
        : what === "notes"
          ? { source: "notes", noteIds: picked, size: Number(size) }
          : { source: what, size: Number(size) };
    try {
      const { session } = await apiFetch<{ session: RevisionSession }>("/revision/sessions", { method: "POST", body: JSON.stringify(body) });
      router.push(`/revision/session/${session.id}`);
    } catch (e) {
      setError(e instanceof ApiError && e.code === "nothing_to_review" ? "There's nothing to revise for this choice right now." : "We couldn't start the session. Please try again.");
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Start revising">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Select
          label="What to revise"
          value={what}
          onChange={(e) => setWhat(e.target.value)}
          options={[
            { value: "due", label: "Cards due today" },
            { value: "wrong_questions", label: "My mistakes" },
            { value: "bookmarked", label: "Bookmarked questions" },
            { value: "notes", label: "Selected notes" },
            ...(subjects.length ? [{ value: "subject", label: "One subject" }] : []),
          ]}
        />
        {what === "subject" ? <Select label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} options={subjects.map((s) => ({ value: s.id, label: `${s.title} (${s.due} due)` }))} /> : null}
        {what === "notes" ? (
          <fieldset className="flex max-h-48 flex-col gap-1 overflow-y-auto rounded-control border border-border p-2">
            <legend className="px-1 text-sm font-semibold text-text">Choose notes (up to 20)</legend>
            {notes === null ? <p className="text-sm text-muted">Loading…</p> : notes.length === 0 ? <p className="text-sm text-muted">You have no notes yet.</p> : null}
            {(notes ?? []).map((n) => (
              <label key={n.id} className="flex items-center gap-2 text-sm text-text">
                <input
                  type="checkbox"
                  checked={picked.includes(n.id)}
                  disabled={!picked.includes(n.id) && picked.length >= 20}
                  onChange={(e) => setPicked((p) => (e.target.checked ? [...p, n.id] : p.filter((x) => x !== n.id)))}
                />
                {n.title}
              </label>
            ))}
          </fieldset>
        ) : null}
        <Select label="How many cards" value={size} onChange={(e) => setSize(e.target.value)} options={SIZES.map((s) => ({ value: s, label: `Up to ${s}` }))} />
        {error ? <Banner tone="error">{error}</Banner> : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} disabled={what === "notes" && picked.length === 0}>
            Start
          </Button>
        </div>
      </form>
    </Modal>
  );
}
