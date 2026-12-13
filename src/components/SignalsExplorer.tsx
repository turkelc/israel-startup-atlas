"use client";

import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ExternalLink } from "lucide-react";
import { MultiSelect } from "./MultiSelect";
import { CompanyLogo } from "./CompanyLogo";
import { FUNDING_STAGE_OPTIONS } from "@/lib/format";
import type { SignalCompany, ScoreView } from "@/lib/signals-queries";

const GTM = ["gtm_digital_advertising", "gtm_cloud_infrastructure", "gtm_recruitment"] as const;
const TIER_OPTIONS = ["Tier 1", "Tier 2", "Tier 3", "No tier"];

function TierPill({ tier }: { tier: number | null }) {
  if (!tier) return <span className="text-slate-300">–</span>;
  const cls = tier === 1 ? "bg-emerald-50 text-emerald-700 border-emerald-200" : tier === 2 ? "bg-blue-50 text-blue-700 border-blue-200" : "bg-slate-50 text-slate-600 border-slate-200";
  return <span className={`inline-block text-[10px] font-semibold border rounded px-1.5 py-0.5 ${cls}`}>Tier {tier}</span>;
}

function ScoreBar({ score }: { score: number | null }) {
  if (score === null) return <span className="text-slate-300">–</span>;
  return (
    <div className="flex items-center gap-2 justify-end">
      <span className="font-semibold text-slate-900 tabular-nums">{Math.round(score)}</span>
      <div className="w-16 h-1.5 rounded bg-slate-100 overflow-hidden">
        <div className="h-full bg-blue-600" style={{ width: `${Math.max(0, Math.min(100, score))}%` }} />
      </div>
    </div>
  );
}

function Contributions({ view }: { view: ScoreView }) {
  const rows = view.contributions;
  return (
    <ul className="space-y-1">
      {rows.map((c) => (
        <li key={c.label} className="text-[11px] text-slate-600">
          <span className="font-medium text-slate-800">{c.label}</span>
          <span className="text-slate-400"> · weight {c.weight}</span>
          {c.value === null ? <span className="text-slate-400"> · no data</span> : <span> · {c.points} pts</span>}
          {c.inferred && <span className="ml-1 text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-1">inferred</span>}
          {c.evidence[0] && <div className="text-slate-500">{c.evidence[0].text}</div>}
        </li>
      ))}
    </ul>
  );
}

