-- Read-only. 19 Dec 2026. After the job-quality merge, the nightly jobs sync removed 88 of the 92 listed rows by
-- itself (public export of 19 Dec, 13:12 UTC). Four are left: Tenna (231) "Join Us!" and LayerX (301) "Life At
-- Akamai" x2 and "Workplace Diversity". The new check rejects all four, so their companies have not synced
-- successfully since the merge. This shows why.

-- 1. Each company's job sync runs since the merge, newest first (outcome: ok | empty | failed | no_source).
SELECT r.company_id, c.slug, r.started_at, r.source, r.outcome, r.jobs_found, r.note
FROM job_sync_runs r JOIN companies c ON c.id = r.company_id
WHERE r.company_id IN (231, 301) AND r.started_at >= '2026-12-18'
ORDER BY r.company_id, r.started_at DESC;

-- 2. Their current job source and last success.
SELECT s.company_id, c.slug, s.source, s.outcome, s.jobs_found, s.last_attempt_at, s.last_success_at, s.note, c.ats_provider, c.ats_board_token
FROM job_sync_status s JOIN companies c ON c.id = s.company_id
WHERE s.company_id IN (231, 301);

-- 3. The four rows themselves (still listed on the site).
SELECT company_id, id, ats_provider, title, apply_url, synced_at
FROM job_postings
WHERE company_id IN (231, 301) AND ats_provider = 'web'
  AND title IN ('Join Us!', 'Life At Akamai', 'Workplace Diversity')
ORDER BY company_id, id;
