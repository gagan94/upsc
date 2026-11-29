import { MentorApplicationsTable } from "@/components/admin/MentorApplicationsTable";
import { ReviewsRemoval } from "@/components/admin/ReviewsRemoval";
import { adminOnlyApi } from "@/lib/admin-api";
import type { AdminApplicationView } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function MentorsPage() {
  // Always filter: without a status the API also returns drafts, which admins must not see.
  const data = await adminOnlyApi<{ applications: AdminApplicationView[] }>(
    "/admin/mentors/applications?status=submitted",
  );
  return (
    <div>
      <h1 className="text-2xl font-bold">Mentors</h1>
      <p className="mt-1 text-sm text-muted">
        Approving an application grants the mentor role and publishes the profile immediately.
      </p>
      <MentorApplicationsTable initialApplications={data.applications} />
      <ReviewsRemoval />
    </div>
  );
}
