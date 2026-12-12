"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";

export interface InvestorRow {
  id: number;
  slug: string;
  name: string;
  type: string;
  hqCountry: string;
  website: string | null;
  description: string | null;
  focusSectorsList: string[];
  roundsCount: number;
  leadRounds: number;
  portfolioCount: number;
  totalParticipatedUsd: number;
  portfolioPreview: { name: string; slug: string }[];
}

export function InvestorsExplorer({
  investors,
  types,
}: {
  investors: InvestorRow[];
  types: string[];
}) {
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");

  const filtered = useMemo(() => {
    let list = investors;
    if (q.trim()) {
      const lower = q.toLowerCase().trim();
      list = list.filter(
        (i) =>
          i.name.toLowerCase().includes(lower) ||
          i.hqCountry.toLowerCase().includes(lower) ||
          i.focusSectorsList.some((s) => s.toLowerCase().includes(lower)) ||
          i.portfolioPreview.some((p) => p.name.toLowerCase().includes(lower))
      );
    }
    if (type !== "all") {
      list = list.filter((i) => i.type === type);
    }
    return list;
  }, [investors, q, type]);

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-8 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search VCs, growth funds, sectors, portfolio companies..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:border-blue-500"
          />
        </div>
        <div className="md:col-span-4">
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white outline-none focus:border-blue-500"
          >
            <option value="all">All Investor Types</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((inv) => (
          <div
            key={inv.id}
            className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm hover:border-blue-300 transition-colors flex flex-col justify-between gap-4"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <Link
                    href={`/investors/${inv.slug}`}
                    className="text-sm font-bold text-slate-900 hover:text-blue-600"
                  >
                    {inv.name}
                  </Link>
                  <div className="text-[11px] text-slate-500">
                    {inv.type} • {inv.hqCountry}
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[11px] font-semibold">
                  {inv.portfolioCount} startups
                </span>
              </div>

              {inv.description && (
                <p className="text-xs text-slate-600 line-clamp-2">
                  {inv.description}
                </p>
              )}

              {inv.focusSectorsList.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {inv.focusSectorsList.map((s) => (
                    <span
                      key={s}
                      className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  <strong className="text-slate-900">{inv.roundsCount}</strong>{" "}
                  rounds ({inv.leadRounds} led)
                </span>
                <Link
                  href={`/investors/${inv.slug}`}
                  className="text-blue-600 font-semibold hover:underline"
                >
                  Portfolio →
                </Link>
              </div>
              {inv.portfolioPreview.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {inv.portfolioPreview.map((p) => (
                    <Link
                      key={p.slug}
                      href={`/companies/${p.slug}`}
                      className="px-2 py-0.5 rounded border border-slate-200 text-[11px] text-slate-700 hover:border-blue-400 hover:text-blue-700"
                    >
                      {p.name}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
