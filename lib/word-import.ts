/**
 * Word(.docx) 주보 → 에디터 항목 읽기 (1단계: 우리 변환기가 만든 표 구조 파일).
 * document.xml 문자열만 받는 순수 함수라 브라우저·테스트(node) 어디서나 쓴다.
 * 읽은 결과는 바로 저장하지 않고 에디터에 채우는 "초안"이며, 확신이 낮은 항목은 check로 표시한다.
 */
import type {BlockContent, BlockKind, BulletinItem} from './bulletins';
import {defaultOrderRows, defaultStaffRows, rowIdentity, standingFooter} from './bulletin-defaults.mjs';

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
  fills.push(orderFill(rows, intro, footer, 'high'));
}

type OrderRow = {mark: boolean; label: string; value: string; role: string};
/** 읽은 순서 행을 기본 행과 맞춘다: 빠진 기본 행은 끈 채로 제자리에, 새 행은 그대로 넣는다. */
function orderFill(rows: OrderRow[], intro: string, footer: string, confidence: ImportFill['confidence']): ImportFill {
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
  return {title: '예배 순서', kind: 'worship', content: {rows: out, fullRows: [0], footer, disabledRows: disabled}, confidence};
}

const TORAH_HEAD = /^[<〈]\s*(나의\s*묵상|토라\s*&\s*토브)\s*[>〉]$/;
/** "< 나의 묵상 >" / "< 토라&토브 >" 머리글마다 본문 위치·말씀을 나눈다. */
function readTorah(lines: string[], fills: ImportFill[], unmatched: string[]) {
  for (let i = 0; i < lines.length;) {
    const m = lines[i].match(TORAH_HEAD);
    if (!m) { unmatched.push(lines[i]); i++; continue; }
    let j = i + 1; while (j < lines.length && !TORAH_HEAD.test(lines[j])) j++;
    const part = lines.slice(i + 1, j);
    fills.push({title: m[1].replace(/\s+/g, '') === '나의묵상' ? '나의 묵상' : '토라&토브', kind: 'sermon', content: {reference: part[0] ?? ''}, body: part.slice(1).join('\n'), confidence: 'high'});
    i = j;
  }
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

  readTorah(lines('토라&토브'), fills, unmatched);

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

/* ───────── 2단계: 글상자로 만든 옛 방식 파일 ───────── */

/** 글상자(w:txbxContent) 안의 글을 상자별 줄 목록으로. Word 호환용 중복(mc:Fallback)은 뺀다. */
export function textBoxLines(xml: string): string[][] {
  const stripped = xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '');
  const boxes: string[][] = [];
  for (const m of stripped.matchAll(/<w:txbxContent>([\s\S]*?)<\/w:txbxContent>/g)) {
    const lines = paragraphs(parseDocumentXml(m[1])).map(l => l.replace(/ {3,}/g, '   ').trim()).filter(Boolean);
    if (lines.length) boxes.push(lines);
  }
  return boxes;
}

const DOTS = /^[…\s.·]+$/;
const ROLE = /^(다\s*같\s*이|인\s*도\s*자|.+(?:목사|집사|전도사|장로|권사))$/;
const NEWS_START = /^\s*(\d+)\s*[.．]\s*[<〈]\s*([^>〉]+?)\s*[>〉]\s*(.*)$/;
const NEWS_NAMED = /^\s*[<〈]\s*([^>〉]+?)\s*[>〉]\s*(.*)$/;

/** "11/15 백선남집사 /22 최인수집사 12/6 …" → [날짜, 값][] ("/22"는 앞의 달을 따른다) */
function dateValues(text: string): [string, string][] {
  const out: [string, string][] = [];
  let month = '', last = -1;
  const marks = [...text.matchAll(/(\d{1,2})\s*\/\s*(\d{1,2})(?=\s|$)|\/\s*(\d{1,2})(?=\s|$)/g)];
  marks.forEach((m, i) => {
    if (m[1]) month = m[1];
    const date = `${m[1] ?? month}/${m[2] ?? m[3]}`;
    const end = i + 1 < marks.length ? marks[i + 1].index! : text.length;
    out.push([date, text.slice(m.index! + m[0].length, end).trim()]);
    last = i;
  });
  return last < 0 ? [] : out;
}

