import {
  sqliteTable,
  text,
  integer,
  real,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/sqlite-core";

export const companies = sqliteTable("companies", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  tagline: text("tagline").notNull(),
  description: text("description").notNull(),
  website: text("website").notNull(),
  domain: text("domain").notNull(),
  sector: text("sector").notNull(),
  subSector: text("sub_sector"),
  hqCity: text("hq_city").notNull(),
  foundedYear: integer("founded_year"),
  employeesRange: text("employees_range"),
  founders: text("founders"), // JSON string array
  status: text("status").notNull().default("Active"), // Active | Acquired | Public | Shut Down
  ticker: text("ticker"),
  totalFundingUsd: integer("total_funding_usd").notNull().default(0),
  latestValuationUsd: integer("latest_valuation_usd"),
  valuationDate: text("valuation_date"),
  valuationSource: text("valuation_source"),
  lastRoundType: text("last_round_type"),
  lastRoundDate: text("last_round_date"),
  isUnicorn: integer("is_unicorn").notNull().default(0),
  atsProvider: text("ats_provider"), // greenhouse | lever | ashby | comeet | workable | smartrecruiters | web
  atsBoardToken: text("ats_board_token"),
  atsComeetUid: text("ats_comeet_uid"),
  atsComeetToken: text("ats_comeet_token"),
  careersUrl: text("careers_url"),
  linkedinUrl: text("linkedin_url"),
  origin: text("origin"), // event | ats_discovery | manual
  enrichedAt: text("enriched_at"),
  logoUrl: text("logo_url"),
  israelEvidence: text("israel_evidence"), // why we believe the site belongs to an Israeli company
  websiteStatus: text("website_status"), // verified | unverified | manual; null = found by an earlier version
  websiteCheckedAt: text("website_checked_at"),
  historyCheckedAt: text("history_checked_at"),
  hiddenReason: text("hidden_reason"),
  taglineSource: text("tagline_source"), // URL the tagline was read from (official homepage)
  sectorSource: text("sector_source"), // how the sector was set: "rules:<url>", "gemini:<url>", "event", "manual"
  createdAt: text("created_at"), // when the atlas added it; null for companies added before 2026-12-15 (never guessed)
  updatedAt: text("updated_at").notNull(),
});

export const investors = sqliteTable("investors", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  type: text("type").notNull(), // VC | Growth Equity | Corporate VC | Sovereign Wealth | Angel
  hqCountry: text("hq_country").notNull(),
  website: text("website"),
  focusSectors: text("focus_sectors"), // JSON string array
  description: text("description"),
  portfolioUrl: text("portfolio_url"),
  isIsraeliFund: integer("is_israeli_fund").notNull().default(0),
  israelOnly: integer("israel_only").notNull().default(0),
  lastCrawledAt: text("last_crawled_at"),
  crawlStatus: text("crawl_status"),
});

// Other names an investor is known under. Merged-away names keep resolving to the kept investor, and a company
// and its venture arm are only joined through a row here (approved by hand, never automatic).
export const investorAliases = sqliteTable("investor_aliases", {
  aliasKey: text("alias_key").primaryKey(), // aliasKey(name): lowercased, normalized
  aliasName: text("alias_name").notNull(),
  investorId: integer("investor_id").notNull().references(() => investors.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(), // e.g. "merge 2026-12-13", "approved company + venture arm"
  createdAt: text("created_at").notNull(),
});

// Companies listed on a fund's own portfolio page (separate from round participation).
export const investorPortfolio = sqliteTable(
  "investor_portfolio",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    investorId: integer("investor_id").notNull().references(() => investors.id, { onDelete: "cascade" }),
    companyId: integer("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    sourceUrl: text("source_url").notNull(),
    firstSeenAt: text("first_seen_at").notNull(),
    lastSeenAt: text("last_seen_at").notNull(),
  },
  (table) => [uniqueIndex("investor_portfolio_unique_idx").on(table.investorId, table.companyId)]
);

export const fundingRounds = sqliteTable("funding_rounds", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  companyId: integer("company_id")
    .notNull()
    .references(() => companies.id, { onDelete: "cascade" }),
  roundType: text("round_type").notNull(),
  announcedDate: text("announced_date").notNull(),
  amountUsd: integer("amount_usd"),
  postMoneyValuationUsd: integer("post_money_valuation_usd"),
  reportedTotalUsd: integer("reported_total_usd"), // total raised to date, as the source states it
  verifyStatus: text("verify_status"), // e.g. "2 sources", "no article found"
  verifySources: text("verify_sources"), // JSON array of article URLs used
  verifiedAt: text("verified_at"),
  sourceUrl: text("source_url"),
  notes: text("notes"),
  createdAt: text("created_at").notNull(),
});

