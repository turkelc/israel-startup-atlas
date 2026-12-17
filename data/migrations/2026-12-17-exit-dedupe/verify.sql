-- Read-only. After apply.sql.
SELECT 'swarmly_hidden' AS check_name, (SELECT hidden_reason IS NOT NULL FROM companies WHERE id = 1000 AND slug = 'swarmly') AS value; -- 1
SELECT 'swarmly_exits_kept', COUNT(*) FROM acquisitions WHERE target_company_id = 1000;                                              -- 4
SELECT 'vetric_exits', COUNT(*) FROM acquisitions WHERE target_company_id = 1002;                                                    -- 1
SELECT 'vetric_exit', id, acquirer_name, price_usd, source_url, other_sources FROM acquisitions WHERE target_company_id = 1002;
-- 193 | Cellebrite | 60000000 | https://www.globes.co.il/news/article.aspx?did=1001567749#utm_source=RSS
--     | ["https://news.google.com/rss/articles/CBMijAFBVV95cUxQallHVldISGkxSmM5b0tiYVhPVGR2RWYtTFdQeEhTajJrZ3Z5RjM5OUVKYmlBVXdPRHRWVzAtOG9XQ0haNEh0d2g4SXFKanYxS0txWlp0M3VEUDVMazdtYWpTUHFlZVlfYV81bXFaOE1PWnBfNFVyM1NpY21ZaGxvLU9YMExiRHptQ2pmZA?oc=5"]
SELECT 'vetric_company', status, valuation_source, latest_valuation_usd FROM companies WHERE id = 1002;                             -- Acquired | Acquisition by Cellebrite | 60000000
