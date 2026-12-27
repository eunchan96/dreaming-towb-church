/** 공개 주보 화면의 한 호: 주일 주보와 특별 순서지(임직감사예배 등)를 한 줄로 이어 본다. */
export type BulletinSummary = { id: string; service_date: string; issue_number: number; special_name?: string | null };
export type ProgramSummary = { slug: string; title: string; service_date: string };
export type Issue =
  | ({ kind: "bulletin"; key: string } & BulletinSummary)
  | ({ kind: "special"; key: string } & ProgramSummary);

export const issueHref = (issue: Issue) => issue.kind === "special" ? `/bulletins/special/${issue.slug}` : `/bulletins/${issue.service_date}`;

/**
 * 최신순으로 합친다. 같은 날이면 주일 예배(주보) 다음에 드린 특별 순서지가 더 최신이다: 읽는 순서는 주보 → 순서지.
 * @param bulletins 지금까지 불러온 주보(최신순)
 * @param hasMore 주보를 더 불러올 수 있으면 true: 불러온 범위보다 오래된 순서지는 아직 끼우지 않는다(순서가 어긋나지 않게).
 * @param keep 지금 보고 있는 순서지 키: 범위 밖이어도 목록에 남긴다.
 */
export function mergeIssues(bulletins: readonly BulletinSummary[], programs: readonly ProgramSummary[], hasMore = false, keep?: string): Issue[] {
  const oldest = bulletins.at(-1)?.service_date;
  const issues: Issue[] = [
    ...bulletins.map(row => ({ ...row, kind: "bulletin" as const, key: row.id })),
    ...programs.filter(row => !hasMore || !oldest || row.service_date >= oldest || row.slug === keep).map(row => ({ ...row, kind: "special" as const, key: row.slug })),
  ];
  return issues.sort((a, b) => b.service_date.localeCompare(a.service_date) || Number(b.kind === "special") - Number(a.kind === "special") || a.key.localeCompare(b.key));
}
