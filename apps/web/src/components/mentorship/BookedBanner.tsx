"use client";

import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";

export function BookedBanner() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <Banner tone="success" className="mb-3">
      <div className="flex items-center justify-between gap-2">
        <span>Session booked! You can join from here when the room opens.</span>
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Dismiss
        </Button>
      </div>
    </Banner>
  );
}
