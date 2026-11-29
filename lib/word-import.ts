/**
 * Word(.docx) 주보 → 에디터 항목 읽기 (1단계: 우리 변환기가 만든 표 구조 파일).
 * document.xml 문자열만 받는 순수 함수라 브라우저·테스트(node) 어디서나 쓴다.
 * 읽은 결과는 바로 저장하지 않고 에디터에 채우는 "초안"이며, 확신이 낮은 항목은 check로 표시한다.
 */
import type {BlockContent, BlockKind, BulletinItem} from './bulletins';
import {defaultOrderRows, rowIdentity, standingFooter} from './bulletin-defaults.mjs';

type Node = {tag: 'tbl' | 'tr' | 'tc' | 'p'; kids: Node[]; text: string};

export type ImportFill = {
  title: string;
  kind?: BlockKind;
  body?: string;
  content?: BlockContent;
  /** check: 사람이 한 번 더 봐야 하는 항목 */
  confidence: 'high' | 'check';
  note?: string;
};
export type ImportResult = {
  serviceDate?: string;
  issueNumber?: number;
  fills: ImportFill[];
  /** 읽었지만 어느 칸인지 몰라 넣지 못한 내용 */
  unmatched: string[];
};

const ENTITIES: Record<string, string> = {lt: '<', gt: '>', amp: '&', quot: '"', apos: "'"};
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] === '#') { const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(code) ? String.fromCodePoint(code) : m; }
  return ENTITIES[e.toLowerCase()] ?? m;
});

/** document.xml → 표/행/칸/문단 트리. 그림·글상자 안의 글은 읽지 않는다(1단계). */
export function parseDocumentXml(xml: string): Node {
  const root: Node = {tag: 'tc', kids: [], text: ''};
  const stack: Node[] = [root];
  let skip = 0, inT = false, inPPr = 0, para: Node | null = null;
  const re = /<(\/?)w:(tbl|tr|tc|p|t|br|tab|drawing|pict|pPr)(?=[\s>/])[^>]*?(\/?)>|([^<]+)/g;
  for (const m of xml.matchAll(re)) {
    const [, close, tag, self, text] = m;
    if (text !== undefined) { if (inT && !skip && para) para.text += decode(text); continue; }
    if (tag === 'drawing' || tag === 'pict') { if (!self) skip += close ? -1 : 1; continue; }
    if (skip) continue;
    if (tag === 'pPr') { if (!self) inPPr += close ? -1 : 1; continue; }
    if (tag === 't') { inT = !close && !self; continue; }
    if (tag === 'br') { if (!close && para) para.text += '\n'; continue; }
    if (tag === 'tab') { if (!close && !inPPr && para) para.text += ' '; continue; }
    if (tag === 'p') {
      if (close) { if (para === stack[stack.length - 1]) stack.pop(); para = null; continue; }
      const node: Node = {tag: 'p', kids: [], text: ''};
      stack[stack.length - 1].kids.push(node);
      if (!self) { stack.push(node); para = node; }
      continue;
    }
    if (close) { if (stack.length > 1) stack.pop(); continue; }
    const node: Node = {tag: tag as Node['tag'], kids: [], text: ''};
    stack[stack.length - 1].kids.push(node);
    if (!self) stack.push(node);
  }
  return root;
}

const clean = (s: string) => s.replace(/[ \t 　]+/g, ' ').replace(/ *\n */g, '\n').trim();
const compact = (s: string) => s.replace(/\s+/g, '');
function paragraphs(node: Node, out: string[] = []): string[] {
  if (node.tag === 'p') { const t = clean(node.text); if (t) out.push(t); return out; }
  for (const k of node.kids) paragraphs(k, out);
  return out;
}
const cellText = (node: Node) => paragraphs(node).join('\n');
function walk(node: Node, visit: (n: Node) => void) { visit(node); for (const k of node.kids) walk(k, visit); }
const directCells = (tr: Node) => tr.kids.filter(k => k.tag === 'tc');
const directRows = (tbl: Node) => tbl.kids.filter(k => k.tag === 'tr');

const DATE = /^\d{1,2}\/\d{1,2}$/;
const PERSON = /^(.+?)\s*(목사|집사|전도사|장로|권사|청년|성도)$/;
function tidyRole(value: string) {
  const t = value.trim();
  if (/^다\s*같\s*이$/.test(t)) return '다 같이';
  if (/^인\s*도\s*자$/.test(t)) return '인도자';
  const m = t.match(PERSON);
  return m ? `${m[1].replace(/\s+/g, '')} ${m[2]}` : t;
}
const tidyPerson = (value: string) => { const m = value.trim().match(PERSON); return m ? `${m[1].replace(/\s+/g, '')} ${m[2]}` : value.trim(); };