export function SignalDetail({ c, labels }: { c: SignalCompany; labels: Record<string, string> }) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 p-4 bg-slate-50/60">
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wide">Observed</h3>
        {c.observed.length === 0 && <p className="text-[11px] text-slate-500">No funding or hiring events in this batch.</p>}
        <ul className="space-y-2">
          {c.observed.map((f, i) => (
            <li key={i} className="text-xs">
              <div className="text-slate-800">
                <span className="font-medium">{f.text}</span>
                {f.date && <span className="text-slate-400"> · {f.date}</span>}
                {f.partial && <span className="ml-1 text-[10px] text-slate-500">(read from a career page, may be incomplete)</span>}
              </div>
              {f.detail && <div className="text-[11px] text-slate-500">{f.detail}</div>}
              {f.urls.length > 0 && (
                <div className="text-[11px] flex flex-wrap gap-2">
                  {f.urls.slice(0, 3).map((u, j) => (
                    <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-0.5">
                      {f.kind === "exec_role" ? "job posting" : `source ${j + 1}`} <ExternalLink className="w-3 h-3" />
                    </a>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="pt-2">
          <div className="text-[11px] font-semibold text-slate-700 mb-1">
            Growth score {c.growth.score === null ? "–" : Math.round(c.growth.score)} · {c.growth.coverageLabel} ({Math.round(c.growth.coverage * 100)}% of weight has data) · confidence {c.growth.confidence}
          </div>
          <Contributions view={c.growth} />
        </div>
      </div>

      <div className="space-y-3">
        <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wide">
          Inferred <span className="normal-case font-normal text-slate-500">(possible relevance, not purchase intent)</span>
        </h3>
        {GTM.map((k) => {
          const v = c.gtm[k];
          if (!v) return null;
          return (
            <div key={k} className="text-xs">
              <div className="flex items-center gap-2">
                <span className="font-medium text-slate-800">{labels[k] ?? k}</span>
                <TierPill tier={v.tier} />
                <span className="text-slate-500">score {v.score === null ? "–" : Math.round(v.score)}</span>
                {!v.tier && v.tierReason && <span className="text-[11px] text-slate-400">({v.tierReason})</span>}
              </div>
            </div>
          );
        })}
        {c.brief ? (
          <div className="border-t border-slate-200 pt-3 space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-700">
              AI brief <span className="font-normal text-slate-500">(generated from the facts above, reviewed before publishing)</span>
            </div>
            {c.brief.whatItDoes && <p className="text-xs text-slate-700">{c.brief.whatItDoes}</p>}
            {c.brief.inferred.length > 0 && (
              <ul className="list-disc pl-4 space-y-0.5">
                {c.brief.inferred.map((x, i) => (
                  <li key={i} className="text-[11px] text-slate-600"><span className="font-medium">{x.category}:</span> {x.text}</li>
                ))}
              </ul>
            )}
            {c.brief.limitations.length > 0 && <p className="text-[11px] text-slate-500">Limitations: {c.brief.limitations.join(" ")}</p>}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function SignalsExplorer({ companies, labels, rulesVersion }: { companies: SignalCompany[]; labels: Record<string, string>; rulesVersion: string }) {
  const [category, setCategory] = useState<string>("");
  const [tiers, setTiers] = useState<string[]>([]);
  const [sector, setSector] = useState<string[]>([]);
  const [stage, setStage] = useState<string[]>([]);
  const [open, setOpen] = useState<number | null>(null);

  const sectors = useMemo(() => [...new Set(companies.map((c) => c.sector))].sort(), [companies]);

  const filtered = useMemo(() => {
    const keys = category ? [category] : [...GTM];
    let list = companies.filter((c) => (!sector.length || sector.includes(c.sector)) && (!stage.length || stage.includes(c.stage)));
    if (tiers.length) {
      list = list.filter((c) => keys.some((k) => {
        const t = c.gtm[k]?.tier ?? null;
        return tiers.includes(t ? `Tier ${t}` : "No tier");
      }));
    }
    const by = (c: SignalCompany) => (category ? c.gtm[category]?.score ?? -1 : c.growth.score ?? -1);
    return [...list].sort((a, b) => by(b) - by(a) || a.name.localeCompare(b.name));
  }, [companies, category, tiers, sector, stage]);

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white outline-none"
            >
              <option value="">All product categories</option>
              {GTM.map((k) => <option key={k} value={k}>{labels[k] ?? k}</option>)}
            </select>
          </div>
          <div className="md:col-span-3">
            <MultiSelect allLabel="All Tiers" options={TIER_OPTIONS} selected={tiers} onChange={setTiers} />
          </div>
          <div className="md:col-span-3">
            <MultiSelect allLabel={`All Sectors (${sectors.length})`} options={sectors} selected={sector} onChange={setSector} />
          </div>
          <div className="md:col-span-3">
            <MultiSelect allLabel="All Funding Stages" options={FUNDING_STAGE_OPTIONS} selected={stage} onChange={setStage} />
          </div>
        </div>
        <div className="text-xs text-slate-600 font-semibold pt-3">
          {filtered.length} companies{category ? `, sorted by ${labels[category] ?? category} score` : ", sorted by Growth score"}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Company</th>
                <th className="py-3 px-3">Sector</th>
                <th className="py-3 px-3">Stage</th>
                <th className="py-3 px-3 text-right">
                  Growth score <span className="normal-case font-normal text-slate-400">rules {rulesVersion}</span>
                </th>
                {GTM.map((k) => <th key={k} className="py-3 px-3 text-center">{labels[k] ?? k}</th>)}
                <th className="py-3 px-4">Confidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.map((c) => (
                <Fragment key={c.id}>
                  <tr className="hover:bg-slate-50/80 cursor-pointer" onClick={() => setOpen(open === c.id ? null : c.id)}>
                    <td className="py-3 px-4 max-w-xs">
                      <div className="flex items-center gap-3">
                        {open === c.id ? <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                        <CompanyLogo name={c.name} domain={c.domain} size="md" />
                        <div className="min-w-0">
                          <Link href={`/companies/${c.slug}`} onClick={(e) => e.stopPropagation()} className="font-semibold text-slate-900 hover:text-blue-600 truncate block">
                            {c.name}
                          </Link>
                          <div className="text-[11px] text-slate-500 truncate">{c.tagline}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-slate-700">{c.sector}</td>
                    <td className="py-3 px-3 whitespace-nowrap text-slate-700">
                      {c.stage}
                      {c.status !== "Active" && <div className="text-[11px] text-slate-400">{c.status}</div>}
                    </td>
                    <td className="py-3 px-3">
                      <ScoreBar score={c.growth.score} />
                      {c.growth.coverageLabel !== "Full data" && (
                        <div className="text-[10px] text-amber-700 text-right mt-0.5" title="Share of the score's weight with data">
                          {c.growth.coverageLabel}
                        </div>
                      )}
                    </td>
                    {GTM.map((k) => <td key={k} className="py-3 px-3 text-center"><TierPill tier={c.gtm[k]?.tier ?? null} /></td>)}
                    <td className="py-3 px-4 text-slate-600">{c.growth.confidence}</td>
                  </tr>
                  {open === c.id && (
                    <tr>
                      <td colSpan={5 + GTM.length} className="p-0"><SignalDetail c={c} labels={labels} /></td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
