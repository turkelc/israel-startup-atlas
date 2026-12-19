-- READ-ONLY. After apply.sql. Expect logo_url = '' (empty), so /api/logo?d=quamcore.com answers 404 and the page shows "Q".
SELECT id, slug, quote(logo_url) AS logo_url FROM companies WHERE id = 899 AND slug = 'quamcore';
