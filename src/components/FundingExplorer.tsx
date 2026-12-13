"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { formatDate, formatUsd } from "@/lib/format";
import { CompanyLogo } from "@/components/CompanyLogo";

export interface ExplorerRound {
  id: number;
  announcedDate: string;
  amountUsd: number | null;
  postMoneyValuationUsd: number | null;
  roundType: string;
  companyName: string;
  companySlug: string;
  companyDomain: string;
  sector: string;
  investors: string[];
}

type GroupBy = "total" | "sector" | "round" | "size";
type Metric = "amount" | "count";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const COLORS = ["#2563eb", "#93c5fd", "#f59e0b", "#10b981", "#ef4444", "#8b5cf6", "#0b1f44", "#94a3b8"];
const MAX_SERIES = 6; // the rest is grouped as "Other"

function roundGroup(t: string): string {
  const s = t.toLowerCase();
  if (/pre-?seed|seed/.test(s)) return "Pre-Seed / Seed";
  if (/series a/.test(s)) return "Series A";
  if (/series b/.test(s)) return "Series B";
  if (/series [c-h]/.test(s)) return "Series C+";
  if (/undisclosed/.test(s) || !s) return "Undisclosed";
  return "Growth / Strategic";
}

function sizeGroup(a: number | null): string {
  if (!a) return "Undisclosed amount";
  if (a < 10e6) return "< $10M";
  if (a < 50e6) return "$10–50M";
  if (a < 100e6) return "$50–100M";
  return "$100M+";
}
const SIZE_ORDER = ["< $10M", "$10–50M", "$50–100M", "$100M+", "Undisclosed amount"];

function keyFor(r: ExplorerRound, g: GroupBy) {
  if (g === "sector") return r.sector || "Other";
  if (g === "round") return roundGroup(r.roundType);
  if (g === "size") return sizeGroup(r.amountUsd);
  return "All rounds";
}

