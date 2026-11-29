import test from 'node:test';
import assert from 'node:assert/strict';
import { importBulletinXml, applyImport } from '../lib/word-import.ts';
import { sample } from './word-import-fixture.mjs';
import { oldSample } from './word-import-old-fixture.mjs';

const fillOf = (result, title) => result.fills.find(f => f.title === title);
const item = (title, extra = {}) => ({ id: title, title, body: '', webVisible: true, reviewOnCopy: false, needsReview: false, kind: 'text', ...extra });
const old = () => importBulletinXml(oldSample);

test('옛 방식: 표지 상자에서 날짜·호수를 읽고 중복(mc:Fallback)은 한 번만 읽는다', () => {
  const r = old();
  assert.equal(r.serviceDate, '2026-11-15');
  assert.equal(r.issueNumber, 46);
  assert.equal(r.fills.filter(f => f.title === '좋은 소식 · 환영').length, 1);
  // 표지 제목은 글상자 밖 본문 두 줄이다(그림이 아니다)
  assert.equal(fillOf(r, '표지').body, '하나님 앞에서\n추수감사주일');
});

test('옛 방식: 좋은 소식은 "1. <이름> 내용"과 이어지는 줄로 나눈다', () => {
  const r = old();
  assert.equal(fillOf(r, '좋은 소식 · 환영').body, '주님의 이름으로 사랑하고 축복합니다.');
  assert.equal(fillOf(r, '좋은 소식 · 중보').body, '11월 기도제목을 넣어 주세요.\n(가나다, 라마바)\n11/19(목) 시험 중보기도 부탁드립니다.');
  assert.equal(fillOf(r, '좋은 소식 · 광고').body, '오늘 예배 후 김장\n11/21(토) 결혼식 오후 1시');
  assert.equal(fillOf(r, '좋은 소식 · 헌금').body, '온라인 헌금계좌: 농협 000-0000 좋은교회\n온라인 건축헌금: 농협 111-1111 좋은교회');
});

test('옛 방식: <기도>·<안내> 한 줄을 날짜별로 나눈다("/22"는 앞의 달을 따른다)', () => {
  const r = old();
  assert.deepEqual(fillOf(r, '좋은 소식 · 기도･안내').content.rows, [
    ['11/15', '가나다 집사', '1여선교회'], ['11/22', '라마바 집사', '2여선교회'], ['11/29', '사아자 집사', '3여선교회'], ['12/6', '차카타 집사', '4여선교회'],
  ]);
  assert.equal(fillOf(r, '좋은 소식 · 안내').body, '1층 남선교회 파하집사');
  assert.equal(fillOf(r, '좋은 소식 · 기도･안내').confidence, 'check');
});

test('옛 방식: 글자 사이를 벌린 예배 순서와 점선을 읽는다', () => {
  const content = fillOf(old(), '예배 순서').content;
  assert.equal(content.rows[0][0], '↑ 하나님은 영이시니 예배하는 자가 영과 진리로 예배할지로다 아멘');
  assert.deepEqual(content.rows[1], ['↑ 찬송', '고개들어', '다 같이']);
  assert.deepEqual(content.rows[2], ['↑ 묵상기도', '', '다 같이']);
  assert.deepEqual(content.rows[5], ['기도 인도', '더 가까이', '가나다 집사']);
  assert.deepEqual(content.rows.find(r => r[0] === '말씀 선포'), ['말씀 선포', '< 주께 감사 >', '최선주 목사']);
  assert.deepEqual(content.rows.find(r => r[0] === '봉헌 & 기도'), ['봉헌 & 기도', '헌금은 헌금함에 하시면 됩니다', '인도자']);
  assert.deepEqual(content.rows.find(r => r[0] === '↑ 결단 & 찬송'), ['↑ 결단 & 찬송', '하나님의 부르심', '다 같이']);
  assert.deepEqual(content.rows[content.rows.length - 1], ['축도', '', '최선주 목사']);
  assert.ok(content.disabledRows.includes(content.rows.findIndex(r => r[0] === '특송')));
  assert.equal(content.footer, '↑ 표시는 일어서서, 몸이 불편한 분은 앉아 계셔도 됩니다.');
});

test('옛 방식: 섬기는 이들은 기본 이름·순서에 맞추고 영상·유튜브를 합친다', () => {
  const rows = fillOf(old(), '섬기는 이들').content.rows;
  assert.deepEqual(rows.map(r => r[0]), ['담임 목사', '협동 전도사', '예배 찬양', '영상･유튜브', '토브 지휘자', '교회 청소']);
  assert.equal(rows[2][1], '가나 · 다라 · 마바');
  assert.equal(rows[3][1], '사아 ･ 자차');
});

test('옛 방식: 봉사위원·예배 공지사항·묵상 가이드·토라·기도', () => {
  const r = old();
  assert.deepEqual(fillOf(r, '다음 주 봉사위원').content.rows, [['교회 청소', '', '11/21'], ['기도 인도', '라마바 집사', '11/22']]);
  assert.equal(fillOf(r, '예배 공지사항').body, '새벽예배 말씀: 이사야 59장\n금요예배 말씀: 빌레몬서\n주일예배 말씀: 시편 57편');
  assert.equal(fillOf(r, '묵상 가이드').content.attribution, '< 1, 2 여선교회 >');
  assert.ok(fillOf(r, '묵상 가이드').body.endsWith('모든 것을 주님께 아뢰며 살겠습니다.'));
  assert.deepEqual([fillOf(r, '나의 묵상').content.reference, fillOf(r, '나의 묵상').body], ['시편 57:7', '나의 본문 줄 하나\n나의 본문 줄 둘 아 멘']);
  assert.equal(fillOf(r, '토라&토브').body, '토라 본문 아 멘');
  assert.match(fillOf(r, '기도').body, /^내가 두 가지 일을/);
  assert.ok(!r.fills.some(f => f.title === '예배 안내'));
});

test('표 모양 파일은 글상자 읽기가 건드리지 않는다', () => {
  const r = importBulletinXml(sample);
  assert.equal(r.fills.filter(f => f.title === '예배 순서').length, 1);
  assert.equal(fillOf(r, '예배 순서').confidence, 'high');
});

test('옛 방식 파일도 채우기까지 이어진다(없는 소식은 파일 순서대로 추가)', () => {
  const items = [item('좋은 소식 · 환영'), item('좋은 소식 · 광고'), item('좋은 소식 · 헌금')];
  const { items: next, added } = applyImport(items, old());
  assert.ok(added.includes('좋은 소식 · 중보'));
  assert.deepEqual(next.filter(i => /^좋은 소식 · /.test(i.title)).map(i => i.title.replace('좋은 소식 · ', '')).slice(0, 3), ['환영', '중보', '광고']);
});
