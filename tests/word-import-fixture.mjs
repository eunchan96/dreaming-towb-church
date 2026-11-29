// 우리 Word 변환기가 만드는 표 구조를 흉내 낸 가짜 문서(이름·내용은 모두 지어낸 것).
export const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const p = text => `<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="100"/></w:tabs></w:pPr>${text.split('\n').map(l => `<w:r><w:t xml:space="preserve">${esc(l)}</w:t></w:r>`).join('<w:r><w:br/></w:r>')}</w:p>`;
export const img = '<w:p><w:r><w:drawing><wp:inline><a:t>그림 속 글</a:t></wp:inline></w:drawing></w:r></w:p>';
export const tc = (...inner) => `<w:tc>${inner.join('') || '<w:p/>'}</w:tc>`;
export const tr = (...cells) => `<w:tr>${cells.join('')}</w:tr>`;
export const tbl = (...rows) => `<w:tbl>${rows.join('')}</w:tbl>`;
export const doc = (...body) => `<?xml version="1.0"?><w:document><w:body>${body.join('')}</w:body></w:document>`;
export const news = (n, name, ...body) => tbl(tr(tc(p(`${n}.`)), tc(p(`<${name}>`)), tc(...body)));
export const sectionHead = title => tbl(tr(tc(img, p(title))));
export const orderRow = (mark, label, value, role) => tr(tc(mark ? p('↑') : ''), tc(p(label)), tc(value ? p(value) : ''), tc(role ? p(role) : ''));

export const sample = doc(
  tbl(tr(tc(img, p('좋은 소식')))),
  news(1, '환영', p('주님의 이름으로 사랑하고 축복합니다.')),
  news(2, '절기', p('오늘은 대림절 첫 주입니다.')),
  news(3, '광고', p('첫째 줄\n둘째 줄')),
  news(4, '기도･안내', tbl(
    tr(tc(), tc(p('11/29')), tc(p('12/6')), tc(p('12/13'))),
    tr(tc(p('기도')), tc(p('김가나 집사')), tc(), tc(p('이다라 집사'))),
    tr(tc(p('안내')), tc(p('1여선교회')), tc(p('2여선교회')), tc(p('3여선교회'))),
  ), p('1층 남선교회 박마바 집사')),
  news(5, '헌금', p('온라인 헌금계좌: 농협 000-0000 좋은교회'), p('온라인 건축헌금: 농협 111-1111 좋은교회')),
  tbl(tr(tc(p('하나님 앞에서'), p('대림절 제1주')), tc(p('2026. 11. 29(주일)'), p('48호')))),
  p('↑ 하나님은 영이시니 예배하는 자가 영과 진리로 예배할지로다 아멘'),
  tbl(
    orderRow(true, '찬송', '은혜', '다같이'),
    orderRow(true, '묵상기도', '', '다같이'),
    orderRow(true, '신앙고백', '사도신경', '다같이'),
    orderRow(false, '찬송', '79장', '다같이'),
    orderRow(false, '기도인도', '더 가까이', '김가나집사'),
    orderRow(false, '좋은소식', '', '인도자'),
    orderRow(false, '성경봉독', '빌레몬서 1:15~25 (신약 351쪽)', '다같이'),
    orderRow(false, '말씀선포', '< 더 행할 줄을 아노라 >', '최선주목사'),
    orderRow(false, '봉헌&기도', '헌금은 헌금함에 하시면 됩니다', '인도자'),
    orderRow(true, '결단&찬송', '마라나타', '다같이'),
    orderRow(false, '축도', '', '최선주목사'),
  ),
  p('↑ 표시는 일어서서, 몸이 불편한 분은 앉아 계셔도 됩니다.'),
  sectionHead('예배 안내'), tbl(tr(tc(p('주일\n하늘보좌예배'), p('오전 10:45')))),
  sectionHead('예배 공지사항'), tbl(tr(tc(p('• 새벽예배 말씀: 요한복음 12장\n• 금요예배 말씀: 에스라 7장')))),
  sectionHead('다음 주 봉사위원'),
  tbl(tr(tc(tbl(tr(tc(p('교회 청소'), p('12/5')), tc(p('기도 인도'), tbl(tr(tc(p('이다라 집사')), tc(p('12/6')))))))))),
  sectionHead('섬기는 이들'),
  tbl(tr(tc(tbl(tr(tc(p('담임 목사')), tc(p('최선주'))), tr(tc(p('예배 찬양')), tc(p('가 · 나 · 다'))), tr(tc(p('교회 청소')), tc()))))),
  sectionHead('묵상 가이드'),
  p('무엇을 기다리는가?\n대림절은 기다림의 절기입니다.'), p('< 최선주 목사 >'),
  sectionHead('토라&토브'),
  tbl(tr(tc(p('< 나의 묵상 >'), p('빌레몬서 1:20'), p('나의 말씀 본문 아멘')))),
  tbl(tr(tc(p('< 토라&토브 >'), p('빌레몬서 1:21'), p('토라 말씀 본문 아멘')))),
  sectionHead('메모'),
  sectionHead('기도'),
  p('주여, 우리에게 필요한 양식을 주옵소서.\n아멘'),
);


