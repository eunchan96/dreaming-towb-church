/** 인쇄 미리보기의 글자별 서식: [시작, 끝(제외), 서식] 구간. 정렬은 줄 단위로만 쓴다. */
export type MarkStyle = { color?: string; size?: number; bold?: boolean; align?: 'left' | 'center' | 'right' };
export type Mark = [number, number, MarkStyle];

/** 글이 바뀌면 구간을 새 글에 맞게 옮긴다. 구간 경계에 새로 친 글자는 서식을 이어받지 않는다. */
export function shiftMarks(marks: readonly Mark[], before: string, after: string): Mark[] {
  if (before === after) return marks.map(mark => [...mark]);
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  const oldEnd = before.length - tail, delta = after.length - before.length;
  const start = (at: number) => at >= oldEnd ? at + delta : Math.min(at, head);
  const end = (at: number) => at <= head ? at : at >= oldEnd ? at + delta : head;
  return marks.map(([a, b, style]): Mark => [start(a), end(b), style]).filter(([a, b]) => b > a);
}

/** 겹친 구간을 경계마다 나눠 서식을 다시 만든다. change가 각 조각의 서식을 정한다. */
function rebuild(marks: readonly Mark[], extra: readonly number[], change: (style: MarkStyle, from: number) => MarkStyle): Mark[] {
  const edges = [...new Set([...marks.flatMap(([a, b]) => [a, b]), ...extra])].sort((a, b) => a - b);
  const out: Mark[] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const from = edges[i], to = edges[i + 1];
    const style = change(Object.assign({}, ...marks.filter(([a, b]) => a <= from && b >= to).map(mark => mark[2])), from);
    if (!Object.keys(style).length) continue;
    const last = out.at(-1);
    if (last && last[1] === from && sameStyle(last[2], style)) last[1] = to;
    else out.push([from, to, style]);
  }
  return out;
}
const sameStyle = (a: MarkStyle, b: MarkStyle) => a.color === b.color && a.size === b.size && a.bold === b.bold && a.align === b.align;

/** from~to의 글자에 서식을 더한다. */
export function paintMarks(marks: readonly Mark[], from: number, to: number, patch: MarkStyle): Mark[] {
  if (to <= from) return marks.map(mark => [...mark]);
  return rebuild(marks, [from, to], (style, at) => {
    if (at < from || at >= to) return style;
    const next: MarkStyle = { ...style, ...patch };
    for (const key of Object.keys(next) as (keyof MarkStyle)[]) if (next[key] === undefined) delete next[key];
    return next;
  });
}

/** 칸 전체에 서식을 걸 때, 글자별로 따로 정해 둔 같은 종류의 서식을 지운다. */
export function dropMarkProps(marks: readonly Mark[], keys: readonly (keyof MarkStyle)[]): Mark[] {
  return rebuild(marks, [], style => { for (const key of keys) delete style[key]; return style; });
}

/** 선택한 글자가 걸친 줄 전체(줄바꿈 포함)의 범위. */
export function lineRange(text: string, from: number, to: number): [number, number] {
  const start = text.lastIndexOf('\n', from - 1) + 1;
  const end = text.indexOf('\n', Math.max(from, to - 1));
  return [from === 0 ? 0 : start, end < 0 ? text.length : end + 1];
}

/** from~to가 모두 같은 값을 가질 때만 그 값. */
export function commonStyle(marks: readonly Mark[], from: number, to: number): MarkStyle {
  const covering = marks.filter(([a, b]) => a < to && b > from);
  if (!covering.length) return {};
  const out: MarkStyle = {};
  for (const key of ['color', 'size', 'bold', 'align'] as const) {
    let at = from;
    const value = covering[0][2][key];
    for (const [a, b, style] of covering) if (a <= at && style[key] === value) at = b;
    if (value !== undefined && at >= to) Object.assign(out, { [key]: value });
  }
  return out;
}

export type Segment = { text: string; style?: MarkStyle };
export function markedSegments(text: string, marks: readonly Mark[], offset = 0): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  for (const [a, b, { align: _align, ...style }] of [...marks].sort((x, y) => x[0] - y[0])) {
    void _align;
    const from = Math.max(at, a - offset), to = Math.min(text.length, b - offset);
    if (to <= from || !Object.keys(style).length) continue;
    if (from > at) out.push({ text: text.slice(at, from) });
    out.push({ text: text.slice(from, to), style });
    at = to;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** 줄 정렬이 하나라도 있으면 줄마다 나눈다(각 줄의 글은 끝의 줄바꿈을 포함). 없으면 한 덩어리. */
export function markedLines(text: string, marks: readonly Mark[]): { align?: MarkStyle['align']; segments: Segment[] }[] {
  if (!marks.some(mark => mark[2].align)) return [{ segments: markedSegments(text, marks) }];
  let offset = 0;
  return (text.match(/[^\n]*\n|[^\n]+/g) ?? []).map(line => {
    const at = offset;
    offset += line.length;
    return { align: marks.find(([a, b, style]) => style.align && a <= at && b > at)?.[2].align ?? undefined, segments: markedSegments(line, marks, at) };
  });
}