export function FundingExplorer({
  rounds,
  year,
  children,
}: {
  rounds: ExplorerRound[];
  year: string;
  children?: ReactNode; // right-hand panel under the chart (top valuations)
}) {
  const [groupBy, setGroupBy] = useState<GroupBy>("total");
  const [metric, setMetric] = useState<Metric>("amount");
  const [month, setMonth] = useState<number | null>(null); // 1-12
  const [hover, setHover] = useState<number | null>(null);

  const lastMonth = Math.max(1, ...rounds.map((r) => Number(r.announcedDate.slice(5, 7)) || 0));
  const months = Array.from({ length: lastMonth }, (_, i) => i + 1);
  const val = (r: ExplorerRound) => (metric === "amount" ? r.amountUsd ?? 0 : 1);

  // Series: one per group, largest first, small ones folded into "Other"
  const series = useMemo(() => {
    const totals = new Map<string, number>();
    for (const r of rounds) totals.set(keyFor(r, groupBy), (totals.get(keyFor(r, groupBy)) ?? 0) + val(r));
    let keys = [...totals.keys()].sort((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0));
    if (groupBy === "size") keys = SIZE_ORDER.filter((k) => totals.has(k));
    const main = keys.slice(0, MAX_SERIES);
    const hasOther = keys.length > MAX_SERIES;
    const names = hasOther ? [...main, "Other"] : main;
    return names.map((name, i) => ({
      name,
      color: COLORS[i % COLORS.length],
      points: months.map((m) =>
        rounds
          .filter((r) => Number(r.announcedDate.slice(5, 7)) === m)
          .filter((r) => {
            const k = keyFor(r, groupBy);
            return name === "Other" ? !main.includes(k) : k === name;
          })
          .reduce((s, r) => s + val(r), 0)
      ),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rounds, groupBy, metric, lastMonth]);

  // Columns are stacked, so the scale is set by each month's total
  const monthTotals = months.map((_, i) => series.reduce((sum, s) => sum + s.points[i], 0));
  // Round gridlines: steps of 1, 2, 2.5 or 5 x 10^n ($250M, $500M, $1B ...), at most 5 of them
  const peak = Math.max(1, ...monthTotals);
  const step = (() => {
    const raw = peak / 4;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const s = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v >= raw) ?? 10 * mag;
    return metric === "count" ? Math.max(1, Math.ceil(s)) : s;
  })();
  const maxY = Math.ceil(peak / step) * step;
  const fmt = (v: number) => (metric === "amount" ? formatUsd(v, "$0") : `${v} round${v === 1 ? "" : "s"}`);

  // Chart geometry (viewBox units; the SVG scales to its container width)
  const W = 720, H = 240, L = 48, R = 12, T = 12, B = 28;
  const x = (i: number) => L + ((i + 0.5) * (W - L - R)) / months.length;
  const y = (v: number) => T + (H - T - B) * (1 - v / maxY);
  const ticks = Array.from({ length: Math.round(maxY / step) + 1 }, (_, i) => i * step);

  const filtered = useMemo(
    () =>
      rounds
        .filter((r) => month === null || Number(r.announcedDate.slice(5, 7)) === month)
        .sort((a, b) => b.announcedDate.localeCompare(a.announcedDate)),
    [rounds, month]
  );
  const listed = month === null ? filtered.slice(0, 10) : filtered;

  // Sector breakdown follows the month selection
  const sectorRows = useMemo(() => {
    const m = new Map<string, { amount: number; ids: Set<string> }>();
    for (const r of filtered) {
      const e = m.get(r.sector || "Other") ?? { amount: 0, ids: new Set<string>() };
      e.amount += r.amountUsd ?? 0;
      e.ids.add(r.companySlug);
      m.set(r.sector || "Other", e);
    }
    return [...m.entries()].map(([sector, e]) => ({ sector, amount: e.amount, companies: e.ids.size })).sort((a, b) => b.amount - a.amount);
  }, [filtered]);
  const maxSector = Math.max(1, ...sectorRows.map((s) => s.amount));
  const monthLabel = month ? `${MONTHS[month - 1]} ${year}` : year;
  const active = hover ?? (month ? month - 1 : null);

  const btn = (on: boolean) =>
    `px-2.5 py-1 rounded-md text-[11px] font-semibold border ${on ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"}`;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Line chart */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Funding by Month, {year}</h2>
              <p className="text-xs text-slate-500">
                Click a month to filter the rounds below{month ? "" : ""}.
                {month && (
                  <button onClick={() => setMonth(null)} className="ml-1 text-blue-600 hover:underline">
                    Clear {MONTHS[month - 1]}
                  </button>
                )}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(["total", "sector", "round", "size"] as GroupBy[]).map((g) => (
                <button key={g} className={btn(groupBy === g)} onClick={() => setGroupBy(g)}>
                  {g === "total" ? "Total" : g === "sector" ? "By sector" : g === "round" ? "By round" : "By size"}
                </button>
              ))}
              <span className="w-px bg-slate-200 mx-1" />
              <button className={btn(metric === "amount")} onClick={() => setMetric("amount")}>$ raised</button>
              <button className={btn(metric === "count")} onClick={() => setMetric("count")}># rounds</button>
            </div>
          </div>

          <div className="relative mt-4">
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="img" aria-label={`Funding by month ${year}`}>
              {ticks.map((t, i) => (
                <g key={i}>
                  <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeDasharray={i === 0 ? "" : "3 3"} />
                  <text x={L - 6} y={y(t) + 3} textAnchor="end" fontSize="10" fill="#94a3b8">
                    {metric === "amount" ? formatUsd(t, "$0") : Math.round(t)}
                  </text>
                </g>
              ))}
              {months.map((m, i) => (
                <g key={m}>
                  {(month === m || active === i) && (
                    <rect x={x(i) - 14} y={T} width={28} height={H - T - B} fill={month === m ? "#dbeafe" : "#f1f5f9"} rx={4} />
                  )}
                  <text x={x(i)} y={H - 8} textAnchor="middle" fontSize="10" fill={month === m ? "#1d4ed8" : "#64748b"} fontWeight={month === m ? 700 : 400}>
                    {MONTHS[m - 1]}
                  </text>
                </g>
              ))}
              {/* Stacked columns: one segment per group */}
              {months.map((m, i) => {
                const slot = (W - L - R) / months.length;
                const bw = Math.min(44, slot * 0.62);
                let acc = 0;
                return (
                  <g key={`col-${m}`} opacity={month && month !== m ? 0.35 : 1}>
                    {series.map((s) => {
                      const v = s.points[i];
                      if (v <= 0) return null;
                      const y0 = y(acc + v);
                      const h = y(acc) - y0;
                      acc += v;
                      return <rect key={s.name} x={x(i) - bw / 2} y={y0} width={bw} height={Math.max(0.5, h)} fill={s.color} rx={series.length === 1 ? 3 : 0} />;
                    })}
                    {series.length === 1 && monthTotals[i] > 0 && (
                      <text x={x(i)} y={y(monthTotals[i]) - 4} textAnchor="middle" fontSize="9" fill="#475569" fontWeight={600}>
                        {metric === "amount" ? formatUsd(monthTotals[i], "$0") : monthTotals[i]}
                      </text>
                    )}
                  </g>
                );
              })}
              {/* Click / hover targets, one column per month */}
              {months.map((m, i) => (
                <rect
                  key={`hit-${m}`}
                  x={x(i) - (W - L - R) / months.length / 2}
                  y={T}
                  width={(W - L - R) / months.length}
                  height={H - T - B + 20}
                  fill="transparent"
                  style={{ cursor: "pointer" }}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => setMonth(month === m ? null : m)}
                />
              ))}
            </svg>

            {active !== null && (
              <div
                className="pointer-events-none absolute top-2 bg-white/95 border border-slate-200 rounded-lg shadow-sm px-3 py-2 text-[11px] space-y-0.5 min-w-[150px]"
                style={{ left: `${Math.min(70, Math.max(2, (x(active) / W) * 100 - 10))}%` }}
              >
                <div className="font-semibold text-slate-900 flex justify-between gap-3">
                  <span>{MONTHS[months[active] - 1]} {year}</span>
                  {series.length > 1 && <span className="tabular-nums">{fmt(monthTotals[active])}</span>}
                </div>
                {series
                  .map((s) => ({ s, v: s.points[active] }))
                  .filter(({ v }) => v > 0 || series.length === 1)
                  .sort((a, b) => b.v - a.v)
                  .map(({ s, v }) => (
                    <div key={s.name} className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-1.5 text-slate-600">
                        <span className="w-2 h-2 rounded-full" style={{ background: s.color }} />
                        {s.name}
                      </span>
                      <span className="font-semibold tabular-nums text-slate-900">{fmt(v)}</span>
                    </div>
                  ))}
              </div>
            )}
          </div>

          {series.length > 1 && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
              {series.map((s) => (
                <span key={s.name} className="flex items-center gap-1.5 text-[11px] text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ background: s.color }} />
                  {s.name}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Sector breakdown for the selected period */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">Capital Raised by Sector</h2>
          <p className="text-xs text-slate-500">{monthLabel} · companies that raised in brackets</p>
          <div className="space-y-3 mt-4">
            {sectorRows.slice(0, 8).map((row) => (
              <div key={row.sector} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">
                    {row.sector} <span className="text-slate-400 font-normal">({row.companies})</span>
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">{formatUsd(row.amount, "$0")}</span>
                </div>
                <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-blue-600 rounded-full" style={{ width: `${Math.max(3, Math.round((row.amount / maxSector) * 100))}%` }} />
                </div>
              </div>
            ))}
            {sectorRows.length === 0 && <p className="text-xs text-slate-400">No rounds in this period.</p>}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Rounds list, filtered by the selected month */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {month ? `Funding Rounds in ${MONTHS[month - 1]} ${year}` : "Latest Funding Rounds"}
              </h2>
              <p className="text-xs text-slate-500">
                {month ? `${filtered.length} rounds, ${formatUsd(filtered.reduce((s, r) => s + (r.amountUsd ?? 0), 0), "$0")} disclosed` : "Most recent venture & growth financings"}
              </p>
            </div>
            {month ? (
              <button onClick={() => setMonth(null)} className="text-xs font-semibold text-blue-600 hover:underline">
                Show latest
              </button>
            ) : (
              <Link href="/rounds" className="text-xs font-semibold text-blue-600 hover:underline">
                All rounds →
              </Link>
            )}
          </div>
          <div className={`divide-y divide-slate-100 ${month ? "max-h-[560px] overflow-y-auto" : ""}`}>
            {listed.map((r) => (
              <div key={r.id} className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/80">
                <Link href={`/companies/${r.companySlug}`} className="flex items-center gap-3 min-w-0 group">
                  <CompanyLogo name={r.companyName} domain={r.companyDomain} size="sm" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 group-hover:text-blue-600 truncate">
                      {r.companyName} <span className="font-normal text-slate-500">• {r.roundType}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {formatDate(r.announcedDate)}
                      {r.investors.length > 0 && ` • ${r.investors.slice(0, 3).join(", ")}`}
                    </div>
                  </div>
                </Link>
                <div className="text-right shrink-0">
                  <div className="text-xs font-bold text-slate-900 tabular-nums">{formatUsd(r.amountUsd)}</div>
                  {r.postMoneyValuationUsd && (
                    <div className="text-[10px] text-slate-400 tabular-nums">@ {formatUsd(r.postMoneyValuationUsd)} val</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="lg:col-span-5">{children}</div>
      </div>
    </div>
  );
}
