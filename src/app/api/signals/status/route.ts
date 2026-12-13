import { NextResponse } from "next/server";
import { signalsStatus } from "@/lib/signals-source";

export const dynamic = "force-dynamic";

/** The Growth Signals batch the site currently shows. Read-only. */
export async function GET() {
  try {
    return NextResponse.json(await signalsStatus(), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to read status" }, { status: 500 });
  }
}
