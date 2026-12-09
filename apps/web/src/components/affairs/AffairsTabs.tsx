import Link from "next/link";
import { AFFAIRS_TABS, AFFAIRS_TAB_LABEL, type AffairsTab } from "@/lib/affairs-tabs";

export function AffairsTabs({ active }: { active: AffairsTab }) {
  return (
    <nav aria-label="Current affairs sections" className="flex gap-1 border-b border-border">
      {AFFAIRS_TABS.map((t) => (
        <Link
          key={t}
          href={t === "today" ? "/current-affairs" : `/current-affairs?tab=${t}`}
          aria-current={t === active ? "page" : undefined}
          className={`px-4 py-2 text-sm font-semibold ${t === active ? "border-b-2 border-primary text-primary" : "text-muted hover:text-text"}`}
        >
          {AFFAIRS_TAB_LABEL[t]}
        </Link>
      ))}
    </nav>
  );
}
