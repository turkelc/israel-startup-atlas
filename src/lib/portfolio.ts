/**
 * VC portfolio crawler.
 *
 * investors (with website) -> portfolio page (found from the homepage) -> company links
 * -> each company site is opened: Israel evidence, logo -> company row + investor_portfolio row.
 *
 * Portfolio pages either link straight to company sites, or to an internal page per company
 * that does. Both are handled. A company is added only with Israel evidence (its site, contact
 * or about page), or if it is already in the database from a sourced event, because Israeli
 * funds also back companies abroad.
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { companies, investors, investorPortfolio, portfolioSkips, syncLogs } from "@/db/schema";
import { SEED_FUNDS } from "@/db/seed-funds";
import { fetchHtml, findLogo } from "./logo";
import { parkedReason } from "./parked-domain";
import { siteIsraelEvidence, findWebsite, domainCandidates } from "./enrich";
import { geminiJson, hasGemini } from "./gemini";
import { domainOf, normalizeName, resolveCompany } from "./ingest";
import { slugify } from "./format";
import { describesCompany, pageIdentityText } from "./describe";
import { PORTFOLIO_NO_EVIDENCE, portfolioIsraelEvidence } from "./company-guards";

const NOT_COMPANIES =
  /linkedin|twitter|x\.com|facebook|instagram|youtube|medium\.com|crunchbase|github|google|apple\.com|wix|webflow|wordpress|hubspot|calendly|typeform|vimeo|spotify|podcasts|substack|bit\.ly|t\.co|glassdoor|angel\.co|wellfound|f6s|cookiebot|onetrust|gstatic|cloudflare|jsdelivr|schema\.org|w3\.org|apps\.apple|play\.google/;

interface Candidate {
  name: string;
  website: string;
}

const clean = (t: string) => t.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, " ").trim();

function anchors(html: string, base: string) {
  const out: { href: string; text: string }[] = [];
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = m[1].match(/href\s*=\s*["']([^"'#]+)["']/i)?.[1];
    if (!href || /^(mailto|tel|javascript):/i.test(href)) continue;
    let abs: string;
    try {
      abs = new URL(href, base).toString();
    } catch {
      continue;
    }
    const inner = m[2];
    const alt = inner.match(/alt\s*=\s*["']([^"']+)["']/i)?.[1] || m[1].match(/(?:aria-label|title)\s*=\s*["']([^"']+)["']/i)?.[1];
    out.push({ href: abs, text: clean(inner) || clean(alt || "") });
  }
  return out;
}

/** Find the portfolio page from a fund's homepage. */
export async function findPortfolioUrl(website: string): Promise<string | null> {
  const home = await fetchHtml(website, 10000);
  if (!home) return null;
  const own = domainOf(home.finalUrl);
  const links = anchors(home.html, home.finalUrl).filter((a) => domainOf(a.href) === own);
  const byText = links.find((a) => /^(our\s+)?(portfolio|companies|our companies|investments|portfolio companies)$/i.test(a.text));
  const byPath = links.find((a) => /\/(portfolio|companies|our-companies|our-portfolio|portfolio-companies|investments)\/?$/i.test(new URL(a.href).pathname));
  const loose = links.find((a) => /portfolio|our companies/i.test(a.text));
  const found = (byText || byPath || loose)?.href;
  if (found) return found;
  // Not linked under a recognisable name: try the usual addresses directly.
  const base = home.finalUrl.replace(/\/$/, "");
  for (const path of ["/portfolio", "/companies", "/our-portfolio", "/portfolio-companies", "/our-companies", "/investments"]) {
    const page = await fetchHtml(base + path, 8000);
    if (page && domainOf(page.finalUrl) === own && !/404|not found/i.test(page.html.slice(0, 3000))) {
      const ext = anchors(page.html, page.finalUrl).filter((a) => domainOf(a.href) && domainOf(a.href) !== own).length;
      const imgs = (page.html.match(/<img\b/gi) || []).length;
      if (ext >= 5 || imgs >= 10) return page.finalUrl;
    }
  }
  return null;
}

const NAME_STOP = /^(logo|image|icon|img|stealth( mode)?|portfolio|exited?|acquired|ipo|all|filter|menu|close|search|load more|team|about|contact|news)$/i;

