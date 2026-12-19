-- QuamCore's stored logo is an SVG drawn only in white (fill #fff on a transparent background): on the site's white
-- logo tile it shows nothing. The site declares no other icon (icon, apple-touch-icon and /favicon.ico are the same
-- file), so the company gets what the fixed logo step stores for a site without a usable logo: '' (the initials show).
-- One row; checked by id, slug and the current URL, so it is safe to run twice. Nothing is deleted.
UPDATE companies SET logo_url = ''
WHERE id = 899 AND slug = 'quamcore' AND logo_url = 'https://www.quamcore.com/wp-content/uploads/2025/01/fav.svg';
