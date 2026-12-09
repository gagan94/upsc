"use client";

import { useId, useState } from "react";

export const MAX_TAGS = 10;
export const MAX_TAG_LENGTH = 30;

/** Tag chips with an input: Enter or comma adds, the × button removes. */
export function TagInput({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState("");
  const id = useId();
  const full = tags.length >= MAX_TAGS;

  const commit = (raw: string) => {
    const t = raw.trim().slice(0, MAX_TAG_LENGTH);
    if (!t || full || tags.includes(t)) return;
    onChange([...tags, t]);
  };

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold text-text">
        Tags
      </label>
      <div className="flex flex-wrap items-center gap-1.5 rounded-control border border-border bg-surface p-2">
        {tags.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded-full border border-border bg-bg px-2 py-0.5 text-xs text-text">
            {t}
            <button type="button" aria-label={`Remove tag ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))} className="text-muted hover:text-danger">
              <span aria-hidden="true">×</span>
            </button>
          </span>
        ))}
        <input
          id={id}
          value={text}
          disabled={full}
          maxLength={MAX_TAG_LENGTH}
          placeholder={full ? "Tag limit reached" : "Add a tag"}
          onChange={(e) => {
            const v = e.target.value;
            if (v.endsWith(",")) {
              commit(v.slice(0, -1));
              setText("");
            } else setText(v);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit(text);
              setText("");
            }
          }}
          onBlur={() => {
            commit(text);
            setText("");
          }}
          className="min-w-[8rem] flex-1 bg-transparent text-sm text-text outline-none placeholder:text-muted"
        />
      </div>
      <p className="text-xs text-muted">
        {tags.length}/{MAX_TAGS} tags
      </p>
    </div>
  );
}
