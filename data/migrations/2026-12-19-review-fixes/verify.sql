-- Read-only. Run after apply.sql.
-- 1. Expected: 308 Series A $16M (reported total $21M, 7 investors); 429 Series A $29M (6); 414 Series E $120M (6, unchanged);
--    367 Seed $20M (3); a new Act Security Series A $40M on 2026-07-28 (3); 592 Seed with TLV Partners.
SELECT r.id, c.slug, r.round_type, r.announced_date, r.amount_usd, r.reported_total_usd, r.source_url,
  (SELECT group_concat(i.name || CASE WHEN ri.is_lead = 1 THEN ' (lead)' ELSE '' END, ', ') FROM round_investors ri JOIN investors i ON i.id = ri.investor_id WHERE ri.round_id = r.id) AS investors
FROM funding_rounds r JOIN companies c ON c.id = r.company_id
WHERE r.id IN (308, 429, 414, 367, 292, 592, 733, 965) OR (r.company_id = 378 AND r.round_type = 'Series A') ORDER BY c.slug, r.announced_date DESC, r.id DESC;
-- 2. Expected: novella 21000000 Series A; spines 51500000 Series A; capitolis 266000000 Series E "Series E round";
--    act-security 60000000 Series A, logo NULL, unverified; scala-biodesign scala-bio.com, web; scala-bio hidden, no
--    website; oversee no website/logo/tagline, unverified.
SELECT id, slug, website, domain, logo_url, website_status, ats_provider, total_funding_usd, last_round_type, last_round_date, valuation_source, hidden_reason, tagline
FROM companies WHERE id IN (300, 461, 438, 378, 274, 556, 875) ORDER BY id;
-- 3. Expected: nothing left on 556 except its two duplicate rounds (rows the move skipped, if any, are listed here)
SELECT 'job_postings' AS t, COUNT(*) FROM job_postings WHERE company_id = 556
UNION ALL SELECT 'investor_portfolio', COUNT(*) FROM investor_portfolio WHERE company_id = 556
UNION ALL SELECT 'news_signals', COUNT(*) FROM news_signals WHERE matched_company_id = 556
UNION ALL SELECT 'funding_rounds (stay, hidden)', COUNT(*) FROM funding_rounds WHERE company_id = 556;
