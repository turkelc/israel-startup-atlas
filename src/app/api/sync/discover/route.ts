import { NextResponse } from "next/server";
import { discoverIsraeliBoards } from "@/lib/discovery";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Find Israeli companies through their public job boards (verified against the ATS).
export async function POST() {
  try {
    return NextResponse.json(await discoverIsraeliBoards({ maxQueries: 6 }));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Discovery failed" }, { status: 500 });
  }
}
