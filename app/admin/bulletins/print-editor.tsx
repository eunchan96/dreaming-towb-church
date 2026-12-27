'use client';
import Select from '../select';
import {createContext,Fragment,useContext,useEffect,useLayoutEffect,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import type {BulletinItem} from '@/lib/bulletins';
import {makeBrowserClient} from '@/lib/bulletin-store';
import css from './print-preview.module.css';
import {commonStyle,dropMarkProps,lineRange,markedLines,paintMarks,shiftMarks,type Mark,type MarkStyle} from '@/lib/text-marks';

type Marks={text:string;ranges:Mark[]};
type FontStyle={size?:number;bold?:boolean;color?:string;align?:'left'|'center'|'right';marks?:Marks};
const palette:[string,string][]=[['먹색','#342b25'],['검정','#111111'],['회색','#6b6660'],['갈색','#866738'],['황토','#a8741a'],['주황','#d4711c'],['벽돌색','#9b3434'],['빨강','#cf2e2e'],['분홍','#c2457a'],['보라','#6a3f8f'],['남색','#23408e'],['파랑','#1f5fae'],['하늘','#2b86c0'],['청록','#16807a'],['녹색','#365a4a'],['초록','#0b7d38'],['올리브','#6f7f22']];
const colors=palette.map(([,value])=>value);
const sizes=[8,8.5,9,10,11,12,14,16,18,22,26];
type Selection={id:string;label:string;value:string;range?:[number,number]};
type Context={formats:Record<string,FontStyle>;select:(value:Selection)=>void;remark?:(id:string,marks:Marks)=>void;editable:boolean;replace:(item:BulletinItem)=>void;toolbar?:ReactNode;plain?:boolean;webFormats?:boolean};
export const PrintContext=createContext<Context>({formats:{},select:()=>{},editable:false,replace:()=>{}});
export type PrintFormats=Record<string,FontStyle>;
/** 글자 구간 서식을 화면 스타일로. 정렬은 줄 단위로 따로 건다. */
export const markCss=(style:MarkStyle):CSSProperties=>({...(style.color?{color:style.color}:{}),...(style.size?{fontSize:`${style.size}pt`}:{}),...(style.bold!==undefined?{fontWeight:style.bold?700:400}:{})});
function cleanStyle(v:FontStyle|undefined):MarkStyle{return {...(sizes.includes(v?.size??0)?{size:v!.size}:{}),...(typeof v?.bold==='boolean'?{bold:v.bold}:{}),...(colors.includes(v?.color??'')?{color:v!.color}:{}),...(['left','center','right'].includes(v?.align??'')?{align:v!.align}:{})};}
function cleanMarks(raw:unknown):Marks|undefined{
 const value=raw as Marks|undefined;if(typeof value?.text!=='string'||value.text.length>20000||!Array.isArray(value.ranges))return;
 const ranges=value.ranges.slice(0,200).flatMap((r):Mark[]=>{if(!Array.isArray(r)||!Number.isInteger(r[0])||!Number.isInteger(r[1])||r[0]<0||r[1]<=r[0])return [];const style=cleanStyle(r[2]);return Object.keys(style).length?[[r[0],r[1],style]]:[];});
 return ranges.length?{text:value.text,ranges}:undefined;
}
/** Keep only known values (sizes, palette colors, alignments) from stored or received formats. */
export function cleanFormats(raw:unknown):PrintFormats{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return {};
 return Object.fromEntries(Object.entries(raw).slice(0,3000).map(([id,value])=>{const v=value as FontStyle,marks=cleanMarks(v?.marks);return [id,{...cleanStyle(v),...(marks?{marks}:{})} as FontStyle] as const;}).filter(([,v])=>Object.keys(v).length));
}
function loadFormats(key:string):PrintFormats{try{return cleanFormats(JSON.parse(localStorage.getItem(key)??'{}'));}catch{return {};}}
const Icon=({d,size=16}:{d:string;size?:number})=><svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d}/></svg>;
const chevron='M6 9l6 6 6-6';
const alignIcons={left:'M4 6h16M4 10h10M4 14h16M4 18h10',center:'M4 6h16M7 10h10M4 14h16M7 18h10',right:'M4 6h16M10 10h10M4 14h16M10 18h10'} as const;