function readNewsLines(lines: string[], fills: ImportFill[]) {
  type Entry = {name: string; first: string; more: string[]};
  const entries: Entry[] = [];
  for (const line of lines) {
    const numbered = line.match(NEWS_START);
    if (numbered) { entries.push({name: numbered[2], first: numbered[3].trim(), more: []}); continue; }
    const named = line.match(NEWS_NAMED);
    const current = entries[entries.length - 1];
    // 번호 없이 이어지는 <온라인 건축헌금>은 앞의 헌금 계좌에 붙고, <안내>는 기도 줄 바로 아래의 새 항목이다.
    if (named && current && /헌금/.test(current.name) && /헌금/.test(named[1])) { current.more.push(`${named[1]}: ${named[2].trim()}`); continue; }
    if (named) { entries.push({name: named[1], first: named[2].trim(), more: []}); continue; }
    if (current) current.more.push(line.trim());
  }
  const prayer = entries.find(e => compact(e.name) === '기도'), guide = entries.find(e => compact(e.name) === '안내');
  for (const e of entries) {
    const name = compact(e.name);
    if (e === prayer || e === guide) continue;
    if (/헌금/.test(name)) {
      fills.push({title: '좋은 소식 · 헌금', kind: 'text', body: [`${e.name}: ${e.first}`, ...e.more].join('\n'), confidence: 'high'});
      continue;
    }
    fills.push({title: `좋은 소식 · ${e.name}`, kind: 'text', body: [e.first, ...e.more].map(l => l.trim()).filter(Boolean).join('\n'), confidence: 'high'});
  }
  if (prayer) {
    const prayers = dateValues(prayer.first), guides = guide ? dateValues(guide.first) : [];
    const rows = prayers.map(([date, who], i) => [date, tidyPerson(who), guides[i]?.[1] ?? '']);
    if (rows.length) fills.push({title: '좋은 소식 · 기도･안내', kind: 'worship', content: {rows}, confidence: 'check', note: '날짜별 기도·안내 이름이 맞는지 확인해 주세요.'});
    if (guide?.more.length) fills.push({title: '좋은 소식 · 안내', kind: 'text', body: guide.more.join('\n'), confidence: 'high'});
  }
}

function readOrderLines(lines: string[], fills: ImportFill[]) {
  const rows: OrderRow[] = [];
  let mark = false, current: {label: string; mark: boolean; tokens: string[]} | null = null;
  let intro = '';
  const finish = () => {
    if (!current) return;
    let role = '', value = '';
    const tokens = current.tokens;
    if (tokens.length && ROLE.test(tokens[tokens.length - 1])) role = tokens.pop()!;
    value = tokens.join(' ');
    rows.push({mark: current.mark, label: current.label, value, role: tidyRole(role)});
    current = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (/^↑$/.test(line)) { finish(); mark = true; continue; }
    if (/^↑\s*표/.test(line)) { finish(); continue; }
    if (ORDER_LABELS.has(rowIdentity(line)) || ORDER_LABELS.has(rowIdentity(line.replace(/\s/g, '')))) {
      finish(); current = {label: line.replace(/\s+/g, ' ').replace(/^(.)\s(.)$/, '$1$2'), mark, tokens: []}; mark = false; continue;
    }
    if (!current) { if (/하나님은/.test(line)) intro = line; continue; }
    if (DOTS.test(line)) continue;
    // "………헌금은 헌금함에 하시면 됩니다……" 처럼 점선 속에 든 값
    current.tokens.push(line.replace(/[…·]{2,}/g, ' ').replace(/\s+/g, ' ').trim());
  }
  finish();
  if (rows.length < 4) return false;
  // 글자 사이를 벌려 쓴 이름("찬   송")은 공백을 줄여 기본 이름에 맞춘다.
  const tidy = rows.map(r => ({...r, label: defaultOrderRows.map(d => d[0].replace(/^↑\s*/, '')).find(d => rowIdentity(d) === rowIdentity(r.label)) ?? r.label}));
  const introText = '↑ ' + (intro || defaultOrderRows[0][0].replace(/^↑\s*/, '')).replace(/^↑\s*/, '').replace(/\s*\(일어섬\)\s*$/, '').trim();
  fills.push(orderFill(tidy, introText, standingFooter, 'check'));
  return true;
}

function readStaffLines(lines: string[], fills: ImportFill[]) {
  const defaults = defaultStaffRows;
  const found: string[][] = [];
  for (let i = 0; i < lines.length; i += 2) {
    const label = lines[i], value = (lines[i + 1] ?? '').trim();
    // 영상과 유튜브를 따로 적은 옛 모양은 기본 칸 하나로 합친다.
    if (compact(label) === '예배영상' && compact(lines[i + 2] ?? '') === '유튜브팀') {
      found.push([defaults.find(d => compact(d[0]) === '영상･유튜브')?.[0] ?? '영상･유튜브', [value, lines[i + 3] ?? ''].map(v => v.trim()).filter(Boolean).join(' ･ ')]);
      i += 2; continue;
    }
    // 예배 찬양·반주는 이름을 공백으로만 이어 적은 경우가 많아 기본 모양(' · ')으로 맞춘다.
    const names = /^(예배찬양|예배반주)$/.test(compact(label)) ? value.split(/\s+/).join(' · ') : value;
    found.push([defaults.find(d => rowIdentity(d[0]) === rowIdentity(label))?.[0] ?? label.trim(), names]);
  }
  // 기본 칸 순서를 따르고, 새 칸은 맨 끝의 교회 청소 앞에 둔다.
  const order = (row: string[]) => { const at = defaults.findIndex(d => d[0] === row[0]); return at >= 0 ? at : defaults.length - 1.5; };
  const rows = found.map((row, i) => ({row, i})).sort((x, y) => order(x.row) - order(y.row) || x.i - y.i).map(({row}) => [row[0], row[1], '']);
  if (rows.length) fills.push({title: '섬기는 이들', kind: 'worship', content: {rows}, confidence: 'check', note: '담당자 칸을 확인해 주세요.'});
}

