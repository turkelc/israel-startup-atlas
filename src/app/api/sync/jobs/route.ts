import { NextRequest, NextResponse } from "next/server";
import { syncAllCompanyJobs, syncCompanyJobs } from "@/lib/ats-sync";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const companySlug = req.nextUrl.searchParams.get("company");
    if (companySlug) {
      const report = await syncCompanyJobs(companySlug);
      return NextResponse.json(report);
    }
    const summary = await syncAllCompanyJobs();
    return NextResponse.json(summary);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Job sync failed" },
      { status: 500 }
    );
  }
}
