-- 특별예배 영상의 구분(성탄절 감사예배, 송구영신예배 등). 이름은 편집자가 더할 수 있다.
alter table public.worship_videos
 add column special_kinds text[] not null default '{}'::text[]
 constraint worship_special_kinds_valid check (
  cardinality(special_kinds)<=10 and length(array_to_string(special_kinds,''))<=300
  and (service_type='special' or cardinality(special_kinds)=0)
 );
grant select(special_kinds) on public.worship_videos to anon;
