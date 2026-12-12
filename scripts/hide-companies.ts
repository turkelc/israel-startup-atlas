/**
 * Hides companies that are not Israeli startups but came in through fund portfolios (an Israeli
 * office on their contact page counted as evidence). Hidden, not deleted.
 * Run once:  npx tsx scripts/hide-companies.ts
 */
import { sqlite } from "@/db";

const NOT_ISRAELI = [
  "PsiQuantum", "Airtable", "Formlabs", "Cloudera", "Remitly", "1Password", "Palo Alto Networks", "Paychex", "Cisco",
  "Mozilla Firefox", "GitHub", "Commvault Systems, Inc.", "Exotec", "Nauto", "MotorK", "Intent HQ", "Tripledot Games", "Wandera",
];
const JUNK = ["HD"];

const hide = sqlite.prepare("UPDATE companies SET hidden_reason = ? WHERE name = ? AND hidden_reason IS NULL");
let n = 0;
for (const name of NOT_ISRAELI) n += hide.run("not an Israeli company", name).changes;
for (const name of JUNK) n += hide.run("not a company", name).changes;
console.log(`${n} companies hidden`);
