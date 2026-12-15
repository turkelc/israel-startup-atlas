-- Sends the headlines listed by preview.sql back to the extraction queue (same WHERE clause). Nothing is deleted;
-- the next nightly run reads them again with the new prompt, newest first. Run only after the PR is deployed.
UPDATE news_signals
SET extracted_at = NULL
WHERE extracted_at IS NOT NULL
  AND signal_type = 'Ecosystem'
  AND matched_company_id IS NULL
  AND published_at >= '2026-12-01'
  AND source IN ('CTech', 'Calcalist', 'Globes', 'Globes Tech RSS', 'The Times of Israel', 'Times of Israel', 'Geektime', 'Haaretz', 'The Jerusalem Post', 'Ynetnews')
  AND (title LIKE '%raise%' OR title LIKE '%funding%' OR title LIKE '%acquir%' OR title LIKE '%Series%' OR title LIKE '%seed%');
