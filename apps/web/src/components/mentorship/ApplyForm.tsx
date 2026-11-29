"use client";

import Link from "next/link";
import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { ApiError, apiFetch } from "@/lib/api";
import type { ApplicationPayload, ApplicationView } from "@/lib/types";

const STEPS = ["Profile", "Expertise", "Availability", "Review"] as const;
const MAX_CREDENTIALS = 5;
const HTTPS = /^https:\/\/\S+$/;
const EMPTY: ApplicationPayload = { fullName: "", headline: "", background: "", expertiseTags: [], languages: [], bio: "", credentials: [] };

const split = (s: string) => s.split(",").map((t) => t.trim()).filter(Boolean);

function stepErrors(step: number, p: ApplicationPayload): Record<string, string> {
  const e: Record<string, string> = {};
  if (step === 0) {
    if (!p.fullName.trim()) e.fullName = "Enter your full name";
    const h = p.headline.trim().length;
    if (h < 5 || h > 120) e.headline = "Headline must be 5 to 120 characters";
  }
  if (step === 1) {
    if (p.background.trim().length < 20) e.background = "Background must be at least 20 characters";
    if (p.expertiseTags.length < 1) e.tags = "Add at least one expertise tag";
    if (p.languages.length < 1) e.languages = "Add at least one language";
    const b = p.bio.trim().length;
    if (b < 20 || b > 1000) e.bio = "Bio must be 20 to 1000 characters";
  }
  return e;
}

function WorkspaceLink() {
  return (
    <Link href="/mentorship/workspace" className="inline-block rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text">
      You&apos;re a mentor — open your workspace
    </Link>
  );
}

