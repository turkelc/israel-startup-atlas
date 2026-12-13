import { test } from "node:test";
import assert from "node:assert/strict";
import { visibleJobs, israeliJobCount } from "./job-count";

test("Israeli job KPI counts only visible companies' Israeli jobs", () => {
  const jobs = [
    { companyId: 1, isIsrael: 1 },
    { companyId: 1, isIsrael: 0 },
    { companyId: 2, isIsrael: 1 }, // hidden company
    { companyId: 3, isIsrael: 1 },
  ];
  const visible = visibleJobs(jobs, new Set([1, 3]));
  assert.equal(visible.length, 3);
  assert.equal(israeliJobCount(visible), 2);
});
