-- Read-only. Run after sources.sql.
-- Expected: promote_left 0; rounds_citing_list the same number as in sources-before.sql; no_main_source 0;
-- promoted_source_twice 0; roundup_only = roundup_only of the funding list in sources-before.sql.
SELECT 'promote_left' AS check_name, COUNT(*) AS n FROM funding_rounds f
WHERE rtrim(f.source_url, '/') IN ('https://www.calcalistech.com/ctechnews/article/rq8lzbs4c', 'https://www.calcalistech.com/ctechnews/article/rkzb4e24bl') AND json_valid(f.verify_sources)
  AND EXISTS (SELECT 1 FROM json_each(f.verify_sources) j WHERE j.type = 'text' AND j.value LIKE 'http%' AND rtrim(j.value, '/') NOT IN ('https://www.calcalistech.com/ctechnews/article/rq8lzbs4c', 'https://www.calcalistech.com/ctechnews/article/rkzb4e24bl'));
SELECT 'rounds_citing_list' AS check_name, COUNT(*) AS n FROM funding_rounds
WHERE rtrim(source_url, '/') IN ('https://www.calcalistech.com/ctechnews/article/rq8lzbs4c', 'https://www.calcalistech.com/ctechnews/article/rkzb4e24bl') OR verify_sources LIKE '%rq8lzbs4c%';
SELECT 'no_main_source' AS check_name, COUNT(*) AS n FROM funding_rounds
WHERE source_url IS NULL OR source_url = '';
-- Changed rounds (the list is now among the other sources) must not list their new main source twice.
-- (Rounds "confirmed in source" by funding history list their own source by design; they are not counted.)
SELECT 'promoted_source_twice' AS check_name, COUNT(*) AS n FROM funding_rounds f
WHERE f.verify_sources LIKE '%rq8lzbs4c%' AND json_valid(f.verify_sources)
  AND EXISTS (SELECT 1 FROM json_each(f.verify_sources) j WHERE j.value = f.source_url);
SELECT 'roundup_only' AS check_name, COUNT(*) AS n FROM funding_rounds
WHERE rtrim(source_url, '/') IN ('https://www.calcalistech.com/ctechnews/article/rq8lzbs4c', 'https://www.calcalistech.com/ctechnews/article/rkzb4e24bl') AND (verify_sources IS NULL OR verify_sources IN ('', '[]'));
SELECT 'apptor_453' AS check_name, id, source_url, verify_sources FROM funding_rounds WHERE id = 453;
