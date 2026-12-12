import { NextResponse } from "next/server";
import { getAutoSyncState, triggerAutoSyncIfStale } from "@/lib/auto-sync";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await triggerAutoSyncIfStale();
    const state = await getAutoSyncState();
    return NextResponse.json(state);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to inspect sync status" },
      { status: 500 }
    );
  }
}
