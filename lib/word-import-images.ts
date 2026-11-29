/**
 * Word(.docx) 안의 사진 후보 찾기. document.xml과 관계 파일(word/_rels/document.xml.rels)만 보는 순수 함수라
 * 브라우저·테스트(node) 어디서나 쓴다. 어느 사진이 표지인지는 추정하지 않고, 사람이 고르도록 후보만 낸다.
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
};

const EMU_PER_PX = 9525;
/** 아이콘·장식 점처럼 작은 그림은 후보에서 뺀다. */
const MIN_BYTES = 8 * 1024;
const MIN_SIDE_PX = 60;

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

/**
 * 문서에서 쓰인 사진을 나온 순서대로 모은다(같은 사진은 하나로).
 * @param sizeOf zip 안 파일 크기(바이트). 없으면 작은 그림 거르기를 크기로만 한다.
 */
export function findDocxImages(documentXml: string, relsXml: string, sizeOf: (path: string) => number | undefined): DocxImage[] {
  const targets = relationshipTargets(relsXml);
  // mc:Fallback은 같은 그림을 Word 호환용으로 한 번 더 담은 것이라 센 적 없이 뺀다.
  const xml = documentXml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '');
  const found = new Map<string, DocxImage>();
  const add = (rId: string, size?: {w: number; h: number}, behind = false) => {
    const path = targets.get(rId);
    if (!path) return;
    const prior = found.get(path);
    if (prior) { prior.uses += 1; return; }
    const widthPx = size ? Math.round(size.w / EMU_PER_PX) : undefined, heightPx = size ? Math.round(size.h / EMU_PER_PX) : undefined;
    found.set(path, {path, widthPx, heightPx, uses: 1, behindText: behind, pageSized: !!widthPx && !!heightPx && widthPx >= 900 && heightPx >= 650});
  };
  for (const drawing of xml.matchAll(/<w:drawing>[\s\S]*?<\/w:drawing>/g)) {
    const body = drawing[0], behind = /\bbehindDoc="(1|true)"/.test(body.slice(0, 400));
    const pics = [...body.matchAll(/<pic:pic\b[\s\S]*?<\/pic:pic>/g)];
    const outer = body.match(/<wp:extent\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/);
    if (pics.length) {
      for (const pic of pics) {
        const rId = pic[0].match(/<a:blip\b[^>]*\br:embed="([^"]+)"/)?.[1];
        const ext = pic[0].match(/<a:ext\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/) ?? outer;
        if (rId) add(rId, ext ? {w: Number(ext[1]), h: Number(ext[2])} : undefined, behind);
      }
    } else for (const blip of body.matchAll(/<a:blip\b[^>]*\br:embed="([^"]+)"/g)) add(blip[1], outer ? {w: Number(outer[1]), h: Number(outer[2])} : undefined, behind);
  }
  for (const m of xml.matchAll(/<v:imagedata\b[^>]*\br:id="([^"]+)"/g)) add(m[1]);
  return [...found.values()].filter(image => {
    const bytes = sizeOf(image.path);
    if (bytes !== undefined && bytes < MIN_BYTES) return false;
    if (image.widthPx !== undefined && image.heightPx !== undefined && Math.min(image.widthPx, image.heightPx) < MIN_SIDE_PX) return false;
    return /\.(jpe?g|png|webp)$/i.test(image.path);
  });
}

export const imageMime = (path: string) => /\.png$/i.test(path) ? 'image/png' : /\.webp$/i.test(path) ? 'image/webp' : 'image/jpeg';
