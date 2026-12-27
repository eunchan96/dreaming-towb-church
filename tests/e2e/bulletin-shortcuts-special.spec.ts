import {test,expect} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {randomUUID} from 'node:crypto';

test('print shortcuts, one-line special field, and torah list without weekday services',async({page,request})=>{
 const db=createClient('http://127.0.0.1:54321',process.env.LOCAL_SUPABASE_SERVICE_KEY!,{auth:{persistSession:false}}),email=randomUUID()+'@example.test',password=randomUUID(),sunday=randomUUID(),weekday=randomUUID(),draft=randomUUID();
 const user=await db.auth.admin.createUser({email,password,email_confirm:true});if(user.error)throw user.error;
 try{
  expect((await db.from('church_editors').insert({user_id:user.data.user.id})).error).toBeNull();
  expect((await db.from('bulletins').insert([{id:sunday,service_date:'2194-12-28',issue_number:906},{id:weekday,service_date:'2194-12-25',issue_number:907,special_name:'테스트감사예배'},{id:draft,service_date:'2194-11-30',issue_number:908}])).error).toBeNull();
  expect((await db.from('bulletin_items').insert([sunday,weekday,draft].map(bulletin_id=>({id:randomUUID(),bulletin_id,position:0,title:'토라&토브',body:'말씀 본문입니다',print_page:3,kind:'sermon',content:{reference:'창세기 1:1',preacher:''}})))).error).toBeNull();
  expect((await db.from('bulletins').update({status:'published'}).in('id',[sunday,weekday])).error).toBeNull();
  const listed=(await (await request.get('/api/bulletin-sections?section=torah-tov')).json()).dates.map((row:{serviceDate:string})=>row.serviceDate);
  expect(listed).toContain('2194-12-28');expect(listed).not.toContain('2194-12-25');

  await page.setViewportSize({width:1400,height:900});
  await page.goto('/admin/bulletins');await page.getByLabel('이메일',{exact:true}).fill(email);await page.getByLabel('비밀번호',{exact:true}).fill(password);await page.getByRole('button',{name:'로그인',exact:true}).click();
  await page.getByRole('button',{name:/2194-11-30/}).click();await page.getByRole('button',{name:'수정',exact:true}).click();
  const toggle=page.getByRole('checkbox',{name:'특별 예배',exact:true}),name=page.getByLabel('특별 예배 이름');
  await expect(name).toHaveCount(0);await expect(page.getByLabel('호수')).toBeVisible();
  const oneLine=async()=>{const a=(await page.getByRole('group',{name:'보기 전환'}).boundingBox())!,b=(await toggle.boundingBox())!;expect(Math.abs(a.y+a.height/2-b.y-b.height/2)).toBeLessThan(8);};
  await oneLine();await page.screenshot({path:'.local/e-meta.png'});
  await toggle.check();await name.fill('성탄감사예배');await expect(page.getByLabel('호수')).toHaveCount(0);await oneLine();
  await page.screenshot({path:'.local/e-meta-special.png'});
  await toggle.uncheck();await expect(page.getByLabel('호수')).toHaveValue('908');

  await page.getByRole('button',{name:'인쇄 미리보기',exact:true}).first().click();
  const field=page.getByRole('textbox',{name:/토라&토브 (본문|내용)/}).filter({hasText:'말씀 본문입니다'}).first();
  await field.click();
  const color=()=>field.evaluate(node=>getComputedStyle(node).color),weight=()=>field.evaluate(node=>getComputedStyle(node).fontWeight);
  const plain=await weight();
  await page.keyboard.press('Control+b');await expect.poll(weight).toBe('700');
  await page.keyboard.press('Control+b');await expect.poll(weight).not.toBe('700');expect(['400',plain]).toContain(await weight());
  for(const [key,rgb] of [['r','rgb(207, 46, 46)'],['b','rgb(31, 95, 174)'],['g','rgb(11, 125, 56)'],['k','rgb(17, 17, 17)']]){
   await page.keyboard.press('Control+m');await page.keyboard.press('Control+'+key);await expect.poll(color).toBe(rgb);
  }
  await page.keyboard.press('Control+z');await expect.poll(color).toBe('rgb(11, 125, 56)');
  await expect(field).toHaveText('말씀 본문입니다');
 }finally{await db.from('bulletins').delete().in('id',[sunday,weekday,draft]);await db.auth.admin.deleteUser(user.data.user.id);}
});
