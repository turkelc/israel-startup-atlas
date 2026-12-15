"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { SignalsExplorer, type CustomView } from "./SignalsExplorer";
import type { ScoringRules, SignalCompany } from "@/lib/signals-queries";
import {
  isPanelOrigin, parsePanelMessage, publishedWeights, ranks, rescore, sameWeights, weightsFromQuery, weightsToQuery,
  type ScoreKey, type Weights,
} from "@/lib/signals-custom";

type Batch = { id: string; batchDate: string; jobsAsOf: string | null };

/** The panel's frame never shrinks below this, whatever a resize message says. */
const MIN_FRAME_HEIGHT = 180;
const MAX_FRAME_HEIGHT = 1400;
/** No resize message by then: the panel did not load (slow start, or the browser blocks Google frames). */
const PANEL_TIMEOUT_MS = 15000;

/** The score shown for a company and key: official, from the page data. */
function officialScore(c: SignalCompany, key: ScoreKey): number | null {
  return key === "growth" ? c.growth.score : c.gtm[key]?.score ?? null;
}

/**
 * /signals with the Apps Script control panel: the panel (iframe) sends a score type and weights with postMessage,
 * the table rescores every company in the browser and shows them next to the official scores.
 */
export function SignalsWorkspace({
  companies, labels, rules, batch, customAvailable, panelUrl, initialQuery, issueTemplate = null,
}: {
  companies: SignalCompany[]; labels: Record<string, string>; rules: ScoringRules; batch: Batch; customAvailable: boolean;
  panelUrl: string | null; initialQuery: { score: string; w: string } | null; issueTemplate?: string | null;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const inputs = useRef<Record<string, unknown> | null>(null);
  const [category, setCategory] = useState("");
  const [custom, setCustom] = useState<CustomView | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // Sized by the panel's own resize messages. Until the first one arrives, CSS gives a fallback height that fits
  // the whole panel (stacked on narrow screens) and the frame may scroll, so it is never hidden or clipped.
  const [frameHeight, setFrameHeight] = useState<number | null>(null);
  const [panelState, setPanelState] = useState<"loading" | "ready" | "timeout">("loading");
  const [frameLoaded, setFrameLoaded] = useState(false);

  // The iframe URL is fixed at first render (changing it would reload the panel).
  const [src] = useState(() => {
    if (!panelUrl) return null;
    const q = new URLSearchParams({ view: "panel", custom: customAvailable ? "1" : "0", rv: rules.version });
    if (initialQuery) { q.set("score", initialQuery.score); q.set("w", initialQuery.w); }
    return `${panelUrl}?${q.toString()}`;
  });

  const setUrl = useCallback((query: string | null) => {
    const url = new URL(window.location.href);
    url.search = query ?? "";
    window.history.replaceState(null, "", url.toString());
  }, []);

  const reset = useCallback(() => {
    setCustom(null);
    setNote(null);
    setUrl(null);
  }, [setUrl]);

  const apply = useCallback(async (key: ScoreKey, weights: Weights) => {
    if (!customAvailable) return;
    setCategory(key === "growth" ? "" : key);
    if (sameWeights(weights, publishedWeights(rules, key))) {
      // The published weights are the official scores.
      setCustom(null);
      setNote(null);
      setUrl(null);
      return;
    }
    try {
      if (!inputs.current) {
        setNote("Loading…");
        const res = await fetch(`/api/signals/inputs?batch=${encodeURIComponent(batch.id)}`);
        if (!res.ok) throw new Error(String(res.status));
        const body = await res.json();
        if (body.batchId !== batch.id) throw new Error("batch changed");
        inputs.current = body.inputs;
      }
      const shown: Record<string, unknown> = {};
      for (const c of companies) if (inputs.current![String(c.id)]) shown[String(c.id)] = inputs.current![String(c.id)];
      const results = rescore(shown, rules, batch, key, weights);
      setCustom({
        key, weights, results, unscored: companies.filter((c) => (results.get(c.id)?.score ?? null) === null).length,
        officialRank: ranks(companies.map((c) => ({ id: c.id, name: c.name, score: officialScore(c, key) }))),
        customRank: ranks(companies.map((c) => ({ id: c.id, name: c.name, score: results.get(c.id)?.score ?? null }))),
      });
      setNote(null);
      setUrl(weightsToQuery(key, weights));
    } catch {
      setNote("Custom weights could not be loaded. Reload the page to try again.");
    }
  }, [batch, companies, customAvailable, rules, setUrl]);

  // Messages from our own panel only: Apps Script origin, sent from inside our iframe, valid payload.
  useEffect(() => {
    if (!src) return;
    function fromOurFrame(source: MessageEventSource | null): boolean {
      const target = frame.current?.contentWindow;
      let w = source as Window | null;
      try {
        for (let i = 0; w && i < 6; i++) {
          if (w === target) return true;
          if (w.parent === w) return false;
          w = w.parent;
        }
      } catch {
        return false;
      }
      return false;
    }
    function onMessage(e: MessageEvent) {
      if (!isPanelOrigin(e.origin) || !fromOurFrame(e.source)) return;
      const m = parsePanelMessage(e.data, rules, rules.version);
      if (!m) return;
      if (m.action === "reset") reset();
      else if (m.action === "resize") {
        // Anything Google's wrapper shows above the panel (a banner) is the frame's height minus the panel's view.
        const current = frame.current?.clientHeight ?? 0;
        const chrome = m.viewport > 0 && current > m.viewport ? current - m.viewport : 0;
        setFrameHeight(Math.max(MIN_FRAME_HEIGHT, Math.min(MAX_FRAME_HEIGHT, m.height + chrome)));
        setPanelState("ready");
      } else void apply(m.key, m.weights);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [src, rules, apply, reset]);

  // The panel reports its height as soon as it renders; no report means it did not load.
  useEffect(() => {
    if (!src) return;
    const t = window.setTimeout(() => setPanelState((s) => (s === "loading" ? "timeout" : s)), PANEL_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [src]);

  // A shared link (?score=…&w=…) opens with those weights.
  useEffect(() => {
    if (!initialQuery) return;
    const q = weightsFromQuery(initialQuery.score, initialQuery.w, rules);
    if (q && customAvailable) void apply(q.key, q.weights);
    else setUrl(null);
    // Run once on page open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const label = useMemo(() => (custom ? labels[custom.key] ?? custom.key : ""), [custom, labels]);

  return (
    <div className="space-y-3">
      {src && (
        <section className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-4 pt-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Customize the scoring for your GTM goals</h2>
              <p className="text-xs text-slate-500">Weight the signals that matter for what you sell.</p>
            </div>
            <a href={panelUrl!} target="_blank" rel="noopener noreferrer" className="text-[11px] text-blue-600 hover:underline inline-flex items-center gap-0.5">
              Full page <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <div className="relative">
            {panelState === "loading" && !frameLoaded && (
              <div className="absolute inset-x-0 top-0 z-10 px-4 py-3 text-xs text-slate-400 pointer-events-none" aria-hidden="true">Loading the scoring panel…</div>
            )}
            <iframe
              ref={frame} src={src} title="Scoring weights" referrerPolicy="no-referrer" onLoad={() => setFrameLoaded(true)}
              className={`relative w-full border-0 block ${frameHeight === null ? "h-[520px] lg:h-[230px]" : ""}`}
              style={frameHeight === null ? { minHeight: MIN_FRAME_HEIGHT } : { height: frameHeight }}
            />
          </div>
          {panelState === "timeout" && (
            <p className="px-4 pb-3 text-xs text-slate-600">
              If the scoring panel above stays empty or does not respond, your browser may be blocking embedded Google Apps
              Script pages (for example with strict tracking protection, or when signed in to several Google accounts).{" "}
              <a href={panelUrl!} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">Open the scoring explorer on its own page</a>.
            </p>
          )}
        </section>
      )}
      <div className="min-w-0 space-y-3">
        {note && <div className="text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-2">{note}</div>}
        {custom && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2">
            <span>
              <strong>Your weights, not the official scores</strong> ({label}). Each row shows the official score and how far the company moved.
              {custom.unscored > 0 && ` ${custom.unscored} ${custom.unscored === 1 ? "company has" : "companies have"} too little data for a score with these weights.`}
              {src && " Reset to published in the panel returns to the official scores."}
            </span>
            {!src && <button type="button" onClick={reset} className="font-semibold text-blue-700 hover:underline">Back to official scores</button>}
          </div>
        )}
        <SignalsExplorer
          companies={companies} labels={labels} rulesVersion={rules.version}
          category={category} onCategoryChange={setCategory} custom={custom} issueTemplate={issueTemplate}
          minTierCoverage={Number(rules.params.min_coverage_tier ?? 0.75)}
        />
      </div>
    </div>
  );
}