export const roundInvestors = sqliteTable(
  "round_investors",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    roundId: integer("round_id")
      .notNull()
      .references(() => fundingRounds.id, { onDelete: "cascade" }),
    investorId: integer("investor_id")
      .notNull()
      .references(() => investors.id, { onDelete: "cascade" }),
    isLead: integer("is_lead").notNull().default(0),
    sourceCount: integer("source_count"),
    sourceUrls: text("source_urls"), // JSON array of articles that name this investor in this round
  },
  (table) => [
    uniqueIndex("round_investor_unique_idx").on(table.roundId, table.investorId),
  ]
);

export const acquisitions = sqliteTable("acquisitions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  targetCompanyId: integer("target_company_id").references(() => companies.id, {
    onDelete: "set null",
  }),
  targetName: text("target_name").notNull(),
  acquirerCompanyId: integer("acquirer_company_id").references(
    () => companies.id,
    { onDelete: "set null" }
  ),
  acquirerName: text("acquirer_name").notNull(),
  announcedDate: text("announced_date").notNull(),
  closedDate: text("closed_date"),
  priceUsd: integer("price_usd"),
  dealStatus: text("deal_status").notNull().default("Closed"),
  exitType: text("exit_type").notNull().default("Acquisition"), // Acquisition | IPO
  summary: text("summary"),
  sourceUrl: text("source_url"),
  otherSources: text("other_sources"), // JSON array: other articles that reported the same exit (exit-dedupe.ts)
  createdAt: text("created_at"), // when the atlas added it; null for exits added before 2026-12-15 (never guessed)
});

export const jobPostings = sqliteTable(
  "job_postings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    companyId: integer("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    title: text("title").notNull(),
    department: text("department"),
    location: text("location").notNull(),
    isIsrael: integer("is_israel").notNull().default(1),
    atsProvider: text("ats_provider").notNull(),
    applyUrl: text("apply_url").notNull(),
    postedAt: text("posted_at"),
    syncedAt: text("synced_at").notNull(),
    firstSeenAt: text("first_seen_at"), // when the atlas first saw the posting (kept across syncs)
  },
  (table) => [
    uniqueIndex("job_external_unique_idx").on(
      table.companyId,
      table.atsProvider,
      table.externalId
    ),
  ]
);

// Job archive (hiring history). DDL: src/db/job-archive-ddl.ts; written by src/lib/job-history-db.ts after each
// company's job sync. job_postings above stays the list of open jobs the site shows.
export const jobHistory = sqliteTable(
  "job_history",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    companyId: integer("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    source: text("source").notNull(), // the job's ats_provider (greenhouse, comeet, web, ...)
    jobKey: text("job_key").notNull(), // stable key: "id:<provider id>" or "u:<sha1 of normalized URL + title>"
    externalId: text("external_id").notNull(),
    title: text("title").notNull(),
    department: text("department"),
    location: text("location").notNull(),
    country: text("country"), // ISO 3166 alpha-2 when the location names one country
    isIsrael: integer("is_israel").notNull().default(0),
    applyUrl: text("apply_url").notNull(),
    postedAt: text("posted_at"),
    firstSeenAt: text("first_seen_at").notNull(),
    lastSeenAt: text("last_seen_at").notNull(),
    missedSyncs: integer("missed_syncs").notNull().default(0),
    closedAt: text("closed_at"), // run time at which the closure was confirmed
    reopenedCount: integer("reopened_count").notNull().default(0),
  },
  (table) => [uniqueIndex("job_history_key_idx").on(table.companyId, table.source, table.jobKey)]
);

