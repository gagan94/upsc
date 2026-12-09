export function RecentSearches({
  items,
  onPick,
  onClear,
}: {
  items: string[];
  onPick: (q: string) => void;
  onClear: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between px-1">
        <h3 className="text-xs font-semibold uppercase text-muted">
          Recent searches
        </h3>
        <button
          type="button"
          onClick={onClear}
          className="text-xs font-semibold text-primary"
        >
          Clear
        </button>
      </div>
      <ul className="flex flex-col" aria-label="Recent searches">
        {items.map((q) => (
          <li key={q}>
            <button
              type="button"
              onClick={() => onPick(q)}
              className="w-full rounded-control px-2 py-1.5 text-left text-sm text-text hover:bg-bg"
            >
              {q}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
