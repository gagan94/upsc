export function SampleBadge({ label = "Sample article" }: { label?: string }) {
  return <span className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-muted">{label}</span>;
}
