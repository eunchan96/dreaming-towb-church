import test from 'node:test';
import assert from 'node:assert/strict';
import { findDocxImages, imageMime } from '../lib/word-import-images.ts';

const rels = (...items) => `<Relationships>${items.map(([id, target, type = 'image']) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`).join('')}</Relationships>`;
const px = n => n * 9525;
const pic = (rId, w, h) => `<pic:pic><pic:blipFill><a:blip r:embed="${rId}"/></pic:blipFill><pic:spPr><a:xfrm><a:ext cx="${px(w)}" cy="${px(h)}"/></a:xfrm></pic:spPr></pic:pic>`;
const drawing = (rId, w, h, { behind = false } = {}) => `<w:drawing><wp:anchor behindDoc="${behind ? 1 : 0}"><wp:extent cx="${px(w)}" cy="${px(h)}"/><a:graphic><a:graphicData>${pic(rId, w, h)}</a:graphicData></a:graphic></wp:anchor></w:drawing>`;
const sizes = { 'word/media/photo.jpg': 100000, 'word/media/logo.png': 60000, 'word/media/icon.png': 3000, 'word/media/bg.png': 1500000, 'word/media/dot.png': 20000, 'word/media/clip.emf': 90000 };
const sizeOf = path => sizes[path];
const relXml = rels(['rId1', 'media/photo.jpg'], ['rId2', 'media/logo.png'], ['rId3', 'media/icon.png'], ['rId4', 'media/bg.png'], ['rId5', 'media/dot.png'], ['rId6', 'media/clip.emf'], ['rId9', 'styles.xml', 'styles']);

test('후보: 크기가 충분한 사진만 나온 순서대로 모으고 같은 사진은 하나로 센다', () => {
  const xml = `<w:body>${drawing('rId1', 411, 537)}${drawing('rId2', 223, 118)}${drawing('rId1', 100, 130)}</w:body>`;
  const found = findDocxImages(xml, relXml, sizeOf);
  assert.deepEqual(found.map(i => i.path), ['word/media/photo.jpg', 'word/media/logo.png']);
  assert.equal(found[0].uses, 2);
  assert.equal(found[0].widthPx, 411);
  assert.equal(found[0].heightPx, 537);
});

test('후보: 작은 아이콘(파일이 작거나 화면 크기가 작음)과 사진이 아닌 파일은 뺀다', () => {
  const xml = `<w:body>${drawing('rId3', 200, 200)}${drawing('rId5', 20, 20)}${drawing('rId6', 300, 300)}${drawing('rId1', 300, 300)}</w:body>`;
  assert.deepEqual(findDocxImages(xml, relXml, sizeOf).map(i => i.path), ['word/media/photo.jpg']);
});

test('후보: 글 뒤 그림·쪽 전체 그림은 표시해 사람이 알아보게 한다', () => {
  const xml = `<w:body>${drawing('rId4', 1121, 792, { behind: true })}${drawing('rId1', 300, 400)}</w:body>`;
  const [bg, photo] = findDocxImages(xml, relXml, sizeOf);
  assert.deepEqual([bg.behindText, bg.pageSized], [true, true]);
  assert.deepEqual([photo.behindText, photo.pageSized], [false, false]);
});

test('후보: Word 호환용 중복(mc:Fallback) 그림은 세지 않는다', () => {
  const xml = `<w:body><mc:AlternateContent><mc:Choice>${drawing('rId1', 300, 400)}</mc:Choice><mc:Fallback><w:pict><v:imagedata r:id="rId2"/></w:pict></mc:Fallback></mc:AlternateContent></w:body>`;
  const found = findDocxImages(xml, relXml, sizeOf);
  assert.deepEqual(found.map(i => [i.path, i.uses]), [['word/media/photo.jpg', 1]]);
});

test('후보: VML(v:imagedata) 그림도 찾는다(크기는 모름)', () => {
  const xml = '<w:body><w:pict><v:shape><v:imagedata r:id="rId1"/></v:shape></w:pict></w:body>';
  const [found] = findDocxImages(xml, relXml, sizeOf);
  assert.equal(found.path, 'word/media/photo.jpg');
  assert.equal(found.widthPx, undefined);
});

test('후보: 그림이 없거나 관계가 없으면 빈 목록', () => {
  assert.deepEqual(findDocxImages('<w:body><w:p/></w:body>', relXml, sizeOf), []);
  assert.deepEqual(findDocxImages(`<w:body>${drawing('rId77', 300, 300)}</w:body>`, relXml, sizeOf), []);
});

test('그림 종류 이름', () => {
  assert.equal(imageMime('word/media/a.PNG'), 'image/png');
  assert.equal(imageMime('word/media/a.jpeg'), 'image/jpeg');
  assert.equal(imageMime('word/media/a.webp'), 'image/webp');
});

// ───── 1면(표지)에 놓인 사진만 ─────
const t = text => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const inline = (rId, w, h) => `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="${px(w)}" cy="${px(h)}"/><a:graphic><a:graphicData>${pic(rId, w, h)}</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
const anchored = (rId, w, h, left, { behind = false } = {}) => `<w:p><w:r><w:drawing><wp:anchor behindDoc="${behind ? 1 : 0}"><wp:positionH relativeFrom="column"><wp:posOffset>${px(left)}</wp:posOffset></wp:positionH><wp:extent cx="${px(w)}" cy="${px(h)}"/><a:graphic><a:graphicData>${pic(rId, w, h)}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
const pg = '<w:sectPr><w:pgSz w:w="16838" w:h="11906"/><w:pgMar w:left="0" w:right="0"/></w:sectPr>';
const cover = found => Object.fromEntries(found.map(i => [i.path.replace('word/media/', ''), i.onCover]));

test('1면: 표 모양 파일은 표지 날짜가 든 가장 바깥 칸 안의 사진만 1면이다', () => {
  const left = `<w:tc>${t('좋은 소식')}${inline('rId2', 223, 118)}</w:tc>`;
  const right = `<w:tc><w:tbl><w:tr><w:tc>${t('하나님 앞에서')}</w:tc><w:tc>${t('2026. 11. 29(주일)')}</w:tc></w:tr></w:tbl>${inline('rId1', 411, 537)}</w:tc>`;
  const inside = `<w:tbl><w:tr><w:tc>${t('예배 순서')}${inline('rId5', 300, 300)}</w:tc></w:tr></w:tbl>`;
  const found = findDocxImages(`<w:body><w:tbl><w:tr>${left}${right}</w:tr></w:tbl>${inside}</w:body>`, relXml, sizeOf);
  assert.deepEqual(cover(found), { 'photo.jpg': true, 'logo.png': false, 'dot.png': false });
});

test('1면: 글상자 모양 파일은 첫 쪽 오른쪽 반의 그림과 표지 제목 뒤에 이어진 그림이 1면이다', () => {
  const xml = `<w:body>${anchored('rId4', 573, 792, 0, { behind: true })}${t('2026. 11. 15(주일)')}${t('하나님 앞에서')}${t('추수감사주일')}`
    + `${anchored('rId2', 256, 120, 750, { behind: true })}${inline('rId1', 389, 506)}${anchored('rId5', 1121, 792, 0, { behind: true })}${t('예배 순서')}${pg}</w:body>`;
  const found = findDocxImages(xml, relXml, sizeOf);
  // 왼쪽 반 배경(bg)과 둘째 쪽 전체 그림(dot, 쪽 전체 크기로 본 것)은 1면이 아니다
  assert.deepEqual(cover(found), { 'bg.png': false, 'logo.png': true, 'photo.jpg': true, 'dot.png': false });
});

test('1면: 표지를 알아보지 못하면 모두 false(화면에서 전부 보여 준다)', () => {
  const found = findDocxImages(`<w:body>${t('그냥 글')}${inline('rId1', 300, 400)}</w:body>`, relXml, sizeOf);
  assert.deepEqual(cover(found), { 'photo.jpg': false });
});

test('1면: 쪽 나눔 뒤의 사진은 1면이 아니다', () => {
  const xml = `<w:body>${t('하나님 앞에서')}${anchored('rId2', 256, 120, 750)}<w:p><w:r><w:br w:type="page"/></w:r></w:p>${anchored('rId1', 300, 400, 750)}</w:body>`;
  assert.deepEqual(cover(findDocxImages(xml, relXml, sizeOf)), { 'logo.png': true, 'photo.jpg': false });
});
