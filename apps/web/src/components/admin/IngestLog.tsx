import type { IngestLogRow } from "@/lib/types";

const fmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export function IngestLog({ rows }: { rows: IngestLogRow[] }) {
  if (rows.length === 0) return <p className="mt-4 text-sm text-muted">No ingest calls recorded yet</p>;
  return (
    <table className="mt-4 w-full text-left text-sm">
      <thead>
        <tr className="text-xs uppercase text-muted">
          <th className="py-1 pr-3">Time (IST)</th>
          <th className="py-1 pr-3">Result</th>
          <th className="py-1 pr-3">Error</th>
          <th className="py-1">Idempotency key</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="border-t border-border align-top">
            <td className="py-1 pr-3">{fmt.format(new Date(r.receivedAt))}</td>
            <td className={`py-1 pr-3 font-semibold ${r.result === "rejected" ? "text-danger" : "text-text"}`}>{r.result}</td>
            <td className="py-1 pr-3">{r.error ?? "—"}</td>
            <td className="py-1 break-all text-muted">{r.idempotencyKey ?? "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
