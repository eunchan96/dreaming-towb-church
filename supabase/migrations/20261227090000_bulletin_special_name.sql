-- 평일 특별 예배 주보(성탄감사예배 등): 표지의 "○○호" 자리에 보일 이름. 비어 있으면(null) 호수를 보인다.
alter table public.bulletins add column special_name text
  check (special_name is null or length(special_name) between 1 and 30);
grant select (special_name) on public.bulletins to anon;

-- 저장 함수에 선택 인수 p_special_name을 더한다. 안 주면 그대로 두고, 빈 문자열이면 지운다.
drop function public.save_bulletin_draft(uuid, date, integer, integer, jsonb, text);
create function public.save_bulletin_draft(
  p_id uuid, p_service_date date, p_issue_number integer, p_revision integer, p_items jsonb, p_theme text default null,
  p_special_name text default null
) returns public.bulletins language plpgsql security invoker set search_path = '' as $$
declare saved public.bulletins; item jsonb; item_position integer := 0;
begin
  if not exists (select 1 from public.church_editors where user_id = auth.uid()) then
    raise exception 'EDITOR_REQUIRED' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'INVALID_ITEMS' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception 'TOO_MANY_ITEMS' using errcode = '22023';
  end if;
  if p_revision = 0 then
    insert into public.bulletins(id, service_date, issue_number, theme, special_name)
      values (p_id, p_service_date, p_issue_number, coalesce(p_theme, 'classic'), nullif(btrim(p_special_name), '')) returning * into saved;
  else
    update public.bulletins set service_date = p_service_date, issue_number = p_issue_number,
      theme = coalesce(p_theme, theme),
      special_name = case when p_special_name is null then special_name else nullif(btrim(p_special_name), '') end,
      revision = revision + 1, updated_at = now()
      where id = p_id and revision = p_revision and status = 'draft' returning * into saved;
    if saved.id is null then raise exception 'REVISION_CONFLICT' using errcode = '40001'; end if;
  end if;
  delete from public.bulletin_items where bulletin_id = p_id;
  for item in select value from jsonb_array_elements(p_items) loop
    if item ? 'printPage' and item->'printPage' <> 'null'::jsonb and
      (jsonb_typeof(item->'printPage') <> 'number' or item->>'printPage' !~ '^[1-4]$') then
      raise exception 'INVALID_PRINT_PAGE' using errcode = '22023';
    end if;
    insert into public.bulletin_items(id, bulletin_id, position, title, body, web_visible, review_on_copy, needs_review, kind, content, print_page)
      values ((item->>'id')::uuid, p_id, item_position, item->>'title', item->>'body',
        (item->>'webVisible')::boolean, (item->>'reviewOnCopy')::boolean, (item->>'needsReview')::boolean, coalesce(item->>'kind', 'text'), coalesce(item->'content', '{}'::jsonb), (item->>'printPage')::smallint);
    item_position := item_position + 1;
  end loop;
  return saved;
end $$;
revoke all on function public.save_bulletin_draft(uuid, date, integer, integer, jsonb, text, text) from public, anon;
grant execute on function public.save_bulletin_draft(uuid, date, integer, integer, jsonb, text, text) to authenticated;