function readVolunteerLines(lines: string[], fills: ImportFill[]) {
  const labels = lines.filter(l => /^(교회\s*청소|기도\s*인도)$/.test(l)).map(l => l.replace(/\s+/g, ' '));
  const rest = lines.filter(l => !/^(교회\s*청소|기도\s*인도)$/.test(l));
  const rows = labels.map((label, i) => {
    const text = rest[i] ?? '', date = text.match(/\d{1,2}\/\d{1,2}/)?.[0] ?? '';
    return [label, tidyPerson(text.replace(date, '').trim()), date];
  });
  if (rows.length) fills.push({title: '다음 주 봉사위원', kind: 'worship', content: {rows}, confidence: 'check', note: '봉사위원 이름·날짜 위치를 확인해 주세요.'});
}

/** 글상자 하나가 무엇인지 알아보고 해당 칸으로 읽는다. */
function readBoxes(boxes: string[][], result: ImportResult, fills: ImportFill[], unmatched: string[]) {
  const datePattern = /^(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})/;
  for (const lines of boxes) {
    const joined = lines.join('\n'), compactFirst = compact(lines[0]);
    const date = lines.map(l => l.match(datePattern)).find(Boolean);
    if (date && lines.length <= 4) {
      result.serviceDate ??= `${date[1]}-${date[2].padStart(2, '0')}-${date[3].padStart(2, '0')}`;
      const issue = lines.map(l => l.match(/^(\d+)\s*호$/)).find(Boolean);
      if (issue) result.issueNumber ??= Number(issue[1]);
    } else if (lines.filter(l => NEWS_START.test(l)).length >= 2) readNewsLines(lines, fills);
    else if (lines.some(l => TORAH_HEAD.test(l))) readTorah(lines, fills, unmatched);
    else if (lines.filter(l => ORDER_LABELS.has(rowIdentity(l.replace(/\s/g, '')))).length >= 4) { if (!readOrderLines(lines, fills)) unmatched.push(lines[0]); }
    else if (/^(담임\s*목사)$/.test(lines[0])) readStaffLines(lines, fills);
    else if (/^(교회\s*청소|기도\s*인도)$/.test(lines[0]) && lines.length <= 8) readVolunteerLines(lines, fills);
    else if (/하늘보좌|예배\s*안내/.test(joined) && lines.length <= 14 && /오전|저녁|새벽/.test(joined)) continue; // 예배 안내(기본 설정)
    else if (lines.every(l => /^[-•·]\s*\S/.test(l)) && /예배\s*말씀/.test(joined)) {
      fills.push({title: '예배 공지사항', kind: 'text', body: lines.map(l => l.replace(/^[-•·]\s*/, '').replace(/\s*:\s*/, ': ').trim()).join('\n'), confidence: 'high'});
    } else {
      const last = lines[lines.length - 1], by = last.match(/^(.*?)\s*([<〈][^<>〈〉]+[>〉])\s*$/);
      if (by && by[1].length > 20 || (by && lines.length > 1)) {
        const body = [...lines.slice(0, -1), by![1]].map(l => l.trim()).filter(Boolean).join('\n');
        fills.push({title: '묵상 가이드', kind: 'text', body, content: {attribution: by![2]}, confidence: 'check', note: '묵상 글과 글쓴이를 확인해 주세요.'});
      } else if (lines.length >= 2 && joined.length > 40) {
        fills.push({title: '기도', kind: 'text', body: joined, confidence: 'check', note: '기도문인지 확인해 주세요.'});
      } else if (compactFirst) unmatched.push(lines[0]);
    }
  }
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
  // 표로 읽지 못한 칸은 글상자(옛 방식)에서 찾는다. 표에서 읽은 칸은 그대로 둔다.
  const boxFills: ImportFill[] = [];
  readBoxes(textBoxLines(xml), result, boxFills, unmatched);
  // 옛 방식 표지 제목은 글상자 밖 본문 두 줄("하나님 앞에서" / 절기 이름)이다.
  if (!fills.some(f => f.title === '표지')) {
    const at = allParas.findIndex(p => /^하나님\s*앞에서/.test(p));
    if (at >= 0) {
      const next = allParas[at + 1];
      const title = [allParas[at], next && next.length <= 20 && !/\d{4}\s*\./.test(next) ? next : ''].filter(Boolean);
      fills.push({title: '표지', kind: 'text', body: title.join('\n'), confidence: 'check', note: '표지 제목'});
    }
  }
  const have = new Set(fills.map(f => compact(f.title)));
  const haveNews = fills.some(f => /^좋은소식·/.test(compact(f.title)));
  for (const fill of boxFills) {
    if (/^좋은소식·/.test(compact(fill.title)) ? haveNews : have.has(compact(fill.title))) continue;
    fills.push(fill);
  }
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
