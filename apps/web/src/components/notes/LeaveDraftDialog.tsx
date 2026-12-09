"use client";

import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";

export function LeaveDraftDialog({ open, busy, onSaveAndLeave, onLeave, onStay }: { open: boolean; busy: boolean; onSaveAndLeave: () => void; onLeave: () => void; onStay: () => void }) {
  return (
    <Modal open={open} onClose={onStay} title="Leave with unsaved changes?">
      <p className="text-sm text-text">This note has changes that haven&apos;t been saved yet.</p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onStay}>
          Keep editing
        </Button>
        <Button variant="danger" onClick={onLeave}>
          Leave without saving
        </Button>
        <Button loading={busy} onClick={onSaveAndLeave}>
          Save and leave
        </Button>
      </div>
    </Modal>
  );
}
