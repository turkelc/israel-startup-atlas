import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { companies } from "@/db/schema";
import { fundedCompanies, parseDays, MAX_DAYS } from "@/lib/funded-export";

export const dynamic = "force-dynamic";

/** Read-only export for the daily-job-scan sheet: GET /api/export/funded-companies?days=90 (see src/lib/funded-export.ts). */
export async function GET(req: NextRequest) {
  const days = parseDays(req.nextUrl.searchParams.get("days"));
  if (days === null) return NextResponse.json({ error: `days must be a whole number from 1 to ${MAX_DAYS}` }, { status: 400 });
  try {
    const rows = await db
      .select({
        name: companies.name,
        domain: companies.domain,
        website: companies.website,
        status: companies.status,
        hiddenReason: companies.hiddenReason,
        lastRoundType: companies.lastRoundType,
        lastRoundDate: companies.lastRoundDate,
        careersUrl: companies.careersUrl,
        atsProvider: companies.atsProvider,
        atsBoardToken: companies.atsBoardToken,
        atsComeetUid: companies.atsComeetUid,
        atsComeetToken: companies.atsComeetToken,
      })
      .from(companies);
    const list = fundedCompanies(rows, days);
    return NextResponse.json({ days, count: list.length, companies: list });
  } catch {
    return NextResponse.json({ error: "Failed to load companies" }, { status: 500 });
  }
}
