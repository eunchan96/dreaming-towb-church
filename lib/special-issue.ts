/** 평일 특별 예배 주보(성탄감사예배 등)는 호수 대신 이름을 보이고, 호수를 쓰지 않는다. */
export const issueLabel = (issueNumber: number, specialName?: string | null) => specialName?.trim() || `${issueNumber}호`;

export function nextIssueNumber(rows: readonly { issueNumber: number; specialName?: string | null }[]) {
  return Math.max(0, ...rows.filter(row => !row.specialName?.trim()).map(row => row.issueNumber)) + 1;
}

/**
 * 새 주보가 따라갈 "지난 주보". 예배 순서·표지 등은 마지막 일반 주보에서,
 * fromLatest 항목(좋은 소식, 섬기는 이들)은 날짜상 가장 최근 주보에서 가져온다.
 */
export function previousBulletin<I, B extends { serviceDate: string; specialName?: string | null; items: I[] }>(
  rows: readonly B[], date: string, fromLatest: (item: I) => boolean,
): B | undefined {
  const before = rows.filter(row => row.serviceDate < date).sort((a, b) => b.serviceDate.localeCompare(a.serviceDate));
  const latest = before[0], regular = before.find(row => !row.specialName?.trim()) ?? latest;
  if (!latest || latest === regular) return latest;
  const fresh = latest.items.filter(fromLatest);
  const at = regular.items.findIndex(fromLatest);
  const kept = regular.items.filter(item => !fromLatest(item));
  kept.splice(at < 0 ? kept.length : regular.items.slice(0, at).filter(item => !fromLatest(item)).length, 0, ...fresh);
  return { ...regular, serviceDate: latest.serviceDate, items: kept };
}
