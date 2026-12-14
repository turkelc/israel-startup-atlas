// A small, varied scoring population shared by the explorer tests (Node) and the Atlas custom-weights tests (tsx).
const S = require("../src/core/scoring.js");
const D = require("../src/core/defaults.js");

const AS_OF = "2026-12-20T00:00:00.000Z";
let n = 1;
const job = (company_id, title, extra = {}) => ({
  id: n++, company_id, job_key: "id:" + n, external_id: String(n), title, department: null, location: "Tel Aviv, Israel",
  country: "IL", is_israel: true, source: "greenhouse", apply_url: "https://jobs.example/" + n, posted_at: null, first_seen_at: null, ...extra,
});
const company = (id, extra = {}) => ({
  id, slug: "c" + id, name: "Company " + id, sector: "Cybersecurity", tagline: "Security for cloud infrastructure", status: "Active",
  hq_city: "Tel Aviv", total_funding_usd: 0, last_round_type: null, last_round_date: null, stage: "Series B",
  coverage: { state: "covered", source: "greenhouse", last_success_at: AS_OF, last_attempt_at: AS_OF }, ...extra,
});
const round = (id, company_id, extra = {}) => ({
  id, company_id, round_type: "Series B", category: "Series B", announced_date: "2026-10", amount_usd: 40000000,
  source_url: "https://news.example/" + id, verify_status: "2 sources", verify_sources: [], investors: [{ name: "Fund A", is_lead: true }], ...extra,
});

/** A varied population: full data, funding only, no job source, confirmed zero, public, consumer tagline, no data. */
function fixture() {
  const companies = [
    company(1),
    company(2, { coverage: { state: "no_source", source: null, last_success_at: null, last_attempt_at: null } }),
    company(3, { sector: "E-commerce", tagline: "A marketplace for shoppers and brands" }),
    company(4, { coverage: { state: "confirmed_zero", source: "lever", last_success_at: AS_OF, last_attempt_at: AS_OF } }),
    company(5, { status: "Public", sector: "Fintech" }),
    company(6, { sector: "Other", tagline: "", coverage: { state: "unknown", source: null, last_success_at: null, last_attempt_at: null } }),
    company(7, { sector: "AI & ML", tagline: "GPU cloud for LLM training" }),
  ];
  const rounds = [
    round(10, 1), round(11, 1, { announced_date: "2024-01", round_type: "Seed", category: "Seed", amount_usd: 5e6 }), round(12, 2),
    round(13, 3, { round_type: "Seed", category: "Seed", amount_usd: 8e6, announced_date: "2026-11" }), round(14, 4, { announced_date: "2025-03" }),
    round(15, 5, { round_type: "Growth", category: "Growth", amount_usd: 2e8 }), round(16, 7, { round_type: "Series A", category: "Series A", amount_usd: null }),
  ];
  const jobs = [
    job(1, "Senior Backend Engineer"), job(1, "VP Marketing"), job(1, "Account Executive", { country: "US", is_israel: false, location: "New York" }),
    job(3, "Growth Marketing Manager"), job(3, "Performance Marketing Lead", { country: "GB", is_israel: false }), job(3, "Data Scientist"),
    job(5, "Chief People Officer"), job(5, "Recruiter"), job(5, "Software Engineer"),
    job(7, "ML Engineer"), job(7, "CTO", { source: "web", country: null }), job(7, "DevOps Engineer", { posted_at: "2026-12-15" }),
  ];
  const source = { schema_version: 1, generated_at: AS_OF, data_as_of: { jobs_synced_at: "2026-12-19T06:00:00.000Z", funding_updated_at: AS_OF }, archive_available: true,
    counts: {}, companies, rounds, jobs, hash: "h" };
  const rules = D.rules();
  const batch = S.scoreBatch(source, rules, { asOf: AS_OF });
  return { source, rules, batch };
}

module.exports = { AS_OF, fixture };
