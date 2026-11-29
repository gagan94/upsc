import Link from "next/link";
import { ErrorPanel } from "@/components/ErrorPanel";
import { ApplyForm } from "@/components/mentorship/ApplyForm";
import { BookedBanner } from "@/components/mentorship/BookedBanner";
import { MentorDirectory } from "@/components/mentorship/MentorDirectory";
import { MentorshipTabs } from "@/components/mentorship/MentorshipTabs";
import { SessionsList } from "@/components/mentorship/SessionsList";
import { loadOrNull } from "@/components/settings/SettingsPage";
import { isMentorshipTab, type MentorshipTabId } from "@/lib/mentorship-tabs";
import { serverApi } from "@/lib/server-api";
import type { ApplicationView, BookingView, UserView } from "@/lib/types";

export const dynamic = "force-dynamic";

type Data = { isMentor: boolean; bookings: BookingView[] | null; application: ApplicationView | null };

export default async function MentorshipPage({ searchParams }: { searchParams: Promise<{ tab?: string; booked?: string }> }) {
  const sp = await searchParams;
  const tab: MentorshipTabId = isMentorshipTab(sp.tab) ? sp.tab : "sessions";

  const data = await loadOrNull<Data>(async () => {
    const { user } = await serverApi<{ user: UserView }>("/me");
    const isMentor = user.roles.includes("mentor");
    if (tab === "apply") {
      const { application } = isMentor ? { application: null } : await serverApi<{ application: ApplicationView | null }>("/mentor/application");
      return { isMentor, bookings: null, application };
    }
    if (tab !== "sessions" && tab !== "history") return { isMentor, bookings: null, application: null };
    const { bookings } = await serverApi<{ bookings: BookingView[] }>(`/bookings?status=${tab === "sessions" ? "upcoming" : "history"}`);
    return { isMentor, bookings, application: null };
  });

  if (data === null) return <ErrorPanel embedded title="We couldn't load mentorship" />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-text">Mentorship</h1>
          <p className="mt-1 text-sm text-muted">Book one-to-one sessions with mentors and review your feedback.</p>
        </div>
        {data.isMentor ? (
          <Link href="/mentorship/workspace" className="rounded-control border border-border bg-surface px-4 py-2 text-sm font-semibold text-text">
            Mentor workspace
          </Link>
        ) : null}
      </div>
      <MentorshipTabs tab={tab}>
        {data.bookings !== null ? (
          <>
            {tab === "sessions" && sp.booked === "1" ? <BookedBanner /> : null}
            <SessionsList bookings={data.bookings} mode={tab === "history" ? "history" : "upcoming"} />
          </>
        ) : tab === "mentors" ? (
          <MentorDirectory />
        ) : tab === "apply" ? (
          <ApplyForm application={data.application} isMentor={data.isMentor} />
        ) : null}
      </MentorshipTabs>
    </div>
  );
}
