/**
 * A hidden company (hidden_reason set) is hidden everywhere: its rounds, exits and investor links are left out of
 * every list and total, not only the company list. Pure helpers, shared by the page queries.
 */
export function visibleCompanyIds(companies: { id: number; hiddenReason: string | null }[]): Set<number> {
  return new Set(companies.filter((c) => !c.hiddenReason).map((c) => c.id));
}

/** Rows that belong to a visible company. A row linked to no company at all (e.g. an exit with no target id) stays. */
export function ofVisibleCompanies<T>(rows: T[], companyId: (row: T) => number | null | undefined, visible: Set<number>): T[] {
  return rows.filter((r) => {
    const id = companyId(r);
    return id == null || visible.has(id);
  });
}