/**
 * Print formats per bulletin. Saved in the DB (bulletin_print_formats) so the public bulletin shows the same look;
 * this browser keeps a copy so the editor opens instantly. `initialFormats` (public pages) skips the DB entirely.
 */
export function PrintEditorProvider({bulletinId,editable,onReplace,children,plain=false,webFormats=false,initialFormats}:{bulletinId:string;editable:boolean;onReplace:(item:BulletinItem)=>void;children:ReactNode;plain?:boolean;webFormats?:boolean;initialFormats?:PrintFormats}){
 const key=`church-bulletin-print-v1:${bulletinId}`,remote=!initialFormats;
 const [formats,setFormats]=useState<PrintFormats>(()=>initialFormats?cleanFormats(initialFormats):loadFormats(key)),[selected,setSelected]=useState<Selection|null>(null),[notice,setNotice]=useState('');
 const [client]=useState(()=>remote?makeBrowserClient():null),saveTimer=useRef<number|undefined>(undefined);
 const field:FontStyle=selected?formats[selected.id]??{}:{},range=selected?.range;
 const ranges=selected&&field.marks?shiftMarks(field.marks.ranges,field.marks.text,selected.value):[];
 // 글자를 골라 두면 도구에 그 글자의 서식을 보인다.
 const current:FontStyle=range?{...field,...commonStyle(ranges,...range),...(commonStyle(ranges,...lineRange(selected!.value,...range)).align?{align:commonStyle(ranges,...lineRange(selected!.value,...range)).align}:{})}:field;
 // Load the saved formats; if only this browser has some (from before DB saving), upload them once.
 useEffect(()=>{if(!client)return;let active=true;void client.from('bulletin_print_formats').select('formats').eq('bulletin_id',bulletinId).maybeSingle().then(({data,error})=>{if(!active||error)return;const saved=cleanFormats(data?.formats);const local=loadFormats(key);
  if(Object.keys(saved).length){setFormats(saved);try{localStorage.setItem(key,JSON.stringify(saved));}catch{}}
  else if(Object.keys(local).length&&editable)void client.from('bulletin_print_formats').upsert({bulletin_id:bulletinId,formats:local,updated_at:new Date().toISOString()});});return()=>{active=false;};},[client,bulletinId,key,editable]);
 // Other previews of the same bulletin (e.g. the web preview) pick up format changes right away.
 useEffect(()=>{if(!remote)return;const sync=(e:Event)=>{if((e as CustomEvent<string>).detail===key)setFormats(loadFormats(key));};window.addEventListener('print-formats',sync);return()=>window.removeEventListener('print-formats',sync);},[key,remote]);
 function store(next:PrintFormats){setFormats(next);try{localStorage.setItem(key,JSON.stringify(next));window.dispatchEvent(new CustomEvent('print-formats',{detail:key}));}catch{}
  if(!client)return;window.clearTimeout(saveTimer.current);saveTimer.current=window.setTimeout(()=>{void client.from('bulletin_print_formats').upsert({bulletin_id:bulletinId,formats:next,updated_at:new Date().toISOString()}).then(({error})=>setNotice(error?'서식을 저장하지 못했습니다. 연결을 확인해 주세요.':''));},500);}
 function withMarks(style:FontStyle,marks:Marks){const next={...style};if(marks.ranges.length)next.marks=marks;else delete next.marks;return next;}
 // 글자를 골라 둔 상태면 그 글자에만(정렬은 그 줄에), 아니면 칸 전체에 적용한다.
 function format(changes:MarkStyle){if(!selected)return;
  if(range){const target=changes.align?lineRange(selected.value,...range):range;store({...formats,[selected.id]:withMarks(field,{text:selected.value,ranges:paintMarks(ranges,...target,changes)})});return;}
  const merged:FontStyle={...field,...changes};if(merged.size===undefined)delete merged.size;
  store({...formats,[selected.id]:withMarks(merged,{text:selected.value,ranges:dropMarkProps(ranges,Object.keys(changes) as (keyof MarkStyle)[])})});}
 function remark(id:string,marks:Marks){store({...formats,[id]:withMarks(formats[id]??{},marks)});}
 function reset(){if(!selected)return;
  if(range){store({...formats,[selected.id]:withMarks(field,{text:selected.value,ranges:paintMarks(ranges,...range,{color:undefined,size:undefined,bold:undefined,align:undefined})})});return;}
  const next={...formats};delete next[selected.id];store(next);}
 const toolbar=<div className={css.formatBar} role="group" aria-label="인쇄 서식 도구">
  <span className={css.selection} data-empty={!selected||undefined}>{selected?`${selected.label}${range?' · 선택한 글자':''}`:'서식을 바꿀 문단이나 칸을 누르세요'}</span>
  <span className={css.tools} onMouseDown={range?e=>{if((e.target as HTMLElement).closest('button'))e.preventDefault();}:undefined}>
   <Select size="small" aria-label="인쇄 글자 크기" disabled={!selected} value={String(current.size??'')} onChange={value=>format({size:value?Number(value):undefined})} options={[{value:'',label:'기본 크기'},...sizes.map(size=>({value:String(size),label:`${size}pt`}))]}/>
   <button type="button" className={css.iconTool} aria-label="굵게" title="굵게" aria-pressed={current.bold??false} disabled={!selected} onClick={()=>format({bold:!current.bold})}><Icon d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/></button>
   <ColorPicker disabled={!selected} value={current.color??'#342b25'} onChange={color=>format({color})}/>
   <span className={css.segment} role="group" aria-label="인쇄 문단 정렬">{(['left','center','right'] as const).map(align=><button key={align} type="button" className={css.iconTool} aria-label={align==='left'?'왼쪽 정렬':align==='center'?'가운데 정렬':'오른쪽 정렬'} title={align==='left'?'왼쪽':align==='center'?'가운데':'오른쪽'} aria-pressed={(current.align??'left')===align} disabled={!selected} onClick={()=>format({align})}><Icon d={alignIcons[align]}/></button>)}</span>
   <button type="button" className={css.resetTool} disabled={!selected} onClick={reset}><Icon d="M4 12a8 8 0 1 0 3-6.2M4 4v5h5" size={14}/>초기화</button>
  </span>
  {notice?<p role="status">{notice}</p>:null}</div>;
 return <PrintContext value={{formats,select:setSelected,remark,editable,replace:onReplace,toolbar,plain,webFormats}}>{children}</PrintContext>;
}
/** Color dropdown: each choice shows its actual color as a dot beside the name. */
function ColorPicker({value,disabled,onChange}:{value:string;disabled:boolean;onChange:(color:string)=>void}){
 const [open,setOpen]=useState(false),root=useRef<HTMLSpanElement>(null),button=useRef<HTMLButtonElement>(null);
 const current=palette.find(([,color])=>color===value)??palette[0];
 useLayoutEffect(()=>{if(!open)return;const away=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);};const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();setOpen(false);button.current?.focus();}};document.addEventListener('pointerdown',away);document.addEventListener('keydown',key,true);root.current?.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus();return()=>{document.removeEventListener('pointerdown',away);document.removeEventListener('keydown',key,true);};},[open]);
 return <span ref={root} className={css.colorPicker}>
  <button ref={button} type="button" aria-label={`인쇄 글자 색상 ${current[0]}`} aria-haspopup="listbox" aria-expanded={open} disabled={disabled} className={css.colorButton} onClick={()=>setOpen(!open)}><span className={css.colorDot} style={{background:current[1]}} aria-hidden="true"/>{current[0]}<span className={css.colorCaret}><Icon d={chevron} size={14}/></span></button>
  {open?<span role="listbox" aria-label="인쇄 글자 색상" className={css.colorList}>{palette.map(([label,color])=><button key={color} type="button" role="option" aria-selected={color===value} onClick={()=>{onChange(color);setOpen(false);button.current?.focus();}}><span className={css.colorDot} style={{background:color}} aria-hidden="true"/>{label}</button>)}</span>:null}
 </span>;
}
/*
 * 칸의 DOM ↔ 글. 서식 구간이 없으면 예전처럼 innerText를 쓴다. 구간이 있으면 줄바꿈을 글자(\n)로 그대로 두고 span만 씌운다.
 * data-marked인 칸의 맨 끝 <br>은 빈 마지막 줄을 보이기 위한 것이라 글에 넣지 않는다.
 */
