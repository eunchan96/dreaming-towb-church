import {test,expect} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {randomUUID} from 'node:crypto';

test('a disabled 기도･안내 table looks disabled and can be turned on alone beside a same-named entry',async({page})=>{
 const db=createClient('http://127.0.0.1:54321',process.env.LOCAL_SUPABASE_SERVICE_KEY!,{auth:{persistSession:false}}),email=randomUUID()+'@example.test',password=randomUUID(),id=randomUUID(),table=randomUUID();
 const user=await db.auth.admin.createUser({email,password,email_confirm:true});if(user.error)throw user.error;
 try{
  expect((await db.from('church_editors').insert({user_id:user.data.user.id})).error).toBeNull();
  expect((await db.from('bulletins').insert({id,service_date:'2192-12-22',issue_number:903})).error).toBeNull();
  expect((await db.from('bulletin_items').insert([
   {id:table,bulletin_id:id,position:0,title:'좋은 소식 · 기도･안내',body:'',print_page:4,kind:'worship',content:{disabled:true,rows:[['12/27','담당자','안내자']]}},
   {id:randomUUID(),bulletin_id:id,position:1,title:'좋은 소식 · 기도･안내',body:'성탄예배 안내',print_page:4,kind:'text',content:{}},
  ])).error).toBeNull();
  await page.goto('/admin/bulletins');await page.getByLabel('이메일',{exact:true}).fill(email);await page.getByLabel('비밀번호',{exact:true}).fill(password);await page.getByRole('button',{name:'로그인',exact:true}).click();
  await page.getByRole('button',{name:/2192-12-22/}).click();await page.getByRole('button',{name:'수정',exact:true}).click();
  const cell=page.getByLabel('기도･안내 1열 기도',{exact:true});await expect(cell).toBeDisabled();
  await expect(page.getByText('표 비활성 · 주보에 나오지 않습니다')).toBeVisible();
  await page.getByRole('group',{name:'좋은 소식 내용'}).screenshot({path:'.local/e-guide.png'});
  await page.getByRole('button',{name:'표 켜기',exact:true}).click();await expect(cell).toBeEnabled();
  await page.getByRole('button',{name:'초안 저장',exact:true}).click();
  await expect.poll(async()=>(await db.from('bulletin_items').select('content').eq('id',table).single()).data?.content.disabled??false).toBe(false);
 }finally{await db.from('bulletins').delete().eq('id',id);await db.auth.admin.deleteUser(user.data.user.id);}
});
