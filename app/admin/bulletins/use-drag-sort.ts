import {useEffect,useRef,type PointerEvent,type RefObject} from 'react';
import {flushSync} from 'react-dom';

const EASE='transform 180ms cubic-bezier(.2,.8,.2,1)';

/** 손잡이 끌기로 줄 순서 바꾸기: 끄는 줄은 포인터를 따라오고, 나머지 줄은 자리를 비켜 준 뒤 놓으면 그 자리에 붙는다. */
export function useDragSort(root:RefObject<HTMLElement|null>,selector:string,move:(from:number,to:number)=>void){
 const session=useRef<{finish:(commit:boolean)=>void;move:(y:number)=>void}|null>(null),latest=useRef(move);
 useEffect(()=>{latest.current=move;});
 useEffect(()=>()=>session.current?.finish(false),[]);
 function begin(from:number,e:PointerEvent<HTMLButtonElement>){
  if(e.button!==0||session.current||!root.current)return;
  const rows=[...root.current.querySelectorAll<HTMLElement>(selector)],row=rows[from];if(!row)return;
  e.preventDefault();e.currentTarget.focus({preventScroll:true});e.currentTarget.setPointerCapture(e.pointerId);
  const scroll=window.scrollY,startY=e.clientY+scroll,rects=rows.map(node=>{const r=node.getBoundingClientRect();return {top:r.top+scroll,bottom:r.bottom+scroll,height:r.height};});
  const gap=rows.length>1?Math.max(0,from<rows.length-1?rects[from+1].top-rects[from].bottom:rects[from].top-rects[from-1].bottom):0,step=rects[from].height+gap;
  const still=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let to=from,pointer=e.clientY,frame=0,done=false;
  rows.forEach((node,i)=>{node.style.transition=i===from||still?'none':EASE;});
  row.dataset.dragging='true';
  const place=()=>{
   const dy=Math.min(rects[rows.length-1].bottom-rects[from].bottom,Math.max(rects[0].top-rects[from].top,pointer+window.scrollY-startY));
   row.style.transform=`translateY(${dy}px)`;
   // 끄는 줄의 앞쪽 가장자리가 다른 줄의 가운데를 넘으면 자리를 바꾼다.
   const top=rects[from].top+dy,bottom=rects[from].bottom+dy;
   to=from;
   rects.forEach((r,i)=>{const middle=r.top+r.height/2;if(i>from&&bottom>middle)to=Math.max(to,i);if(i<from&&top<middle)to=Math.min(to,i);});
   rows.forEach((node,i)=>{if(i!==from)node.style.transform=i>from&&i<=to?`translateY(${-step}px)`:i<from&&i>=to?`translateY(${step}px)`:'';});
  };
  // 화면 가장자리로 끌면 따라 스크롤한다.
  const tick=()=>{const edge=72,speed=pointer<edge?-Math.ceil((edge-pointer)/6):pointer>window.innerHeight-edge?Math.ceil((pointer-window.innerHeight+edge)/6):0;if(speed){window.scrollBy(0,speed);place();}frame=requestAnimationFrame(tick);};
  frame=requestAnimationFrame(tick);
  const clear=()=>{rows.forEach(node=>{node.style.transition='none';node.style.transform='';delete node.dataset.dragging;});requestAnimationFrame(()=>rows.forEach(node=>{node.style.transition='';}));};
  session.current={
   move:y=>{pointer=y;place();},
   finish:commit=>{
    if(done)return;done=true;cancelAnimationFrame(frame);
    const target=commit?to:from;
    const settle=()=>{if(target!==from)flushSync(()=>latest.current(from,target));clear();session.current=null;};
    if(!commit||still){settle();return;}
    row.style.transition=EASE;
    row.style.transform=`translateY(${target>from?rects[target].bottom-rects[from].bottom:rects[target].top-rects[from].top}px)`;
    if(target===from)rows.forEach((node,i)=>{if(i!==from)node.style.transform='';});
    window.setTimeout(settle,180);
   }
  };
 }
 return (index:number)=>({
  onPointerDown:(e:PointerEvent<HTMLButtonElement>)=>begin(index,e),
  onPointerMove:(e:PointerEvent<HTMLButtonElement>)=>session.current?.move(e.clientY),
  onPointerUp:()=>session.current?.finish(true),
  onPointerCancel:()=>session.current?.finish(false),
 });
}