const nodesIn=(root:Node)=>{const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT),list:(Text|Element)[]=[];for(let node=walker.nextNode();node;node=walker.nextNode())if(node instanceof Text||node.nodeName==='BR')list.push(node as Text|Element);return list;};
function fieldText(root:HTMLElement){
 if(!root.dataset.marked)return root.innerText.replace(/\r/g,'');
 const nodes=nodesIn(root);if(nodes.at(-1)?.nodeName==='BR')nodes.pop();
 return nodes.map(node=>node instanceof Text?node.data:'\n').join('').replace(/\r/g,'');
}
/** 칸 안의 DOM 위치를 글자 수로 바꾼다(<br>은 1글자). */
function offsetIn(root:Node,node:Node,offset:number){
 const range=document.createRange();range.selectNodeContents(root);range.setEnd(node,offset);
 return nodesIn(range.cloneContents()).reduce((sum,item)=>sum+(item instanceof Text?item.length:1),0);
}
function pointAt(root:Node,at:number):[Node,number]{
 let left=at;
 for(const node of nodesIn(root)){
  if(node instanceof Text){if(left<=node.length)return [node,left];left-=node.length;}
  else{const parent=node.parentNode!;if(left===0)return [parent,[...parent.childNodes].indexOf(node)];left-=1;}
 }
 return [root,root.childNodes.length];
}
/** 화면에 그려진 모양을 [서식, 글] 목록으로. 같은 서식이 이어지면 합친다. */
function runs(list:[string,string][]){return JSON.stringify(list.reduce<[string,string][]>((out,[key,text])=>{const last=out.at(-1);if(last&&last[0]===key)last[1]+=text;else if(text)out.push([key,text]);return out;},[]));}
/** 글과 글자별 서식을 칸에 그린다. 이미 같은 모양이면 건드리지 않고, 다시 그릴 때는 커서를 되돌린다. */
function paintField(root:HTMLDivElement,value:string,marks:Mark[]){
 const lines=markedLines(value,marks),marked=marks.length>0;
 const keyOf=(line?:string,style?:MarkStyle)=>`${line??''}|${style?JSON.stringify(markCss(style)):''}`;
 if(marked){
  const wanted=runs(lines.flatMap(line=>line.segments.map((part):[string,string]=>[keyOf(line.align,part.style),part.text])));
  const shown=runs(nodesIn(root).flatMap((node):[string,string][]=>node instanceof Text?[[`${node.parentElement?.closest<HTMLElement>('[data-line]')?.dataset.line??''}|${node.parentElement?.closest<HTMLElement>('[data-mark]')?.dataset.mark??''}`,node.data]]:[]));
  if(root.dataset.marked&&shown===wanted&&fieldText(root)===value)return;
 }else if(!root.dataset.marked&&fieldText(root)===value)return;
 const selection=window.getSelection(),focused=document.activeElement===root&&selection?.rangeCount;
 const caret=focused?[offsetIn(root,selection.anchorNode!,selection.anchorOffset),offsetIn(root,selection.focusNode!,selection.focusOffset)] as const:null;
 if(!marked){delete root.dataset.marked;root.innerText=value;}
 else{
  root.dataset.marked='true';
  root.replaceChildren(...lines.flatMap(line=>{
   const parts=line.segments.map(part=>{if(!part.style)return document.createTextNode(part.text);const span=document.createElement('span');span.dataset.mark=JSON.stringify(markCss(part.style));Object.assign(span.style,markCss(part.style));span.textContent=part.text;return span;});
   if(!line.align)return parts;
   const block=document.createElement('span');block.dataset.line=line.align;block.style.display='block';block.style.textAlign=line.align;block.append(...parts);return [block];
  }),...(value.endsWith('\n')?[document.createElement('br')]:[]));
 }
 if(caret&&selection)selection.setBaseAndExtent(...pointAt(root,caret[0]),...pointAt(root,caret[1]));
}
export function PrintFormatToolbar(){return useContext(PrintContext).toolbar;}
export function PrintText({id,label,value,onChange,maxLength=20000,className,numeric=false}:{id:string;label:string;value:string;onChange?:(value:string)=>void;maxLength?:number;className?:string;numeric?:boolean}){
 const {formats,select,remark,editable,plain,webFormats}=useContext(PrintContext),ref=useRef<HTMLDivElement>(null),composing=useRef(false),style=formats[id]??{};
 const canEdit=editable&&!!onChange;
 const marks=style.marks?shiftMarks(style.marks.ranges,style.marks.text,value):[],marksKey=JSON.stringify(marks),[composed,setComposed]=useState(0);
 // 한글 조합 중에는 DOM을 다시 만들지 않는다(글자가 깨진다).
 useLayoutEffect(()=>{if(ref.current&&!composing.current)paintField(ref.current,value,marks);},[value,marksKey,composed]);// eslint-disable-line react-hooks/exhaustive-deps
 // 칸 안에서 고른 글자를 서식 도구에 알린다. 도구로 초점이 옮겨 가면 마지막 선택을 유지한다.
 useEffect(()=>{if(plain)return;const report=()=>{const root=ref.current,selection=window.getSelection();if(!root||document.activeElement!==root||!selection?.rangeCount)return;const picked=selection.getRangeAt(0);if(!root.contains(picked.startContainer)||!root.contains(picked.endContainer))return;const from=offsetIn(root,picked.startContainer,picked.startOffset),to=offsetIn(root,picked.endContainer,picked.endOffset);select({id,label,value:fieldText(root),...(to>from?{range:[from,to] as [number,number]}:{})});};document.addEventListener('selectionchange',report);return()=>document.removeEventListener('selectionchange',report);},[plain,select,id,label]);
 const cssStyle:CSSProperties={...(style.size?{fontSize:`${style.size}pt`}:{}),...(style.bold!==undefined?{fontWeight:style.bold?700:400}:{}),color:style.color,textAlign:style.align};
 function changed(){if(!ref.current)return;let text=fieldText(ref.current).replace(/\u00a0/g,' ');if(numeric&&!/^\d{0,12}$/.test(text.replace(/[,원\s]/g,''))){ref.current.innerText=value;return;}if(text.length>maxLength){text=text.slice(0,maxLength);ref.current.innerText=text;}if(text!==value){if(marks.length)remark?.(id,{text,ranges:shiftMarks(marks,value,text)});onChange?.(text);}}
 function insertText(text:string){const selection=window.getSelection();if(!selection?.rangeCount)return;const range=selection.getRangeAt(0);if(!ref.current?.contains(range.commonAncestorContainer))return;range.deleteContents();const node=document.createTextNode(text);range.insertNode(node);range.setStartAfter(node);range.collapse(true);selection.removeAllRanges();selection.addRange(range);changed();}
 // Admin web preview shows the print formats saved in this browser; sizes scale from the 8.5pt print base.
 // The public site has no access to them (they live in this browser only).
 if(plain){const web:CSSProperties|undefined=webFormats?{...(style.size?{fontSize:`${(style.size/8.5).toFixed(3)}em`}:{}),...(style.bold!==undefined?{fontWeight:style.bold?700:400}:{}),color:style.color,textAlign:style.align}:undefined;return <div className={`${css.printText} ${className??''}`} style={web} data-empty={!value}>{webFormats&&marks.length?markedLines(value,marks).map((line,i)=>{const parts=line.segments.map((part,j)=><span key={j} style={part.style?markCss(part.style):undefined}>{part.text}</span>);return line.align?<span key={i} style={{display:'block',textAlign:line.align}}>{parts}</span>:<Fragment key={i}>{parts}</Fragment>;}):value}</div>;}
 return <div ref={ref} className={`${css.printText} ${className??''}`} style={cssStyle} tabIndex={0} role="textbox" aria-readonly={!canEdit} aria-label={label} aria-multiline="true" data-print-field={id} data-empty={!value} contentEditable={canEdit?'plaintext-only':false} suppressContentEditableWarning onFocus={()=>select({id,label,value})} onInput={changed} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;setComposed(n=>n+1);}} onKeyDown={e=>{if(canEdit&&e.key==='Enter'&&!e.nativeEvent.isComposing&&ref.current?.dataset.marked){e.preventDefault();insertText('\n');return;}if((e.ctrlKey||e.metaKey)&&['b','i','u'].includes(e.key.toLowerCase()))e.preventDefault();}} onPaste={e=>{if(!canEdit)return;e.preventDefault();const selection=window.getSelection();if(!selection?.rangeCount)return;const range=selection.getRangeAt(0);if(!ref.current?.contains(range.commonAncestorContainer))return;range.deleteContents();insertText(e.clipboardData.getData('text/plain').replace(/\r/g,''));}}/>;
}
