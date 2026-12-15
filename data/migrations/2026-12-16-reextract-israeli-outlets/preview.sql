-- Read-only. Headlines from Israeli outlets since 1 December that the model closed as "not a deal" and that
-- matched no company: the ones the old prompt dropped because the headline did not say "Israeli" (ShopperAI).
SELECT id, published_at, source, title
FROM news_signals
WHERE extracted_at IS NOT NULL
  AND signal_type = 'Ecosystem'
  AND matched_company_id IS NULL
  AND published_at >= '2026-12-01'
  AND source IN ('CTech', 'Calcalist', 'Globes', 'Globes Tech RSS', 'The Times of Israel', 'Times of Israel', 'Geektime', 'Haaretz', 'The Jerusalem Post', 'Ynetnews')
  AND (title LIKE '%raise%' OR title LIKE '%funding%' OR title LIKE '%acquir%' OR title LIKE '%Series%' OR title LIKE '%seed%')
ORDER BY published_at DESC;
