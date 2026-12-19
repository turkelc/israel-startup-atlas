import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { drizzle as drizzleLibsql, type LibSQLDatabase } from "drizzle-orm/libsql";
import { createClient } from "@libsql/client";
import * as schema from "./schema";
import { JOB_ARCHIVE_DDL } from "./job-archive-ddl";
import { SIGNAL_INPUTS_DDL, SIGNALS_DDL } from "./signals-ddl";
import { COMPANY_EVENTS_DDL } from "./events-ddl";
import fs from "node:fs";
import path from "node:path";

const globalForDb = globalThis as unknown as {
  __sqlite?: Database.Database;
  __dbInitialized?: boolean;
};

function getDbPath(): string {
  const configured = process.env.DATABASE_PATH || "./data/il-finder.db";
  return path.isAbsolute(configured)
    ? configured
    : path.join(process.cwd(), configured);
}

function initializeTables(sqlite: Database.Database) {
  sqlite.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS companies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      tagline TEXT NOT NULL,
      description TEXT NOT NULL,
      website TEXT NOT NULL,
      domain TEXT NOT NULL,
      sector TEXT NOT NULL,
      sub_sector TEXT,
      hq_city TEXT NOT NULL,
      founded_year INTEGER,
      employees_range TEXT,
      founders TEXT,
      status TEXT NOT NULL DEFAULT 'Active',
      ticker TEXT,
      total_funding_usd INTEGER NOT NULL DEFAULT 0,
      latest_valuation_usd INTEGER,
      valuation_date TEXT,
      valuation_source TEXT,
      last_round_type TEXT,
      last_round_date TEXT,
      is_unicorn INTEGER NOT NULL DEFAULT 0,
      ats_provider TEXT,
      ats_board_token TEXT,
      ats_comeet_uid TEXT,
      ats_comeet_token TEXT,
      careers_url TEXT,
      linkedin_url TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS investors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      hq_country TEXT NOT NULL,
      website TEXT,
      focus_sectors TEXT,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS funding_rounds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      round_type TEXT NOT NULL,
      announced_date TEXT NOT NULL,
      amount_usd INTEGER,
      post_money_valuation_usd INTEGER,
      source_url TEXT,
      notes TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS round_investors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      round_id INTEGER NOT NULL REFERENCES funding_rounds(id) ON DELETE CASCADE,
      investor_id INTEGER NOT NULL REFERENCES investors(id) ON DELETE CASCADE,
      is_lead INTEGER NOT NULL DEFAULT 0
    );

    CREATE UNIQUE INDEX IF NOT EXISTS round_investor_unique_idx
      ON round_investors(round_id, investor_id);

    CREATE TABLE IF NOT EXISTS acquisitions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target_company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
      target_name TEXT NOT NULL,
      acquirer_company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
      acquirer_name TEXT NOT NULL,
      announced_date TEXT NOT NULL,
      closed_date TEXT,
      price_usd INTEGER,
      deal_status TEXT NOT NULL DEFAULT 'Closed',
      summary TEXT,
      source_url TEXT
    );

    CREATE TABLE IF NOT EXISTS job_postings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      external_id TEXT NOT NULL,
      title TEXT NOT NULL,
      department TEXT,
      location TEXT NOT NULL,
      is_israel INTEGER NOT NULL DEFAULT 1,
      ats_provider TEXT NOT NULL,
      apply_url TEXT NOT NULL,
      posted_at TEXT,
      synced_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS job_external_unique_idx
      ON job_postings(company_id, ats_provider, external_id);

    CREATE TABLE IF NOT EXISTS news_signals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      url TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL,
      published_at TEXT NOT NULL,
      summary TEXT,
      signal_type TEXT NOT NULL,
      matched_company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
      detected_amount_usd INTEGER,
      fetched_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sync_type TEXT NOT NULL,
      status TEXT NOT NULL,
      items_processed INTEGER NOT NULL DEFAULT 0,
      message TEXT,
      created_at TEXT NOT NULL
    );
  `);

  // Safe additive migration for existing SQLite databases
  const cols = sqlite.prepare("PRAGMA table_info(companies)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "careers_url")) {
    sqlite.exec("ALTER TABLE companies ADD COLUMN careers_url TEXT;");
  }
  const addColumn = (table: string, column: string, type: string) => {
    const existing = sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!existing.some((c) => c.name === column)) sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type};`);
  };
  addColumn("companies", "origin", "TEXT");
  addColumn("companies", "enriched_at", "TEXT");
  addColumn("companies", "logo_url", "TEXT");
  addColumn("companies", "israel_evidence", "TEXT");
  addColumn("companies", "website_status", "TEXT");
  addColumn("companies", "website_checked_at", "TEXT");
  addColumn("companies", "history_checked_at", "TEXT");
  addColumn("companies", "hidden_reason", "TEXT");
  addColumn("job_postings", "first_seen_at", "TEXT");
  // Same backfill as data/migrate-2026-12-13.sql; matches nothing once every row has a value.
  sqlite.exec(`UPDATE job_postings SET first_seen_at = synced_at WHERE first_seen_at IS NULL;`);
  addColumn("acquisitions", "exit_type", "TEXT NOT NULL DEFAULT 'Acquisition'");
  addColumn("investors", "portfolio_url", "TEXT");
  addColumn("investors", "is_israeli_fund", "INTEGER NOT NULL DEFAULT 0");
  addColumn("investors", "israel_only", "INTEGER NOT NULL DEFAULT 0");
  addColumn("investors", "last_crawled_at", "TEXT");
  addColumn("investors", "crawl_status", "TEXT");
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS investor_portfolio (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      investor_id INTEGER NOT NULL REFERENCES investors(id) ON DELETE CASCADE,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      source_url TEXT NOT NULL,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS investor_portfolio_unique_idx ON investor_portfolio(investor_id, company_id);
    CREATE TABLE IF NOT EXISTS portfolio_skips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      investor_id INTEGER NOT NULL,
      candidate_key TEXT NOT NULL,
      reason TEXT NOT NULL,
      retry_after TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS portfolio_skips_unique_idx ON portfolio_skips(investor_id, candidate_key);
  `);
  addColumn("funding_rounds", "reported_total_usd", "INTEGER");
  addColumn("news_signals", "extracted_at", "TEXT");
  addColumn("funding_rounds", "verify_status", "TEXT");
  addColumn("funding_rounds", "verify_sources", "TEXT");
  addColumn("funding_rounds", "verified_at", "TEXT");
  addColumn("round_investors", "source_count", "INTEGER");
  addColumn("round_investors", "source_urls", "TEXT");
  sqlite.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);");
  addColumn("companies", "tagline_source", "TEXT");
  addColumn("companies", "sector_source", "TEXT");
  addColumn("companies", "created_at", "TEXT"); // Turso: data/migrations/2026-12-15-created-at
  addColumn("acquisitions", "created_at", "TEXT");
  addColumn("acquisitions", "other_sources", "TEXT"); // Turso: data/migrations/2026-12-17-exit-dedupe/schema.sql
  addColumn("news_signals", "is_tech", "INTEGER"); // Turso: data/migrations/2026-12-19-news-tech/schema.sql
  addColumn("news_signals", "tech_reason", "TEXT");
  addColumn("news_signals", "hidden_reason", "TEXT");
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS investor_aliases (
      alias_key TEXT PRIMARY KEY,
      alias_name TEXT NOT NULL,
      investor_id INTEGER NOT NULL REFERENCES investors(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  sqlite.exec(JOB_ARCHIVE_DDL); // hiring history (job_history, job_events, job_sync_runs, job_sync_status)
  sqlite.exec(SIGNALS_DDL); // Growth Signals (signal_batches, company_scores, signal_events, account_briefs)
  sqlite.exec(SIGNAL_INPUTS_DDL); // Growth Signals: per-company scoring inputs, for custom weights on /signals
  sqlite.exec(COMPANY_EVENTS_DDL); // company events from the news (company_events, company_event_sources)
  // Job "titles" that were button texts (View position, More info, Details →, 0 Positions, ...)
  sqlite.exec(`DELETE FROM job_postings WHERE ats_provider = 'web' AND (
    lower(title) GLOB 'view*' OR lower(title) GLOB 'see *' OR lower(title) GLOB 'read*' OR lower(title) GLOB 'more*'
    OR lower(title) GLOB 'learn*' OR lower(title) GLOB 'apply*' OR lower(title) GLOB 'explore*' OR lower(title) GLOB 'details*'
    OR lower(title) GLOB '*positions' OR lower(title) GLOB '*position' OR title GLOB '*→*' OR title GLOB '*שלחו*' OR length(title) < 5)`);
}

function getSqlite(): Database.Database {
  if (!globalForDb.__sqlite) {
    const dbPath = getDbPath();
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const sqlite = new Database(dbPath);
    initializeTables(sqlite);
    globalForDb.__sqlite = sqlite;
    globalForDb.__dbInitialized = true;
  }
  return globalForDb.__sqlite;
}

/**
 * Production (Vercel, nightly GitHub Action) uses the hosted Turso copy when TURSO_DATABASE_URL is set;
 * local development and the local scripts use the SQLite file in data/.
 * The Turso database is created from that file, so it already has every table and column.
 */
export const isRemote = Boolean(process.env.TURSO_DATABASE_URL);

/** The local SQLite connection; only for local scripts (cleanup, restore). Not available on Turso. */
export const sqlite = (isRemote ? null : getSqlite()) as Database.Database;

/** The Turso client; only set on Turso. Used for atomic multi-statement writes (client.batch). */
export const libsqlClient = isRemote ? createClient({ url: process.env.TURSO_DATABASE_URL!, authToken: process.env.TURSO_AUTH_TOKEN }) : null;

export const db: LibSQLDatabase<typeof schema> = isRemote
  ? drizzleLibsql(libsqlClient!, { schema })
  : (drizzle(sqlite, { schema }) as unknown as LibSQLDatabase<typeof schema>);
