"use client";

import { useState } from "react";
import { AddToRevisionDialog, type SourceChoice } from "@/components/revision/AddToRevisionDialog";

/** A small "Add to revision" button that opens the suggestions dialog for one source (or a choice of sources). */
export function AddToRevisionButton({ choices, label = "Add to revision", className, beforeOpen }: { choices: SourceChoice[]; label?: string; className?: string; beforeOpen?: () => Promise<unknown> | void }) {
  const [open, setOpen] = useState(false);
  if (choices.length === 0) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => void Promise.resolve(beforeOpen?.()).finally(() => setOpen(true))}
        className={className ?? "text-xs font-semibold text-primary"}
      >
        {label}
      </button>
      {open ? <AddToRevisionDialog open onClose={() => setOpen(false)} choices={choices} /> : null}
    </>
  );
}
