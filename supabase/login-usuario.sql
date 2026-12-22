begin;

alter table public.team_members add column login_name text
  check (login_name ~ '^[a-z][a-z0-9._-]{1,31}$');
create unique index team_members_unique_login_name
  on public.team_members (login_name) where login_name is not null;

create function public.resolve_portal_login(p_login text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.email
  from public.team_members m
  join auth.users u on u.id = m.auth_user_id
  where m.login_name = p_login and m.active and u.email_confirmed_at is not null;
$$;

revoke all on function public.resolve_portal_login(text) from public, anon, authenticated;
grant execute on function public.resolve_portal_login(text) to service_role;

notify pgrst, 'reload schema';
commit;
