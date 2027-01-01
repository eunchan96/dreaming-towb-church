-- 성탄절·송구영신처럼 평일에 드리는 특별예배 영상을 위한 종류를 더한다.
alter table public.worship_videos drop constraint worship_videos_service_type_check;
alter table public.worship_videos
 add constraint worship_videos_service_type_check check (service_type in ('sunday','afternoon','friday','dawn','special'));
