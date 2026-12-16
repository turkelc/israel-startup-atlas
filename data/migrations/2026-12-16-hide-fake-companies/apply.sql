-- Hide 8 companies created from headline descriptions, a foreign company and a fund (16 Dec 2026). Nothing is deleted.
-- Every statement matches id AND slug and touches only a row whose hidden_reason is empty: safe to run twice.
UPDATE companies SET hidden_reason = 'not a company: description from a headline, the company is not named', updated_at = '2026-12-16T12:00:00.000Z'
WHERE hidden_reason IS NULL AND (id, slug) IN (VALUES (993, 'former-israeli-intelligence-researchers'), (994, 'former-idf-cyber-officers'),
  (996, 'arrow-3-and-barak-mx-motor-maker'), (997, 'former-coinbase-executives'), (999, 'former-nexar-ai-researchers'));

UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = '2026-12-16T12:00:00.000Z'
WHERE hidden_reason IS NULL AND id = 998 AND slug = 'anthropic';

UPDATE companies SET hidden_reason = 'not a startup: fund raise of the investor R-Squared Ventures (investors.id 1064)', updated_at = '2026-12-16T12:00:00.000Z'
WHERE hidden_reason IS NULL AND id = 995 AND slug = 'r-squared';

UPDATE companies SET hidden_reason = 'duplicate of Oak (companies.id 360): the portfolio crawler took the tagline as the name', updated_at = '2026-12-16T12:00:00.000Z'
WHERE hidden_reason IS NULL AND id = 623 AND slug = 'the-ai-native-identity-operating-system';
