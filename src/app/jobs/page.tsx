import { queryJobs } from "@/lib/queries";
import { JobsBoard } from "@/components/JobsBoard";

export const dynamic = "force-dynamic";

export default async function JobsPage() {
  const data = await queryJobs({});

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Israel Startup Open Jobs
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Live roles aggregated directly from startup Greenhouse, Lever, Ashby,
          and Comeet career APIs.
        </p>
      </div>

      <JobsBoard
        initialJobs={data.jobs}
        sectors={data.sectors}
        atsCompanies={data.atsEnabledCompanies}
        syncState={data.syncState}
      />
    </div>
  );
}
