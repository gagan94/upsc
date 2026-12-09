import Link from "next/link";
import { HighlightedSnippet } from "@/components/notes/HighlightedSnippet";
import { formatUpdated } from "@/lib/notes-views";
import type { NoteCard } from "@/lib/types";

export function NoteRow({
  note,
  selected,
  onSelect,
  onDelete,
  tagHref,
}: {
  note: NoteCard;
  selected: boolean;
  onSelect: (checked: boolean) => void;
  onDelete: () => void;
  tagHref: (tag: string) => string;
}) {
  return (
    <li className="flex items-start gap-3 rounded-card border border-border bg-surface p-3">
      <input type="checkbox" className="mt-1" aria-label={`Select ${note.title}`} checked={selected} onChange={(e) => onSelect(e.target.checked)} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-2">
          <Link href={`/notes/${note.id}`} className="text-base font-semibold text-text hover:underline">
            {note.title}
          </Link>
          <span className="text-xs text-muted">
            {note.notebook.name} · Updated {formatUpdated(note.updatedAt)}
          </span>
        </div>
        <p className="mt-0.5 text-xs font-semibold text-muted">
          {note.kind === "source_excerpt" ? "Source linked · Exact excerpt retained" : "Typed · Personal notebook"}
        </p>
        {note.snippet ? <HighlightedSnippet snippet={note.snippet} className="mt-1 line-clamp-2 text-sm text-muted" /> : null}
        {note.tags.length ? (
          <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Tags">
            {note.tags.map((t) => (
              <li key={t}>
                <Link href={tagHref(t)} className="rounded-full border border-border bg-bg px-2 py-0.5 text-xs text-text">
                  {t}
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <button type="button" onClick={onDelete} aria-label={`Delete ${note.title}`} className="rounded-control px-2 py-1 text-sm text-muted hover:bg-bg hover:text-danger">
        Delete
      </button>
    </li>
  );
}
