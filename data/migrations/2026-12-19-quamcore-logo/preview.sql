-- READ-ONLY. QuamCore (company 899, production id from /api/companies/quamcore on 19 Dec 2026).
-- Expect one row: logo_url = https://www.quamcore.com/wp-content/uploads/2025/01/fav.svg
SELECT id, slug, domain, logo_url FROM companies WHERE id = 899 AND slug = 'quamcore';
