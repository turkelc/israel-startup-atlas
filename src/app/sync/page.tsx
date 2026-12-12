import { desc } from "drizzle-orm";
import { db } from "@/db";
import { syncLogs } from "@/db/schema";
import { ensureSeeded } from "@/db/seed";
import { SyncAndExtractConsole } from "@/components/SyncAndExtractConsole";

export const dynamic = "force-dynamic";

export default async function SyncPage() {
  await ensureSeeded();
  const logs = await db
    .select()
    .from(syncLogs)
    .orderBy(desc(syncLogs.createdAt))
    .limit(15);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Data Sync &amp; AI Deal Extractor
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Keep your Israeli startup intelligence database live: sync ATS job
          boards, fetch RSS deal feeds, or parse funding/exit articles into
          structured records.
        </p>
      </div>

      <SyncAndExtractConsole initialLogs={logs} />
    </div>
  );
}