export const jobEvents = sqliteTable("job_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  jobHistoryId: integer("job_history_id").notNull().references(() => jobHistory.id, { onDelete: "cascade" }),
  companyId: integer("company_id").notNull(),
  eventType: text("event_type").notNull(), // opened | closed | reopened
  occurredAt: text("occurred_at").notNull(),
  runId: text("run_id").notNull(),
  detail: text("detail"),
});

export const jobSyncRuns = sqliteTable(
  "job_sync_runs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    runId: text("run_id").notNull(),
    companyId: integer("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    source: text("source"),
    outcome: text("outcome").notNull(), // ok | empty | failed | no_source
    jobsFound: integer("jobs_found").notNull().default(0),
    startedAt: text("started_at").notNull(),
    note: text("note"),
  },
  (table) => [uniqueIndex("job_sync_runs_run_company_idx").on(table.runId, table.companyId)]
);

export const jobSyncStatus = sqliteTable("job_sync_status", {
  companyId: integer("company_id").primaryKey().references(() => companies.id, { onDelete: "cascade" }),
  lastRunId: text("last_run_id").notNull(),
  source: text("source"),
  outcome: text("outcome").notNull(),
  jobsFound: integer("jobs_found").notNull().default(0),
  lastAttemptAt: text("last_attempt_at").notNull(),
  lastSuccessAt: text("last_success_at"), // last ok or empty
  holdSource: text("hold_source"), // closure guard: a large drop waits for N identical refreshes
  holdKeysHash: text("hold_keys_hash"),
  holdConfirmations: integer("hold_confirmations").notNull().default(0),
  note: text("note"),
});

export const newsSignals = sqliteTable("news_signals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  url: text("url").notNull().unique(),
  source: text("source").notNull(),
  publishedAt: text("published_at").notNull(),
  summary: text("summary"),
  signalType: text("signal_type").notNull(),
  matchedCompanyId: integer("matched_company_id").references(
    () => companies.id,
    { onDelete: "set null" }
  ),
  detectedAmountUsd: integer("detected_amount_usd"),
  extractedAt: text("extracted_at"),
  fetchedAt: text("fetched_at").notNull(),
  // The extraction's verdict: about tech, startups, VC or the Israeli tech economy (1/0; null = never judged).
  isTech: integer("is_tech"),
  techReason: text("tech_reason"),
  hiddenReason: text("hidden_reason"), // set: left out of every news list (never deleted)
});

export const syncLogs = sqliteTable("sync_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  syncType: text("sync_type").notNull(),
  status: text("status").notNull(),
  itemsProcessed: integer("items_processed").notNull().default(0),
  message: text("message"),
  createdAt: text("created_at").notNull(),
});

export const meta = sqliteTable("meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

// Portfolio entries the crawler could not use (no website found, no Israel evidence, unreachable).
// Skipped on later crawls until retry_after, so a weekly crawl does not repeat the same work.
export const portfolioSkips = sqliteTable(
  "portfolio_skips",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    investorId: integer("investor_id").notNull(),
    candidateKey: text("candidate_key").notNull(), // domain, or "name:<name>"
    reason: text("reason").notNull(),
    retryAfter: text("retry_after").notNull(),
  },
  (table) => [uniqueIndex("portfolio_skips_unique_idx").on(table.investorId, table.candidateKey)]
);

