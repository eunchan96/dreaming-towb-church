import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeIssues, issueHref } from '../lib/public-issues.ts';

const b = (date, n) => ({ id: `b-${date}`, service_date: date, issue_number: n });
const p = (date, slug) => ({ slug, title: '특별', service_date: date });
const keys = list => list.map(i => i.key);

test('아직 그날 주보가 없으면 특별 순서지가 가장 최신이다', () => {
  const list = mergeIssues([b('2026-11-29', 48), b('2026-11-22', 47)], [p('2026-12-06', 'ordination')]);
  assert.deepEqual(keys(list), ['ordination', 'b-2026-11-29', 'b-2026-11-22']);
});

test('같은 날이면 특별 순서지가 더 최신이다(주보 → 순서지 순서)', () => {
  const list = mergeIssues([b('2026-12-06', 49), b('2026-11-29', 48)], [p('2026-12-06', 'ordination')]);
  assert.deepEqual(keys(list), ['ordination', 'b-2026-12-06', 'b-2026-11-29']);
});

test('날짜 사이의 순서지는 제자리에 끼운다', () => {
  const list = mergeIssues([b('2026-12-13', 50), b('2026-11-29', 48)], [p('2026-12-06', 'ordination')]);
  assert.deepEqual(keys(list), ['b-2026-12-13', 'ordination', 'b-2026-11-29']);
});

test('더 불러올 주보가 있으면 범위 밖의 오래된 순서지는 미루되, 보고 있는 것은 남긴다', () => {
  const programs = [p('2025-01-05', 'old')];
  assert.deepEqual(keys(mergeIssues([b('2026-11-29', 48)], programs, true)), ['b-2026-11-29']);
  assert.deepEqual(keys(mergeIssues([b('2026-11-29', 48)], programs, true, 'old')), ['b-2026-11-29', 'old']);
  assert.deepEqual(keys(mergeIssues([b('2026-11-29', 48)], programs, false)), ['b-2026-11-29', 'old']);
});

test('주소: 순서지는 특별 순서지 주소, 주보는 날짜 주소', () => {
  const [special, bulletin] = mergeIssues([b('2026-11-29', 48)], [p('2026-12-06', 'ordination')]);
  assert.equal(issueHref(special), '/bulletins/special/ordination');
  assert.equal(issueHref(bulletin), '/bulletins/2026-11-29');
});
