-- Exit duplicates of 16 Dec 2026. Needs schema.sql first (acquisitions.other_sources).
-- Every statement checks the rows by id AND slug / target / buyer name: safe to run twice. Nothing is lost:
-- Swarmly and its exits stay in the database (hidden); Vetric's Hebrew report becomes a source of the kept exit.

-- 1. Swarmly: a Cypriot drone maker, not an Israeli company. Hidden with its 4 exits (a hidden company's exits are not
--    listed or counted anywhere). The exits stay as they are.
UPDATE companies SET hidden_reason = 'not an Israeli company: Cypriot drone maker (the "Israeli" in the headline is the buyer)',
  updated_at = '2026-12-17T12:00:00.000Z'
WHERE id = 1000 AND slug = 'swarmly' AND hidden_reason IS NULL;

-- 2. Vetric: exit 196 (buyer 'סלברייט', Globes' Hebrew article) is the same deal as exit 193 (Cellebrite, Google News link).
--    193 is kept with the buyer name 'Cellebrite'. The publisher's page becomes the main source, as the code does
--    (ingest.ingestExit); the Google News link is kept in other_sources.
UPDATE acquisitions
SET other_sources = (
      SELECT json_group_array(u) FROM (
        SELECT value AS u FROM json_each(COALESCE(acquisitions.other_sources, '[]'))
        UNION SELECT acquisitions.source_url
        UNION SELECT value FROM json_each(COALESCE((SELECT other_sources FROM acquisitions d WHERE d.id = 196), '[]'))
      ) WHERE u IS NOT NULL AND u <> (SELECT source_url FROM acquisitions d WHERE d.id = 196)
    ),
    source_url = (SELECT source_url FROM acquisitions d WHERE d.id = 196),
    price_usd = COALESCE(price_usd, (SELECT price_usd FROM acquisitions d WHERE d.id = 196))
WHERE id = 193 AND target_company_id = 1002 AND acquirer_name = 'Cellebrite'
  AND EXISTS (SELECT 1 FROM acquisitions d WHERE d.id = 196 AND d.target_company_id = 1002 AND d.acquirer_name = 'סלברייט');

DELETE FROM acquisitions
WHERE id = 196 AND target_company_id = 1002 AND acquirer_name = 'סלברייט'
  AND EXISTS (SELECT 1 FROM acquisitions k WHERE k.id = 193 AND k.target_company_id = 1002 AND k.source_url = 'https://www.globes.co.il/news/article.aspx?did=1001567749#utm_source=RSS');

-- The company's derived fields (status Acquired, valuation from the Cellebrite exit, $60M) do not change: exit 193 has the
-- same date and price, and its buyer name stays 'Cellebrite'.
