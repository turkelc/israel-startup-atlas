// Manual corrections: the right website for a company when automatic lookup picked the wrong one.
// Applied on every enrichment run; a correction replaces the site, logo and career board found before.
// Add a line here whenever you spot a wrong logo or website.
export const WEBSITE_OVERRIDES: Record<string, string> = {
  Bites: "https://mybites.io",
  Slice: "https://www.sliceglobal.com",
  // elio.com is a parked domain; eliolabs.com lists the founders named in the funding article (CTech, Jul 2026)
  Elio: "https://www.eliolabs.com",
};

// Manual sector corrections (approved 13 Dec 2026). They win over the rules and Gemini in scripts/dq-sectors.ts.
export const SECTOR_OVERRIDES: Record<string, string> = {
  ControlMonkey: "Cloud & Infra", // infrastructure-as-code automation; its homepage leads with "cyber resilience"
  Cubic: "Mobility & Automotive", // freight forwarder; the taxonomy's closest fit for logistics
  LeanCon: "Real Estate & Travel", // construction planning
};

// Websites that still name the company but no longer belong to it (checked by hand, 13 Dec 2026): the page is
// the acquirer's or successor's, or the domain was taken over. scripts/dq-websites.ts marks them unverified and
// drops what was read from them; scripts/dq-sectors.ts does not use their text.
export const WRONG_WEBSITES: Record<string, string> = {
  Nipendo: "homepage is PayEm's (acquirer)",
  Nexar: "homepage is Empiric Earth's (\"Nexar and Nauto are now Empiric Earth\")",
  Oribi: "domain taken over by an online-casino site",
  Neura: "domain taken over by a gambling site",
  Joinhouse: "domain taken over by an unrelated blog",
};

// Investor names approved as one firm although the merge key keeps them apart (13 Dec 2026).
// The first name is the display name; scripts/merge-investors.ts merges them and records the others as aliases.
// Fund families and company / venture-arm pairs are not listed here unless approved one by one.
export const INVESTOR_SAME_FIRM: string[][] = [
  ["U.S. Venture Partners", "US Venture Partners"],
  ["D1 Capital Partners", "D1 Capital"],
  ["Hack VC", "HackVC"],
  ["Venrock", "Venrock Associates L.P"],
  ["T. Rowe Price", "T. Rowe Price Associates, Inc."],
  ["Qumra Capital", "Qumra Capita"],
  ["BrightPixel Capital", "Bright Pixel Capital S.C.R. S.A."],
  ["MoreVC", "More VC"],
  ["S Capital", "S Capital VC"],
  ["Georgian", "Georgian Partners Growth LP"],
  ["ClearSky", "ClearSky Security"],
  ["GlenRock", "GlenRock Israel"],
  ["NewSpring", "NewSpring Growth"],
];

// Companies with the same (normalized) name that were checked and are different companies, by domain.
// The duplicate-company check in src/lib/data-quality.ts skips these groups.
export const DISTINCT_COMPANIES: string[][] = [
  ["anima.com", "animaapp.com"], // kept separate (decision 13 Dec 2026)
];
