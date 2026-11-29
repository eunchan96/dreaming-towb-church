import test from 'node:test';
import assert from 'node:assert/strict';
import { importBulletinXml, applyImport } from '../lib/word-import.ts';

import { sample, doc, p, tbl, tr, tc } from './word-import-fixture.mjs';

const fillOf = (result, title) => result.fills.find(f => f.title === title);

test('날짜·호수·표지 제목을 읽는다', () => {
  const r = importBulletinXml(sample);
  assert.equal(r.serviceDate, '2026-11-29');
  assert.equal(r.issueNumber, 48);
  assert.equal(fillOf(r, '표지').body, '하나님 앞에서\n대림절 제1주');
});

test('좋은 소식은 번호·꺾쇠 이름으로 나눈다(줄바꿈 유지)', () => {
  const r = importBulletinXml(sample);
  assert.equal(fillOf(r, '좋은 소식 · 환영').body, '주님의 이름으로 사랑하고 축복합니다.');
  assert.equal(fillOf(r, '좋은 소식 · 절기').body, '오늘은 대림절 첫 주입니다.');
  assert.equal(fillOf(r, '좋은 소식 · 광고').body, '첫째 줄\n둘째 줄');
  assert.equal(fillOf(r, '좋은 소식 · 헌금').body, '온라인 헌금계좌: 농협 000-0000 좋은교회\n온라인 건축헌금: 농협 111-1111 좋은교회');
});

test('기도·안내 표는 빈 칸을 건너뛰지 않고 날짜별로 맞춘다', () => {
  const r = importBulletinXml(sample);
  assert.deepEqual(fillOf(r, '좋은 소식 · 기도･안내').content.rows, [
    ['11/29', '김가나 집사', '1여선교회'], ['12/6', '', '2여선교회'], ['12/13', '이다라 집사', '3여선교회'],
  ]);
  assert.equal(fillOf(r, '좋은 소식 · 안내').body, '1층 남선교회 박마바 집사');
});

test('예배 순서: 표시·값·맡은 이를 읽고 빠진 기본 행은 끈 채로 둔다', () => {
  const content = fillOf(importBulletinXml(sample), '예배 순서').content;
  assert.equal(content.rows[0][0], '↑ 하나님은 영이시니 예배하는 자가 영과 진리로 예배할지로다 아멘');
  assert.deepEqual(content.rows[1], ['↑ 찬송', '은혜', '다 같이']);
  assert.deepEqual(content.rows[4], ['찬송', '79장', '다 같이']);
  assert.deepEqual(content.rows[5], ['기도 인도', '더 가까이', '김가나 집사']);
  const special = content.rows.findIndex(r => r[0] === '특송');
  assert.ok(special > 0 && content.disabledRows.includes(special));
  assert.deepEqual(content.rows[content.rows.length - 1], ['축도', '', '최선주 목사']);
  assert.deepEqual(content.fullRows, [0]);
  assert.equal(content.footer, '↑ 표시는 일어서서, 몸이 불편한 분은 앉아 계셔도 됩니다.');
});

test('예배 공지사항·봉사위원·섬기는 이들·묵상 가이드·토라·기도를 머리글로 나눈다', () => {
  const r = importBulletinXml(sample);
  assert.equal(fillOf(r, '예배 공지사항').body, '새벽예배 말씀: 요한복음 12장\n금요예배 말씀: 에스라 7장');
  assert.deepEqual(fillOf(r, '다음 주 봉사위원').content.rows, [['교회 청소', '', '12/5'], ['기도 인도', '이다라 집사', '12/6']]);
  assert.equal(fillOf(r, '다음 주 봉사위원').confidence, 'check');
  assert.deepEqual(fillOf(r, '섬기는 이들').content.rows, [['담임 목사', '최선주', ''], ['예배 찬양', '가 · 나 · 다', ''], ['교회 청소', '', '']]);
  assert.equal(fillOf(r, '묵상 가이드').body, '무엇을 기다리는가?\n대림절은 기다림의 절기입니다.');
  assert.equal(fillOf(r, '묵상 가이드').content.attribution, '< 최선주 목사 >');
  assert.equal(fillOf(r, '나의 묵상').content.reference, '빌레몬서 1:20');
  assert.equal(fillOf(r, '나의 묵상').body, '나의 말씀 본문 아멘');
  assert.equal(fillOf(r, '토라&토브').body, '토라 말씀 본문 아멘');
  assert.equal(fillOf(r, '기도').body, '주여, 우리에게 필요한 양식을 주옵소서.\n아멘');
});

test('그림 속 글은 읽지 않고, 예배 안내(기본 설정)는 채우지 않는다', () => {
  const r = importBulletinXml(sample);
  assert.ok(!JSON.stringify(r).includes('그림 속 글'));
  assert.ok(!r.fills.some(f => f.title === '예배 안내'));
});

test('알아볼 수 없는 파일은 아무것도 채우지 않는다', () => {
  const r = importBulletinXml(doc(p('그냥 글'), tbl(tr(tc(p('가')), tc(p('나'))))));
  assert.deepEqual(r.fills, []);
});

const item = (title, extra = {}) => ({ id: title, title, body: '', webVisible: true, reviewOnCopy: false, needsReview: false, kind: 'text', ...extra });

test('채우기: 같은 이름 항목은 덮어쓰고, 없는 좋은 소식은 새로 만든다', () => {
  const items = [item('좋은 소식 · 환영', { body: '옛글' }), item('좋은 소식 · 헌금'), item('기도'), item('토라&토브', { kind: 'sermon' })];
  const { items: next, added, filled } = applyImport(items, importBulletinXml(sample));
  assert.equal(next.find(i => i.title === '좋은 소식 · 환영').body, '주님의 이름으로 사랑하고 축복합니다.');
  assert.equal(next.find(i => i.title === '기도').body, '주여, 우리에게 필요한 양식을 주옵소서.\n아멘');
  assert.ok(added.includes('좋은 소식 · 절기') && added.includes('좋은 소식 · 광고'));
  assert.ok(filled.includes('좋은 소식 · 환영'));
  // 새 소식은 파일에 적힌 순서대로(환영 → 절기 → 광고 …) 끼워 넣는다
  assert.deepEqual(next.filter(i => /^좋은 소식 · /.test(i.title)).map(i => i.title.replace('좋은 소식 · ', '')).slice(0, 3), ['환영', '절기', '광고']);
  // 항목이 없는 일반 칸(예: 예배 순서)은 만들지 않는다
  assert.ok(!next.some(i => i.title === '예배 순서'));
  // 원본은 바꾸지 않는다
  assert.equal(items[0].body, '옛글');
});

test('채우기: 확인이 필요한 항목은 needsReview, 꺼 둔 항목은 다시 켠다', () => {
  const items = [item('다음 주 봉사위원', { kind: 'worship', content: { disabled: true, rows: [['교회 청소', '', '']] } }), item('좋은 소식 · 환영')];
  const { items: next } = applyImport(items, importBulletinXml(sample));
  const volunteer = next.find(i => i.title === '다음 주 봉사위원');
  assert.equal(volunteer.needsReview, true);
  assert.equal(volunteer.content.disabled, false);
  assert.equal(next.find(i => i.title === '좋은 소식 · 환영').needsReview, false);
});
