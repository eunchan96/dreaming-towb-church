import {test,expect} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {randomUUID} from 'node:crypto';

test('cover text under the date and the page-2 title can differ',async({page})=>{
 const db=createClient('http://127.0.0.1:54321',process.env.LOCAL_SUPABASE_SERVICE_KEY!,{auth:{persistSession:false}}),email=randomUUID()+'@example.test',password=randomUUID(),id=randomUUID();
 const user=await db.auth.admin.createUser({email,password,email_confirm:true});if(user.error)throw user.error;
 try{
  expect((await db.from('church_editors').insert({user_id:user.data.user.id})).error).toBeNull();
  expect((await db.from('bulletins').insert({id,service_date:'2195-12-31',issue_number:909,special_name:'송구영신예배'})).error).toBeNull();
  expect((await db.from('bulletin_items').insert([
   {id:randomUUID(),bulletin_id:id,position:0,title:'하나님 앞에서\n더 나은 예배',body:'',print_page:1,kind:'text',content:{}},
   {id:randomUUID(),bulletin_id:id,position:1,title:'예배 순서',body:'',print_page:2,kind:'worship',content:{rows:[['찬송','','다 같이']]}},
  ])).error).toBeNull();
  await page.goto('/admin/bulletins');await page.getByLabel('이메일',{exact:true}).fill(email);await page.getByLabel('비밀번호',{exact:true}).fill(password);await page.getByRole('button',{name:'로그인',exact:true}).click();
  const openPreview=async()=>{await page.getByRole('button',{name:/2195-12-31/}).click();await page.getByRole('button',{name:'인쇄 미리보기',exact:true}).click();};
  await openPreview();
  const cover=page.locator('[data-print-field="cover:issue"]'),title=page.getByRole('textbox',{name:'예배 제목',exact:true});
  await expect(cover).toHaveText('송구영신예배');await expect(title).toHaveText('송구영신예배');
  await cover.click();await page.keyboard.press('Control+a');await page.keyboard.type('제10권');
  await expect(title).toHaveText('송구영신예배');
  await expect.poll(async()=>(await db.from('bulletin_print_formats').select('formats').eq('bulletin_id',id).maybeSingle()).data?.formats?.['cover:issue']?.text).toBe('제10권');
  await page.screenshot({path:'.local/e-cover.png'});
  await page.goto('/admin/bulletins');await openPreview();
  await expect(cover).toHaveText('제10권');await expect(title).toHaveText('송구영신예배');
 }finally{await db.from('bulletins').delete().eq('id',id);await db.auth.admin.deleteUser(user.data.user.id);}
});
