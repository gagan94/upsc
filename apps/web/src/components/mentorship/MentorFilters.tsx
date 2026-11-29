"use client";

import type { FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import type { MentorFilters as Filters } from "@/lib/mentor-directory";

export function MentorFilters({
  value,
  onChange,
  expertiseOptions,
  languageOptions,
}: {
  value: Filters;
  onChange: (next: Filters) => void;
  expertiseOptions: string[];
  languageOptions: string[];
}) {
  // The search text is applied on submit; selects apply immediately.
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = (new FormData(e.currentTarget).get("q") as string | null) ?? "";
    onChange({ ...value, q });
  };
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_200px_200px_auto] sm:items-end" role="search">
      <Field label="Search mentors" name="q" type="search" defaultValue={value.q} placeholder="Name or headline" />
      <Select label="Expertise" value={value.expertise} onChange={(e) => onChange({ ...value, expertise: e.target.value })} options={[{ value: "", label: "All" }, ...expertiseOptions.map((o) => ({ value: o, label: o }))]} />
      <Select label="Language" value={value.language} onChange={(e) => onChange({ ...value, language: e.target.value })} options={[{ value: "", label: "All" }, ...languageOptions.map((o) => ({ value: o, label: o }))]} />
      <Button type="submit">Search</Button>
    </form>
  );
}
