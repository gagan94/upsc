import Link from "next/link";
import { redirect } from "next/navigation";
import { ErrorPanel } from "@/components/ErrorPanel";
import { AvailabilityEditor } from "@/components/mentorship/AvailabilityEditor";
import { MentorLog } from "@/components/mentorship/MentorLog";
import { MentorUpcoming } from "@/components/mentorship/MentorUpcoming";
import { WorkspaceTabs } from "@/components/mentorship/WorkspaceTabs";
import { loadOrNull } from "@/components/settings/SettingsPage";
import { serverApi } from "@/lib/server-api";
import type { AvailabilityView, BookingView, MentorOwnProfile, UserView } from "@/lib/types";
import { isWorkspaceView, type WorkspaceViewId } from "@/lib/workspace-views";

export const dynamic = "force-dynamic";

type Data =
  | { isMentor: false }
  | { isMentor: true; bookings?: BookingView[]; profile?: MentorOwnProfile; availability?: AvailabilityView };

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const sp = await searchParams;
  const view: WorkspaceViewId = isWorkspaceView(sp.view) ? sp.view : "upcoming";

  const data = await loadOrNull<Data>(async () => {
    const { user } = await serverApi<{ user: UserView }>("/me");
    if (!user.roles.includes("mentor")) return { isMentor: false };
    if (view === "availability") {
      const [{ profile }, availability] = await Promise.all([serverApi<{ profile: MentorOwnProfile }>("/mentor/profile"), serverApi<AvailabilityView>("/mentor/availability")]);
      return { isMentor: true, profile, availability };
    }
    const { bookings } = await serverApi<{ bookings: BookingView[] }>(`/mentor/bookings?status=${view === "log" ? "history" : "upcoming"}`);
    return { isMentor: true, bookings };
  });

  if (data !== null && !data.isMentor) redirect("/mentorship");
  if (data === null) return <ErrorPanel embedded title="We couldn't load your workspace" />;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link href="/mentorship" className="text-sm font-semibold text-primary hover:underline">
          ← Mentorship
        </Link>
        <h1 className="mt-1 text-2xl font-bold text-text">Mentor workspace</h1>
        <p className="mt-1 text-sm text-muted">Manage your availability, upcoming sessions and feedback.</p>
      </div>
      <WorkspaceTabs view={view}>
        {view === "availability" && data.profile && data.availability ? (
          <AvailabilityEditor profile={data.profile} availability={data.availability} />
        ) : view === "log" ? (
          <MentorLog bookings={data.bookings ?? []} />
        ) : view === "upcoming" ? (
          <MentorUpcoming bookings={data.bookings ?? []} />
        ) : null}
      </WorkspaceTabs>
    </div>
  );
}
