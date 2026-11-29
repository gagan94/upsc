"use client";

import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { ApiError, apiFetch } from "@/lib/api";
import { MINUTE_OPTIONS, WEEKDAYS, findOverlap, formatMinute, todayIST } from "@/lib/availability";
import type { AvailabilityView, MentorOwnProfile } from "@/lib/types";

interface Win {
  key: number;
  weekday: number;
  startMinute: number;
  endMinute: number;
}
const MINUTE_SELECT = MINUTE_OPTIONS.map((m) => ({ value: String(m), label: formatMinute(m) }));
const LENGTHS = [30, 45, 60].map((n) => ({ value: String(n), label: `${n} minutes` }));
const MAX_RULES = 20;
const MAX_BLOCKS = 60;
const LINK_RE = /^https:\/\/\S+$/;

export function AvailabilityEditor({ profile, availability }: { profile: MentorOwnProfile; availability: AvailabilityView }) {
  const today = todayIST();
  const [wins, setWins] = useState<Win[]>(() => availability.rules.map((r, i) => ({ key: i, weekday: r.weekday, startMinute: r.startMinute, endMinute: r.endMinute })));
  const [nextKey, setNextKey] = useState(availability.rules.length);
  const [blocks, setBlocks] = useState<string[]>(() => availability.blocks.map((b) => b.date).filter((d) => d >= today).sort());
  const [blockInput, setBlockInput] = useState("");
  const [blockError, setBlockError] = useState<string | null>(null);
  const [sessionMinutes, setSessionMinutes] = useState<30 | 45 | 60>(profile.sessionMinutes);
  const [meetingLink, setMeetingLink] = useState(profile.meetingLink ?? "");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const touch = () => {
    setSaved(false);
    setServerError(null);
  };
  const orderErr = (w: Win) => w.endMinute <= w.startMinute;
  const overlapDay = findOverlap(wins.filter((w) => !orderErr(w)));
  const linkTrim = meetingLink.trim();
  const linkError = linkTrim && (!LINK_RE.test(linkTrim) || linkTrim.length > 300) ? "Meeting link must be an https:// URL of at most 300 characters" : null;
  const tooMany = wins.length > MAX_RULES;
  const valid = !wins.some(orderErr) && overlapDay === null && !linkError && !tooMany;

  const update = (key: number, patch: Partial<Win>) => {
    touch();
    setWins((ws) => ws.map((w) => (w.key === key ? { ...w, ...patch } : w)));
  };
  const addWindow = (weekday: number) => {
    touch();
    setWins((ws) => [...ws, { key: nextKey, weekday, startMinute: 600, endMinute: 660 }]);
    setNextKey((k) => k + 1);
  };
  const addBlock = () => {
    if (!blockInput) return;
    if (blockInput < today) return setBlockError("Choose today or a later date");
    if (blocks.includes(blockInput)) return setBlockError("That date is already blocked");
    if (blocks.length >= MAX_BLOCKS) return setBlockError(`You can block at most ${MAX_BLOCKS} dates`);
    touch();
    setBlockError(null);
    setBlocks((b) => [...b, blockInput].sort());
    setBlockInput("");
  };

  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setSaved(false);
    setServerError(null);
    const rules = wins
      .map(({ weekday, startMinute, endMinute }) => ({ weekday, startMinute, endMinute }))
      .sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute);
    try {
      await apiFetch("/mentor/availability", { method: "PUT", body: JSON.stringify({ rules, blocks }) });
      await apiFetch("/mentor/profile", {
        method: "PUT",
        body: JSON.stringify({
          headline: profile.headline,
          bio: profile.bio,
          expertiseTags: profile.expertiseTags,
          languages: profile.languages,
          sessionMinutes,
          meetingLink: linkTrim || null,
          timezone: profile.timezone,
          acceptsNew: profile.acceptsNew,
        }),
      });
      setSaved(true);
    } catch (e) {
      setServerError(e instanceof ApiError && e.status === 400 ? e.message : "We couldn't save your availability. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <p className="text-sm text-muted">Weekly windows are in IST. Students can book slots inside these windows, at least 12 hours ahead.</p>
      <div className="flex flex-col gap-3">
        {WEEKDAYS.map((name, d) => {
          const dayWins = wins.filter((w) => w.weekday === d);
          return (
            <fieldset key={name} className="rounded-card border border-border bg-surface p-3" aria-label={name}>
              <legend className="px-1 text-sm font-bold text-text">{name}</legend>
              {dayWins.length === 0 ? <p className="text-sm text-muted">Not available</p> : null}
              {dayWins.map((w) => (
                <div key={w.key} className="mb-2 flex flex-wrap items-end gap-2">
                  <Select label="Start time" options={MINUTE_SELECT} value={String(w.startMinute)} onChange={(e) => update(w.key, { startMinute: Number(e.target.value) })} />
                  <Select label="End time" options={MINUTE_SELECT} value={String(w.endMinute)} onChange={(e) => update(w.key, { endMinute: Number(e.target.value) })} />
                  <Button size="sm" variant="ghost" aria-label={`Remove ${name} window`} onClick={() => { touch(); setWins((ws) => ws.filter((x) => x.key !== w.key)); }}>
                    Remove
                  </Button>
                  {orderErr(w) ? (
                    <p role="alert" className="w-full text-xs font-semibold text-danger">
                      End time must be after start time
                    </p>
                  ) : null}
                </div>
              ))}
              {overlapDay === d ? (
                <p role="alert" className="text-xs font-semibold text-danger">
                  Windows on {name} overlap. Adjust the times so they don&apos;t overlap.
                </p>
              ) : null}
              <Button size="sm" variant="secondary" disabled={wins.length >= MAX_RULES} onClick={() => addWindow(d)}>
                Add window
              </Button>
            </fieldset>
          );
        })}
      </div>

      <section aria-labelledby="blocked-h" className="flex flex-col gap-2">
        <h2 id="blocked-h" className="text-base font-bold text-text">Blocked dates</h2>
        {blocks.length === 0 ? <p className="text-sm text-muted">No blocked dates</p> : null}
        <ul className="flex flex-wrap gap-2">
          {blocks.map((b) => (
            <li key={b} className="flex items-center gap-2 rounded-control border border-border bg-surface px-3 py-1 text-sm text-text">
              <span>{b}</span>
              <button type="button" aria-label={`Remove block ${b}`} className="text-muted hover:text-text" onClick={() => { touch(); setBlocks((x) => x.filter((d) => d !== b)); }}>
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Block a date" type="date" min={today} value={blockInput} error={blockError} onChange={(e) => { setBlockInput(e.target.value); setBlockError(null); }} />
          <Button variant="secondary" onClick={addBlock}>
            Add date
          </Button>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Session length" options={LENGTHS} value={String(sessionMinutes)} onChange={(e) => { touch(); setSessionMinutes(Number(e.target.value) as 30 | 45 | 60); }} />
        <Field label="Meeting link" type="url" value={meetingLink} maxLength={300} placeholder="https://" hint="Optional. Shown to students in the session room." error={linkError} onChange={(e) => { touch(); setMeetingLink(e.target.value); }} />
      </div>

      {serverError ? <Banner tone="error">{serverError}</Banner> : null}
      {saved ? <Banner tone="success">Availability saved</Banner> : null}
      <div>
        <Button type="submit" disabled={!valid} loading={busy}>
          Save
        </Button>
      </div>
    </form>
  );
}
