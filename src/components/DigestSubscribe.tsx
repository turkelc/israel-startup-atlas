import { Mail } from "lucide-react";
import { digestFormUrl } from "@/lib/digest-form";

const PITCH = "Israel Startup Digest: weekly funding rounds, new startups and exits, every Monday";
/** The line under the hero buttons. */
export const DIGEST_LINE = "Weekly funding rounds, new startups and exits, every Monday";

/**
 * Subscribe to the weekly Israel Startup Digest (a Google Form, DIGEST_FORM_URL). Renders nothing when the form link
 * is not set. hero: the home page hero (with DIGEST_LINE below it); compact: above the funding rounds list; link: the site footer.
 */
export function DigestSubscribe({ variant }: { variant: "hero" | "compact" | "link" }) {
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

  // hero: a secondary (outline) button beside "Explore Directory" on the home page
  return (
    <a {...a} className="px-4 py-2 rounded-lg border border-white/40 hover:border-white hover:bg-white/10 text-xs font-semibold text-white transition-colors inline-flex items-center gap-1.5">
      <Mail className="w-3.5 h-3.5" aria-hidden /> Subscribe to weekly digest
    </a>
  );
}
