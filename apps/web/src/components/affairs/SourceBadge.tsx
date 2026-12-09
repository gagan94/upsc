import { sourceLabel } from "@/lib/affairs-format";

export function SourceBadge({ source }: { source: string }) {
  return <span className="rounded-full bg-bg px-2 py-0.5 text-xs font-semibold text-muted">{sourceLabel(source)}</span>;
}
