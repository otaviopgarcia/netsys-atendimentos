begin;

alter table public.agenda_tasks
  add column performed_by uuid,
  add constraint agenda_tasks_performed_by_fkey
    foreign key (performed_by) references public.team_members (id);

grant select (active) on public.team_members to authenticated;
grant select (performed_by), insert (performed_by), update (performed_by)
  on public.agenda_tasks to authenticated;

notify pgrst, 'reload schema';
commit;
