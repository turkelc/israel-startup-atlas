// Manual corrections: the right website for a company when automatic lookup picked the wrong one.
// Applied on every enrichment run; a correction replaces the site, logo and career board found before.
// Add a line here whenever you spot a wrong logo or website.
export const WEBSITE_OVERRIDES: Record<string, string> = {
  Bites: "https://mybites.io",
  Slice: "https://www.sliceglobal.com",
};
