-- Duplicate rounds and job titles: READ-ONLY preview for the production database. Changes nothing.
-- Run:  turso db shell israel-startup-atlas < data/migrations/2026-12-15-dedupe/preview.sql > dedupe-preview.txt
-- The rules match src/lib/round-dedupe.ts and sheets/src/core/dedupe.js (branch dedupe-rounds-jobs).

-- 1. Apptor's rounds (the case that started this)
SELECT 'apptor' AS q, r.id, r.round_type, r.amount_usd, r.announced_date, r.source_url, r.verify_sources, r.created_at, r.notes,
       (SELECT count(*) FROM round_investors ri WHERE ri.round_id = r.id) AS investors
FROM funding_rounds r JOIN companies c ON c.id = r.company_id
WHERE c.slug LIKE 'apptor%'
ORDER BY r.id;

-- 2. Round pairs at one visible company, at most 14 days apart (a month-only date counts as the 15th here,
--    so check those rows by hand). The cleanup only merges pairs that also pass the type rule.
WITH r AS (
  SELECT r.id, r.company_id, c.slug, r.round_type, r.amount_usd, r.announced_date,
         julianday(CASE WHEN length(r.announced_date) = 7 THEN r.announced_date || '-15' ELSE substr(r.announced_date, 1, 10) END) AS jd
  FROM funding_rounds r JOIN companies c ON c.id = r.company_id
  WHERE c.hidden_reason IS NULL
)
SELECT 'round_pair' AS q, a.slug, a.id AS id_a, a.round_type AS type_a, a.amount_usd AS amount_a, a.announced_date AS date_a,
       b.id AS id_b, b.round_type AS type_b, b.amount_usd AS amount_b, b.announced_date AS date_b,
       CAST(abs(a.jd - b.jd) AS INTEGER) AS days_apart
FROM r a JOIN r b ON a.company_id = b.company_id AND a.id < b.id AND abs(a.jd - b.jd) <= 14
ORDER BY a.slug, a.id;

-- 3. Job title counts
SELECT 'job_counts' AS q,
  (SELECT count(*) FROM job_postings) AS all_jobs,
  (SELECT count(*) FROM job_postings WHERE title <> trim(title)) AS titles_with_outer_spaces,
  (SELECT count(*) FROM job_postings WHERE ats_provider = 'web'
     AND (title GLOB '*[a-z)][A-Z][a-z]*, [A-Z][A-Z]' OR title GLOB '*[a-z)][A-Z][a-z]*, [A-Z][a-z]*')) AS web_titles_glued_to_a_place,
  (SELECT coalesce(sum(n - 1), 0) FROM (SELECT count(*) AS n FROM job_postings WHERE ats_provider = 'web'
     GROUP BY company_id, lower(trim(title)), lower(trim(location)) HAVING n > 1)) AS web_same_title_and_place_extra_rows,
  (SELECT coalesce(sum(n - 1), 0) FROM (SELECT count(*) AS n FROM job_postings
     GROUP BY company_id, lower(rtrim(apply_url, '/')) HAVING n > 1)) AS same_apply_link_extra_rows,
  (SELECT coalesce(sum(n - 1), 0) FROM (SELECT count(*) AS n FROM job_postings
     GROUP BY company_id, lower(trim(title)) HAVING n > 1)) AS same_title_several_postings_kept;