/** "1." "<환영>" 본문 으로 된 좋은 소식 행들 */
function readNews(root: Node, claimed: Set<Node>, fills: ImportFill[]) {
  walk(root, node => {
    if (node.tag !== 'tr') return;
    const cells = directCells(node);
    if (cells.length < 3 || !/^\d+\s*[.．]$/.test(cellText(cells[0]))) return;
    const label = cellText(cells[1]).match(/^[<〈]\s*(.+?)\s*[>〉]$/);
    if (!label) return;
    claimed.add(node);
    const name = label[1].trim();
    const detail = cells.slice(2);
    if (/^기도\s*[･·ㆍ]\s*안내$/.test(name)) { readPrayerGuide(detail, name, fills); return; }
    const body = detail.map(cellText).filter(Boolean).join('\n');
    fills.push({title: `좋은 소식 · ${name}`, kind: 'text', body, confidence: 'high'});
  });
}

function readPrayerGuide(detail: Node[], name: string, fills: ImportFill[]) {
  let dates: string[] = [], prayer: string[] = [], guide: string[] = [];
  const guideBody: string[] = [];
  for (const cell of detail) {
    walk(cell, n => {
      if (n.tag === 'tr') {
        const cells = directCells(n).map(cellText), head = compact(cells[0] ?? '');
        if (head === '기도') prayer = cells.slice(1);
        else if (head === '안내') guide = cells.slice(1);
        else if (cells.filter(c => DATE.test(c)).length >= 2) dates = cells.filter(c => DATE.test(c));
      }
    });
    // 표 밖에 따로 적은 문단(1층 안내 담당 등)
    for (const k of cell.kids) if (k.tag === 'p') { const t = clean(k.text); if (t) guideBody.push(t); }
  }
  const rows = dates.map((d, i) => [d, tidyPerson(prayer[i] ?? ''), (guide[i] ?? '').trim()]);
  if (rows.length) fills.push({title: `좋은 소식 · ${name}`, kind: 'worship', content: {rows}, confidence: 'high'});
  else fills.push({title: `좋은 소식 · ${name}`, kind: 'worship', confidence: 'check', note: '기도·안내 표를 찾지 못했습니다.'});
  if (guideBody.length) fills.push({title: '좋은 소식 · 안내', kind: 'text', body: guideBody.join('\n'), confidence: 'high'});
}

const ORDER_LABELS = new Set(defaultOrderRows.map(r => rowIdentity(r[0])).filter(Boolean));

/** 예배 순서 표 */
function readOrder(root: Node, claimed: Set<Node>, fills: ImportFill[], allParas: string[]) {
  let best: Node | null = null, bestCount = 0;
  walk(root, node => {
    if (node.tag !== 'tbl') return;
    const count = directRows(node).filter(tr => directCells(tr).some(c => ORDER_LABELS.has(rowIdentity(cellText(c))))).length;
    if (count > bestCount) { best = node; bestCount = count; }
  });
  if (!best || bestCount < 4) return;
  claimed.add(best);
  type Row = {mark: boolean; label: string; value: string; role: string};
  const rows: Row[] = [];
  for (const tr of directRows(best)) {
    const cells = directCells(tr).map(cellText);
    let at = cells.findIndex(c => ORDER_LABELS.has(rowIdentity(c)));
    if (at < 0 && cells.length >= 3 && /^↑?$/.test(cells[0]) && cells[1]) at = 1;
    if (at < 0) continue;
    rows.push({mark: cells.slice(0, at).some(c => c.includes('↑')) || cells[at].includes('↑'), label: cells[at].replace(/↑/g, '').trim(), value: cells[at + 1] ?? '', role: tidyRole(cells[at + 2] ?? '')});
  }
  const intro = allParas.find(p => /^↑\s*하나님은/.test(p)) ?? defaultOrderRows[0][0];
  const footer = allParas.find(p => /^↑\s*표시/.test(p)) ?? standingFooter;
  // 기본 행과 맞춰 본다: 빠진 기본 행은 끈 채로 제자리에, 새 행은 그대로 넣는다.
  const defaults = defaultOrderRows.slice(1);
  const out: string[][] = [[intro, '', '']], disabled: number[] = [];
  let pointer = 0;
  const putMissing = (upTo: number) => { for (; pointer < upTo; pointer++) { disabled.push(out.length); out.push([...defaults[pointer]]); } };
  for (const row of rows) {
    const at = defaults.findIndex((d, i) => i >= pointer && rowIdentity(d[0]) === rowIdentity(row.label));
    let base = row.label;
    if (at >= 0) { putMissing(at); base = defaults[at][0].replace(/^↑\s*/, ''); pointer = at + 1; }
    out.push([(row.mark ? '↑ ' : '') + base, row.value, row.role]);
  }
  putMissing(defaults.length);
  fills.push({title: '예배 순서', kind: 'worship', content: {rows: out, fullRows: [0], footer, disabledRows: disabled}, confidence: 'high'});
}

