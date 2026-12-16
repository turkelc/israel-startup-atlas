import { queryInvestors } from "@/lib/queries";
import { InvestorsExplorer } from "@/components/InvestorsExplorer";
import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta("/investors");

export const dynamic = "force-dynamic";

export default async function InvestorsPage() {
  const data = await queryInvestors();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Investors &amp; Venture Capital Firms
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Israeli and global VCs, growth equity funds, and corporate investors
          active in the ecosystem.
        </p>
      </div>

      <InvestorsExplorer investors={data.investors} types={data.types} />
    </div>
  );
}
