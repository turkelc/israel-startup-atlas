import { ExternalLink } from "lucide-react";
import type { EventView } from "@/lib/company-events";
import { formatDate } from "@/lib/format";

/**
 * Company page: verified company events of the last 12 months from the news (appointments, offices, hiring plans,
 * launches, partnerships, acquisitions, layoffs). Each links to its sources; an event confirmed by a reviewer
 * instead of word for word in a source says so.
 */
/** The publisher's name, or the link's host when the stored name is one of our feed names. */
function sourceLabel(s: { url: string; outlet: string | null }) {
  if (s.outlet && !/^Google News|\(/.test(s.outlet)) return s.outlet;
  try {
    const host = new URL(s.url).hostname.replace(/^www\./, "");
    return host === "news.google.com" ? "Google News" : host;
  } catch {
    return "source";
  }
}

export function RecentEvents({ events }: { events: EventView[] }) {
  if (events.length === 0) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100">
        <h2 className="text-sm font-semibold text-slate-900">Recent events ({events.length})</h2>
        <p className="text-xs text-slate-500 mt-0.5">From news reports in the last 12 months, each checked against its source.</p>
      </div>
      <ol className="divide-y divide-slate-100">
        {events.map((e) => (
          <li key={e.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-4">
            <span className="text-xs text-slate-500 tabular-nums w-28 shrink-0">{formatDate(e.event_date)}</span>
            <div className="min-w-0">
              <div className={`text-sm ${e.event_type === "layoff" ? "text-rose-700" : "text-slate-800"}`}>{e.text}</div>
              <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
                {e.verified_by === "review" ? (
                  <span className="text-amber-700" title="Not found word for word in a source by the automatic check; a reviewer confirmed it">
                    Approved in review
                  </span>
                ) : (
                  <span className="text-emerald-700" title="The key facts appear word for word in a source">✓ Verified in source</span>
                )}
                {e.sources.slice(0, 3).map((s) => (
                  <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-0.5">
                    {sourceLabel(s)} <ExternalLink className="w-3 h-3" />
                  </a>
                ))}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
