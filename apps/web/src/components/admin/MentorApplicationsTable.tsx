"use client";

import { useRef, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import type { AdminApplicationView } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";

type Status = AdminApplicationView["status"];

// No "all" option on purpose: the filter always names a concrete status.
const FILTERS = [
  { value: "submitted", label: "Submitted" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
];

const BADGE: Record<Status, string> = {
  draft: "border-border bg-bg text-muted",
  submitted: "border-border bg-bg text-text",
  approved: "border-primary bg-surface text-primary",
  rejected: "border-danger-border bg-danger-bg text-danger",
};

const MAX_REASON = 500;
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong. Please try again.");

function Credential({ label, link }: { label: string; link: string }) {
  if (/^https:\/\//.test(link)) {
    return (
      <a href={link} target="_blank" rel="noopener noreferrer" className="text-primary underline">
        {label}
      </a>
    );
  }
  return (
    <span>
      {label}: {link}
    </span>
  );
}

export function MentorApplicationsTable({ initialApplications }: { initialApplications: AdminApplicationView[] }) {
  const [filter, setFilter] = useState("submitted");
  const [apps, setApps] = useState(initialApplications);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef(false);
  const reqRef = useRef(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [rejecting, setRejecting] = useState<AdminApplicationView | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);

  async function changeFilter(next: string) {
    setFilter(next);
    setOpen(null);
    setNotice(null);
    setListError(null);
    const req = ++reqRef.current;
    setLoading(true);
    try {
      const res = await apiFetch<{ applications: AdminApplicationView[] }>(
        `/admin/mentors/applications?status=${encodeURIComponent(next)}`,
        undefined,
      );
      if (req === reqRef.current) setApps(res.applications);
    } catch (e) {
      if (req === reqRef.current) setListError(message(e));
    } finally {
      if (req === reqRef.current) setLoading(false);
    }
  }

  /** Runs a decision; returns true on success. Guarded against double submit. */
  async function decide(a: AdminApplicationView, action: "approve" | "reject", body?: object): Promise<boolean> {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(a.id);
    setErrors((p) => ({ ...p, [a.id]: "" }));
    setNotice(null);
    try {
      await apiFetch(`/admin/mentors/applications/${encodeURIComponent(a.id)}/${action}`, {
        method: "POST",
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const status: Status = action === "approve" ? "approved" : "rejected";
      setApps((prev) => prev.map((x) => (x.id === a.id ? { ...x, status } : x)));
      setNotice(`${a.applicantName} ${status}.`);
      return true;
    } catch (e) {
      setErrors((p) => ({ ...p, [a.id]: message(e) }));
      return false;
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  async function submitReject() {
    if (!rejecting) return;
    const r = reason.trim();
    if (r.length < 1 || r.length > MAX_REASON) {
      setReasonError(`Enter a reason of 1 to ${MAX_REASON} characters.`);
      return;
    }
    setReasonError(null);
    const ok = await decide(rejecting, "reject", { reason: r });
    if (ok) closeReject();
    else setReasonError("Could not reject; see the error on the row.");
  }

  function closeReject() {
    setRejecting(null);
    setReason("");
    setReasonError(null);
  }

  const visible = apps.filter((a) => a.status === filter);

  return (
    <div className="mt-4">
      <div className="max-w-xs">
        <Select label="Status" value={filter} options={FILTERS} onChange={(e) => void changeFilter(e.target.value)} />
      </div>
      <p role="status" className={notice ? "mt-3 rounded-control border border-border bg-surface px-3 py-2 text-sm text-text" : "sr-only"}>
        {notice}
      </p>
      {listError && (
        <p role="alert" className="mt-3 rounded-control border border-danger-border bg-danger-bg px-3 py-2 text-sm text-danger">
          {listError}
        </p>
      )}
      {loading ? (
        <p className="mt-4 text-sm text-muted">Loading…</p>
      ) : visible.length === 0 ? (
        <p className="mt-4 text-sm text-muted">No {filter} applications.</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {visible.map((a) => {
            const expanded = open === a.id;
            const panelId = `app-${a.id}`;
            return (
              <li key={a.id} className="rounded-card border border-border bg-surface">
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={panelId}
                  onClick={() => setOpen(expanded ? null : a.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
                >
                  <span className="font-semibold text-text">{a.applicantName}</span>
                  <span className={`rounded-control border px-2 py-0.5 text-xs font-semibold ${BADGE[a.status]}`}>
                    {a.status}
                  </span>
                </button>
                {expanded && (
                  <div id={panelId} className="border-t border-border px-4 py-3 text-sm text-text">
                    <dl className="grid gap-2">
                      <div><dt className="text-muted">Email</dt><dd>{a.applicantEmail}</dd></div>
                      <div><dt className="text-muted">Headline</dt><dd>{a.payload.headline}</dd></div>
                      <div><dt className="text-muted">Background</dt><dd className="whitespace-pre-wrap">{a.payload.background}</dd></div>
                      <div><dt className="text-muted">Bio</dt><dd className="whitespace-pre-wrap">{a.payload.bio}</dd></div>
                      <div><dt className="text-muted">Expertise</dt><dd>{a.payload.expertiseTags.join(", ")}</dd></div>
                      <div><dt className="text-muted">Languages</dt><dd>{a.payload.languages.join(", ")}</dd></div>
                      <div>
                        <dt className="text-muted">Credentials</dt>
                        <dd>
                          {a.payload.credentials.length === 0 ? (
                            "None"
                          ) : (
                            <ul className="list-disc pl-5">
                              {a.payload.credentials.map((c, i) => (
                                <li key={i}><Credential label={c.label} link={c.link} /></li>
                              ))}
                            </ul>
                          )}
                        </dd>
                      </div>
                      {a.reviewNotes && (
                        <div><dt className="text-muted">Review notes</dt><dd>{a.reviewNotes}</dd></div>
                      )}
                    </dl>
                    {errors[a.id] && (
                      <p role="alert" className="mt-3 rounded-control border border-danger-border bg-danger-bg px-3 py-2 text-danger">
                        {errors[a.id]}
                      </p>
                    )}
                    {a.status === "submitted" && (
                      <div className="mt-3 flex gap-2">
                        <Button loading={busy === a.id} onClick={() => void decide(a, "approve")}>
                          Approve
                        </Button>
                        <Button variant="danger" disabled={busy === a.id} onClick={() => setRejecting(a)}>
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Modal open={rejecting !== null} onClose={closeReject} title="Reject application">
        <Field
          label="Reason"
          multiline
          rows={4}
          maxLength={MAX_REASON}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          hint="Shown to the applicant. 1 to 500 characters."
          error={reasonError}
        />
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={closeReject}>Cancel</Button>
          <Button variant="danger" loading={busy !== null} onClick={() => void submitReject()}>
            Reject application
          </Button>
        </div>
      </Modal>
    </div>
  );
}
