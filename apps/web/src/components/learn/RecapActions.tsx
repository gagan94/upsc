import Link from "next/link";
import type { ModuleRecap } from "@/lib/types";

const secondary = "rounded-control border border-border px-4 py-2 text-sm font-semibold text-primary";

/** What to do after looking over a module. */
export function RecapActions({ lessons, syllabusNodeId }: { lessons: Pick<ModuleRecap["lessons"][number], "id" | "status">[]; syllabusNodeId: string }) {
  const next = lessons.find((l) => l.status !== "completed");
  return (
    <div className="flex flex-wrap gap-2">
      {next ? (
        <Link href={`/learn/lessons/${next.id}`} className="rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text">
          Continue learning
        </Link>
      ) : null}
      <Link href={`/prelims/new?subject=${syllabusNodeId}`} className={secondary}>
        Practise this subject
      </Link>
      <Link href={`/notes?subject=${syllabusNodeId}`} className={secondary}>
        Review my notes
      </Link>
    </div>
  );
}
