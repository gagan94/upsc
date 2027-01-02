"use client";

import { Plus, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { NotesFiltersDialog } from "@/components/notes/NotesFiltersDialog";
import { NoteRow } from "@/components/notes/NoteRow";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { controlClass, Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { apiFetch } from "@/lib/api";
import { isNoteSort, notesQueryString, type NotesQuery } from "@/lib/notes-views";
import type { NoteCard, Notebook } from "@/lib/types";

interface Toast {
  note: NoteCard;
  index: number;
}

/** Notes home: continue-editing card, notebook rail, filters, list with bulk actions and delete-with-undo. */
export function NotesOverview({
  notebooks: initialNotebooks,
  notes: initialNotes,
  nextCursor: initialCursor,
  query,
  compact = false,
  basePath = "/notes",
}: {
  notebooks: Notebook[];
  notes: NoteCard[];
  nextCursor: string | null;
  query: NotesQuery;
  /** A notebook page: no page title or notebook rail (the page supplies its own header). */
  compact?: boolean;
  /** Where list URLs point (a notebook page keeps its notebook in the path, not the query). */
  basePath?: string;
}) {
  const router = useRouter();
  const [notebooks, setNotebooks] = useState(initialNotebooks);
  const [notes, setNotes] = useState(initialNotes);
  const [cursor, setCursor] = useState(initialCursor);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<Toast | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [addingBook, setAddingBook] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState(query.q ?? "");
  const [moveTo, setMoveTo] = useState("");
  const [bulkTag, setBulkTag] = useState("");
  const [newBook, setNewBook] = useState("");

  const filtered = Boolean(query.notebook || query.subject || query.topic || query.tag || query.hasSources || query.q);
  const subjectName = notebooks.find((n) => n.syllabusNodeId === query.subject)?.name;
  const urlQuery = (q: NotesQuery): NotesQuery => (basePath === "/notes" ? q : { ...q, notebook: undefined });
  const go = (next: NotesQuery) => router.push(`${basePath}${notesQueryString(urlQuery(next))}`);
  const tagHref = (tag: string) => `${basePath}${notesQueryString(urlQuery({ ...query, tag, cursor: undefined }))}`;

  const reload = async () => {
    const [n, b] = await Promise.all([
      apiFetch<{ notes: NoteCard[]; nextCursor: string | null }>(`/notes${notesQueryString({ ...query, cursor: undefined })}`),
      apiFetch<{ notebooks: Notebook[] }>("/notebooks"),
    ]);
    setNotes(n.notes);
    setCursor(n.nextCursor);
    setNotebooks(b.notebooks);
    setSelected(new Set());
  };
  const run = async (fn: () => Promise<void>, failure: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };

  const loadMore = () =>
    run(async () => {
      const r = await apiFetch<{ notes: NoteCard[]; nextCursor: string | null }>(`/notes${notesQueryString({ ...query, cursor: cursor ?? undefined })}`);
      setNotes((cur) => [...cur, ...r.notes]);
      setCursor(r.nextCursor);
    }, "We couldn't load more notes.");

  const del = (note: NoteCard) =>
    run(async () => {
      await apiFetch(`/notes/${note.id}`, { method: "DELETE" });
      const index = notes.findIndex((n) => n.id === note.id);
      setNotes((cur) => cur.filter((n) => n.id !== note.id));
      setSelected((s) => {
        const c = new Set(s);
        c.delete(note.id);
        return c;
      });
      setToast({ note, index });
    }, "We couldn't delete that note.");

  const undo = () =>
    run(async () => {
      if (!toast) return;
      await apiFetch(`/notes/${toast.note.id}/restore`, { method: "POST" });
      setNotes((cur) => {
        const c = [...cur];
        c.splice(Math.min(toast.index, c.length), 0, toast.note);
        return c;
      });
      setToast(null);
    }, "We couldn't restore that note.");

  const bulk = (body: object, done?: () => void) =>
    run(async () => {
      await apiFetch("/notes/bulk", { method: "POST", body: JSON.stringify({ ids: [...selected], ...body }) });
      await reload();
      done?.();
    }, "We couldn't update those notes.");

  const createBook = () =>
    run(async () => {
      await apiFetch("/notebooks", { method: "POST", body: JSON.stringify({ name: newBook.trim() }) });
      setNewBook("");
      setAddingBook(false);
      await reload();
    }, "We couldn't create that notebook (the name may already exist).");

  /** One click: make the note where the student is looking, then name it in the editor. */
  const newNote = async () => {
    if (creating) return;
    setCreating(true);
    setError(null);
    const notebookId = query.notebook ?? notebooks.find((n) => n.name === "Unfiled")?.id ?? notebooks[0]?.id;
    try {
      const { note } = await apiFetch<{ note: { id: string } }>("/notes", { method: "POST", body: JSON.stringify(notebookId ? { notebookId } : {}) });
      router.push(`/notes/${note.id}?new=1`);
    } catch {
      setError("We couldn't create the note. Please try again.");
      setCreating(false);
    }
  };
  const newNoteButton = (className = "") => (
    <Button className={className} loading={creating} onClick={() => void newNote()}>
      <Plus size={16} aria-hidden="true" />
      New note
    </Button>
  );

  const latest = !filtered ? notes[0] : undefined;
  const sortValue = query.sort ?? "updated";

  return (
    <div className="flex flex-col gap-4">
      {compact ? (
        <div className="flex justify-end">
          {newNoteButton()}
        </div>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-text">Notes</h1>
            <p className="mt-1 text-sm text-muted">Your explanations and saved sources, together.</p>
          </div>
          <div className="flex gap-2">
            <Link href="/notes/trash" className="inline-flex items-center gap-2 rounded-control border border-border bg-surface px-4 py-2 text-sm font-semibold text-text hover:bg-bg">
              <Trash2 size={16} aria-hidden="true" />
              Trash
            </Link>
            {newNoteButton()}
          </div>
        </div>
      )}

      {latest && !compact ? (
        <section aria-labelledby="continue-heading" className="rounded-card border border-border bg-surface p-4">
          <h2 id="continue-heading" className="text-[13px] font-semibold uppercase tracking-wide text-muted">
            Continue editing
          </h2>
          <Link href={`/notes/${latest.id}`} className="mt-1 block text-base font-semibold text-text hover:underline">
            {latest.title}
          </Link>
          <p className="text-xs text-muted">{latest.notebook.name}</p>
        </section>
      ) : null}

      <div className={compact ? "grid gap-4" : "grid gap-4 md:grid-cols-[220px_1fr]"}>
        {compact ? null : (
        <nav aria-label="Notebooks" className="flex flex-col gap-1">
          <Link href="/notes" aria-current={!query.notebook ? "page" : undefined} className={`rounded-control px-3 py-1.5 text-sm ${!query.notebook ? "bg-primary text-primary-text" : "text-text hover:bg-bg"}`}>
            All notes
          </Link>
          {notebooks.map((b) => (
            <Link
              key={b.id}
              href={`/notes/notebooks/${b.id}`}
              aria-current={query.notebook === b.id ? "page" : undefined}
              className={`flex justify-between rounded-control px-3 py-1.5 text-sm ${query.notebook === b.id ? "bg-primary text-primary-text" : "text-text hover:bg-bg"}`}
            >
              <span>{b.name}</span>
              <span aria-label={`${b.noteCount} notes`}>{b.noteCount}</span>
            </Link>
          ))}
          {addingBook ? (
            <form
              className="mt-2 flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (newBook.trim()) void createBook();
              }}
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                setAddingBook(false);
                setNewBook("");
              }}
            >
              <Field label="New notebook" value={newBook} maxLength={60} autoFocus placeholder="Notebook name" onChange={(e) => setNewBook(e.target.value)} />
              <div className="flex gap-2">
                <Button type="submit" size="sm" disabled={!newBook.trim()} loading={busy}>
                  Create
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setAddingBook(false);
                    setNewBook("");
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <button type="button" onClick={() => setAddingBook(true)} className="mt-1 flex items-center gap-1.5 rounded-control px-3 py-1.5 text-left text-sm font-semibold text-primary hover:bg-bg">
              <Plus size={14} aria-hidden="true" />
              New notebook
            </button>
          )}
        </nav>
        )}

        <div className="flex flex-col gap-3">
          <form
            role="search"
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              go({ ...query, q: search.trim() || undefined, cursor: undefined });
            }}
          >
            <div className="relative min-w-[14rem] flex-1">
              <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                type="search"
                aria-label="Search notes"
                placeholder="Search notes"
                enterKeyHint="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={`${controlClass} h-10 pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden`}
              />
              {search ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearch("");
                    if (query.q) go({ ...query, q: undefined, cursor: undefined });
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-control p-1 text-muted hover:bg-bg hover:text-text focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <Button variant="secondary" className="h-10" onClick={() => setFiltersOpen(true)}>
              <SlidersHorizontal size={16} aria-hidden="true" />
              Filters
            </Button>
            <select
              aria-label="Sort by"
              value={sortValue}
              onChange={(e) => go({ ...query, sort: isNoteSort(e.target.value) ? e.target.value : undefined, cursor: undefined })}
              className={`${controlClass} h-10 !w-auto`}
            >
              <option value="updated">Recently updated</option>
              <option value="created">Recently created</option>
              <option value="title">Title A–Z</option>
            </select>
          </form>

          {query.tag || query.q || query.subject || query.topic || query.hasSources ? (
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
              Filters:
              {query.subject ? <span className="rounded-full border border-border bg-bg px-2 py-0.5 text-text">Subject: {subjectName ?? "chosen subject"}</span> : null}
              {query.topic ? <span className="rounded-full border border-border bg-bg px-2 py-0.5 text-text">Topic filter on</span> : null}
              {query.hasSources ? <span className="rounded-full border border-border bg-bg px-2 py-0.5 text-text">With saved passages</span> : null}
              {query.tag ? <span className="rounded-full border border-border bg-bg px-2 py-0.5 text-text">Tag: {query.tag}</span> : null}
              {query.q ? <span className="rounded-full border border-border bg-bg px-2 py-0.5 text-text">“{query.q}”</span> : null}
              <Link href={`${basePath}${notesQueryString(urlQuery({ notebook: query.notebook }))}`} className="font-semibold text-primary">
                Clear filters
              </Link>
            </p>
          ) : null}

          {error ? <Banner tone="error">{error}</Banner> : null}
          {toast ? (
            <Banner tone="info">
              <span className="flex flex-wrap items-center gap-3" role="status">
                Note deleted
                <Button size="sm" variant="secondary" onClick={() => void undo()}>
                  Undo
                </Button>
              </span>
            </Banner>
          ) : null}

          {selected.size ? (
            <div role="region" aria-label="Bulk actions" className="flex flex-wrap items-end gap-2 rounded-card border border-border bg-bg p-3">
              <span className="text-sm font-semibold text-text">{selected.size} selected</span>
              <Select label="Move to" value={moveTo} onChange={(e) => setMoveTo(e.target.value)} options={[{ value: "", label: "Choose notebook" }, ...notebooks.map((n) => ({ value: n.id, label: n.name }))]} />
              <Button size="sm" variant="secondary" disabled={!moveTo} onClick={() => void bulk({ action: "move", notebookId: moveTo })}>
                Move
              </Button>
              <Field label="Add tag" value={bulkTag} maxLength={30} onChange={(e) => setBulkTag(e.target.value)} />
              <Button size="sm" variant="secondary" disabled={!bulkTag.trim()} onClick={() => void bulk({ action: "tag", tag: bulkTag.trim() }, () => setBulkTag(""))}>
                Add tag
              </Button>
              <Button size="sm" variant="danger" onClick={() => void bulk({ action: "delete" })}>
                Delete selected
              </Button>
            </div>
          ) : null}

          {notes.length === 0 ? (
            <div className="rounded-card border border-border bg-surface p-6 text-center">
              <p className="text-base font-semibold text-text">{filtered ? "No notes match these filters" : "No notes yet"}</p>
              <p className="mt-1 text-sm text-muted">{filtered ? "Try a different search or clear the filters." : "Write your first note to get started."}</p>
              {!filtered ? newNoteButton("mt-3") : null}
            </div>
          ) : (
            <ul className="flex flex-col gap-2" aria-label="Your notes">
              {notes.map((n) => (
                <NoteRow
                  key={n.id}
                  note={n}
                  selected={selected.has(n.id)}
                  tagHref={tagHref}
                  onSelect={(on) =>
                    setSelected((s) => {
                      const c = new Set(s);
                      if (on) c.add(n.id);
                      else c.delete(n.id);
                      return c;
                    })
                  }
                  onDelete={() => void del(n)}
                />
              ))}
            </ul>
          )}
          {cursor ? (
            <Button variant="secondary" loading={busy} onClick={() => void loadMore()} className="self-start">
              Load more
            </Button>
          ) : null}
        </div>
      </div>
      {filtersOpen ? <NotesFiltersDialog open onClose={() => setFiltersOpen(false)} notebooks={notebooks} query={query} onApply={go} /> : null}
    </div>
  );
}
