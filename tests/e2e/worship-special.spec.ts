import {test,expect} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {randomUUID} from 'node:crypto';

test('a special worship video is registered and shown on its own public page',async({page})=>{
 const db=createClient('http://127.0.0.1:54321',process.env.LOCAL_SUPABASE_SERVICE_KEY!,{auth:{persistSession:false}});
 const email=randomUUID()+'@example.test',password=randomUUID(),title=`special-${randomUUID()}`,video=randomUUID().replaceAll('-','').slice(0,11);
 const user=await db.auth.admin.createUser({email,password,email_confirm:true});if(user.error)throw user.error;
 try{
  expect((await db.from('church_editors').insert({user_id:user.data.user.id})).error).toBeNull();
  await page.goto('/admin/bulletins');await page.getByLabel('이메일',{exact:true}).fill(email);await page.getByLabel('비밀번호',{exact:true}).fill(password);await page.getByRole('button',{name:'로그인',exact:true}).click();
  await page.getByRole('navigation',{name:'관리 메뉴'}).getByRole('link',{name:'예배 영상 관리',exact:true}).click();
  await page.getByRole('main').getByRole('button',{name:'영상 등록',exact:true}).click();
  await page.getByRole('group',{name:'종류'}).getByRole('button',{name:'특별예배',exact:true}).click();
  await page.getByLabel('링크',{exact:true}).fill(`https://youtu.be/${video}`);
  await page.getByLabel('제목',{exact:true}).fill(title);
  const kinds=page.getByRole('group',{name:'특별 예배 구분'});
  await expect(kinds.getByRole('checkbox',{name:'송구영신예배'})).toBeVisible();
  await kinds.getByRole('checkbox',{name:'성탄절 감사예배'}).check();
  await kinds.getByLabel('새 구분 이름').fill('창립기념예배');await kinds.getByRole('button',{name:'추가',exact:true}).click();
  await expect(kinds.getByRole('checkbox',{name:'창립기념예배'})).toBeChecked();
  await page.screenshot({path:'.local/e-special-kinds.png'});
  await page.getByRole('button',{name:'저장',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'공개 저장',exact:true}).click();
  const row=page.locator('#video-library li').filter({hasText:title});
  await expect(row).toContainText('특별예배');await expect(row).toContainText('창립기념예배');await expect(row).toContainText('성탄절 감사예배');
  await page.screenshot({path:'.local/e-special-admin.png'});
  await page.goto('/worship/special');
  await expect(page.getByRole('navigation',{name:'예배 종류'}).getByRole('link',{name:'특별예배'})).toHaveAttribute('aria-current','page');
  await expect(page.getByRole('region',{name:'특별예배 영상 목록'})).toContainText(title);
  const times=page.getByRole('region',{name:'함께 예배하는 시간'});
  await expect(times.getByRole('heading',{name:'주일예배'})).toBeVisible();
  await expect(times.getByRole('heading',{name:'특별예배'})).toHaveCount(0);
  await page.screenshot({path:'.local/e-special-public.png'});
  await page.setViewportSize({width:375,height:800});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.screenshot({path:'.local/e-special-mobile.png'});
 }finally{await db.from('worship_videos').delete().eq('title',title);await db.auth.admin.deleteUser(user.data.user.id);}
});
