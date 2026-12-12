"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Search,
  SlidersHorizontal,
  Briefcase,
  LayoutGrid,
  Table as TableIcon,
  ExternalLink,
} from "lucide-react";
import { CompanyLogo } from "./CompanyLogo";
import { StatusBadge, UnicornBadge } from "./StatusBadge";
import { formatDate, formatUsd } from "@/lib/format";

export interface CompanyRow {
  id: number;
  slug: string;
  name: string;
  tagline: string;
  domain: string;
  website: string;
  sector: string;
  subSector: string | null;
  hqCity: string;
  foundedYear: number | null;
  status: string;
  ticker: string | null;
  totalFundingUsd: number;
  latestValuationUsd: number | null;
  lastRoundType: string | null;
  lastRoundDate: string | null;
  isUnicorn: number;
  openJobsCount: number;
  israelJobsCount: number;
  roundsCount: number;
  foundersList: string[];
}

export function CompaniesExplorer({
  initialCompanies,
  sectors,
  cities,
  initialQuery = "",
}: {
  initialCompanies: CompanyRow[];
  sectors: string[];
  cities: string[];
  initialQuery?: string;
}) {
  const [q, setQ] = useState(initialQuery);
  const [sector, setSector] = useState("all");
  const [status, setStatus] = useState("all");
  const [hqCity, setHqCity] = useState("all");
  const [unicornOnly, setUnicornOnly] = useState(false);
  const [hasJobsOnly, setHasJobsOnly] = useState(false);
  const [sort, setSort] = useState("funding_desc");
  const [view, setView] = useState<"table" | "cards">("table");

  const filtered = useMemo(() => {
    let list = [...initialCompanies];
    if (q.trim()) {
      const lower = q.toLowerCase().trim();
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(lower) ||
          c.tagline.toLowerCase().includes(lower) ||
          c.sector.toLowerCase().includes(lower) ||
          (c.subSector ?? "").toLowerCase().includes(lower) ||
          c.hqCity.toLowerCase().includes(lower) ||
          c.foundersList.some((f) => f.toLowerCase().includes(lower))
      );
    }
    if (sector !== "all") list = list.filter((c) => c.sector === sector);
    if (status !== "all") list = list.filter((c) => c.status === status);
    if (hqCity !== "all") list = list.filter((c) => c.hqCity === hqCity);
    if (unicornOnly) list = list.filter((c) => c.isUnicorn === 1);
    if (hasJobsOnly) list = list.filter((c) => c.openJobsCount > 0);

    switch (sort) {
      case "valuation_desc":
        list.sort(
          (a, b) => (b.latestValuationUsd ?? 0) - (a.latestValuationUsd ?? 0)
        );
        break;
      case "recent_round":
        list.sort((a, b) =>
          (b.lastRoundDate ?? "").localeCompare(a.lastRoundDate ?? "")
        );
        break;
      case "jobs_desc":
        list.sort((a, b) => b.openJobsCount - a.openJobsCount);
        break;
      case "name_asc":
        list.sort((a, b) => a.name.localeCompare(b.name));
        break;
      default:
        list.sort((a, b) => b.totalFundingUsd - a.totalFundingUsd);
        break;
    }
    return list;
  }, [initialCompanies, q, sector, status, hqCity, unicornOnly, hasJobsOnly, sort]);

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter by startup, founder, sub-sector..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:border-blue-500 outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={sector}
              onChange={(e) => setSector(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:border-blue-500 outline-none"
            >
              <option value="all">All Sectors ({sectors.length})</option>
              {sectors.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:border-blue-500 outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Acquired">Acquired</option>
              <option value="Public">Public</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={hqCity}
              onChange={(e) => setHqCity(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:border-blue-500 outline-none"
            >
              <option value="all">All Cities in Israel</option>
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1 text-slate-500 font-medium">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Quick Filters:
            </span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={unicornOnly}
                onChange={(e) => setUnicornOnly(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-slate-700 font-medium">Unicorns ($1B+)</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hasJobsOnly}
                onChange={(e) => setHasJobsOnly(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-slate-700 font-medium">Has Synced Open Jobs</span>
            </label>
            <span className="text-slate-400">•</span>
            <span className="text-slate-600 font-semibold">
              {filtered.length} companies
            </span>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white outline-none"
            >
              <option value="funding_desc">Sort: Total Funding</option>
              <option value="valuation_desc">Sort: Latest Valuation</option>
              <option value="recent_round">Sort: Latest Round Date</option>
              <option value="jobs_desc">Sort: Open Jobs</option>
              <option value="name_asc">Sort: Name (A–Z)</option>
            </select>

            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              <button
                type="button"
                onClick={() => setView("table")}
                className={`p-1.5 rounded-md ${
                  view === "table"
                    ? "bg-white text-blue-600 shadow-sm"
                    : "text-slate-500"
                }`}
                title="Table view"
              >
                <TableIcon className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setView("cards")}
                className={`p-1.5 rounded-md ${
                  view === "cards"
                    ? "bg-white text-blue-600 shadow-sm"
                    : "text-slate-500"
                }`}
                title="Card view"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Results */}
      {view === "table" ? (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Company</th>
                  <th className="py-3 px-3">Sector</th>
                  <th className="py-3 px-3">HQ</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Total Funding</th>
                  <th className="py-3 px-3 text-right">Valuation</th>
                  <th className="py-3 px-3">Last Round</th>
                  <th className="py-3 px-4 text-right">Open Jobs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 max-w-xs">
                      <Link
                        href={`/companies/${c.slug}`}
                        className="flex items-center gap-3 group"
                      >
                        <CompanyLogo name={c.name} domain={c.domain} size="md" />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 group-hover:text-blue-600 flex items-center gap-1.5">
                            <span className="truncate">{c.name}</span>
                            {c.isUnicorn === 1 && (
                              <span className="text-[10px] font-bold text-violet-700 bg-violet-50 border border-violet-200 px-1.5 py-0.2 rounded">
                                $1B+
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {c.tagline}
                          </div>
                        </div>
                      </Link>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-medium text-slate-700">{c.sector}</div>
                      {c.subSector && (
                        <div className="text-[11px] text-slate-400">
                          {c.subSector}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-slate-600">
                      {c.hqCity}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <StatusBadge status={c.status} ticker={c.ticker} />
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-right font-semibold text-slate-900 tabular-nums">
                      {formatUsd(c.totalFundingUsd, "—")}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-right font-medium text-slate-700 tabular-nums">
                      {formatUsd(c.latestValuationUsd, "—")}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-medium text-slate-800">
                        {c.lastRoundType || "—"}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {formatDate(c.lastRoundDate)}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-right">
                      {c.openJobsCount > 0 ? (
                        <Link
                          href={`/companies/${c.slug}#jobs`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold hover:bg-emerald-100"
                        >
                          <Briefcase className="w-3 h-3" />
                          {c.openJobsCount}
                        </Link>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((c) => (
            <Link
              key={c.id}
              href={`/companies/${c.slug}`}
              className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm hover:border-blue-300 hover:shadow transition-all flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <CompanyLogo name={c.name} domain={c.domain} size="md" />
                    <div className="min-w-0">
                      <h3 className="font-semibold text-sm text-slate-900 truncate">
                        {c.name}
                      </h3>
                      <div className="text-[11px] text-slate-500">
                        {c.sector} • {c.hqCity}
                      </div>
                    </div>
                  </div>
                  <StatusBadge status={c.status} ticker={c.ticker} />
                </div>
                <p className="text-xs text-slate-600 line-clamp-2">{c.tagline}</p>
              </div>

              <div className="pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <div className="text-[10px] text-slate-400 uppercase font-medium">
                    Total Raised
                  </div>
                  <div className="font-semibold text-slate-900 tabular-nums">
                    {formatUsd(c.totalFundingUsd, "—")}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 uppercase font-medium">
                    Valuation
                  </div>
                  <div className="font-semibold text-slate-900 tabular-nums">
                    {formatUsd(c.latestValuationUsd, "—")}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 uppercase font-medium">
                    Open Jobs
                  </div>
                  <div className="font-semibold text-emerald-700 tabular-nums">
                    {c.openJobsCount > 0 ? `${c.openJobsCount} live` : "—"}
                  </div>
                </div>
              </div>
              {c.isUnicorn === 1 && (
                <div className="flex items-center justify-between">
                  <UnicornBadge />
                  <span className="text-[11px] text-blue-600 inline-flex items-center gap-1 font-medium">
                    View profile <ExternalLink className="w-3 h-3" />
                  </span>
                </div>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
