import { queryJobs } from "@/lib/queries";
import { JobsBoard } from "@/components/JobsBoard";
import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta("/jobs");

export const dynamic = "force-dynamic";

export default async function JobsPage() {
  const data = await queryJobs({});

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Israel Startup Open Jobs
        </h1>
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
