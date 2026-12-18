-- Read-only. How many scraped ("web") jobs in production are not postings, by kind, and which boards point at
-- another Atlas company's ATS. Pattern-based: an approximation of src/lib/job-quality.ts in SQL (the code also
-- repairs a team-name title from the posting URL when it names a role, which SQL cannot; those count as
-- 'team or place name' here). Changes nothing.

-- 1. Scraped jobs by kind.
WITH web AS (
  SELECT p.id, p.company_id, p.title, p.apply_url, lower(trim(p.title)) AS t FROM job_postings p WHERE p.ats_provider = 'web'
), kinded AS (
  SELECT *, CASE
    WHEN title NOT GLOB '*[A-Za-z][A-Za-z][A-Za-z]*' AND title NOT GLOB '*[א-ת][א-ת][א-ת]*' THEN 'code, not a title'
    WHEN title GLOB '*[א-ת]*' AND title NOT GLOB '*[A-Za-z]*' THEN 'Hebrew-only title'
    WHEN instr(apply_url, '#') > 0 THEN 'a section of the page'
    WHEN t LIKE '%clear filter%' OR t LIKE '%open roles%' OR t LIKE '%open positions%' OR t LIKE '%privacy notice%'
      OR t LIKE 'what you%ll do%' OR t LIKE 'life at %' OR t LIKE 'jobs in %' OR t LIKE '% jobs' OR t LIKE 'join %'
      OR t IN ('careers', 'career', 'teams', 'job openings', 'our locations', 'our moments', 'workplace diversity', 'future opportunities')
      THEN 'page text'
    WHEN t IN ('sales', 'product', 'engineering', 'r&d', 'research', 'marketing', 'growth', 'finance', 'legal', 'operations',
      'design', 'data', 'hr', 'people', 'customer success', 'customer experience', 'support', 'business development',
      'partnership growth', 'account management', 'claims', 'solutions', 'product management', 'technical operations',
      'india', 'israel', 'united states', 'emea', 'hermes') OR t LIKE '% office'
      THEN 'team or place name'
    WHEN rtrim(apply_url, '/') LIKE '%/careers' OR rtrim(apply_url, '/') LIKE '%/jobs' OR rtrim(apply_url, '/') LIKE '%/positions' THEN 'a list page'
    ELSE 'looks like a posting'
  END AS kind FROM web
)
SELECT kind, COUNT(*) AS jobs, COUNT(DISTINCT company_id) AS companies FROM kinded GROUP BY kind ORDER BY jobs DESC;

-- 2. Jobs whose link is another Atlas company's ATS board (comeet.com/jobs/<slug>/, jobs.lever.co/<slug>/,
--    jobs.ashbyhq.com/<slug>/, (job-)boards(.eu).greenhouse.io/<slug>/): the board's slug is another company's slug.
WITH links AS (
  SELECT p.company_id, p.apply_url,
    CASE
      WHEN instr(p.apply_url, 'comeet.com/jobs/') > 0 THEN substr(p.apply_url, instr(p.apply_url, 'comeet.com/jobs/') + 16)
      WHEN instr(p.apply_url, 'jobs.lever.co/') > 0 THEN substr(p.apply_url, instr(p.apply_url, 'jobs.lever.co/') + 14)
      WHEN instr(p.apply_url, 'jobs.ashbyhq.com/') > 0 THEN substr(p.apply_url, instr(p.apply_url, 'jobs.ashbyhq.com/') + 17)
      WHEN instr(p.apply_url, 'greenhouse.io/') > 0 THEN substr(p.apply_url, instr(p.apply_url, 'greenhouse.io/') + 14)
    END AS rest
  FROM job_postings p
), boards AS (
  SELECT company_id, apply_url, lower(replace(replace(substr(rest, 1, instr(rest || '/', '/') - 1), '-', ''), '_', '')) AS board
  FROM links WHERE rest IS NOT NULL
)
SELECT c.slug AS company, o.slug AS board_of, b.board, COUNT(*) AS jobs, MIN(b.apply_url) AS example
FROM boards b
JOIN companies c ON c.id = b.company_id
JOIN companies o ON o.id <> c.id AND lower(replace(o.slug, '-', '')) = b.board
WHERE lower(replace(c.slug, '-', '')) <> b.board
GROUP BY c.slug, o.slug, b.board ORDER BY jobs DESC;

-- 3. Configured boards (companies.ats_board_token) that name another company.
SELECT c.id, c.slug, c.ats_provider, c.ats_board_token, o.slug AS board_of
FROM companies c
JOIN companies o ON o.id <> c.id AND length(o.slug) >= 3 AND (
  lower(c.ats_board_token) = lower(o.slug) OR lower(replace(c.ats_board_token, '-', '')) = lower(replace(o.slug, '-', ''))
  OR lower(c.ats_board_token) LIKE '%comeet.com/jobs/' || lower(o.slug) || '/%')
WHERE c.ats_board_token IS NOT NULL AND lower(replace(c.ats_board_token, '-', '')) NOT LIKE '%' || lower(replace(c.slug, '-', '')) || '%'
ORDER BY c.slug;
