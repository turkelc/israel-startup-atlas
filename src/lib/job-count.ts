/**
 * One definition of the "Israeli job openings" KPI, shared by Overview, Jobs and the data-quality check:
 * jobs of visible (not hidden) companies whose location is in Israel.
 */
export function visibleJobs<T extends { companyId: number }>(jobs: T[], visibleCompanyIds: Set<number>): T[] {
  return jobs.filter((j) => visibleCompanyIds.has(j.companyId));
}
export function israeliJobCount<T extends { isIsrael: number | null }>(jobs: T[]): number {
  return jobs.filter((j) => j.isIsrael === 1).length;
}
