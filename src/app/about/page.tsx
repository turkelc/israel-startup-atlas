import type { Metadata } from "next";
import Link from "next/link";
import { Github, Linkedin } from "lucide-react";

export const metadata: Metadata = { title: "About & methodology" };

const STEPS = [
  {
    title: "Deals come from the news",
    body: "Funding rounds and acquisitions are collected every day from Israeli and international tech news. A language model reads each article and extracts the company, amount, round type, date and investors. Nothing is entered from memory or from unsourced lists.",
  },
  {
    title: "Every round is checked against its source",
    body: "A round is kept only if its article names the company and states the amount and date. An investor is listed only if the article names it word for word. Where possible a second, independent article is found, and the number of sources is shown next to each round.",
  },
  {
    title: "Company history is filled in the same way",
    body: "Earlier rounds of each company are searched for and confirmed in their own articles before they count toward total funding. Rounds that cannot be confirmed in a source are left out, so totals may be lower than other databases, but never invented.",
  },
  {
    title: "Websites are double-verified",
    body: "A company's website must match its name and show independent signals, such as an Israeli address, phone number or office, or a description that matches the company. Sites that cannot be confirmed yet are marked as unverified and re-checked weekly.",
  },
  {
    title: "Jobs come straight from career pages",
    body: "Open positions are read from each company's own careers page and applicant tracking system (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Comeet), so every listing links to the original posting.",
  },
  {
    title: "Investors and their portfolios",
    body: "Israeli venture funds are tracked through their own websites. Portfolio pages are read regularly, and portfolio companies are added to the atlas.",
  },
];

export default function AboutPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-10 py-4">
      <section className="space-y-4">
        <img src="/brand/logo-stacked.png" alt="Israel Startup Atlas" className="h-28 w-auto" />
        <h1 className="text-2xl font-bold tracking-tight text-navy">About Israel Startup Atlas</h1>
        <p className="text-slate-600 leading-relaxed">
          Israel Startup Atlas is a free, open map of the Israeli startup ecosystem: companies, funding rounds, acquisitions,
          investors and open jobs. It started after Startup Nation Central closed its Finder database in September 2026,
          leaving no free place to follow who is raising, who is investing and who is hiring in Israeli tech.
        </p>
        <p className="text-slate-600 leading-relaxed">
          The atlas is built around one rule: <strong className="text-navy">every data point is linked to a source</strong>.
          If a round, an investor or a website cannot be confirmed, it is either marked as unverified or left out.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-navy">Methodology</h2>
        <ol className="space-y-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex gap-4 rounded-xl border border-slate-200 bg-white p-4">
              <span className="shrink-0 w-7 h-7 rounded-full bg-blue-50 text-blue-700 text-sm font-semibold flex items-center justify-center">
                {i + 1}
              </span>
              <div>
                <h3 className="font-semibold text-navy text-sm">{s.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed mt-1">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="text-sm text-slate-500">
          The overview covers 2026. Data is refreshed automatically every day. Rounds that never reached the press may be
          missing. If you spot an error, please get in touch.
        </p>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <h2 className="text-lg font-semibold text-navy">Who built it</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          Israel Startup Atlas is an independent project by <strong className="text-navy">Cem Turkel</strong>, a data and
          marketing analyst based in Tel Aviv. It is not affiliated with Startup Nation Central or any fund listed here.
        </p>
        <div className="flex gap-3 text-sm">
          <a href="https://www.linkedin.com/in/cemturkel" target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-700">
            <Linkedin className="w-4 h-4" /> LinkedIn
          </a>
          <a href="https://github.com/turkelc" target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 font-medium text-navy hover:bg-slate-50">
            <Github className="w-4 h-4" /> GitHub
          </a>
          <Link href="/" className="inline-flex items-center rounded-md px-3 py-1.5 font-medium text-blue-600 hover:underline">
            Explore the atlas →
          </Link>
        </div>
      </section>
    </div>
  );
}
