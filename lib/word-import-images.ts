/**
 * Word(.docx) 안의 사진 후보 찾기. document.xml과 관계 파일(word/_rels/document.xml.rels)만 보는 순수 함수라
 * 브라우저·테스트(node) 어디서나 쓴다.
 *
 * 1면(표지)에 놓인 사진을 알아본다. 주보 Word는 A4 가로 한 장의 오른쪽 반이 1면이다.
 * - 표 모양(변환기가 만든 파일): 표지 날짜·제목이 든 가장 바깥 칸 안의 그림
 * - 글상자 모양(옛 파일): 첫 쪽 안에서 오른쪽 반에 놓인 그림, 그리고 표지 제목 뒤에 이어 놓인 그림
 * 알아보지 못하면 onCover를 모두 false로 두고, 화면에서 모든 후보를 보여 준다.
 */
export type DocxImage = {
  /** zip 안 경로. 예: word/media/image1.jpg */
  path: string;
  /** 글 위에 놓인 크기(px). VML 그림은 크기를 몰라 없음 */
  widthPx?: number;
  heightPx?: number;
  /** 문서에서 몇 번 쓰였는지 */
  uses: number;
  /** 글 뒤에 깔린 그림(배경) */
  behindText: boolean;
  /** 쪽 전체를 덮는 크기(A4 배경 그림 등) */
  pageSized: boolean;
  /** 1면(표지)에 놓인 그림 */
  onCover: boolean;
};

const EMU_PER_PX = 9525;
const TWIPS_PER_PX = 15;
/** 아이콘·장식 점처럼 작은 그림은 후보에서 뺀다. */
const MIN_BYTES = 8 * 1024;
const MIN_SIDE_PX = 60;
const DATE_TEXT = /<w:t\b[^>]*>[^<]*\d{4}\s*\.\s*\d{1,2}\s*\.\s*\d{1,2}/;
const TITLE_TEXT = /<w:t\b[^>]*>[^<]*하나님\s*앞에서/;

function relationshipTargets(relsXml: string) {
  const map = new Map<string, string>();
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const tag = m[0];
    const id = tag.match(/\bId="([^"]+)"/)?.[1], target = tag.match(/\bTarget="([^"]+)"/)?.[1], type = tag.match(/\bType="([^"]+)"/)?.[1] ?? '';
    if (!id || !target || !/\/image$/.test(type) || /^[a-z]+:\/\//i.test(target)) continue;
    const clean = target.replace(/^\/+/, '');
    map.set(id, clean.startsWith('word/') ? clean : `word/${clean.replace(/^(\.\.\/)+/, '')}`);
  }
  return map;
}

type Hit = {rId: string; pos: number; size?: {w: number; h: number}; behind: boolean; /** 글상자 모양 파일에서 가운데 가로 위치(px). 알 수 없으면 없음 */ centerX?: number};

/** 앵커 그림의 가운데 가로 위치(px). 쪽 기준이면 그대로, 열·여백 기준이면 왼쪽 여백을 더한다. */
function anchorCenterX(drawing: string, widthPx: number | undefined, pageW: number, marginLeft: number) {
  const h = drawing.match(/<wp:positionH relativeFrom="(\w+)">\s*(?:<wp:posOffset>(-?\d+)<\/wp:posOffset>|<wp:align>(\w+)<\/wp:align>)/);
  if (!h || widthPx === undefined) return undefined;
  if (h[3]) return h[3] === 'right' ? pageW - widthPx / 2 : h[3] === 'center' ? pageW / 2 : widthPx / 2;
  const base = h[1] === 'page' ? 0 : marginLeft;
  return base + Number(h[2]) / EMU_PER_PX + widthPx / 2;
}

/**
 * 문서에서 쓰인 사진을 나온 순서대로 모은다(같은 사진은 하나로).
 * @param sizeOf zip 안 파일 크기(바이트). 없으면 작은 그림 거르기를 크기로만 한다.
 */
