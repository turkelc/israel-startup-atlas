"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Search, ArrowUpRight } from "lucide-react";
import { CompanyLogo } from "./CompanyLogo";
import { formatDate, formatUsd } from "@/lib/format";

export interface RoundRow {
  id: number;
  roundType: string;
  announcedDate: string;
  amountUsd: number | null;
  postMoneyValuationUsd: number | null;
  notes: string | null;
  companyName: string;
  companySlug: string;
  companySector: string;
  companyDomain: string;
  companyHqCity: string;
  investors: { id: number; slug: string; name: string; isLead: boolean }[];
}

export interface AcquisitionRow {
  id: number;
  targetName: string;
  targetSlug: string | null;
  acquirerName: string;
  announcedDate: string;
  closedDate: string | null;
  priceUsd: number | null;
  dealStatus: string;
  summary: string | null;
}

export function RoundsExplorer({
  rounds,
  acquisitions,
  roundTypes,
  sectors,
}: {
  rounds: RoundRow[];
  acquisitions: AcquisitionRow[];
  roundTypes: string[];
  sectors: string[];
}) {
  const [tab, setTab] = useState<"rounds" | "acquisitions">("rounds");
  const [q, setQ] = useState("");
  const [roundType, setRoundType] = useState("all");
  const [sector, setSector] = useState("all");

  const filteredRounds = useMemo(() => {
    let list = rounds;
    if (q.trim()) {
      const lower = q.toLowerCase().trim();
      list = list.filter(
        (r) =>
          r.companyName.toLowerCase().includes(lower) ||
          r.investors.some((i) => i.name.toLowerCase().includes(lower)) ||
          r.roundType.toLowerCase().includes(lower)
      );
    }
    if (roundType !== "all") {
      list = list.filter((r) => r.roundType === roundType);
    }
    if (sector !== "all") {
      list = list.filter((r) => r.companySector === sector);
    }
    return list;
  }, [rounds, q, roundType, sector]);

  const filteredAcqs = useMemo(() => {
    if (!q.trim()) return acquisitions;
    const lower = q.toLowerCase().trim();
    return acquisitions.filter(
      (a) =>
        a.targetName.toLowerCase().includes(lower) ||
        a.acquirerName.toLowerCase().includes(lower) ||
        (a.summary ?? "").toLowerCase().includes(lower)
    );
  }, [acquisitions, q]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg bg-white border border-slate-200 p-1 shadow-sm">
          <button
            type="button"
            onClick={() => setTab("rounds")}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              tab === "rounds"
                ? "bg-blue-600 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Funding Rounds ({rounds.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("acquisitions")}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              tab === "acquisitions"
                ? "bg-blue-600 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Acquisitions & Exits ({acquisitions.length})
          </button>
        </div>

        <Link
          href="/sync"
          className="text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
        >
          + Extract or log new deal <ArrowUpRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-6 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={
              tab === "rounds"
                ? "Search company or investor..."
                : "Search target or acquirer..."
            }
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:border-blue-500"
          />
        </div>
        {tab === "rounds" && (
          <>
            <div className="md:col-span-3">
              <select
                value={roundType}
                onChange={(e) => setRoundType(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white outline-none focus:border-blue-500"
              >
                <option value="all">All Round Types</option>
                {roundTypes.map((rt) => (
                  <option key={rt} value={rt}>
                    {rt}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-3">
              <select
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white outline-none focus:border-blue-500"
              >
                <option value="all">All Sectors</option>
                {sectors.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
      </div>

      {tab === "rounds" ? (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Company</th>
                  <th className="py-3 px-3">Round</th>
                  <th className="py-3 px-3 text-right">Amount</th>
                  <th className="py-3 px-3 text-right">Post-Money Val</th>
                  <th className="py-3 px-4">Investors</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredRounds.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 whitespace-nowrap text-slate-500 tabular-nums">
                      {formatDate(r.announcedDate)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <Link
                        href={`/companies/${r.companySlug}`}
                        className="flex items-center gap-2.5 group"
                      >
                        <CompanyLogo
                          name={r.companyName}
                          domain={r.companyDomain}
                          size="sm"
                        />
                        <div>
                          <div className="font-semibold text-slate-900 group-hover:text-blue-600">
                            {r.companyName}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {r.companySector}
                          </div>
                        </div>
                      </Link>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="inline-flex px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-semibold border border-blue-100">
                        {r.roundType}
                      </span>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-right font-semibold text-slate-900 tabular-nums">
                      {formatUsd(r.amountUsd)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-right font-medium text-slate-600 tabular-nums">
                      {formatUsd(r.postMoneyValuationUsd, "—")}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1">
                        {r.investors.length > 0 ? (
                          r.investors.map((inv) => (
                            <Link
                              key={inv.id}
                              href={`/investors/${inv.slug}`}
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] border transition-colors ${
                                inv.isLead
                                  ? "bg-indigo-50 text-indigo-800 border-indigo-200 font-semibold"
                                  : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                              }`}
                            >
                              {inv.name}
                              {inv.isLead ? " (Lead)" : ""}
                            </Link>
                          ))
                        ) : (
                          <span className="text-slate-400">Undisclosed</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Acquired Startup</th>
                  <th className="py-3 px-4">Acquirer</th>
                  <th className="py-3 px-3 text-right">Deal Value</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredAcqs.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 whitespace-nowrap text-slate-500 tabular-nums">
                      {formatDate(a.closedDate || a.announcedDate)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-semibold text-slate-900">
                      {a.targetSlug ? (
                        <Link
                          href={`/companies/${a.targetSlug}`}
                          className="text-blue-700 hover:underline"
                        >
                          {a.targetName}
                        </Link>
                      ) : (
                        a.targetName
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-medium text-slate-800">
                      {a.acquirerName}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-right font-bold text-slate-900 tabular-nums">
                      {formatUsd(a.priceUsd)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          a.dealStatus === "Closed"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-amber-50 text-amber-700 border border-amber-200"
                        }`}
                      >
                        {a.dealStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600 max-w-md">
                      {a.summary || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
