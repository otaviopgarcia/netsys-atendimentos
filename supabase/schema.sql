begin;

create schema if not exists netsys_private;
revoke all on schema netsys_private from public, anon, authenticated;
grant usage on schema netsys_private to authenticated;

-- Excluir o usuário de Auth desativa o acesso e preserva o nome no histórico.
create table public.team_members (
  id uuid primary key,
  auth_user_id uuid unique references auth.users (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  active boolean not null default true,
  constraint team_auth_identity check (auth_user_id is null or auth_user_id = id)
);

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120 and name = btrim(name)),
  created_at timestamptz not null default now()
);
create unique index clients_unique_name on public.clients (lower(name));

-- Data e hora de atendimento são armazenadas no horário de São Paulo.
create table public.attendances (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id),
  author_id uuid not null default auth.uid() references public.team_members (id),
  attendance_date date not null check (attendance_date between date '1900-01-01' and date '9999-12-31'),
  attendance_time time without time zone not null check (attendance_time < time '24:00'),
  summary text not null check (char_length(btrim(summary)) between 1 and 1000),
  status text not null check (status in ('resolvido', 'pendente')),
  created_at timestamptz not null default now()
);
create index attendances_day on public.attendances (attendance_date, id);
create index attendances_client on public.attendances (client_id, id);

create function netsys_private.is_team_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.team_members
    where auth_user_id = (select auth.uid()) and active
  );
$$;
revoke all on function netsys_private.is_team_member() from public, anon, authenticated;
grant execute on function netsys_private.is_team_member() to authenticated;

alter table public.team_members enable row level security;
alter table public.clients enable row level security;
alter table public.attendances enable row level security;

revoke all on public.team_members, public.clients, public.attendances from public, anon, authenticated;
grant select (id, name) on public.team_members to authenticated;
grant select (id, name), insert (name) on public.clients to authenticated;
grant select (id, client_id, author_id, attendance_date, attendance_time, summary, status)
  on public.attendances to authenticated;
grant insert (client_id, attendance_date, attendance_time, summary, status),
      update (client_id, attendance_date, attendance_time, summary, status)
  on public.attendances to authenticated;

create policy team_read on public.team_members for select to authenticated
  using ((select netsys_private.is_team_member()));
create policy clients_read on public.clients for select to authenticated
  using ((select netsys_private.is_team_member()));
create policy clients_insert on public.clients for insert to authenticated
  with check ((select netsys_private.is_team_member()));
create policy attendances_read on public.attendances for select to authenticated
  using ((select netsys_private.is_team_member()));
create policy attendances_insert on public.attendances for insert to authenticated
  with check ((select netsys_private.is_team_member()) and author_id = (select auth.uid()));
create policy attendances_update_own on public.attendances for update to authenticated
  using ((select netsys_private.is_team_member()) and author_id = (select auth.uid()))
  with check ((select netsys_private.is_team_member()) and author_id = (select auth.uid()));

commit;
