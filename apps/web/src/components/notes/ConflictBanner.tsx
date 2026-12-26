"use client";

import Link from "next/link";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";

/**
 * Shown when a save was refused because the server has a newer version. Nothing was overwritten.
 * `noun` is what changed ("note" or "section"); `onKeepCopy` is offered only where a copy makes sense.
 */
export function ConflictBanner({
  busy,
  copyId,
  copyHref,
  noun = "note",
  onKeepCopy,
  onLoadLatest,
}: {
  busy: boolean;
  /** Set once the user's version was saved as a copy. */
  copyId: string | null;
  /** Where "Open the copy" goes (default: the copy is a note). */
  copyHref?: string;
  noun?: "note" | "section";
  onKeepCopy?: () => void;
  onLoadLatest: () => void;
}) {
  return (
    <Banner tone="warning">
      <div className="flex flex-col gap-2">
        <p className="font-semibold">This {noun} changed elsewhere</p>
        <p className="text-sm">
          Your latest edits weren&apos;t saved so nothing was overwritten.
          {onKeepCopy ? ` Keep your version as a separate ${noun === "note" ? "copy" : "section"}, or load the latest saved version.` : " Load the latest saved version to continue."}
        </p>
        {copyId ? (
          <p className="text-sm">
            Your version was saved as a copy.{" "}
            <Link href={copyHref ?? `/notes/${copyId}`} className="font-semibold text-primary">
              Open the copy
            </Link>
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {!copyId && onKeepCopy ? (
            <Button size="sm" variant="secondary" loading={busy} onClick={onKeepCopy}>
              {noun === "note" ? "Keep my version as a copy" : "Keep my version as a new section"}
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
