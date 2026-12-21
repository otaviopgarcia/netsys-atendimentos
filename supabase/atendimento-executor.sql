begin;

alter table public.attendances
  add column performed_by uuid,
  add constraint attendances_performed_by_fkey
    foreign key (performed_by) references public.team_members (id);

grant select (performed_by), insert (performed_by), update (performed_by)
  on public.attendances to authenticated;

notify pgrst, 'reload schema';
commit;
