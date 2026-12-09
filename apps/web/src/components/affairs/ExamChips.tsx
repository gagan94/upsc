import { gsLabel } from "@/lib/affairs-format";

/** GS paper and Prelims/Mains chips for an article. */
export function ExamChips({ gsPapers, examUse }: { gsPapers: string[]; examUse: string[] }) {
  const chip = "rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary";
  return (
    <>
      {gsPapers.map((g) => (
        <span key={g} className={chip}>{gsLabel(g)}</span>
      ))}
      {examUse.map((e) => (
        <span key={e} className={chip}>{e === "prelims" ? "Prelims" : e === "mains" ? "Mains" : e}</span>
      ))}
    </>
  );
}
