-- Verify. Expect: goldman_rows 0, goldman_links 0; alias 'goldman' -> 147; round 407 has one Goldman Sachs link, lead.
SELECT
  (SELECT COUNT(*) FROM investors WHERE id = 1417 OR slug = 'goldman') AS goldman_rows,
  (SELECT COUNT(*) FROM round_investors WHERE investor_id = 1417) AS goldman_links,
  (SELECT investor_id FROM investor_aliases WHERE alias_key = 'goldman') AS alias_goldman_to;

SELECT ri.round_id, i.id, i.name, ri.is_lead, ri.source_count, ri.source_urls
FROM round_investors ri JOIN investors i ON i.id = ri.investor_id
WHERE ri.round_id = 407 ORDER BY i.name;

-- Goldman Sachs's round links: the preview's goldman_sachs_round_links plus the moved ones (none expected).
SELECT COUNT(*) AS goldman_sachs_round_links FROM round_investors WHERE investor_id = 147;
