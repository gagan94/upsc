"use client";

import Link from "next/link";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";

export function ConflictBanner({ busy, copyId, onKeepCopy, onLoadLatest }: { busy: boolean; copyId: string | null; onKeepCopy: () => void; onLoadLatest: () => void }) {
  return (
    <Banner tone="warning">
      <div className="flex flex-col gap-2">
        <p className="font-semibold">This note changed elsewhere</p>
        <p className="text-sm">Your latest edits weren&apos;t saved so nothing was overwritten. Keep your version as a separate copy, or load the latest saved version.</p>
        {copyId ? (
          <p className="text-sm">
            Your version was saved as a copy. <Link href={`/notes/${copyId}`} className="font-semibold text-primary">Open the copy</Link>
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {!copyId ? (
            <Button size="sm" variant="secondary" loading={busy} onClick={onKeepCopy}>
              Keep my version as a copy
            </Button>
          ) : null}
          <Button size="sm" loading={busy} onClick={onLoadLatest}>
            Load latest
          </Button>
        </div>
      </div>
    </Banner>
  );
}
