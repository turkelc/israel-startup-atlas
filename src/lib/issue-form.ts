// "Report an issue" links to the Google Form created by the operations sheet (Admin → Create data issue form).
// ISSUE_FORM_PREFILL (Vercel) is the form's prefilled link with {id} and {name} placeholders. Anything that is
// not a Google Form link with exactly one of each is ignored, and the links are hidden.
const TEMPLATE = /^https:\/\/docs\.google\.com\/forms\/d\/e\/[A-Za-z0-9_-]+\/viewform\?[A-Za-z0-9_.=&%{}+-]*$/;

export function issueFormTemplate(value: string | undefined = process.env.ISSUE_FORM_PREFILL): string | null {
  const t = (value ?? "").trim();
  if (!TEMPLATE.test(t)) return null;
  if (t.split("{id}").length !== 2 || t.split("{name}").length !== 2) return null;
  if (t.replace("{id}", "").replace("{name}", "").match(/[{}]/)) return null;
  return t;
}

export function issueFormUrl(template: string | null, id: number, name: string): string | null {
  if (!template || !Number.isInteger(id) || id <= 0) return null;
  return template.replace("{id}", String(id)).replace("{name}", encodeURIComponent(name));
}