const HEADERS = ['예배 안내', '예배 공지사항', '다음 주 봉사위원', '섬기는 이들', '묵상 가이드', '토라&토브', '메모', '기도'];
const headerOf = (text: string) => HEADERS.find(h => compact(h) === compact(text));

function readSections(root: Node, claimed: Set<Node>, fills: ImportFill[], unmatched: string[]) {
  // 읽은 표를 뺀 문단들을 순서대로 모으되, 섬기는 이들은 행 단위로 읽는다.
  const flat: {text: string; tr?: Node}[] = [];
  const collect = (node: Node, tr?: Node) => {
    if (claimed.has(node)) return;
    if (node.tag === 'p') { const t = clean(node.text); if (t) flat.push({text: t, tr}); return; }
    for (const k of node.kids) collect(k, node.tag === 'tr' ? node : tr);
  };
  collect(root);
  const groups = new Map<string, typeof flat>();
  let current = '';
  for (const entry of flat) {
    const header = headerOf(entry.text);
    if (header) { current = header; if (!groups.has(header)) groups.set(header, []); continue; }
    // 첫 머리글 앞의 글(표지·예배 제목·교회 안내 등)은 이미 읽었거나 인쇄 전용이라 따로 알리지 않는다.
    if (current) groups.get(current)!.push(entry);
  }
  const lines = (name: string) => (groups.get(name) ?? []).map(e => e.text);

  const notice = lines('예배 공지사항');
  if (notice.length) fills.push({title: '예배 공지사항', kind: 'text', body: notice.join('\n').split('\n').map(l => l.replace(/^\s*[•·●▪-]\s*/, '')).join('\n'), confidence: 'high'});

  const volunteers = lines('다음 주 봉사위원');
  if (volunteers.length) {
    const rows: string[][] = [];
    for (const t of volunteers) {
      if (DATE.test(t)) { if (rows.length) rows[rows.length - 1][2] = t; }
      else if (rows.length && !rows[rows.length - 1][1] && !/^(교회 청소|기도 인도)$/.test(t)) rows[rows.length - 1][1] = tidyPerson(t);
      else rows.push([t, '', '']);
    }
    fills.push({title: '다음 주 봉사위원', kind: 'worship', content: {rows}, confidence: 'check', note: '봉사위원 표는 모양이 달라 이름·날짜 위치를 확인해 주세요.'});
  }

  const staff = groups.get('섬기는 이들') ?? [];
  if (staff.length) {
    const rows: string[][] = [];
    const seen = new Set<Node>();
    for (const e of staff) {
      if (!e.tr || seen.has(e.tr)) continue;
      seen.add(e.tr);
      const cells = directCells(e.tr).map(cellText);
      if (cells[0]) rows.push([cells[0], cells[1] ?? '', '']);
    }
    if (rows.length) fills.push({title: '섬기는 이들', kind: 'worship', content: {rows}, confidence: 'high'});
  }

  const guide = lines('묵상 가이드');
  if (guide.length) {
    const last = guide[guide.length - 1], hasBy = /^[<〈].+[>〉]$/.test(last);
    fills.push({title: '묵상 가이드', kind: 'text', body: (hasBy ? guide.slice(0, -1) : guide).join('\n'), ...(hasBy ? {content: {attribution: last}} : {}), confidence: 'high'});
  }

  const torah = lines('토라&토브');
  for (let i = 0; i < torah.length;) {
    const m = torah[i].match(/^[<〈]\s*(나의\s*묵상|토라\s*&\s*토브)\s*[>〉]$/);
    if (!m) { unmatched.push(torah[i]); i++; continue; }
    let j = i + 1; while (j < torah.length && !/^[<〈]\s*(나의\s*묵상|토라\s*&\s*토브)\s*[>〉]$/.test(torah[j])) j++;
    const part = torah.slice(i + 1, j);
    fills.push({title: m[1].replace(/\s+/g, '') === '나의묵상' ? '나의 묵상' : '토라&토브', kind: 'sermon', content: {reference: part[0] ?? ''}, body: part.slice(1).join('\n'), confidence: 'high'});
    i = j;
  }

  const prayer = lines('기도');
  if (prayer.length) fills.push({title: '기도', kind: 'text', body: prayer.join('\n'), confidence: 'high'});
}

