"use client";

import { formatUsd } from "@/lib/format";

export function OverviewCharts({
  sectorBreakdown,
  fundingByMonth,
  year,
}: {
  sectorBreakdown: { sector: string; companyCount: number; totalFundingUsd: number }[];
  fundingByMonth: { month: string; label: string; amountUsd: number; roundCount: number }[];
  year: string;
}) {
  const maxSectorFunding = Math.max(
    ...sectorBreakdown.map((s) => s.totalFundingUsd),
    1
  );
  const maxMonthFunding = Math.max(...fundingByMonth.map((m) => m.amountUsd), 1);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Sector Breakdown */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Capital Raised by Sector
            </h2>
            <p className="text-xs text-slate-500">
              Disclosed funding raised in {year} (companies that raised)
            </p>
          </div>
        </div>
        <div className="space-y-3">
          {sectorBreakdown.slice(0, 7).map((item) => {
            const pct = Math.max(
              4,
              Math.round((item.totalFundingUsd / maxSectorFunding) * 100)
            );
            return (
              <div key={item.sector} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">
                    {item.sector}{" "}
                    <span className="text-slate-400 font-normal">
                      ({item.companyCount})
                    </span>
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatUsd(item.totalFundingUsd, "$0")}
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-600 rounded-full transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Monthly Funding Timeline */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Funding Volume by Month
          </h2>
          <p className="text-xs text-slate-500">
            Disclosed capital and number of rounds per month, {year}
          </p>
        </div>

        <div className="mt-6 h-52 flex items-end gap-1 sm:gap-2 pt-4 border-b border-slate-200 pb-2">
          {fundingByMonth.map((m) => {
            const heightPct = Math.max(4, Math.round((m.amountUsd / maxMonthFunding) * 100));
            return (
              <div key={m.month} className="flex-1 min-w-0 flex flex-col items-center justify-end h-full group">
                <div className="text-[9px] sm:text-[10px] font-semibold text-slate-700 tabular-nums mb-1 opacity-90 group-hover:text-blue-700 whitespace-nowrap">
                  {formatUsd(m.amountUsd, "$0")}
                </div>
                <div className="w-full flex-1 flex items-end">
                  <div
                    className="w-full bg-indigo-500 group-hover:bg-blue-600 rounded-t-md transition-colors"
                    style={{ height: `${heightPct}%` }}
                    title={`${m.label} ${year}: ${formatUsd(m.amountUsd)} across ${m.roundCount} rounds`}
                  />
                </div>
                <div className="mt-2 text-[11px] font-medium text-slate-600">{m.label}</div>
                <div className="text-[10px] text-slate-400">{m.roundCount}r</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