// Growth Signals (SIGNALS_DDL in src/db/signals-ddl.ts). Written only by the release importer; every batch is kept.
export const signalBatches = sqliteTable("signal_batches", {
  batchId: text("batch_id").primaryKey(),
  formatVersion: integer("format_version").notNull(),
  rulesVersion: text("rules_version").notNull(),
  promptVersion: text("prompt_version"),
  batchDate: text("batch_date").notNull(),
  jobsAsOf: text("jobs_as_of"),
  sourceDataAsOf: text("source_data_as_of"),
  sourceHash: text("source_hash").notNull(),
  populationSize: integer("population_size").notNull(),
  recordCount: integer("record_count").notNull(),
  checksum: text("checksum").notNull(),
  approvedAt: text("approved_at").notNull(),
  importedAt: text("imported_at").notNull(),
  rulesJson: text("rules_json").notNull(),
});

export const companyScores = sqliteTable("company_scores", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  batchId: text("batch_id").notNull(),
  companyId: integer("company_id").notNull().references(() => companies.id),
  scoreType: text("score_type").notNull(), // growth | gtm_digital_advertising | gtm_cloud_infrastructure | gtm_recruitment
  score: real("score"), // null: too little data
  tier: integer("tier"),
  tierReason: text("tier_reason"),
  coverage: real("coverage").notNull(),
  coverageLabel: text("coverage_label").notNull(), // "Full data", "Funding data only", "Partial data (missing: …)"
  confidence: text("confidence").notNull(),
  displayPercentile: real("display_percentile"),
  contributions: text("contributions").notNull(), // JSON
  rulesVersion: text("rules_version").notNull(),
  populationSize: integer("population_size").notNull(),
  batchDate: text("batch_date").notNull(),
});

export const signalInputs = sqliteTable("signal_inputs", {
  batchId: text("batch_id").notNull(),
  companyId: integer("company_id").notNull().references(() => companies.id),
  inputs: text("inputs").notNull(), // JSON: the release's scoring inputs for this company
});

export const signalEvents = sqliteTable("signal_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  batchId: text("batch_id").notNull(),
  eventId: text("event_id").notNull(),
  companyId: integer("company_id").notNull().references(() => companies.id),
  eventType: text("event_type").notNull(),
  eventDate: text("event_date"),
  facts: text("facts").notNull(), // JSON
  sourceUrls: text("source_urls").notNull(), // JSON array
  confidence: text("confidence").notNull(),
});

export const accountBriefs = sqliteTable("account_briefs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  batchId: text("batch_id").notNull(),
  companyId: integer("company_id").notNull().references(() => companies.id),
  factsHash: text("facts_hash").notNull(),
  promptVersion: text("prompt_version").notNull(),
  model: text("model").notNull(),
  generatedAt: text("generated_at").notNull(),
  brief: text("brief").notNull(), // JSON
  facts: text("facts").notNull(), // JSON
});

// Company events from the news (Growth Signals Phase 1b). DDL: src/db/events-ddl.ts.
export const companyEvents = sqliteTable("company_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  companyId: integer("company_id").notNull().references(() => companies.id),
  eventType: text("event_type").notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  eventDate: text("event_date").notNull(),
  details: text("details").notNull(), // JSON: person, title, function, country, city, partner, product, headcount, acquired
  status: text("status").notNull(), // verified | needs_review | expired | rejected
  verifiedBy: text("verified_by"), // source | search | review
  reviewReason: text("review_reason"),
  reviewBatchId: text("review_batch_id"),
  verifiedAt: text("verified_at"),
  origin: text("origin").notNull().default("news"),
  checks: integer("checks").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const companyEventSources = sqliteTable(
  "company_event_sources",
  {
    eventId: integer("event_id").notNull().references(() => companyEvents.id),
    url: text("url").notNull(),
    title: text("title"),
    outlet: text("outlet"),
    publishedAt: text("published_at"),
    quote: text("quote"),
    verbatim: integer("verbatim").notNull().default(0),
    foundBy: text("found_by").notNull().default("news"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.url] })]
);
