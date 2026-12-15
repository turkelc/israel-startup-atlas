-- Read-only. Run after cleanup.sql, onfire.sql and check.sql, before sources.sql. Keep the output: it is the record
-- of every main source that sources.sql changes (old and new).

-- 1. Articles cited by 3+ different companies (roundups). Only the two CTech lists are changed by sources.sql;
--    any other URL listed here is for review.
SELECT 'roundup_rounds' AS check_name, source_url, COUNT(DISTINCT company_id) AS companies, COUNT(*) AS rounds,
       SUM(CASE WHEN verify_sources IS NULL OR verify_sources IN ('', '[]') THEN 1 ELSE 0 END) AS roundup_only
FROM funding_rounds GROUP BY source_url HAVING COUNT(DISTINCT company_id) >= 3
ORDER BY companies DESC;
SELECT 'roundup_exits' AS check_name, source_url, COUNT(DISTINCT target_company_id) AS companies, COUNT(*) AS exits
FROM acquisitions GROUP BY source_url HAVING COUNT(DISTINCT target_company_id) >= 3
ORDER BY companies DESC;

-- 2. Rounds citing the funding list at all (as main source or other source). check: same number after.
SELECT 'rounds_citing_list' AS check_name, COUNT(*) AS n FROM funding_rounds
WHERE rtrim(source_url, '/') IN ('https://www.calcalistech.com/ctechnews/article/rq8lzbs4c', 'https://www.calcalistech.com/ctechnews/article/rkzb4e24bl') OR verify_sources LIKE '%rq8lzbs4c%';

-- 3. The rounds sources.sql changes: main source now, and the announcement that becomes the main source.
SELECT 'promote' AS check_name, f.id, c.slug, f.round_type, f.amount_usd, f.announced_date, f.source_url AS old_source,
       (SELECT j.value FROM json_each(f.verify_sources) j
         WHERE j.type = 'text' AND j.value LIKE 'http%' AND rtrim(j.value, '/') NOT IN ('https://www.calcalistech.com/ctechnews/article/rq8lzbs4c', 'https://www.calcalistech.com/ctechnews/article/rkzb4e24bl') ORDER BY j.key LIMIT 1) AS new_source
FROM funding_rounds f JOIN companies c ON c.id = f.company_id
WHERE rtrim(f.source_url, '/') IN ('https://www.calcalistech.com/ctechnews/article/rq8lzbs4c', 'https://www.calcalistech.com/ctechnews/article/rkzb4e24bl') AND json_valid(f.verify_sources)
  AND EXISTS (SELECT 1 FROM json_each(f.verify_sources) j WHERE j.type = 'text' AND j.value LIKE 'http%' AND rtrim(j.value, '/') NOT IN ('https://www.calcalistech.com/ctechnews/article/rq8lzbs4c', 'https://www.calcalistech.com/ctechnews/article/rkzb4e24bl'))
ORDER BY f.id;
SELECT 'promote_count' AS check_name, COUNT(*) AS n FROM funding_rounds f
WHERE rtrim(f.source_url, '/') IN ('https://www.calcalistech.com/ctechnews/article/rq8lzbs4c', 'https://www.calcalistech.com/ctechnews/article/rkzb4e24bl') AND json_valid(f.verify_sources)
  AND EXISTS (SELECT 1 FROM json_each(f.verify_sources) j WHERE j.type = 'text' AND j.value LIKE 'http%' AND rtrim(j.value, '/') NOT IN ('https://www.calcalistech.com/ctechnews/article/rq8lzbs4c', 'https://www.calcalistech.com/ctechnews/article/rkzb4e24bl'));