export function ApplyForm({ application, isMentor }: { application: ApplicationView | null; isMentor: boolean }) {
  const [status, setStatus] = useState<ApplicationView["status"] | "none">(application?.status ?? "none");
  const [mentor, setMentor] = useState(isMentor);
  const [restarted, setRestarted] = useState(false);
  const [p, setP] = useState<ApplicationPayload>(application?.payload ?? EMPTY);
  const [tagText, setTagText] = useState((application?.payload.expertiseTags ?? []).join(", "));
  const [langText, setLangText] = useState((application?.payload.languages ?? []).join(", "));
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (mentor || status === "approved") {
    return (
      <section className="flex flex-col items-start gap-3 rounded-card border border-border bg-surface p-5">
        <h2 className="text-lg font-bold text-text">You&apos;re a mentor</h2>
        <WorkspaceLink />
      </section>
    );
  }
  if (status === "submitted") {
    return (
      <section className="flex flex-col gap-2 rounded-card border border-border bg-surface p-5">
        <h2 className="text-lg font-bold text-text">Application received</h2>
        <p className="text-sm text-text">Thanks for applying. An admin will review your application and the credentials you shared.</p>
        <p className="text-sm text-muted">What happens next: if approved, you&apos;ll get access to the mentor workspace where you set your availability. You can check back on this page for the status.</p>
      </section>
    );
  }

  const payload = (): ApplicationPayload => ({
    ...p,
    expertiseTags: split(tagText),
    languages: split(langText),
    credentials: p.credentials.filter((c) => c.label.trim() || c.link.trim()).map((c) => ({ label: c.label.trim(), link: c.link.trim() })),
  });

  const handle = (e: unknown) => {
    if (e instanceof ApiError && e.status === 409 && e.code === "already_mentor") setMentor(true);
    else setError(e instanceof ApiError && e.status === 400 ? e.message : "We couldn't save your application. Please try again.");
  };

  const saveDraft = async (body: ApplicationPayload) => apiFetch<{ application: ApplicationView }>("/mentor/application", { method: "PUT", body: JSON.stringify(body) });

  if (status === "rejected" && !restarted) {
    return (
      <section className="flex flex-col items-start gap-3 rounded-card border border-border bg-surface p-5">
        <h2 className="text-lg font-bold text-text">Your application wasn&apos;t approved</h2>
        {application?.reviewNotes ? (
          <div>
            <p className="text-sm font-semibold text-text">Reviewer&apos;s note</p>
            <p className="whitespace-pre-wrap break-words text-sm text-text">{application.reviewNotes}</p>
          </div>
        ) : null}
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Button
          loading={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await saveDraft(application?.payload ?? EMPTY);
              setRestarted(true);
              setStatus("draft");
            } catch (e) {
              handle(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          Apply again
        </Button>
      </section>
    );
  }

  const cur = payload();
  const credErrors = p.credentials.map((c) => {
    if (!c.label.trim() && !c.link.trim()) return null;
    if (!c.label.trim()) return "Add a label for this credential";
    if (!HTTPS.test(c.link.trim())) return "Credential link must be an https:// URL";
    return null;
  });
  const complete = Object.keys({ ...stepErrors(0, cur), ...stepErrors(1, cur) }).length === 0 && credErrors.every((x) => x === null) && cur.credentials.length <= MAX_CREDENTIALS;

  const next = async () => {
    const errs = stepErrors(step, cur);
    setErrors(errs);
    if (Object.keys(errs).length > 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await saveDraft(cur);
      setStep((s) => s + 1);
    } catch (e) {
      handle(e);
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!complete || busy) return;
    setBusy(true);
    setError(null);
    try {
      await saveDraft(cur);
      const { application: a } = await apiFetch<{ application: ApplicationView }>("/mentor/application/submit", { method: "POST" });
      setStatus(a.status);
    } catch (e) {
      handle(e);
    } finally {
      setBusy(false);
    }
  };

  const setCred = (i: number, patch: Partial<{ label: string; link: string }>) => setP((x) => ({ ...x, credentials: x.credentials.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));

  return (
    <form
      className="flex flex-col gap-4 rounded-card border border-border bg-surface p-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (step === 3) void submit();
        else void next();
      }}
    >
      <div>
        <p className="text-xs font-semibold text-muted">Step {step + 1} of 4</p>
        <h2 className="text-lg font-bold text-text">{STEPS[step]}</h2>
      </div>

      {step === 0 ? (
        <>
          <Field label="Full name" value={p.fullName} maxLength={120} error={errors.fullName} onChange={(e) => setP({ ...p, fullName: e.target.value })} />
          <Field label="Headline" value={p.headline} maxLength={120} hint="One line students see, e.g. Ex-IAS, polity and ethics mentor" error={errors.headline} onChange={(e) => setP({ ...p, headline: e.target.value })} />
        </>
      ) : null}

      {step === 1 ? (
        <>
          <Field multiline rows={4} label="Background" value={p.background} maxLength={2000} error={errors.background} onChange={(e) => setP({ ...p, background: e.target.value })} />
          <Field label="Expertise tags (comma separated)" value={tagText} error={errors.tags} hint="For example: Polity, Ethics, Essay" onChange={(e) => setTagText(e.target.value)} />
          <Field label="Languages (comma separated)" value={langText} error={errors.languages} hint="For example: English, Hindi" onChange={(e) => setLangText(e.target.value)} />
          <Field multiline rows={4} label="Bio" value={p.bio} maxLength={1000} error={errors.bio} onChange={(e) => setP({ ...p, bio: e.target.value })} />
        </>
      ) : null}

      {step === 2 ? <p className="text-sm text-text">Your weekly availability is set after approval, from your mentor workspace. Nothing to fill in here.</p> : null}

      {step === 3 ? (
        <>
          <dl className="grid grid-cols-[110px_1fr] gap-y-2 text-sm">
            <dt className="text-muted">Name</dt>
            <dd className="break-words text-text">{cur.fullName}</dd>
            <dt className="text-muted">Headline</dt>
            <dd className="break-words text-text">{cur.headline}</dd>
            <dt className="text-muted">Background</dt>
            <dd className="break-words text-text">{cur.background}</dd>
            <dt className="text-muted">Expertise</dt>
            <dd className="text-text">{cur.expertiseTags.join(", ")}</dd>
            <dt className="text-muted">Languages</dt>
            <dd className="text-text">{cur.languages.join(", ")}</dd>
            <dt className="text-muted">Bio</dt>
            <dd className="break-words text-text">{cur.bio}</dd>
          </dl>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold text-text">Credentials (optional, up to {MAX_CREDENTIALS})</legend>
            <p className="text-xs text-muted">Credentials are viewed by an admin and are not auto-verified. Share a label and an https link for each.</p>
            {p.credentials.map((c, i) => (
              <div key={i} className="flex flex-col gap-2 rounded-control border border-border p-2">
                <Field label={`Credential label ${i + 1}`} value={c.label} maxLength={120} onChange={(e) => setCred(i, { label: e.target.value })} />
                <Field label={`Credential link ${i + 1}`} type="url" value={c.link} maxLength={500} placeholder="https://" error={credErrors[i]} onChange={(e) => setCred(i, { link: e.target.value })} />
                <Button size="sm" variant="ghost" aria-label={`Remove credential ${i + 1}`} onClick={() => setP((x) => ({ ...x, credentials: x.credentials.filter((_, j) => j !== i) }))}>
                  Remove
                </Button>
              </div>
            ))}
            <Button size="sm" variant="secondary" disabled={p.credentials.length >= MAX_CREDENTIALS} onClick={() => setP((x) => ({ ...x, credentials: [...x.credentials, { label: "", link: "" }] }))}>
              Add credential
            </Button>
          </fieldset>
        </>
      ) : null}

      {error ? <Banner tone="error">{error}</Banner> : null}
      <div className="flex flex-wrap gap-2">
        {step > 0 ? (
          <Button variant="secondary" onClick={() => { setErrors({}); setStep((s) => s - 1); }}>
            Back
          </Button>
        ) : null}
        {step < 3 ? (
          <Button type="submit" loading={busy}>
            Next
          </Button>
        ) : (
          <Button type="submit" disabled={!complete} loading={busy}>
            Submit application
          </Button>
        )}
      </div>
    </form>
  );
}
