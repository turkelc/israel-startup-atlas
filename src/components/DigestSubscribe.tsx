import { Mail } from "lucide-react";
import { digestFormUrl } from "@/lib/digest-form";

const PITCH = "Israel Startup Digest: weekly funding rounds, new startups and exits, every Monday";

/**
 * Subscribe to the weekly Israel Startup Digest (a Google Form, DIGEST_FORM_URL). Renders nothing when the form link
 * is not set. banner: the home page; compact: above the funding rounds list; link: the site footer.
 */
export function DigestSubscribe({ variant }: { variant: "banner" | "compact" | "link" }) {
  const url = digestFormUrl();
  if (!url) return null;
  const a = { href: url, target: "_blank", rel: "noopener noreferrer" };

  if (variant === "link") {
    return (
      <a {...a} className="hover:text-blue-600">
        Weekly digest
      </a>
    );
  }

  if (variant === "compact") {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-600">
        <Mail className="w-3.5 h-3.5 text-blue-600 shrink-0" aria-hidden />
        <span className="flex-1 min-w-0">{PITCH}</span>
        <a {...a} className="font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md px-2.5 py-1">
          Subscribe
        </a>
      </div>
    );
  }

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5 bg-white border border-blue-100 rounded-xl px-5 py-4 shadow-sm">
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <div className="w-9 h-9 rounded-lg bg-blue-50 flex items-center justify-center shrink-0">
          <Mail className="w-[18px] h-[18px] text-blue-600" aria-hidden />
        </div>
        <p className="text-sm font-medium text-slate-800">{PITCH}</p>
      </div>
      <a {...a} className="self-start sm:self-auto shrink-0 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-sm font-semibold text-white">
        Subscribe
      </a>
    </div>
  );
}
