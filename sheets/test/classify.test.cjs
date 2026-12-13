// Growth Signals core: job classification (the same file Apps Script runs).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const C = require("../src/core/classify.js");
const D = require("../src/core/defaults.js");

const rules = D.rules().classification;
const prepared = C.prepareRules(rules);
const cls = (title, department) => C.classifyJob({ title, department }, prepared);

test("rule priority resolves ambiguous titles", () => {
  assert.equal(cls("Sales Engineer, Carolinas").function, "Sales & BD");
  assert.equal(cls("Solutions Architect - West").function, "Customer Success");
  assert.equal(cls("Product Marketing Manager").function, "Marketing & Growth");
  assert.equal(cls("Senior Data Scientist").function, "Data & AI");
  assert.equal(cls("Senior Backend Engineer").function, "Engineering");
  assert.equal(cls("Talent Acquisition Partner").function, "HR & Recruitment");
  assert.equal(cls("Commission Analyst").function, "Finance");
  assert.equal(cls("Account Executive, UK").function, "Sales & BD");
});

test("the ATS department beats generic title keywords, but not specific title rules", () => {
  assert.equal(cls("Team Lead", "Customer Success").function, "Customer Success", "department rule (27) beats generic 'team lead' (70)");
  assert.equal(cls("Sales Engineer", "Engineering").function, "Sales & BD", "specific title rule (10) beats the department (31)");
});

test("non-job titles are excluded", () => {
  for (const t of ["Career", "Careers", " Open positions ", "PT Jobs", "Join us"]) assert.equal(cls(t).excluded, true, t);
  assert.equal(cls("Career Development Manager").excluded, false, "only the exact title is excluded");
});

test("executive roles: C-level and VP, with noise filtered out", () => {
  const vpm = cls("VP Marketing");
  assert.equal(vpm.function, "Executive & Leadership");
  assert.deepEqual([vpm.exec.level, vpm.exec.area], ["VP", "Marketing & Growth"]);
  assert.deepEqual([cls("Chief Technology Officer").exec.level, cls("Chief Technology Officer").exec.area], ["C-level", "Other / Unclassified"]);
  assert.equal(cls("CTO").exec.area, "Engineering");
  assert.equal(cls("VP People").exec.area, "HR & Recruitment");
  assert.equal(cls("Regional VP Sales, West").exec.area, "Sales & BD");
  for (const t of ["Chief of Staff", "Chief Meteorologist", "CTO Operations Engineer", "Executive Assistant to the CEO", "Sales Development Representative", "Solutions Architect, CTO Office", "Member Of Technical Staff, CTO Office", "CTO Office Team Member", "Deputy Chief Compliance Officer - Regulatory"]) {
    assert.equal(cls(t).exec, null, t);
  }
  assert.equal(cls("Chief of Staff").function, "Operations");
});

test("unclassified titles and coverage / accuracy statistics", () => {
  assert.equal(cls("Dispatcher").function, "Operations");
  assert.equal(cls("Expansion (Launch)").function, "Sales & BD");
  assert.equal(cls("Zookeeper").function, C.OTHER);
  const results = ["Career", "Zookeeper", "Backend Engineer", "Account Executive"].map((t) => cls(t));
  assert.deepEqual(C.classificationStats(results), { total: 4, excluded: 1, jobs: 3, classified: 2, unclassified: 1, coverage: 0.667 });
  const acc = C.accuracy([{ title: "Backend Engineer", expected: "Engineering" }, { title: "Zookeeper", expected: "Operations" }], rules);
  assert.equal(acc.accuracy, 0.5);
  assert.deepEqual(acc.wrong.map((w) => w.title), ["Zookeeper"]);
});

test("patterns: word boundaries, wildcard endings, inner wildcard, exact", () => {
  const m = C.compilePattern("hr|recruit*|chief * officer|^jobs$");
  assert.equal(m("HR Manager"), true);
  assert.equal(m("Three"), false, "no match inside a word");
  assert.equal(m("Recruiting Coordinator"), true);
  assert.equal(m("Chief Revenue Officer"), true);
  assert.equal(m("Jobs"), true);
  assert.equal(m("Jobs in Tel Aviv"), false);
  assert.equal(m(" JOBS "), true, "exact match ignores case and outer spaces");
});

test("no default pattern or signal starts with '=' (Google Sheets would store it as a formula)", () => {
  const d = D.rules();
  for (const r of d.classification) assert.ok(!/^\s*[=+@]/.test(r.pattern), r.id);
  for (const k of Object.keys(d.groups)) for (const g of d.groups[k]) assert.ok(!/^\s*[=+@]/.test(g.signal), k + "/" + g.id);
});

test("inactive rules are ignored and priority ties are broken by id (deterministic)", () => {
  const custom = [
    { id: "B", priority: 5, type: "function", target: "Finance", pattern: "analyst" },
    { id: "A", priority: 5, type: "function", target: "Data & AI", pattern: "analyst" },
    { id: "Z", priority: 1, type: "function", target: "Product", pattern: "analyst", active: false },
  ];
  assert.equal(C.classifyJob({ title: "Analyst" }, C.prepareRules(custom)).function, "Data & AI");
});
