# QuamCore logo (19 Dec 2026)

**Status: not applied yet.** Branch `rounds-news-quality`. No schema change.

## Why QuamCore showed no logo
QuamCore did have a logo stored. It was invisible:
- **What is stored:** `https://www.quamcore.com/wp-content/uploads/2025/01/fav.svg`.
- **The file:** an SVG drawn only in white (`fill: #fff`) on a transparent background, made for a dark browser tab.
- **On the site:** the Atlas draws every logo on a white tile, so the tile looked empty.
- **No fallback:** the site's `icon`, `apple-touch-icon` and `/favicon.ico` all serve that same file.

**The pipeline bug:** the logo step (`src/lib/logo.ts`) accepted any image that loads and is larger than 200 bytes. It
never asked whether the image can be seen on white.

**The fix in the PR:** `svgInvisibleOnWhite()` rejects an SVG whose fills and strokes are all white or none. When a
candidate is rejected, the step tries the next one, `/favicon.ico`, and otherwise stores `''`, so the company's
initials show. These are not rejected:
- an SVG with no colours (black by default);
- any other colour;
- a gradient;
- an embedded image.

## How many logos it affects
I fetched all 50 SVG logos of the companies the live site lists (`/api/companies`, 19 Dec). Only QuamCore's is
white-only.

## Run
```sh
turso db shell israel-startup-atlas < data/migrations/2026-12-19-quamcore-logo/preview.sql
turso db shell israel-startup-atlas < data/migrations/2026-12-19-quamcore-logo/apply.sql
turso db shell israel-startup-atlas < data/migrations/2026-12-19-quamcore-logo/verify.sql
```
`apply.sql` sets `logo_url = ''` on one row (id 899, slug `quamcore`), only while it still holds that URL. That is
what the fixed step stores for this site.

Why not NULL: NULL would make the nightly fetch the logo again. Before the merge, the old code would store the white
icon again.
