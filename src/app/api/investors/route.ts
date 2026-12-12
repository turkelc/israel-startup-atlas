import { NextRequest, NextResponse } from "next/server";
import { queryInvestors } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const data = await queryInvestors(
      sp.get("q") ?? undefined,
      sp.get("type") ?? undefined
    );
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to query investors" },
      { status: 500 }
    );
  }
}
