"use client";

import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { apiFetch } from "@/lib/api";

type Dialog = null | "mapping" | "error" | "planner";

/** Copy link, report (mapping / error) and add-to-planner for one article. */
export function MoreMenu({ articleId, onNotice }: { articleId: string; onNotice: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [message, setMessage] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setDialog(null);
    setError(null);
    setMessage("");
  };
  const item = "block w-full px-3 py-2 text-left text-sm text-text hover:bg-bg";

  async function copy() {
    setOpen(false);
    try {
      await navigator.clipboard.writeText(window.location.href);
      onNotice("Link copied");
    } catch {
      onNotice("Couldn't copy the link");
    }
  }
  async function sendReport() {
    if (!message.trim()) return setError("Tell us what looks wrong.");
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/affairs/articles/${articleId}/report`, { method: "POST", body: JSON.stringify({ kind: dialog, message: message.trim() }) });
      close();
      onNotice("Thanks — we'll review this.");
    } catch {
      setError("We couldn't send your report. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  async function addToPlanner() {
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch<{ duplicate?: boolean }>(`/affairs/articles/${articleId}/add-to-planner`, {
        method: "POST",
        body: JSON.stringify({ ...(date ? { date } : {}), ...(time ? { time } : {}) }),
      });
      close();
      onNotice(r.duplicate ? "Already in your planner" : "Added to your planner");
    } catch {
      setError("We couldn't add this to your planner. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative">
      <Button variant="secondary" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>More</Button>
      {open ? (
        <div role="menu" className="absolute right-0 z-10 mt-1 w-56 rounded-card border border-border bg-surface py-1 shadow-lg">
          <button role="menuitem" className={item} onClick={copy}>Copy link</button>
          <button role="menuitem" className={item} onClick={() => { setOpen(false); setDialog("planner"); }}>Add to planner</button>
          <button role="menuitem" className={item} onClick={() => { setOpen(false); setDialog("mapping"); }}>Report incorrect mapping</button>
          <button role="menuitem" className={item} onClick={() => { setOpen(false); setDialog("error"); }}>Report error</button>
        </div>
      ) : null}
      <Modal open={dialog === "mapping" || dialog === "error"} onClose={close} title={dialog === "mapping" ? "Report incorrect mapping" : "Report an error"}>
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold text-text">
            What looks wrong?
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} rows={4} className="rounded-control border border-border bg-surface px-3 py-2 text-sm font-normal" />
          </label>
          {error ? <Banner tone="error">{error}</Banner> : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={close}>Cancel</Button>
            <Button loading={busy} onClick={sendReport}>Send report</Button>
          </div>
        </div>
      </Modal>
      <Modal open={dialog === "planner"} onClose={close} title="Add to planner">
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold text-text">
            Date (optional)
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-control border border-border bg-surface px-3 py-2 text-sm font-normal" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-text">
            Time (optional)
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="rounded-control border border-border bg-surface px-3 py-2 text-sm font-normal" />
          </label>
          {error ? <Banner tone="error">{error}</Banner> : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={close}>Cancel</Button>
            <Button loading={busy} onClick={addToPlanner}>Add</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