function readCover(root: Node, result: ImportResult, fills: ImportFill[]) {
  const datePattern = /^(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})/;
  // 날짜가 든 행 중 가장 작은(가장 안쪽) 행이 표지 칸이다.
  let best: {texts: string[][]; at: number; size: number} | null = null;
  walk(root, node => {
    if (node.tag !== 'tr') return;
    const texts = directCells(node).map(c => paragraphs(c));
    const at = texts.findIndex(t => t.some(p => datePattern.test(p)));
    const size = texts.flat().length;
    if (at >= 0 && (!best || size < best.size)) best = {texts, at, size};
  });
  if (!best) return;
  const {texts, at} = best as {texts: string[][]; at: number};
  const date = texts[at].find(p => datePattern.test(p))!.match(datePattern)!;
  result.serviceDate = `${date[1]}-${date[2].padStart(2, '0')}-${date[3].padStart(2, '0')}`;
  const issue = texts[at].map(p => p.match(/^(\d+)\s*호$/)).find(Boolean);
  if (issue) result.issueNumber = Number(issue[1]);
  const title = texts.slice(0, at).flat();
  if (title.length) fills.push({title: '표지', kind: 'text', body: title.join('\n'), confidence: 'high', note: '표지 제목'});
}

/** document.xml → 에디터에 채울 내용 */
export function importBulletinXml(xml: string): ImportResult {
  const root = parseDocumentXml(xml);
  const claimed = new Set<Node>(), fills: ImportFill[] = [], unmatched: string[] = [];
  const result: ImportResult = {fills, unmatched};
  readCover(root, result, fills);
  const allParas = paragraphs(root);
  readNews(root, claimed, fills);
  readOrder(root, claimed, fills, allParas);
  readSections(root, claimed, fills, unmatched);
  return result;
}

/** 읽은 내용을 지금 편집 중인 항목에 채운다. 같은 이름의 항목은 덮어쓰고, 없는 좋은 소식 항목은 새로 만든다. */
export function applyImport(items: BulletinItem[], result: ImportResult): {items: BulletinItem[]; added: string[]; filled: string[]} {
  const next = items.map(i => ({...i}));
  const added: string[] = [], filled: string[] = [];
  // 새 좋은 소식은 파일에 적힌 순서대로, 바로 앞에 읽은 소식 뒤에 끼워 넣는다.
  let previousNews = -1;
  const same = (a: string, b: string) => compact(a) === compact(b);
  for (const fill of result.fills) {
    if (fill.title === '표지') {
      const cover = next.findIndex(i => i.kind !== 'image' && (i.printPage === 1 || /표지|하나님 앞에서/.test(i.title)));
      if (cover >= 0 && fill.body) { next[cover] = {...next[cover], title: fill.body}; filled.push('표지'); }
      continue;
    }
    const at = next.findIndex(i => same(i.title, fill.title) && i.kind !== 'image');
    const patch = (item: BulletinItem): BulletinItem => ({
      ...item,
      ...(fill.body !== undefined ? {body: fill.body} : {}),
      content: {...item.content, ...fill.content, disabled: false},
      needsReview: fill.confidence === 'check' ? true : item.needsReview,
    });
    if (at >= 0) { next[at] = patch(next[at]); filled.push(fill.title); if (/^좋은 소식 · /.test(fill.title)) previousNews = at; continue; }
    if (!/^좋은 소식 · /.test(fill.title)) continue;
    const created = patch({id: crypto.randomUUID(), title: fill.title, body: '', kind: fill.kind, webVisible: true, reviewOnCopy: false, needsReview: false});
    const first = next.findIndex(i => /^좋은 소식 · /.test(i.title));
    const place = previousNews >= 0 ? previousNews + 1 : first >= 0 ? first : next.length;
    next.splice(place, 0, {...created, printPage: 4});
    previousNews = place;
    added.push(fill.title);
  }
  return {items: next, added, filled};
}
