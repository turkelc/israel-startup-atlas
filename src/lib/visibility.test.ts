import { test } from "node:test";
import assert from "node:assert/strict";
import { ofVisibleCompanies, visibleCompanyIds } from "./visibility";

test("rows of hidden companies are left out; unlinked rows stay", () => {
  const ids = visibleCompanyIds([
    { id: 1, hiddenReason: null },
    { id: 2, hiddenReason: "not a startup" },
  ]);
  const exits = [
    { id: 10, targetCompanyId: 1 },
    { id: 11, targetCompanyId: 2 }, // e.g. Netafim: hidden company, record kept but not listed
    { id: 12, targetCompanyId: null },
  ];
  assert.deepEqual(ofVisibleCompanies(exits, (a) => a.targetCompanyId, ids).map((a) => a.id), [10, 12]);
  const rounds = [{ id: 1, companyId: 2 }, { id: 2, companyId: 1 }];
  assert.deepEqual(ofVisibleCompanies(rounds, (r) => r.companyId, ids).map((r) => r.id), [2]);
});
