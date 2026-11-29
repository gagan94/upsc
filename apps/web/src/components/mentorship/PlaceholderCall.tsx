import { Button } from "@/components/ui/Button";
import type { RoomView } from "@/lib/types";

const joinClass =
  "inline-flex items-center justify-center rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Video area, rendered by `video.kind`. Unknown kinds (future providers) get a safe fallback. */
export function PlaceholderCall({ video }: { video: RoomView["video"] }) {
  const kind = (video as { kind: string }).kind;
  if (kind !== "placeholder") {
    return (
      <section aria-label="Video area" className="rounded-card border border-border bg-surface p-6 text-center">
        <h2 className="text-lg font-bold text-text">Video isn&apos;t supported yet</h2>
        <p className="mt-2 text-sm text-muted">This session uses a video type this version of the app can&apos;t show. Please check back soon.</p>
      </section>
    );
  }
  return (
    <section aria-label="Video area" className="flex flex-col items-center gap-3 rounded-card border border-border bg-surface p-6 text-center">
      <h2 className="text-lg font-bold text-text">Live video is coming soon</h2>
      <p className="text-sm text-muted">{video.message}</p>
      {video.meetingLink ? (
        <a href={video.meetingLink} target="_blank" rel="noopener noreferrer" className={joinClass}>
          Join via meeting link
        </a>
      ) : (
        <>
          <Button disabled>Join via meeting link</Button>
          <p className="text-xs text-muted">The mentor&apos;s meeting link isn&apos;t available yet.</p>
        </>
      )}
    </section>
  );
}
