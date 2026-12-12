import { NextRequest, NextResponse } from "next/server";
import { queryJobs } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const data = await queryJobs({
      q: sp.get("q") ?? undefined,
      sector: sp.get("sector") ?? undefined,
      companySlug: sp.get("company") ?? undefined,
      israelOnly: sp.get("israel") === "1",
    });
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to query jobs" },
      { status: 500 }
    );
  }
}
