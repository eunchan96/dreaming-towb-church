import {test,expect,type Locator} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {randomUUID} from 'node:crypto';

const select=(field:Locator,from:number,to:number)=>field.evaluate((el,[a,b])=>{(el as HTMLElement).focus();const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);const points:[Node,number][]=[];for(const want of [a,b]){walker.currentNode=el;let left=want;for(let node=walker.nextNode() as Text|null;node;node=walker.nextNode() as Text|null){if(left<=node.length){points.push([node,left]);break;}left-=node.length;}}window.getSelection()!.setBaseAndExtent(...points[0],...points[1]);},[from,to]);
const styleOf=(field:Locator,text:string)=>field.evaluate((el,want)=>{const span=[...el.querySelectorAll<HTMLElement>('span[data-mark]')].find(node=>node.textContent===want);return span?{color:span.style.color,size:span.style.fontSize,weight:span.style.fontWeight}:null;},text);

test('special bulletin shows its name without using a number, and print formats apply to selected letters',async({page})=>{
 const db=createClient('http://127.0.0.1:54321',process.env.LOCAL_SUPABASE_SERVICE_KEY!,{auth:{persistSession:false}}),email=randomUUID()+'@example.test',password=randomUUID(),regular=randomUUID(),special=randomUUID();
 const user=await db.auth.admin.createUser({email,password,email_confirm:true});if(user.error)throw user.error;
 try{
  expect((await db.from('church_editors').insert({user_id:user.data.user.id})).error).toBeNull();
  expect((await db.from('bulletins').insert([{id:regular,service_date:'2190-12-19',issue_number:900},{id:special,service_date:'2190-12-24',issue_number:901,special_name:'성탄감사예배'}])).error).toBeNull();
  expect((await db.from('bulletin_items').insert([{id:randomUUID(),bulletin_id:special,position:0,title:'하나님 앞에서\n더 나은 예배',body:'',print_page:1,kind:'text',content:{}},{id:randomUUID(),bulletin_id:special,position:1,title:'묵상 가이드',body:'함께 말씀을 나눕니다\n둘째 줄입니다',print_page:3,kind:'text',content:{}}])).error).toBeNull();
  await page.goto('/admin/bulletins');await page.getByLabel('이메일',{exact:true}).fill(email);await page.getByLabel('비밀번호',{exact:true}).fill(password);await page.getByRole('button',{name:'로그인',exact:true}).click();
  await page.getByRole('button',{name:/2190-12-24.*성탄감사예배/}).click();
  await expect(page.getByRole('heading',{name:'성탄감사예배 주보'})).toBeVisible();
  await page.screenshot({path:'.local/shot-detail.png'});
  await page.getByRole('button',{name:'수정',exact:true}).click();
  await expect(page.getByLabel('특별 예배 이름')).toHaveValue('성탄감사예배');
  await page.screenshot({path:'.local/shot-edit.png'});
  await page.getByRole('button',{name:'인쇄 미리보기',exact:true}).click();
  const print=page.getByRole('dialog',{name:'관리자 인쇄 미리보기',exact:true}),body=print.getByRole('textbox',{name:'묵상 가이드 내용',exact:true});
  await expect(print.getByText('성탄감사예배',{exact:true})).toBeVisible();
  await select(body,3,5);
  await print.getByRole('button',{name:'굵게',exact:true}).click();
  await print.getByRole('button',{name:/인쇄 글자 색상/}).click();await print.getByRole('option',{name:'빨강'}).click();
  await print.getByLabel('인쇄 글자 크기').click();await page.getByRole('option',{name:'16pt'}).click();
  await expect.poll(()=>styleOf(body,'말씀')).toEqual({color:'rgb(207, 46, 46)',size:'16pt',weight:'700'});
  await select(body,13,14);await print.getByRole('button',{name:'가운데 정렬'}).click();
  await expect(body.locator('[data-line=center]')).toHaveText('둘째 줄입니다');
  await expect(body.locator('[data-line]')).toHaveCount(1);
  // 앞에 글을 더해도 서식이 따라오고, 커서는 제자리에 남는다.
  await select(body,0,0);await page.keyboard.type('AB');
  await expect.poll(()=>body.evaluate(el=>el.textContent)).toBe('AB함께 말씀을 나눕니다\n둘째 줄입니다');
  expect(await styleOf(body,'말씀')).not.toBeNull();
  await select(body,2,2);await page.keyboard.press('Enter');await page.keyboard.type('새');
  await expect.poll(()=>body.evaluate(el=>el.textContent)).toBe('AB\n새함께 말씀을 나눕니다\n둘째 줄입니다');
  await page.screenshot({path:'.local/shot-print.png'});
  await expect.poll(async()=>JSON.stringify((await db.from('bulletin_print_formats').select('formats').eq('bulletin_id',special).maybeSingle()).data?.formats??{})).toContain('새함께 말씀을');
  await print.getByRole('button',{name:'미리보기 닫기',exact:true}).click();
  await expect.poll(async()=>(await db.from('bulletin_items').select('body').eq('bulletin_id',special).eq('title','묵상 가이드').single()).data?.body).toBe('AB\n새함께 말씀을 나눕니다\n둘째 줄입니다');
  await page.goto('/admin/bulletins');await page.getByRole('button',{name:/새 주보|주보 등록|새로 작성/}).first().click();
  await expect(page.getByLabel('호수',{exact:true})).not.toHaveValue('902');
  expect((await db.from('bulletins').update({status:'published'}).eq('id',special)).error).toBeNull();
  await page.goto('/bulletins/2190-12-24');
  await expect(page.getByRole('region',{name:/성탄감사예배 주보$/})).toBeVisible();
  await expect(page.locator('#bulletin-section-3 span[style*="rgb(207, 46, 46)"]')).toHaveText('말씀');
  await page.screenshot({path:'.local/shot-public.png',fullPage:true});
 }finally{await db.from('bulletins').delete().in('id',[regular,special]);await db.auth.admin.deleteUser(user.data.user.id);}
});
