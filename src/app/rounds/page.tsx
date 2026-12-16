import { queryRounds } from "@/lib/queries";
import { RoundsExplorer } from "@/components/RoundsExplorer";
import { DigestSubscribe } from "@/components/DigestSubscribe";
import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta("/rounds");

export const dynamic = "force-dynamic";

export default async function RoundsPage() {
  const data = await queryRounds({});

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Funding Rounds &amp; Acquisitions
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Chronological ledger of Israeli startup financings, valuations, lead
          investors, and M&amp;A exits.
        </p>
      </div>

      <DigestSubscribe variant="compact" />

      <RoundsExplorer
        rounds={data.rounds}
        acquisitions={data.acquisitions}
        roundTypes={data.roundTypes}
        sectors={data.sectors}
      />
    </div>
  );
}
