begin;

alter table public.team_members
  add column can_manage_agenda boolean not null default false;
grant select (can_manage_agenda) on public.team_members to authenticated;

create function netsys_private.can_manage_agenda()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.team_members
    where auth_user_id = (select auth.uid()) and active and can_manage_agenda
  );
$$;
revoke all on function netsys_private.can_manage_agenda() from public, anon, authenticated;
grant execute on function netsys_private.can_manage_agenda() to authenticated;

-- Data e horário seguem o fuso de São Paulo, como nos atendimentos.
create table public.agenda_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  task_date date not null check (task_date between date '1900-01-01' and date '9999-12-31'),
  task_time time without time zone check (task_time < time '24:00'),
  description text not null default '' check (char_length(description) <= 1000),
  status text not null default 'pendente' check (status in ('pendente', 'concluida')),
  author_id uuid not null default auth.uid() references public.team_members (id),
  created_at timestamptz not null default now()
);
create index agenda_tasks_date on public.agenda_tasks (task_date);

alter table public.agenda_tasks enable row level security;
revoke all on public.agenda_tasks from public, anon, authenticated;
grant select (id, title, task_date, task_time, description, status) on public.agenda_tasks to authenticated;
grant insert (title, task_date, task_time, description, status),
      update (title, task_date, task_time, description, status)
  on public.agenda_tasks to authenticated;

create policy agenda_tasks_read on public.agenda_tasks for select to authenticated
  using ((select netsys_private.is_team_member()));
create policy agenda_tasks_insert on public.agenda_tasks for insert to authenticated
  with check ((select netsys_private.can_manage_agenda()) and author_id = (select auth.uid()));
create policy agenda_tasks_update on public.agenda_tasks for update to authenticated
  using ((select netsys_private.can_manage_agenda()))
  with check ((select netsys_private.can_manage_agenda()));

commit;
