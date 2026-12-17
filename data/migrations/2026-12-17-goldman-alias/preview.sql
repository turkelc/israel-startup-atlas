-- Preview (read only). Expect 2 investor rows: 147 goldman-sachs "Goldman Sachs", 1417 goldman "Goldman".
SELECT id, slug, name, type FROM investors WHERE (id, slug) IN (VALUES (147, 'goldman-sachs'), (1417, 'goldman')) ORDER BY id;

-- Every round link of "Goldman" (1417), and whether Goldman Sachs (147) is in the same round. Expect round 407 (Cyera,
-- Series G extension) with both, Goldman as lead; any other row is moved to Goldman Sachs.
SELECT ri.round_id, c.slug AS company, r.round_type, r.announced_date, ri.is_lead, ri.source_urls,
  (SELECT k.is_lead FROM round_investors k WHERE k.round_id = ri.round_id AND k.investor_id = 147) AS goldman_sachs_is_lead
FROM round_investors ri JOIN funding_rounds r ON r.id = ri.round_id JOIN companies c ON c.id = r.company_id
WHERE ri.investor_id = 1417 ORDER BY ri.round_id;

-- Other rows that point at 1417. Expect 0 portfolio links and 0 skips; aliases 0 or more.
SELECT
  (SELECT COUNT(*) FROM investor_portfolio WHERE investor_id = 1417) AS portfolio_links,
  (SELECT COUNT(*) FROM portfolio_skips WHERE investor_id = 1417) AS portfolio_skips,
  (SELECT COUNT(*) FROM investor_aliases WHERE investor_id = 1417) AS aliases_to_goldman,
  (SELECT COUNT(*) FROM investor_aliases WHERE alias_key = 'goldman') AS alias_goldman,
  (SELECT COUNT(*) FROM round_investors WHERE investor_id = 147) AS goldman_sachs_round_links;
