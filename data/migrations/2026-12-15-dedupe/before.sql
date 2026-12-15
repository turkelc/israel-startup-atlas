-- READ-ONLY: exactly what cleanup.sql will change. Run it before cleanup.sql and keep the output.
-- turso db shell israel-startup-atlas < data/migrations/2026-12-15-dedupe/before.sql

-- A. Apptor: the round that will be merged and deleted (#966) and the round that will be kept (#453)
SELECT 'A_round' AS q, r.id, c.slug, r.round_type, r.amount_usd, r.announced_date, r.source_url, r.verify_sources, r.notes, r.created_at
FROM funding_rounds r JOIN companies c ON c.id = r.company_id WHERE r.id IN (453, 966) ORDER BY r.id;
SELECT 'A_investors' AS q, ri.round_id, i.name, ri.is_lead, ri.source_count, ri.source_urls
FROM round_investors ri JOIN investors i ON i.id = ri.investor_id WHERE ri.round_id IN (453, 966) ORDER BY ri.round_id, i.name;
SELECT 'A_company' AS q, slug, total_funding_usd, last_round_type, last_round_date FROM companies WHERE slug = 'apptor';

-- B. Job titles with outer spaces (trimmed)
SELECT 'B_titles' AS q, count(*) AS rows FROM job_postings WHERE title <> trim(title);

-- C. Career-page postings listed twice (same company, title, place and link): the extra rows that will be deleted
SELECT 'C_delete' AS q, c.slug, j.id, j.title, j.location, j.apply_url
FROM job_postings j JOIN companies c ON c.id = j.company_id
WHERE j.ats_provider = 'web' AND EXISTS (
  SELECT 1 FROM job_postings k
  WHERE k.company_id = j.company_id AND k.ats_provider = 'web' AND k.id < j.id
    AND lower(trim(k.title)) = lower(trim(j.title)) AND lower(trim(k.location)) = lower(trim(j.location))
    AND lower(rtrim(k.apply_url, '/')) = lower(rtrim(j.apply_url, '/')))
ORDER BY c.slug, j.id;
