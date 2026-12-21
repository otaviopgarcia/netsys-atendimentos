begin;

alter table public.agenda_tasks add column completed_at timestamptz;
alter table public.agenda_tasks add column completed_on date generated always as (
  coalesce((completed_at at time zone 'America/Sao_Paulo')::date, task_date)
) stored;

create function netsys_private.track_task_completion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'pendente' then
    new.completed_at := null;
  elsif tg_op = 'INSERT' or old.status = 'pendente' then
    new.completed_at := now();
  end if;
  return new;
end;
$$;

create trigger agenda_tasks_track_completion
before insert or update of status on public.agenda_tasks
for each row execute function netsys_private.track_task_completion();

revoke all on function netsys_private.track_task_completion() from public, anon, authenticated;
grant select (completed_at, completed_on) on public.agenda_tasks to authenticated;

create index agenda_tasks_completed_on on public.agenda_tasks (completed_on, id)
  where status = 'concluida';

notify pgrst, 'reload schema';
commit;
