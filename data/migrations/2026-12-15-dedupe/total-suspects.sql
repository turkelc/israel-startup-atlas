-- Read-only. Rounds that may be a company's total funding stored as a round (the OnFire pattern).
-- Lists only; it changes nothing. Each candidate is checked in its source before any fix is written.

-- 1. Same company, same month: an earlier stage with a LARGER amount than a later stage (e.g. Seed $20M, Series A $14M).
WITH r AS (
  SELECT f.id, f.company_id, c.slug, f.round_type, f.amount_usd, f.announced_date, f.source_url,
    CASE
      WHEN lower(f.round_type) LIKE '%series h%' THEN 10 WHEN lower(f.round_type) LIKE '%series g%' THEN 9
      WHEN lower(f.round_type) LIKE '%series f%' THEN 8 WHEN lower(f.round_type) LIKE '%series e%' THEN 7
      WHEN lower(f.round_type) LIKE '%series d%' THEN 6 WHEN lower(f.round_type) LIKE '%series c%' THEN 5
      WHEN lower(f.round_type) LIKE '%series b%' THEN 4 WHEN lower(f.round_type) LIKE '%series a%' THEN 3
      -- A combined round ranks by its highest stage: "Pre-Seed + Seed" is Seed, a bare "Pre-Seed" is Pre-Seed.
      WHEN replace(replace(replace(lower(f.round_type), 'pre-seed', ''), 'pre seed', ''), 'preseed', '') LIKE '%seed%' THEN 2
      WHEN lower(f.round_type) LIKE '%pre%seed%' THEN 1
    END AS stage
  FROM funding_rounds f JOIN companies c ON c.id = f.company_id
)
SELECT 'stage_inverted' AS check_name, a.slug, a.id AS early_id, a.round_type AS early_type, a.amount_usd AS early_usd,
       b.id AS later_id, b.round_type AS later_type, b.amount_usd AS later_usd, substr(a.announced_date, 1, 7) AS month,
       a.source_url AS early_source
FROM r a JOIN r b ON a.company_id = b.company_id AND a.id <> b.id
 AND substr(a.announced_date, 1, 7) = substr(b.announced_date, 1, 7)
WHERE a.stage IS NOT NULL AND b.stage IS NOT NULL AND a.stage < b.stage
  AND a.amount_usd > b.amount_usd
ORDER BY a.slug;

-- 2. Rounds whose notes, round type or source headline speak of a total ("total", "to date", "stealth").
SELECT 'total_words' AS check_name, c.slug, f.id, f.round_type, f.amount_usd, f.reported_total_usd, f.announced_date,
       substr(coalesce(f.notes, ''), 1, 120) AS notes, substr(coalesce(n.title, ''), 1, 140) AS headline, f.source_url
FROM funding_rounds f JOIN companies c ON c.id = f.company_id
LEFT JOIN news_signals n ON n.url = f.source_url
WHERE lower(coalesce(f.notes, '') || ' ' || coalesce(f.round_type, '') || ' ' || coalesce(n.title, '') || ' ' || coalesce(n.summary, ''))
      GLOB '*total*'
   OR lower(coalesce(f.notes, '') || ' ' || coalesce(f.round_type, '') || ' ' || coalesce(n.title, '') || ' ' || coalesce(n.summary, ''))
      GLOB '*to date*'
   OR lower(coalesce(f.notes, '') || ' ' || coalesce(f.round_type, '') || ' ' || coalesce(n.title, '') || ' ' || coalesce(n.summary, ''))
      GLOB '*stealth*'
ORDER BY c.slug, f.id;
