-- A roundup list is not a round's main source once an announcement article reports the round (Cem, 15 Dec 2026).
-- For rounds whose main source is a CTech 2026 list and which have another source of their own: the first such
-- article becomes the main source; the list moves to the end of verify_sources. Nothing is deleted.
-- One statement, idempotent: once changed, a round's main source is no longer a list and is not matched again.
-- SQLite evaluates every SET expression on the old row, so source_url below is the list being moved.
UPDATE funding_rounds
SET source_url = (SELECT j.value FROM json_each(funding_rounds.verify_sources) j
                   WHERE j.type = 'text' AND j.value LIKE 'http%' AND rtrim(j.value, '/') NOT IN ('https://www.calcalistech.com/ctechnews/article/rq8lzbs4c', 'https://www.calcalistech.com/ctechnews/article/rkzb4e24bl')
                   ORDER BY j.key LIMIT 1),
    verify_sources = json_insert(
      (SELECT json_group_array(v) FROM (
         SELECT j.value AS v FROM json_each(funding_rounds.verify_sources) j
          WHERE j.key <> (SELECT k.key FROM json_each(funding_rounds.verify_sources) k
                           WHERE k.type = 'text' AND k.value LIKE 'http%' AND rtrim(k.value, '/') NOT IN ('https://www.calcalistech.com/ctechnews/article/rq8lzbs4c', 'https://www.calcalistech.com/ctechnews/article/rkzb4e24bl')
                           ORDER BY k.key LIMIT 1)
          ORDER BY j.key)),
      '$[#]', funding_rounds.source_url)
WHERE rtrim(source_url, '/') IN ('https://www.calcalistech.com/ctechnews/article/rq8lzbs4c', 'https://www.calcalistech.com/ctechnews/article/rkzb4e24bl') AND json_valid(verify_sources)
  AND EXISTS (SELECT 1 FROM json_each(funding_rounds.verify_sources) j
               WHERE j.type = 'text' AND j.value LIKE 'http%' AND rtrim(j.value, '/') NOT IN ('https://www.calcalistech.com/ctechnews/article/rq8lzbs4c', 'https://www.calcalistech.com/ctechnews/article/rkzb4e24bl'));
