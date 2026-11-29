create table public.book_keeper_quotas (
  user_id uuid not null references auth.users(id) on delete cascade,
  route text not null,
  used_on date not null,
  used integer not null check (used > 0),
  primary key (user_id, route)
);

alter table public.book_keeper_quotas enable row level security;
revoke all on table public.book_keeper_quotas from public, anon, authenticated, service_role;
grant select, insert, update on table public.book_keeper_quotas to service_role;

create function public.consume_book_keeper_quota(p_route text, p_user_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  daily_limit integer := case p_route
    when 'library-assistant' then 30
    when 'ai-book-enrichment' then 30
    when 'isbn-lookup' then 1000
    else 0
  end;
  today_utc date := (statement_timestamp() at time zone 'UTC')::date;
  allowed boolean;
begin
  if daily_limit = 0 or p_user_id is null then
    return false;
  end if;

  insert into public.book_keeper_quotas as quota (user_id, route, used_on, used)
  values (p_user_id, p_route, today_utc, 1)
  on conflict (user_id, route) do update
  set used_on = excluded.used_on,
      used = case when quota.used_on < excluded.used_on then 1 else quota.used + 1 end
  where quota.used_on < excluded.used_on
    or (quota.used_on = excluded.used_on and quota.used < daily_limit)
  returning true into allowed;

  return coalesce(allowed, false);
end;
$$;

revoke all on function public.consume_book_keeper_quota(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.consume_book_keeper_quota(text, uuid) to service_role;
