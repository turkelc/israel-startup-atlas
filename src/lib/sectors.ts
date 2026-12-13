/**
 * The sector taxonomy (one list for the whole app) and a rule-based classifier for a company's own description.
 * Approved 13 Dec 2026: the 12 original sectors + Real Estate & Travel, Mobility & Automotive, Food & AgTech.
 * HR and commerce software belong to "SaaS & Productivity".
 */
export const SECTORS = [
  "Cybersecurity", "AI & ML", "Cloud & Infra", "FinTech", "Defense & Autonomy", "HealthTech & Bio",
  "Web3 & Crypto", "Quantum & DeepTech", "SaaS & Productivity", "AdTech & MarTech", "Climate & Energy",
  "Real Estate & Travel", "Mobility & Automotive", "Food & AgTech", "Other",
] as const;
export type Sector = (typeof SECTORS)[number];

// Strong phrases (weight 3) name the field outright; supporting words (weight 1) only add up.
type Rule = { strong: RegExp; support?: RegExp };
const RULES: Record<Exclude<Sector, "Other">, Rule> = {
  Cybersecurity: {
    strong: /\b(cyber ?security|cyber|security platform|application security|appsec|cloud security|data security|identity security|threat (detection|intelligence)|zero[- ]trust|vulnerabilit(y|ies)|ransomware|malware|fraud prevention|security operations|attack surface|penetration testing|soc 2 compliance|non-human identit(y|ies)|identity (security|governance)|exploitab(le|ility)|remediation|aspm|secrets)\b/g,
    support: /\b(secure|security|threats?|breach(es)?|attackers?|risk|compliance|identity|access)\b/g,
  },
  "AI & ML": {
    strong: /\b(generative ai|genai|large language models?|llms?|machine learning platform|computer vision|ai agents?|conversational ai|ai models?|foundation models?)\b/g,
    support: /\b(ai|artificial intelligence|machine learning|ml|models?|nlp|deep learning)\b/g,
  },
  "Cloud & Infra": {
    strong: /\b(devops|kubernetes|observability|developer platform|developer tools?|cloud infrastructure|cloud cost|databases?|data infrastructure|data pipelines?|semiconductors?|chips?|chipsets?|networking|api management|ci\/cd|software supply chain|storage|observability|debugging|production failures|tech debt|end-of-life|upgrades|logs)\b/g,
    support: /\b(cloud|developers?|engineers?|infrastructure|code|apis?|data|platform|servers?|5g|wireless|connectivity)\b/g,
  },
  FinTech: {
    strong: /\b(fintechs?|payments?|psps?|payment service providers|merchant risk|kyc|kyb|anti-money laundering|underwrit(e|es|ing)|banking|neobank|lending|loans?|insurtech|insurance|wealth management|trading platform|accounts payable|accounting|financial (services|operations|institutions)|credit cards?|expense management|expenses|card swipes|corporate cards?|spend management|tax)\b/g,
    support: /\b(financial|finance|banks?|money|invest(ing|ors)?|credit|cfo|spend)\b/g,
  },
  "Defense & Autonomy": {
    strong: /\b(defen[cs]e|military|homeland security|counter[- ]?(drone|uas)|drone detection|loitering|battlefield|warfare|armed forces)\b/g,
    support: /\b(autonomous|robotics?|robots?|mission|security forces|drones?|uavs?|unmanned)\b/g,
  },
  "HealthTech & Bio": {
    strong: /\b(healthcare|health ?tech|digital health|medical devices?|patients?|clinical|clinicians?|hospitals?|biotech|therapeutics?|drug discovery|pharma(ceutical)?|diagnostics?|genomics?|medtech|surgical|dental|disease|cancer|oncology|nursing|nurses|bedside|care teams|reimbursement|physicians?)\b/g,
    support: /\b(health|medical|care|doctors?|biology|cells?|treatment)\b/g,
  },
  "Web3 & Crypto": {
    strong: /\b(blockchain|web3|crypto(currency|currencies)?|defi|nfts?|on-?chain|stablecoins?|digital assets)\b/g,
    support: /\b(tokens?|wallets?|decentralized|protocol)\b/g,
  },
  "Quantum & DeepTech": {
    strong: /\b(quantum|photonics?|lasers?|lidar|radar|imaging sensors?|optical|optics|materials science|nanotech(nology)?|lithography|augmented reality|virtual reality|mixed reality)\b/g,
    support: /\b(sensors?|physics|hardware|deep[- ]?tech)\b/g,
  },
  "SaaS & Productivity": {
    strong: /\b(hr platform|human resources|hris|payroll|recruiting|talent acquisition|employee experience|workforce management|e-?commerce|online stores?|retail(ers)?|checkout|customer (support|service|success|experience)|crm|workflow automation|no[- ]code|low[- ]code|project management|collaboration|productivity|legal tech|legal teams|procurement|document management|knowledge management|web accessibility)\b/g,
    support: /\b(teams?|employees?|hiring|businesses|saas|workflows?|operations|shoppers?|brands?|sales|merchants?)\b/g,
  },
  "AdTech & MarTech": {
    strong: /\b(advertising|advertisers?|adtech|martech|marketing platform|digital marketing|influencer|programmatic|media buying|publishers?|monetization|audience (data|targeting)|customer engagement|reviews and ratings|customer journeys?|retention marketing|email, sms|sms marketing)\b/g,
    support: /\b(marketing|marketers?|ads?|campaigns?|engagement|growth|brands?)\b/g,
  },
  "Climate & Energy": {
    strong: /\b(climate|clean ?tech|renewable|solar|wind energy|batter(y|ies)|energy storage|carbon|decarboni[sz]ation|emissions|hydrogen|ev charging|grid|utilit(y|ies)|water (technology|treatment)|recycling|circular economy)\b/g,
    support: /\b(energy|sustainab(le|ility)|green|power|environment(al)?)\b/g,
  },
  "Real Estate & Travel": {
    strong: /\b(real estate|proptech|property management|properties|construction|buildings?|short[- ]term rentals?|vacation rentals?|hospitality|hotels?|travel|airlines?|booking)\b/g,
    support: /\b(rentals?|hosts?|guests?|property|tenants?|landlords?|architects?)\b/g,
  },
  "Mobility & Automotive": {
    strong: /\b(automotive|vehicles?|mobility|fleets?|ride[- ]?hailing|autonomous driving|electric vehicles?|car(makers| manufacturers)|trucking|logistics|freight|maritime|shipping)\b/g,
    support: /\b(cars?|drivers?|transportation|transit|trucks?|roads?)\b/g,
  },
  "Food & AgTech": {
    strong: /\b(food ?tech|agtech|agri(culture|cultural)?|farm(s|ers|ing)?|crops?|pollination|dairy|plant[- ]based|alternative protein|cultivated meat|restaurants?|beverages?|precision fermentation|animal[- ]free)\b/g,
    support: /\b(food|ingredients?|growers?|livestock|harvest)\b/g,
  },
};

