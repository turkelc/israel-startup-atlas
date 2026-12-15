// The digest's "Subscribe" (home page, funding rounds page, footer link) opens the subscribe form created by the
// operations sheet (Admin → Create digest forms). DIGEST_FORM_URL (Vercel) is that form's public link. Anything that is not a plain
// Google Form link is ignored, and the button is hidden.
const FORM = /^https:\/\/docs\.google\.com\/forms\/d\/e\/[A-Za-z0-9_-]+\/viewform(\?[A-Za-z0-9_.=&%-]*)?$/;

export function digestFormUrl(value: string | undefined = process.env.DIGEST_FORM_URL): string | null {
  const t = (value ?? "").trim();
  return FORM.test(t) ? t : null;
}
