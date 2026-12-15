/**
 * Growth Signals core: the first rule set (rules_version "v1"). The sheet is seeded from it; after that the sheet's
 * Active columns are the source of truth. Plain JavaScript (global AtlasDefaults in Apps Script, require in Node).
 */
var AtlasDefaults = (function () {
  var FUNCTIONS = [
    "Sales & BD", "Marketing & Growth", "Engineering", "Data & AI", "Product", "Customer Success",
    "HR & Recruitment", "Finance", "Operations", "Executive & Leadership", "Other / Unclassified",
  ];

  // Lower priority number wins. Specific phrases first, department rules next, generic keywords last.
  var CLASSIFICATION = [
    { id: "X1", priority: 1, type: "exclude", pattern: "^career$|^careers$|^jobs$|^job$|^open positions$|^open roles$|^pt jobs$|^join us$|^apply$|^apply now$|^see all jobs$|^all jobs$|^positions$" },
    { id: "XE1", priority: 2, type: "exec_exclude", pattern: "chief of staff|chief meteorologist|executive assistant|assistant to|office of the|cto office|ceo office|office of|engineer|architect|researcher|member of|team member|staff|deputy|analyst|specialist|coordinator|associate|intern|representative|recruiter|consultant|partner manager" },
    { id: "XC1", priority: 3, type: "exec", target: "C-level", pattern: "ceo|cfo|cto|cmo|coo|cro|cpo|chro|ciso|cio|cso|chief * officer" },
    { id: "XV1", priority: 4, type: "exec", target: "VP", pattern: "vp|v.p.|vice president|svp|evp" },
    { id: "F10", priority: 10, type: "function", target: "Sales & BD", pattern: "sales engineer|pre-sales|presales|pre sales|sales architect" },
    { id: "F11", priority: 11, type: "function", target: "Customer Success", pattern: "solutions engineer|solutions architect|solution architect|forward deployed|implementation|professional services|technical account manager" },
    { id: "F12", priority: 12, type: "function", target: "Marketing & Growth", pattern: "product marketing|cmo|demand gen*|growth marketing|performance marketing" },
    { id: "F13", priority: 13, type: "function", target: "Engineering", pattern: "cto|vp engineering|vp r&d|vp of engineering|vp of r&d" },
    { id: "F14", priority: 14, type: "function", target: "HR & Recruitment", pattern: "chro|vp people|vp hr|vp of people|chief people officer|vp talent" },
    { id: "F15", priority: 15, type: "function", target: "Finance", pattern: "cfo|vp finance|vp of finance" },
    { id: "F20", priority: 20, type: "function", target: "Data & AI", pattern: "data scien*|data engineer*|machine learning|ml engineer|ml ops|mlops|ai engineer|ai researcher|ai research|data analyst|analytics engineer|llm|nlp|computer vision|data platform" },
    { id: "D25", priority: 25, type: "function", applies_to: "department", target: "Sales & BD", pattern: "sales|revenue|gtm|business development|sales & customer success" },
    { id: "D26", priority: 26, type: "function", applies_to: "department", target: "Marketing & Growth", pattern: "marketing|growth" },
    { id: "D27", priority: 27, type: "function", applies_to: "department", target: "Customer Success", pattern: "customer success|customer support|support|technical support|solutions architecture|professional services" },
    { id: "D28", priority: 28, type: "function", applies_to: "department", target: "Product", pattern: "product|design" },
    { id: "D29", priority: 29, type: "function", applies_to: "department", target: "HR & Recruitment", pattern: "hr|people|talent|recruiting|people & operations" },
    { id: "D30", priority: 30, type: "function", applies_to: "department", target: "Finance", pattern: "finance|g&a|accounting" },
    { id: "D31", priority: 31, type: "function", applies_to: "department", target: "Engineering", pattern: "engineering|r&d|r&d - dev|technology|research|systems engineering|security operations" },
    { id: "D32", priority: 32, type: "function", applies_to: "department", target: "Operations", pattern: "operations|it|legal" },
    { id: "F40", priority: 40, type: "function", target: "HR & Recruitment", pattern: "recruit*|talent|people partner|hrbp|human resources|people operations|hr|people manager" },
    { id: "F45", priority: 45, type: "function", target: "Finance", pattern: "financ*|accountant|accounting|controller|payroll|tax|fp&a|treasury|billing|bookkeep*|commission analyst" },
    { id: "F50", priority: 50, type: "function", target: "Marketing & Growth", pattern: "marketing|brand|content|seo|sem|social media|communications|public relations|pr manager|events manager|copywriter|growth" },
    { id: "F55", priority: 55, type: "function", target: "Product", pattern: "product manager|product owner|product lead|product director|head of product|product designer|ux|ui designer|ui/ux|designer|product analyst" },
    { id: "F60", priority: 60, type: "function", target: "Customer Success", pattern: "customer success|csm|customer support|support engineer|support specialist|technical support|onboarding|customer experience|customer care|help desk|helpdesk" },
    { id: "F65", priority: 65, type: "function", target: "Sales & BD", pattern: "account executive|sales|sdr|bdr|business development|account manager|account director|partnership*|partner manager|channel|alliances|revenue|commercial|deal desk|inside sales|expansion" },
    { id: "F70", priority: 70, type: "function", target: "Engineering", pattern: "engineer*|developer|devops|sre|software|backend|back-end|frontend|front-end|full stack|fullstack|full-stack|architect|r&d|qa|automation|firmware|hardware|embedded|algorithm*|team lead|tech lead|programmer|mobile|ios|android|security researcher|researcher|cyber|technician|scientist|physicist|chemist" },
    { id: "F80", priority: 80, type: "function", target: "Operations", pattern: "operations|ops|office manager|it manager|it support|supply chain|logistics|procurement|facilities|legal|counsel|paralegal|compliance|administrat*|dispatcher|project manager|program manager|chief of staff" },
  ];

  // Company events (Part C) are adjustments outside the 100-weight sum: "event:" adds weight × value, "event_penalty:" subtracts.
  var ADS_PARTNERS = "google ads|google marketing platform|youtube|meta|facebook|instagram|tiktok|amazon ads|shopify|walmart|the trade desk|criteo|taboola|outbrain|snap|pinterest|microsoft advertising";
  var CLOUD_PARTNERS = "aws|amazon web services|google cloud|microsoft|azure|oracle|nvidia|snowflake|databricks";

  var GROUPS = {
    growth: [
      { id: "funding", label: "Funding (stage, amount, recency)", signal: "funding_strength", weight: 40 },
      { id: "hiring", label: "Hiring activity", signal: "hiring_activity", weight: 35 },
      { id: "international", label: "International hiring", signal: "countries_abroad", weight: 15 },
      { id: "executive", label: "Open executive roles", signal: "exec_role:any", weight: 10 },
      { id: "ev_layoff", label: "Layoffs (penalty)", signal: "event_penalty:layoff", weight: 10 },
    ],
    gtm_digital_advertising: [
      { id: "marketing_hiring", label: "Marketing & growth hiring", signal: "hiring:Marketing & Growth", weight: 35 },
      { id: "consumer", label: "Consumer-facing (inferred from tagline)", signal: "tagline:consumer|consumers|shoppers|shopping|e-commerce|ecommerce|marketplace|retail|brands|b2c|d2c|players|gamers|creators|travelers|travellers|patients|drivers|homeowners", weight: 10 },
      { id: "marketing_exec", label: "CMO / VP Marketing role open", signal: "exec_role:Marketing & Growth", weight: 15 },
      { id: "international", label: "International hiring", signal: "countries_abroad", weight: 15 },
      { id: "funding", label: "Recent funding", signal: "recent_funding", weight: 25 },
      { id: "ev_marketing_exec", label: "New CMO / VP Marketing (event)", signal: "event:executive_appointment:Marketing & Growth", weight: 8 },
      { id: "ev_launch", label: "Product launch (event)", signal: "event:product_launch", weight: 5 },
      { id: "ev_ads_partner", label: "Advertising / commerce partnership (event)", signal: "event:partnership:" + ADS_PARTNERS, weight: 5 },
      { id: "ev_office", label: "New office or country (event)", signal: "event:office_opening", weight: 5 },
      { id: "ev_layoff", label: "Layoffs (penalty)", signal: "event_penalty:layoff", weight: 10 },
    ],
    gtm_cloud_infrastructure: [
      { id: "eng_hiring", label: "Engineering, data & AI hiring", signal: "hiring:Engineering+Data & AI", weight: 35 },
      { id: "infra_model", label: "Infrastructure / AI business", signal: "sector:Cloud & Infra|AI & ML|Cybersecurity OR tagline:cloud|infrastructure|devops|data platform|kubernetes|ai platform|llm|gpu|observability", weight: 20 },
      { id: "eng_exec", label: "CTO / VP Engineering role open", signal: "exec_role:Engineering+Data & AI", weight: 15 },
      { id: "funding", label: "Recent funding", signal: "recent_funding", weight: 30 },
      { id: "ev_eng_exec", label: "New CTO / VP Engineering (event)", signal: "event:executive_appointment:Engineering+Data & AI", weight: 8 },
      { id: "ev_cloud_partner", label: "Cloud partnership (event)", signal: "event:partnership:" + CLOUD_PARTNERS, weight: 6 },
      { id: "ev_acquisition", label: "Acquired a company (event)", signal: "event:company_acquisition", weight: 6 },
      { id: "ev_office", label: "New office or country (event)", signal: "event:office_opening", weight: 5 },
      { id: "ev_layoff", label: "Layoffs (penalty)", signal: "event_penalty:layoff", weight: 10 },
    ],
    gtm_recruitment: [
      { id: "volume", label: "Open job count", signal: "open_jobs", weight: 30 },
      { id: "breadth", label: "Hiring across functions", signal: "function_breadth", weight: 20 },
      { id: "countries", label: "Hiring in several countries", signal: "countries_abroad", weight: 15 },
      { id: "hr_exec", label: "CHRO / VP People role open", signal: "exec_role:HR & Recruitment", weight: 10 },
      { id: "funding", label: "Recent funding", signal: "recent_funding", weight: 25 },
      { id: "ev_hr_exec", label: "New CHRO / VP People (event)", signal: "event:executive_appointment:HR & Recruitment", weight: 8 },
      { id: "ev_hiring_plan", label: "Announced hiring plan (event)", signal: "event:hiring_plan", weight: 10 },
      { id: "ev_office", label: "New office or country (event)", signal: "event:office_opening", weight: 5 },
      { id: "ev_layoff", label: "Layoffs (penalty)", signal: "event_penalty:layoff", weight: 10 },
    ],
  };

  var SCORE_LABELS = {
    growth: "Growth Signal Score",
    gtm_digital_advertising: "Digital Advertising",
    gtm_cloud_infrastructure: "Cloud Infrastructure",
    gtm_recruitment: "Recruitment Solutions",
  };

  var PARAMS = {
    amount_lo: 1000000, amount_hi: 300000000, // log scaling bounds for round amounts (USD)
    jobs_lo: 0, jobs_hi: 200, // open jobs (weighted)
    function_jobs_lo: 0, function_jobs_hi: 50, // jobs in a function (weighted)
    countries_lo: 0, countries_hi: 5, // countries outside Israel
    breadth_hi: 6, // functions with at least one job, for full breadth
    half_life_months: 6,
    web_job_weight: 0.5,
    min_jobs_with_country: 5,
    recent_posting_days: 30,
    recent_posting_share: 0.15, // share of the hiring group taken by recent postings
    min_coverage_score: 0.6, // GTM scores
    min_coverage_growth: 0.4, // Growth score: funding alone (weight 40) is enough, labeled "Funding data only"
    min_coverage_tier: 0.75,
    tier1_min: 70, tier2_min: 50, tier3_min: 30,
    tier1_min_groups: 2,
    tier1_recent_days: 180,
    event_window_days: 90, // a company event's weight fades to 0 over this many days
    "stage:Pre-Seed": 0.2, "stage:Seed": 0.35, "stage:Series A": 0.55, "stage:Series B": 0.7,
    "stage:Series C": 0.85, "stage:Series D+": 1, "stage:Growth & Other": 0.6, "stage:Undisclosed": 0.3,
  };

  function rules() {
    return JSON.parse(JSON.stringify({ version: "v1", functions: FUNCTIONS, classification: CLASSIFICATION, groups: GROUPS, params: PARAMS, labels: SCORE_LABELS }));
  }

  return { FUNCTIONS: FUNCTIONS, SCORE_LABELS: SCORE_LABELS, rules: rules };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasDefaults;
