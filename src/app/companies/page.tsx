import { queryCompanies } from "@/lib/queries";
import { CompaniesExplorer } from "@/components/CompaniesExplorer";
import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta("/companies");

export const dynamic = "force-dynamic";

export default async function CompaniesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const sp = await searchParams;
  const data = await queryCompanies();

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Israeli Startup Directory
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Filter by sector, city, status, valuation, funding, and synced live
            job openings.
          </p>
        </div>
      </div>

      <CompaniesExplorer
        initialCompanies={data.companies}
        sectors={data.sectors}
        cities={data.cities}
        initialQuery={sp.q ?? ""}
      />
    </div>
  );
}
