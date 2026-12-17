-- Merge the investor "Goldman" (1417) into "Goldman Sachs" (147), as scripts/merge-investors.ts does (17 Dec 2026).
-- Every round link is kept: a round with both keeps one Goldman Sachs link, with the lead flag and every source URL;
-- any other link moves to Goldman Sachs. The name "Goldman" keeps resolving to Goldman Sachs (investor_aliases).
-- Every statement checks that both rows are still these two (id AND slug); safe to run twice (the second run does nothing).

-- 1. Same round: the Goldman Sachs link takes the lead flag ...
UPDATE round_investors SET is_lead = 1
WHERE investor_id = 147 AND is_lead = 0
  AND round_id IN (SELECT round_id FROM round_investors WHERE investor_id = 1417 AND is_lead = 1)
  AND EXISTS (SELECT 1 FROM investors WHERE id = 147 AND slug = 'goldman-sachs')
  AND EXISTS (SELECT 1 FROM investors WHERE id = 1417 AND slug = 'goldman');

-- ... and every source URL of both links (a link with no URLs list cites the round's own source).
UPDATE round_investors SET source_urls = (
    SELECT json_group_array(value) FROM (
      SELECT value FROM json_each(COALESCE(round_investors.source_urls, (SELECT json_array(r.source_url) FROM funding_rounds r WHERE r.id = round_investors.round_id AND r.source_url IS NOT NULL), '[]'))
      UNION
      SELECT value FROM json_each((SELECT d.source_urls FROM round_investors d WHERE d.investor_id = 1417 AND d.round_id = round_investors.round_id))
    )
  )
WHERE investor_id = 147
  AND round_id IN (SELECT round_id FROM round_investors WHERE investor_id = 1417 AND source_urls IS NOT NULL)
  AND EXISTS (SELECT 1 FROM investors WHERE id = 147 AND slug = 'goldman-sachs')
  AND EXISTS (SELECT 1 FROM investors WHERE id = 1417 AND slug = 'goldman');

UPDATE round_investors SET source_count = json_array_length(source_urls)
WHERE investor_id = 147 AND source_urls IS NOT NULL
  AND round_id IN (SELECT round_id FROM round_investors WHERE investor_id = 1417)
  AND EXISTS (SELECT 1 FROM investors WHERE id = 1417 AND slug = 'goldman');

-- 2. Same round: the Goldman link is now redundant.
DELETE FROM round_investors
WHERE investor_id = 1417
  AND round_id IN (SELECT round_id FROM round_investors WHERE investor_id = 147)
  AND EXISTS (SELECT 1 FROM investors WHERE id = 147 AND slug = 'goldman-sachs')
  AND EXISTS (SELECT 1 FROM investors WHERE id = 1417 AND slug = 'goldman');

-- 3. Any other round: the link moves to Goldman Sachs.
UPDATE round_investors SET investor_id = 147
WHERE investor_id = 1417
  AND EXISTS (SELECT 1 FROM investors WHERE id = 147 AND slug = 'goldman-sachs')
  AND EXISTS (SELECT 1 FROM investors WHERE id = 1417 AND slug = 'goldman');

-- 4. Portfolio links (expected none): a duplicate company goes, the rest move.
DELETE FROM investor_portfolio
WHERE investor_id = 1417 AND company_id IN (SELECT company_id FROM investor_portfolio WHERE investor_id = 147)
  AND EXISTS (SELECT 1 FROM investors WHERE id = 147 AND slug = 'goldman-sachs');
UPDATE investor_portfolio SET investor_id = 147
WHERE investor_id = 1417 AND EXISTS (SELECT 1 FROM investors WHERE id = 147 AND slug = 'goldman-sachs');

-- 5. The name keeps resolving: aliases of 1417 move, and "Goldman" itself becomes an alias of Goldman Sachs.
UPDATE investor_aliases SET investor_id = 147
WHERE investor_id = 1417 AND EXISTS (SELECT 1 FROM investors WHERE id = 147 AND slug = 'goldman-sachs');
INSERT INTO investor_aliases (alias_key, alias_name, investor_id, reason, created_at)
SELECT 'goldman', 'Goldman', 147, 'merge 2026-12-17', '2026-12-17T12:00:00.000Z'
WHERE EXISTS (SELECT 1 FROM investors WHERE id = 147 AND slug = 'goldman-sachs')
ON CONFLICT(alias_key) DO UPDATE SET investor_id = excluded.investor_id;

-- 6. The merged-away record (now without links), as merge-investors.ts does.
DELETE FROM portfolio_skips WHERE investor_id = 1417 AND EXISTS (SELECT 1 FROM investors WHERE id = 1417 AND slug = 'goldman');
DELETE FROM investors
WHERE id = 1417 AND slug = 'goldman'
  AND NOT EXISTS (SELECT 1 FROM round_investors WHERE investor_id = 1417)
  AND NOT EXISTS (SELECT 1 FROM investor_portfolio WHERE investor_id = 1417)
  AND NOT EXISTS (SELECT 1 FROM investor_aliases WHERE investor_id = 1417);