export function findDocxImages(documentXml: string, relsXml: string, sizeOf: (path: string) => number | undefined): DocxImage[] {
  const targets = relationshipTargets(relsXml);
  // mc:Fallback은 같은 그림을 Word 호환용으로 한 번 더 담은 것이라 센 적 없이 뺀다.
  const xml = documentXml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '');
  const pageW = Number(xml.match(/<w:pgSz\b[^>]*\bw:w="(\d+)"/)?.[1] ?? 16838) / TWIPS_PER_PX;
  const marginLeft = Number(xml.match(/<w:pgMar\b[^>]*\bw:left="(\d+)"/)?.[1] ?? 0) / TWIPS_PER_PX;

  const hits: Hit[] = [];
  for (const drawing of xml.matchAll(/<w:drawing>[\s\S]*?<\/w:drawing>/g)) {
    const body = drawing[0], behind = /\bbehindDoc="(1|true)"/.test(body.slice(0, 400));
    const outer = body.match(/<wp:extent\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/);
    const pics = [...body.matchAll(/<pic:pic\b[\s\S]*?<\/pic:pic>/g)];
    const blips = pics.length
      ? pics.map(pic => ({rId: pic[0].match(/<a:blip\b[^>]*\br:embed="([^"]+)"/)?.[1], ext: pic[0].match(/<a:ext\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/) ?? outer}))
      : [...body.matchAll(/<a:blip\b[^>]*\br:embed="([^"]+)"/g)].map(b => ({rId: b[1], ext: outer}));
    for (const {rId, ext} of blips) {
      if (!rId) continue;
      const size = ext ? {w: Number(ext[1]), h: Number(ext[2])} : undefined;
      const anchored = /^<w:drawing>\s*<wp:anchor/.test(body);
      hits.push({rId, pos: drawing.index!, size, behind, centerX: anchored ? anchorCenterX(body, size && size.w / EMU_PER_PX, pageW, marginLeft) : undefined});
    }
  }
  for (const m of xml.matchAll(/<v:imagedata\b[^>]*\br:id="([^"]+)"/g)) hits.push({rId: m[1], pos: m.index!, behind: false});

  const coverAt = coverRegion(xml, hits, pageW);
  const found = new Map<string, DocxImage>();
  for (const hit of hits) {
    const path = targets.get(hit.rId);
    if (!path) continue;
    const onCover = coverAt(hit);
    const prior = found.get(path);
    if (prior) { prior.uses += 1; prior.onCover ||= onCover; continue; }
    const widthPx = hit.size ? Math.round(hit.size.w / EMU_PER_PX) : undefined, heightPx = hit.size ? Math.round(hit.size.h / EMU_PER_PX) : undefined;
    found.set(path, {path, widthPx, heightPx, uses: 1, behindText: hit.behind, pageSized: !!widthPx && !!heightPx && widthPx >= 900 && heightPx >= 650, onCover});
  }
  return [...found.values()].filter(image => {
    const bytes = sizeOf(image.path);
    if (bytes !== undefined && bytes < MIN_BYTES) return false;
    if (image.widthPx !== undefined && image.heightPx !== undefined && Math.min(image.widthPx, image.heightPx) < MIN_SIDE_PX) return false;
    return /\.(jpe?g|png|webp)$/i.test(image.path);
  });
}

/** 그림 하나가 1면(표지)에 있는지 알려 주는 함수를 만든다. 표지를 알아보지 못하면 항상 false. */
function coverRegion(xml: string, hits: Hit[], pageW: number): (hit: Hit) => boolean {
  const coverText = (xml.match(DATE_TEXT)?.index ?? -1) >= 0 ? xml.match(DATE_TEXT)!.index! : (xml.match(TITLE_TEXT)?.index ?? -1);
  if (coverText < 0) return () => false;

  // 표 안의 위치: 칸(w:tc)을 여닫는 자리를 훑어 어느 자리에서든 "열린 칸 목록"을 알 수 있게 한다.
  const events = [...xml.matchAll(/<(\/?)w:tc(?=[\s>])[^>]*?(\/?)>/g)].filter(m => !m[2]).map(m => ({pos: m.index!, open: !m[1]}));
  const openCells = (pos: number) => {
    const stack: number[] = [];
    events.forEach((event, id) => { if (event.pos >= pos) return; if (event.open) stack.push(id); else stack.pop(); });
    return stack;
  };
  const coverCells = openCells(coverText);
  if (coverCells.length) {
    const outermost = coverCells[0];
    return hit => openCells(hit.pos)[0] === outermost;
  }

  // 글상자 모양: 첫 쪽의 끝(쪽 나눔·구역 나눔·쪽 전체 그림이 나오는 문단 앞)을 찾는다.
  const ends: number[] = [];
  for (const m of xml.matchAll(/<w:br\b[^>]*w:type="page"/g)) ends.push(m.index!);
  for (const m of xml.matchAll(/<w:pPr>(?:(?!<\/w:pPr>)[\s\S])*?<w:sectPr/g)) ends.push(m.index!);
  for (const hit of hits) {
    const w = hit.size && hit.size.w / EMU_PER_PX, h = hit.size && hit.size.h / EMU_PER_PX;
    if (hit.behind && w && h && w >= pageW * 0.8 && h >= 650) ends.push(Math.max(xml.lastIndexOf('<w:p>', hit.pos), xml.lastIndexOf('<w:p ', hit.pos)));
  }
  const pageEnd = Math.min(xml.length, ...ends.filter(pos => pos > coverText));
  const titleAt = xml.match(TITLE_TEXT)?.index ?? coverText;
  return hit => {
    if (hit.pos >= pageEnd) return false;
    // 오른쪽 반에 놓인 그림, 또는 위치를 따로 적지 않고 표지 제목 뒤에 이어 놓인 그림(인라인)
    if (hit.centerX !== undefined) return hit.centerX >= pageW / 2;
    return hit.pos > titleAt;
  };
}

export const imageMime = (path: string) => /\.png$/i.test(path) ? 'image/png' : /\.webp$/i.test(path) ? 'image/webp' : 'image/jpeg';
