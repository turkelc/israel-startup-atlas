-- One-off: strip tracking parameters from existing job_postings.apply_url values.
-- Same rules as stripTrackingParams() in src/lib/url-clean.ts, which cleans new URLs on save:
--   * drop params whose name starts with pms_ or utm_ (any case)
--   * drop params whose value contains an email address (plain or %40-encoded)
--   * drop empty segments; keep every other param in its original order and encoding
--   * the #fragment is left untouched (a ? inside it is not treated as a query)
-- SQLite has no regex, so the email check is a LIKE approximation of the TS regex.
--
-- Usage (local):  sqlite3 data/il-finder.db < data/fix-tracking-params.sql
-- Usage (Turso):  turso db shell israel-startup-atlas < data/fix-tracking-params.sql
-- Step 1 prints the rows that would change; step 2 updates them; step 3 should print 0.
-- Each step re-states the CTE because a WITH clause covers only one statement.

-- 1. Preview
WITH RECURSIVE
src(id, url, base, frag, rest) AS (
  SELECT id, apply_url,
         substr(pre, 1, instr(pre, '?') - 1),
         frag,
         substr(pre, instr(pre, '?') + 1) || '&'
  FROM (
    SELECT id, apply_url,
           CASE WHEN instr(apply_url, '#') > 0 THEN substr(apply_url, 1, instr(apply_url, '#') - 1) ELSE apply_url END AS pre,
           CASE WHEN instr(apply_url, '#') > 0 THEN substr(apply_url, instr(apply_url, '#')) ELSE '' END AS frag
    FROM job_postings
  )
  WHERE instr(pre, '?') > 0
),
walk(id, url, base, frag, rest, kept) AS (
  SELECT id, url, base, frag, rest, '' FROM src
  UNION ALL
  SELECT id, url, base, frag,
         substr(rest, instr(rest, '&') + 1),
         CASE
           WHEN substr(rest, 1, instr(rest, '&') - 1) = ''
             OR lower(substr(rest, 1, 4)) IN ('pms_', 'utm_')
             OR replace(lower(CASE WHEN instr(substr(rest, 1, instr(rest, '&') - 1), '=') > 0
                                   THEN substr(substr(rest, 1, instr(rest, '&') - 1),
                                               instr(substr(rest, 1, instr(rest, '&') - 1), '=') + 1)
                                   ELSE '' END), '%40', '@') LIKE '%_@_%._%'
           THEN kept
           ELSE kept || CASE WHEN kept = '' THEN '' ELSE '&' END || substr(rest, 1, instr(rest, '&') - 1)
         END
  FROM walk
  WHERE rest <> ''
),
cleaned(id, old_url, new_url) AS (
  SELECT id, url, base || CASE WHEN kept = '' THEN '' ELSE '?' || kept END || frag
  FROM walk
  WHERE rest = ''
)
SELECT id, old_url, new_url FROM cleaned WHERE new_url <> old_url;

-- 2. Update
WITH RECURSIVE
src(id, url, base, frag, rest) AS (
  SELECT id, apply_url,
         substr(pre, 1, instr(pre, '?') - 1),
         frag,
         substr(pre, instr(pre, '?') + 1) || '&'
  FROM (
    SELECT id, apply_url,
           CASE WHEN instr(apply_url, '#') > 0 THEN substr(apply_url, 1, instr(apply_url, '#') - 1) ELSE apply_url END AS pre,
           CASE WHEN instr(apply_url, '#') > 0 THEN substr(apply_url, instr(apply_url, '#')) ELSE '' END AS frag
    FROM job_postings
  )
  WHERE instr(pre, '?') > 0
),
walk(id, url, base, frag, rest, kept) AS (
  SELECT id, url, base, frag, rest, '' FROM src
  UNION ALL
  SELECT id, url, base, frag,
         substr(rest, instr(rest, '&') + 1),
         CASE
           WHEN substr(rest, 1, instr(rest, '&') - 1) = ''
             OR lower(substr(rest, 1, 4)) IN ('pms_', 'utm_')
             OR replace(lower(CASE WHEN instr(substr(rest, 1, instr(rest, '&') - 1), '=') > 0
                                   THEN substr(substr(rest, 1, instr(rest, '&') - 1),
                                               instr(substr(rest, 1, instr(rest, '&') - 1), '=') + 1)
                                   ELSE '' END), '%40', '@') LIKE '%_@_%._%'
           THEN kept
           ELSE kept || CASE WHEN kept = '' THEN '' ELSE '&' END || substr(rest, 1, instr(rest, '&') - 1)
         END
  FROM walk
  WHERE rest <> ''
),
cleaned(id, old_url, new_url) AS (
  SELECT id, url, base || CASE WHEN kept = '' THEN '' ELSE '?' || kept END || frag
  FROM walk
  WHERE rest = ''
)
UPDATE job_postings
SET apply_url = (SELECT new_url FROM cleaned WHERE cleaned.id = job_postings.id)
WHERE id IN (SELECT id FROM cleaned WHERE new_url <> old_url);

-- 3. Check: should print 0 (a match inside a #fragment would also count; those are left alone on purpose)
SELECT count(*) AS remaining_tracking_urls
FROM job_postings
WHERE lower(apply_url) LIKE '%?pms\_%' ESCAPE '\' OR lower(apply_url) LIKE '%&pms\_%' ESCAPE '\'
   OR lower(apply_url) LIKE '%?utm\_%' ESCAPE '\' OR lower(apply_url) LIKE '%&utm\_%' ESCAPE '\'
   OR replace(lower(apply_url), '%40', '@') LIKE '%?%=%_@_%._%';
