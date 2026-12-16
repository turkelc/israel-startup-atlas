-- After apply.sql. Expect 8 rows, each with the hidden_reason from apply.sql.
SELECT id, slug, hidden_reason FROM companies WHERE id IN (623, 993, 994, 995, 996, 997, 998, 999) ORDER BY id;

-- Expect 0: none of the 8 is visible.
SELECT COUNT(*) AS still_visible FROM companies WHERE id IN (623, 993, 994, 995, 996, 997, 998, 999) AND hidden_reason IS NULL;

-- Expect the same numbers as preview.sql: nothing was deleted.
SELECT
  (SELECT COUNT(*) FROM funding_rounds WHERE company_id IN (623, 993, 994, 995, 996, 997, 998, 999)) AS rounds,
  (SELECT COUNT(*) FROM acquisitions WHERE target_company_id IN (623, 993, 994, 995, 996, 997, 998, 999)) AS exits,
  (SELECT COUNT(*) FROM job_postings WHERE company_id IN (623, 993, 994, 995, 996, 997, 998, 999)) AS jobs;

-- Expect 2 visible rows: ShopperAI and Irregular stay.
SELECT id, slug, hidden_reason FROM companies WHERE slug IN ('shopperai', 'irregular');
