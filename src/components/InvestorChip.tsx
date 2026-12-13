import Link from "next/link";

/** One style for every investor; the lead is marked with a small tag, not a different button style. */
export function InvestorChip({ name, slug, isLead }: { name: string; slug: string; isLead?: boolean }) {
  return (
    <Link
      href={`/investors/${slug}`}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:text-blue-700 transition-colors"
    >
      {name}
      {isLead && (
        <span className="px-1 rounded-sm bg-slate-100 text-slate-500 text-[9px] font-semibold uppercase tracking-wide">Lead</span>
      )}
    </Link>
  );
}
