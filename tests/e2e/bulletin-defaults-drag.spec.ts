import {test,expect,type Locator,type Page} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {randomUUID} from 'node:crypto';

async function drag(page:Page,handle:Locator,over:Locator,shot?:string){
 await handle.evaluate(node=>node.scrollIntoView({block:'center'}));
 const a=(await handle.boundingBox())!,b=(await over.boundingBox())!;
 await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();
 await page.mouse.move(a.x+a.width/2,b.y+b.height*.75,{steps:12});
 if(shot){await page.waitForTimeout(250);await page.screenshot({path:shot});}
 await page.mouse.up();await page.waitForTimeout(300);
}

test('new bulletin defaults, last week’s cleaner, and drag reordering',async({page})=>{
 const db=createClient('http://127.0.0.1:54321',process.env.LOCAL_SUPABASE_SERVICE_KEY!,{auth:{persistSession:false}}),email=randomUUID()+'@example.test',password=randomUUID(),id=randomUUID();
 const user=await db.auth.admin.createUser({email,password,email_confirm:true});if(user.error)throw user.error;
 const before=new Set(((await db.from('bulletins').select('id')).data??[]).map(r=>r.id));
 try{
  expect((await db.from('church_editors').insert({user_id:user.data.user.id})).error).toBeNull();
  expect((await db.from('bulletins').insert({id,service_date:'2026-12-23',issue_number:904})).error).toBeNull();
  expect((await db.from('bulletin_items').insert([{id:randomUUID(),bulletin_id:id,position:0,title:'다음 주 봉사위원',body:'',print_page:2,kind:'worship',content:{rows:[['교회 청소','가나다 목사\n라마바 사모','12/28'],['기도 인도','담당자','12/29']]}}])).error).toBeNull();
  await page.goto('/admin/bulletins');await page.getByLabel('이메일',{exact:true}).fill(email);await page.getByLabel('비밀번호',{exact:true}).fill(password);await page.getByRole('button',{name:'로그인',exact:true}).click();
  await page.getByRole('button',{name:'+ 새 주보 작성',exact:true}).click();
  await page.getByLabel('예배 날짜').first().waitFor();

  const order=page.getByRole('button',{name:'예배 순서 2행 이동',exact:true});
  const names=page.locator('[data-row][data-order="true"] [data-handle]');
  await order.waitFor();
  const row=(n:number)=>page.locator('[data-row][data-order="true"]').nth(n);
  const second=await row(1).innerText();
  await drag(page,order,row(4),'.local/e-drag.png');
  await expect.poll(()=>row(4).innerText()).toBe(second);
  await expect(names.first()).toBeVisible();
  expect(await page.locator('[data-row][style*="transform"]').count()).toBe(0);

  const news=page.getByRole('group',{name:'좋은 소식 내용'}),sections=news.locator('[data-news-row]');
  const first=await sections.nth(0).getAttribute('aria-label');
  await drag(page,sections.nth(0).locator('[data-handle]'),sections.nth(2));
  await expect(sections.nth(2)).toHaveAttribute('aria-label',first!);

  await page.getByLabel('예배 순서 9행 진행 내용',{exact:true}).fill('창세기 24:1~67 (구약 30쪽)');
  await page.getByLabel('예배 순서 10행 진행 내용',{exact:true}).fill('두 노인 이야기');
  await page.getByLabel('다음 주 봉사위원 1행 이름',{exact:true}).fill('사아자 목사\n차카타 사모');
  await page.getByRole('button',{name:'인쇄 미리보기',exact:true}).first().click();
  const sheet=page.locator('body');
  await expect(sheet.getByText('가나다 목사, 라마바 사모').first()).toBeVisible();
  await expect(sheet.getByText('(잠 30:7~9)').first()).toBeVisible();
  const marked=(text:string)=>page.locator('[data-mark]').filter({hasText:text}).first();
  const style=(target:Locator)=>target.evaluate(node=>{const s=getComputedStyle(node);return [s.color,s.fontSize];});
  expect((await style(marked('(잠 30:7~9)')))[0]).toBe('rgb(207, 46, 46)');
  await marked('(잠 30:7~9)').scrollIntoViewIfNeeded();await page.screenshot({path:'.local/e-prayer.png'});
  expect(await style(marked('(구약 30쪽)'))).toEqual(['rgb(17, 17, 17)','13.3333px']);
  await expect(page.getByRole('textbox',{name:/예배 순서 \d+행 2열/}).filter({hasText:'< 두 노인 이야기 >'})).toBeVisible();
  const center=async(text:string|RegExp)=>{const box=(await page.getByRole('textbox',{name:'다음 주 봉사위원 1행 '+text}).boundingBox())!;return box.y+box.height/2;};
  expect(Math.abs(await center('2열')-await center('3열'))).toBeLessThan(1.5);
  await marked('(구약 30쪽)').scrollIntoViewIfNeeded();await page.screenshot({path:'.local/e-order.png'});
 }finally{
  const after=((await db.from('bulletins').select('id')).data??[]).map(r=>r.id).filter(x=>!before.has(x));
  await db.from('bulletins').delete().in('id',[id,...after]);await db.auth.admin.deleteUser(user.data.user.id);
 }
});
