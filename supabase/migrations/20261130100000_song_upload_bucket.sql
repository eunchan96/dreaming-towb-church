-- 곡 PPT를 노션에 올리기 전에 브라우저가 잠깐 맡겨 두는 비공개 보관소.
-- 서버가 노션으로 넘긴 직후 지우므로 용량은 거의 쓰지 않는다. 읽기 정책이 없어서 서버(service role)만 꺼내 볼 수 있다.
insert into storage.buckets (id, name, public, file_size_limit)
  values ('song-uploads', 'song-uploads', false, 5242880)
  on conflict (id) do nothing;
create policy "editors upload song ppt" on storage.objects for insert to authenticated
  with check (bucket_id = 'song-uploads' and exists (select 1 from public.church_editors where user_id = auth.uid()));