export type SectorMatch = { sector: Sector; confidence: "high" | "low"; scores: Record<string, number> };

/**
 * Sector from a company's own description (its homepage meta description). "high" only when exactly one field
 * is named: that sector has a strong phrase and a score of at least 4, and no other sector has any strong phrase.
 * "AI & ML" is never set by rules (AI is used in every field); page titles alone are too thin. Everything
 * else is "low" and goes to Gemini or manual review, never to a guessed sector.
 */
export function classifySector(text: string, opts: { titleOnly?: boolean } = {}): SectorMatch {
  const t = ` ${text.toLowerCase()} `;
  const scores: Record<string, number> = {};
  const strongHits: Record<string, number> = {};
  for (const [sector, rule] of Object.entries(RULES)) {
    const strong = t.match(rule.strong)?.length ?? 0;
    const support = rule.support ? t.match(rule.support)?.length ?? 0 : 0;
    strongHits[sector] = strong;
    scores[sector] = strong * 3 + Math.min(support, 3);
  }
  const low: SectorMatch = { sector: "Other", confidence: "low", scores };
  if (opts.titleOnly) return low;
  const named = Object.keys(strongHits).filter((k) => k !== "AI & ML" && strongHits[k] > 0);
  if (named.length !== 1) return low;
  const top = named[0];
  return scores[top] >= 4 ? { sector: top as Sector, confidence: "high", scores } : low;
}
