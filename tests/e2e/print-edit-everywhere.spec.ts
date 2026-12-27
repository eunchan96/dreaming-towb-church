import {test,expect,type Locator} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {randomUUID} from 'node:crypto';
import {defaultOrderRows} from '../../lib/bulletin-defaults.mjs';

const select=(field:Locator,from:number,to:number)=>field.evaluate((el,[a,b])=>{(el as HTMLElement).focus();const points:[Node,number][]=[];for(const want of [a,b]){const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let left=want;for(let node=walker.nextNode() as Text|null;node;node=walker.nextNode() as Text|null){if(left<=node.length){points.push([node,left]);break;}left-=node.length;}}window.getSelection()!.setBaseAndExtent(...points[0],...points[1]);},[from,to]);
const color=(field:Locator)=>field.evaluate(el=>getComputedStyle(el).color);

test('every printed text takes formatting, the order heading is editable, and print preview undoes and redoes',async({page})=>{
 const db=createClient('http://127.0.0.1:54321',process.env.LOCAL_SUPABASE_SERVICE_KEY!,{auth:{persistSession:false}}),email=randomUUID()+'@example.test',password=randomUUID(),id=randomUUID();
 const user=await db.auth.admin.createUser({email,password,email_confirm:true});if(user.error)throw user.error;
 try{
  expect((await db.from('church_editors').insert({user_id:user.data.user.id})).error).toBeNull();
  expect((await db.from('bulletins').insert({id,service_date:'2191-12-23',issue_number:902,special_name:'성탄감사예배'})).error).toBeNull();
  expect((await db.from('bulletin_items').insert([
   {position:0,title:'성탄절\n하나님 앞에서',body:'',print_page:1,kind:'text',content:{}},
   {position:1,title:'예배 순서',body:'',print_page:2,kind:'worship',content:{rows:defaultOrderRows,fullRows:[0]}},
   {position:2,title:'묵상 가이드',body:'함께 말씀을 나눕니다',print_page:3,kind:'text',content:{attribution:'담당자'}},
   {position:3,title:'나의 묵상',body:'본문 말씀',print_page:3,kind:'sermon',content:{reference:'창 1:1',preacher:''}},
   {position:4,title:'좋은 소식 · 환영',body:'반갑습니다',print_page:4,kind:'text',content:{}},
  ].map(row=>({id:randomUUID(),bulletin_id:id,...row})))).error).toBeNull();
  await page.goto('/admin/bulletins');await page.getByLabel('이메일',{exact:true}).fill(email);await page.getByLabel('비밀번호',{exact:true}).fill(password);await page.getByRole('button',{name:'로그인',exact:true}).click();
  await page.getByRole('button',{name:/2191-12-23/}).click();await page.getByRole('button',{name:'수정',exact:true}).click();await page.getByRole('button',{name:'인쇄 미리보기',exact:true}).click();
  const print=page.getByRole('dialog',{name:'관리자 인쇄 미리보기',exact:true}),field=(name:string)=>print.getByRole('textbox',{name,exact:true});
  const size=print.getByLabel('인쇄 글자 크기'),red=async()=>{await print.getByRole('button',{name:/인쇄 글자 색상/}).click();await print.getByRole('option',{name:'빨강'}).click();};
  // 1) 기본 크기의 실제 값
  await field('함께 말씀을 나눕니다').or(field('묵상 가이드 내용')).first().focus();
  await expect(size).toContainText('기본 크기 (8.5pt)');
  // 2) 면 맨 위 칸의 편집 표시는 안쪽에 그린다
  const first=field('성탄절 · 하나님 앞에서 제목 1줄').or(print.getByRole('textbox',{name:/제목 1줄$/})).first();
  await first.hover();expect(await first.evaluate(el=>getComputedStyle(el).boxShadow)).toContain('inset');
  await page.screenshot({path:'.local/e-hover.png'});
  // 3) 우상단 날짜·예배 이름, 4) 꺾쇠·띠 제목
  for(const name of ['성탄감사예배','2191. 12. 23(금)','<환영>','< 나의 묵상 >','<','좋은 소식','1.']){const target=field(name).first();await target.focus();await red();await expect.poll(()=>color(target),{message:name}).toBe('rgb(207, 46, 46)');}
  // 꺾쇠 한 글자만
  const tag=field('<환영>');await select(tag,0,1);await print.getByRole('button',{name:'굵게',exact:true}).click();
  await expect(tag.locator('span[data-mark]')).toHaveText('<');
  // 5) 2면 제목
  const heading=field('예배 제목');await expect(heading).toHaveText('성탄감사예배');
  await heading.click();await page.keyboard.press('Control+A');await page.keyboard.type('Christmas');
  await expect(heading).toHaveText('Christmas');
  // 6) 되돌리기·다시 실행: 서식과 내용
  await page.keyboard.press('Control+Z');await expect(heading).toHaveText('성탄감사예배');
  await page.keyboard.press('Control+Shift+Z');await expect(heading).toHaveText('Christmas');
  const body=field('묵상 가이드 내용');await body.click();await page.keyboard.press('End');await page.waitForTimeout(800);await page.keyboard.type(' AB');
  await expect(body).toHaveText('함께 말씀을 나눕니다 AB');
  await page.waitForTimeout(800);await red();await expect.poll(()=>color(body)).toBe('rgb(207, 46, 46)');
  await body.focus();await page.keyboard.press('Control+Z');await expect.poll(()=>color(body)).not.toBe('rgb(207, 46, 46)');
  await expect(body).toHaveText('함께 말씀을 나눕니다 AB');
  await page.keyboard.press('Control+Z');await expect(body).toHaveText('함께 말씀을 나눕니다');
  await page.keyboard.press('Control+Y');await expect(body).toHaveText('함께 말씀을 나눕니다 AB');
  await page.screenshot({path:'.local/e-print.png'});
  await print.getByRole('document',{name:'인쇄 주보'}).screenshot({path:'.local/e-sheets.png'});
  const download=page.waitForEvent('download');await print.getByRole('button',{name:'Word로 내려받기',exact:true}).click();await (await download).saveAs('.local/e-word.docx');
  await expect.poll(async()=>(await db.from('bulletin_print_formats').select('formats').eq('bulletin_id',id).maybeSingle()).data?.formats?.[Object.keys((await db.from('bulletin_print_formats').select('formats').eq('bulletin_id',id).maybeSingle()).data?.formats??{}).find(key=>key.endsWith(':heading'))??'']?.text).toBe('Christmas');
  await print.getByRole('button',{name:'미리보기 닫기',exact:true}).click();
  await expect.poll(async()=>(await db.from('bulletin_items').select('body').eq('bulletin_id',id).eq('title','묵상 가이드').single()).data?.body).toBe('함께 말씀을 나눕니다 AB');
  expect((await db.from('bulletins').update({status:'published'}).eq('id',id)).error).toBeNull();
  await page.goto('/bulletins/2191-12-23');
  await expect(page.getByText('Christmas',{exact:true})).toBeVisible();
  await page.screenshot({path:'.local/e-public.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:'.local/e-mobile.png',fullPage:true});
 }finally{await db.from('bulletins').delete().eq('id',id);await db.auth.admin.deleteUser(user.data.user.id);}
});