/** Names from logos and cards when a portfolio page lists companies without links (e.g. Pitango). */
function namesFromLogos(html: string): string[] {
  const names = new Set<string>();
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    const alt = tag.match(/alt\s*=\s*["']([^"']*)["']/i)?.[1]?.trim();
    const src = tag.match(/src\s*=\s*["']([^"']+)["']/i)?.[1] ?? "";
    let name = alt && !/logo$/i.test(alt) ? alt : (alt || "").replace(/\s*logo$/i, "");
    if (!name && /wp-content\/uploads|logos?\//i.test(src)) {
      // "drivenets-315x206-01.svg" -> "drivenets"
      name = (src.split("/").pop() || "").replace(/\.[a-z]+$/i, "").replace(/[-_](\d+x\d+|\d+|logo|color|white|black|01|02).*$/i, "").replace(/[-_]+/g, " ");
    }
    name = clean(name || "");
    if (name && name.length >= 2 && name.length <= 30 && !NAME_STOP.test(name) && !/\.(png|svg|jpg)/i.test(name)) names.add(name);
  }
  return [...names];
}

/**
 * Company candidates from a portfolio page. Three layouts are handled:
 *  1. one internal page per company (team8.vc/portfolio/kora-security/): follow those pages
 *  2. links straight to company websites
 *  3. logos or names with no links at all (Pitango): names only, the website is looked up later
 */
export async function extractPortfolio(portfolioUrl: string): Promise<Candidate[]> {
  const page = await fetchHtml(portfolioUrl, 12000);
  if (!page) return [];
  const own = domainOf(page.finalUrl);
  const all = anchors(page.html, page.finalUrl);

  const external = (list: { href: string; text: string }[]) =>
    list.filter((a) => {
      const d = domainOf(a.href);
      return d && d !== own && !d.endsWith("." + own) && !NOT_COMPANIES.test(d);
    });

  const byKey = new Map<string, Candidate>();
  const add = (href: string, text: string) => {
    const d = domainOf(href);
    if (!d || byKey.has(d)) return;
    const name = text && text.length <= 40 && !/visit|website|read more|learn more|^https?:/i.test(text) ? text : "";
    byKey.set(d, { name, website: `https://${d}` });
  };

  // 1. Internal company pages under the portfolio path
  const path = new URL(page.finalUrl).pathname.replace(/\/$/, "");
  const inner = [
    ...new Set(
      all
        .filter((a) => domainOf(a.href) === own)
        .map((a) => a.href.split("?")[0].replace(/\/$/, ""))
        .filter((h) => {
          const p = new URL(h).pathname.replace(/\/$/, "");
          return (path && p.startsWith(path + "/") && p.split("/").length === path.split("/").length + 1) || /\/(portfolio|companies|company)\/[^/]+$/.test(p);
        })
    ),
  ].slice(0, 200);

  // Direct links to company sites (always collected, so a layout guess can never drop them)
  const direct = new Map<string, Candidate>();
  for (const a of external(all)) {
    const d = domainOf(a.href);
    if (d && !direct.has(d)) {
      const text = a.text;
      direct.set(d, { name: text && text.length <= 40 && !/visit|website|read more|learn more|^https?:/i.test(text) ? text : "", website: `https://${d}` });
    }
  }

  if (inner.length >= 3) {
    for (let i = 0; i < inner.length; i += 6) {
      const pages = await Promise.all(inner.slice(i, i + 6).map((u) => fetchHtml(u, 8000)));
      pages.forEach((p, k) => {
        const slugName = decodeURIComponent(inner[i + k].split("/").filter(Boolean).pop() || "").replace(/-/g, " ");
        if (!p) return;
        const title = clean(p.html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || "") || slugName;
        // The company link is usually the first external link that is not social/footer boilerplate.
        const ext = external(anchors(p.html, p.finalUrl)).find((a) => !domainOf(a.href).endsWith(own));
        if (ext) add(ext.href, title);
        else if (title) byKey.set(`name:${title.toLowerCase()}`, { name: title, website: "" });
      });
    }
  }
  const fromInner = [...byKey.values()].filter((c) => c.website).length;

  // 2. Direct links: use them when the internal pages gave fewer company sites
  if (direct.size > fromInner) {
    byKey.clear();
    for (const [d, c] of direct) byKey.set(d, c);
  }
  if ([...byKey.values()].filter((c) => c.website).length >= 5) return [...byKey.values()];

  // 3. Names only
  for (const n of namesFromLogos(page.html)) byKey.set(`name:${n.toLowerCase()}`, { name: n, website: "" });
  return [...byKey.values()];
}

