-- Read-only. What apply.sql changes: Swarmly (company 1000, exits 190 192 194 195) and Vetric (company 1002, exits 193 196).
SELECT 'company' AS what, id, slug, name, hidden_reason, status FROM companies WHERE id IN (1000, 1002) ORDER BY id;

SELECT 'exit' AS what, id, target_company_id, acquirer_name, announced_date, price_usd, exit_type, source_url, other_sources
FROM acquisitions WHERE target_company_id IN (1000, 1002) ORDER BY target_company_id, id;

-- Expect: Swarmly 1000 visible (hidden_reason empty) with 4 exits; Vetric 1002 with exit 193 'Cellebrite' and 196 'סלברייט',
-- both 60000000 on 2026-12-16, other_sources empty. If a row is missing or differs, stop.
