"use client";

import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import type { SlotView } from "@/lib/types";
import { BookingForm } from "./BookingForm";
import { SlotPicker } from "./SlotPicker";

export function ProfileBooking({ mentorId, mentorName }: { mentorId: string; mentorName: string }) {
  const [slot, setSlot] = useState<SlotView | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [taken, setTaken] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      {taken ? <Banner tone="warning">Slot just taken — pick another time</Banner> : null}
      <SlotPicker
        mentorId={mentorId}
        selected={slot}
        reloadKey={reloadKey}
        onSelect={(s) => {
          setTaken(false);
          setSlot(s);
        }}
      />
      {slot ? (
        <BookingForm
          key={slot.start}
          mentorId={mentorId}
          mentorName={mentorName}
          slot={slot}
          onSlotTaken={() => {
            setSlot(null);
            setTaken(true);
            setReloadKey((n) => n + 1);
          }}
        />
      ) : null}
    </div>
  );
}