/** Company name from its own site when the portfolio page gave none: "Acme | Cloud security" -> "Acme". */
function nameFromTitle(html: string, domain: string): string {
  const site = html.match(/og:site_name"\s+content="([^"]+)"/i)?.[1];
  const title = clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "");
  const first = (site || title).split(/\s[|\-–—:]\s|\s[|–—]\s?/)[0].trim();
  if (first && first.length <= 40) return first;
  const root = domain.split(".")[0];
  return root.charAt(0).toUpperCase() + root.slice(1);
}

const VC_WORDS = /portfolio|invest|venture|capital|fund|founders|seed/;

/** Is this page a VC fund's site for `name`? Title or site name must contain it and the page must read like a fund. */
async function verifyFundSite(url: string, name: string): Promise<string | null> {
  const page = await fetchHtml(url, 7000);
  if (!page) return null;
  const lower = page.html.toLowerCase();
  const head = (lower.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? "") + " " + (lower.match(/og:site_name"\s+content="([^"]+)"/)?.[1] ?? "");
  const flat = (t: string) => t.replace(/[^a-z0-9]/g, "");
  const key = flat(name.toLowerCase().replace(/\b(ventures?|capital|partners|fund|investments?|group|vc)\b/g, "")) || flat(name.toLowerCase());
  if (key.length < 3 || !flat(head).includes(key) || !VC_WORDS.test(lower)) return null;
  // Israeli funds state where they are; a same-named firm abroad usually does not mention Israel.
  if (!(await siteIsraelEvidence(page.finalUrl, page.html))) return null;
  return page.finalUrl;
}

/** Find a fund's website from its name: Gemini's suggestions first (if a key is set), then domain guesses. */
export async function findFundWebsite(name: string): Promise<string | null> {
  const tries: string[] = [];
  if (hasGemini()) {
    try {
      const ans = await geminiJson<{ domains: string[] }>(
        `Israeli venture capital / investment firm: "${name}". List up to 3 likely domains of its official website, most likely first. Empty list if unknown.`,
        { type: "OBJECT", properties: { domains: { type: "ARRAY", items: { type: "STRING" } } }, required: ["domains"] },
        { step: "portfolio" }
      );
      tries.push(...(ans.domains ?? []));
    } catch {
      // fall through to guesses
    }
  }
  const base = name.toLowerCase().replace(/\b(ventures?|capital|partners|fund|investments?|group)\b/g, "").trim();
  tries.push(...domainCandidates(name).slice(0, 6), ...[".vc", ".com", ".co.il", "vc.com", "ventures.com", "capital.com"].map((t) => base.replace(/[^a-z0-9]/g, "") + (t.startsWith(".") ? t : t)));
  for (const t of [...new Set(tries)]) {
    const domain = domainOf(t.includes("://") ? t : `https://${t}`);
    if (!domain || NOT_COMPANIES.test(domain)) continue;
    const ok = await verifyFundSite(`https://${domain}`, name);
    if (ok) return `https://${domainOf(ok) || domain}`;
  }
  return null;
}

const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);

/** Website for a company known only by name: Gemini's suggestions, then the 4 likeliest domains. Capped at 25s. */
async function websiteForName(name: string): Promise<string | null> {
  const found = await withTimeout(
    (async () => {
      const g = await findWebsite(name, "", "", { search: false }).catch(() => null); // no grounding for portfolio names
      if (g) return g.website;
      for (const d of domainCandidates(name).slice(0, 4)) {
        const ok = await fetchHtml(`https://${d}`, 6000);
        if (ok && ok.html.toLowerCase().replace(/[^a-z0-9]/g, "").includes(normalizeName(name) || name.toLowerCase())) return `https://${d}`;
      }
      return null;
    })(),
    25000
  );
  return found ?? null;
}

export async function ensureFunds() {
  for (const f of SEED_FUNDS) {
    const slug = slugify(f.name);
    const [row] = await db.select().from(investors).where(eq(investors.slug, slug));
    if (row) {
      await db
        .update(investors)
        .set({
          website: f.website ?? (row.crawlStatus && /not found/.test(row.crawlStatus) ? null : row.website),
          portfolioUrl: f.portfolioUrl ?? (!f.website || row.website === f.website ? row.portfolioUrl : null),
          isIsraeliFund: 1,
          israelOnly: f.israelOnly ? 1 : 0,
          hqCountry: "Israel",
        })
        .where(eq(investors.id, row.id));
    } else {
      await db.insert(investors).values({
        slug,
        name: f.name,
        type: "VC",
        hqCountry: "Israel",
        website: f.website ?? null,
        portfolioUrl: f.portfolioUrl ?? null,
        isIsraeliFund: 1,
        israelOnly: f.israelOnly ? 1 : 0,
        focusSectors: "[]",
      });
    }
  }
}

export async function crawlFund(investorId: number, log: (s: string) => void = () => {}) {
  const [inv] = await db.select().from(investors).where(eq(investors.id, investorId));
  if (!inv) return { fund: "?", status: "not found", added: 0, linked: 0, skipped: 0 };
  const now = new Date().toISOString();
  if (!inv.website) {
    const site = await findFundWebsite(inv.name);
    if (!site) {
      await db.update(investors).set({ crawlStatus: "website not found", lastCrawledAt: now }).where(eq(investors.id, inv.id));
      return { fund: inv.name, status: "website not found", added: 0, linked: 0, skipped: 0 };
    }
    inv.website = site;
    await db.update(investors).set({ website: site }).where(eq(investors.id, inv.id));
  }
  const portfolioUrl = inv.portfolioUrl || (await findPortfolioUrl(inv.website));
  if (!portfolioUrl) {
    await db.update(investors).set({ crawlStatus: "portfolio page not found", lastCrawledAt: now }).where(eq(investors.id, inv.id));
    return { fund: inv.name, status: "portfolio page not found", added: 0, linked: 0, skipped: 0 };
  }
  const allCands = await extractPortfolio(portfolioUrl);
  const skipRows = await db.select().from(portfolioSkips).where(eq(portfolioSkips.investorId, inv.id));
  const skipKeys = new Set(skipRows.filter((r) => r.retryAfter > now).map((r) => r.candidateKey));
  const keyOf = (c: Candidate) => (c.website ? domainOf(c.website) : `name:${c.name.toLowerCase()}`);
  const cands = allCands.filter((c) => !skipKeys.has(keyOf(c)));
  const retryAfter = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
  const remember = async (c: Candidate, reason: string) => {
    await db
      .insert(portfolioSkips)
      .values({ investorId: inv.id, candidateKey: keyOf(c), reason, retryAfter })
      .onConflictDoUpdate({ target: [portfolioSkips.investorId, portfolioSkips.candidateKey], set: { reason, retryAfter } });
  };
  if (cands.length < allCands.length) log(`    ${allCands.length - cands.length} entries skipped from earlier crawls (retry in 30 days)`);
  const existing = await db.select().from(companies);
  const byDomain = new Map(existing.filter((c) => c.domain).map((c) => [c.domain, c]));

  let added = 0, linked = 0, skipped = 0, pending = 0;
  for (let i = 0; i < cands.length; i += 5) {
    if (cands.length > 25 && i > 0 && i % 25 === 0) log(`    ${i}/${cands.length} processed…`);
    await Promise.all(
      cands.slice(i, i + 5).map(async (cand) => {
        // Name only (no link on the portfolio page): use a tracked company with that name,
        // or look its website up the same way enrichment does.
        const original = { ...cand };
        if (!cand.website) {
          const known = existing.find((c) => normalizeName(c.name) === normalizeName(cand.name) || slugify(c.name) === slugify(cand.name));
          if (known?.domain) cand.website = `https://${known.domain}`;
          else {
            const site = await websiteForName(cand.name);
            if (!site) {
              await remember(original, "website not found");
              return void skipped++;
            }
            cand.website = site;
          }
        }
        const domain = domainOf(cand.website);
        let company = byDomain.get(domain);
        if (!company) {
          const site = await fetchHtml(cand.website, 10000);
          if (!site) return void skipped++; // not remembered: often a passing timeout
          const parked = parkedReason(site.finalUrl, site.html);
          if (parked) {
            await remember(original, `parked domain: ${parked}`);
            return void skipped++;
          }
          const realDomain = domainOf(site.finalUrl) || domain;
          company = byDomain.get(realDomain);
          if (!company && cand.name) {
            // The site must name the company. A link that lands on an acquirer ("Avalor" -> zscaler.com), a news
            // article or a taken-over domain describes someone else; checked against the site's own homepage text
            // (title, site name, description), not the domain, which can be taken over and still carry the name.
            const isRoot = new URL(site.finalUrl).pathname.replace(/\/+$/, "") === "";
            const home = isRoot ? site : await fetchHtml(`https://${realDomain}`, 10000);
            if (!home) return void skipped++; // not remembered: often a passing timeout
            if (!describesCompany(cand.name, realDomain, pageIdentityText(home.html), { requireText: true })) {
              await remember(original, `site does not name the company (${realDomain})`);
              return void skipped++;
            }
          }
          if (!company) {
            const israel = portfolioIsraelEvidence(await siteIsraelEvidence(site.finalUrl, site.html), inv);
            const name = cand.name || nameFromTitle(site.html, realDomain);
            // Israeli funds back companies abroad too: without Israel evidence a new company starts hidden for
            // review (a company we already track is only linked, never hidden here).
            const res = await resolveCompany({
              name,
              website: `https://${realDomain}`,
              origin: "portfolio",
              hiddenReason: israel ? null : PORTFOLIO_NO_EVIDENCE,
            });
            company = res.company;
            if (res.created) {
              added++;
              if (!israel) pending++;
            }
            await db
              .update(companies)
              .set({
                website: `https://${realDomain}`,
                domain: realDomain,
                logoUrl: company.logoUrl ?? (await findLogo(site.finalUrl, site.html)),
                israelEvidence: company.israelEvidence ?? israel,
                websiteStatus: "verified", // linked from the fund's own portfolio page
                enrichedAt: null, // career page scan picks it up
              })
              .where(eq(companies.id, company.id));
            byDomain.set(realDomain, company);
          }
        }
        const [has] = await db
          .select()
          .from(investorPortfolio)
          .where(and(eq(investorPortfolio.investorId, inv.id), eq(investorPortfolio.companyId, company.id)));
        if (has) await db.update(investorPortfolio).set({ lastSeenAt: now }).where(eq(investorPortfolio.id, has.id));
        else {
          await db.insert(investorPortfolio).values({ investorId: inv.id, companyId: company.id, sourceUrl: portfolioUrl, firstSeenAt: now, lastSeenAt: now });
          linked++;
        }
      })
    );
  }
  const status = `ok: ${cands.length} links, ${linked} new portfolio links, ${added} new companies (${pending} hidden pending review: no Israel evidence), ${skipped} skipped (unreachable or site does not name the company)`;
  await db.update(investors).set({ portfolioUrl, crawlStatus: status, lastCrawledAt: now }).where(eq(investors.id, inv.id));
  return { fund: inv.name, status, added, linked, skipped };
}

/** A fund whose last crawl found (almost) nothing, or never ran. */
const needsRetry = (status: string | null) =>
  !status || /not found|error/.test(status) || /^ok: [0-2] links/.test(status);

export async function crawlAllPortfolios(log: (s: string) => void = () => {}, opts: { onlyFailed?: boolean } = {}) {
  await db.delete(portfolioSkips).where(eq(portfolioSkips.reason, "unreachable"));
  await ensureFunds();
  const funds = (await db.select().from(investors))
    .filter((i) => i.isIsraeliFund || i.portfolioUrl)
    .filter((i) => !opts.onlyFailed || needsRetry(i.crawlStatus));
  let added = 0, linked = 0;
  for (const [i, f] of funds.entries()) {
    log(`[${i + 1}/${funds.length}] ${f.name}…`);
    const r = await crawlFund(f.id, log).catch((e) => ({ fund: f.name, status: `error: ${e}`, added: 0, linked: 0, skipped: 0 }));
    added += r.added;
    linked += r.linked;
    log(`    ${r.status}`);
  }
  await db.insert(syncLogs).values({
    syncType: "portfolio_crawl",
    status: "success",
    itemsProcessed: added,
    message: `Crawled ${funds.length} fund portfolios: ${linked} portfolio links, ${added} new companies.`,
    createdAt: new Date().toISOString(),
  });
  return { funds: funds.length, added, linked };
}

