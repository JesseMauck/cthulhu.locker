-- Trade-scoped access. Maintainers see only systems (and their sensors, readings, tasks
-- and work requests) in their own trade. Supervisors, managers and admins see everything.

alter table public.profiles add column if not exists trade text
  check (trade in ('MECH','ELEC','AVN','CSE','HULL','WPN'));

alter table public.systems add column if not exists trades text[] not null default '{}';
create index if not exists systems_trades_idx on public.systems using gin (trades);

update public.systems s set trades = v.t from (values
  ('PROP','{MECH}'::text[]),('FUEL','{AVN,MECH}'),('WELV','{WPN,ELEC}'),('ARR','{AVN,MECH}'),
  ('LCH','{AVN,ELEC}'),('CMB','{CSE}'),('AELV','{AVN,MECH}'),('VCHT','{HULL}'),('DECK','{AVN,HULL}'),
  ('HAB','{HULL,ELEC}'),('ELEC','{ELEC}'),('AUX','{MECH}'),('K-AWE','{WPN,ELEC}'),('K-AAG','{AVN}'),
  ('DDG-GT','{MECH}'),('DDG-RAD','{CSE}'),('DDG-DC','{HULL}'),('FFG-DG','{MECH,ELEC}'),
  ('FFG-ASW','{CSE}'),('FFG-STR','{MECH}')) as v(id,t)
where s.id = v.id;

-- Profiles can't change their own trade (role and trade changes are an admin task)
drop policy if exists "profiles self update" on public.profiles;
create policy "profiles self update" on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid())
    and role = (select p.role from public.profiles p where p.id = (select auth.uid()))
    and trade is not distinct from (select p.trade from public.profiles p where p.id = (select auth.uid())));

-- True when the signed-in user may see a system
create or replace function private.can_see_system(sys text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and (p.role <> 'maintainer'
           or p.trade is null
           or exists (select 1 from public.systems s where s.id = sys and (s.trades = '{}' or p.trade = any(s.trades))))
  );
$$;
revoke all on function private.can_see_system(text) from public, anon;
grant execute on function private.can_see_system(text) to authenticated;

drop policy if exists "read" on public.systems;
create policy "read" on public.systems for select to authenticated using (private.can_see_system(id));
drop policy if exists "read" on public.sensors;
create policy "read" on public.sensors for select to authenticated using (private.can_see_system(system_id));
drop policy if exists "read" on public.sensor_readings;
create policy "read" on public.sensor_readings for select to authenticated
  using (private.can_see_system((select s.system_id from public.sensors s where s.id = sensor_id)));
drop policy if exists "read" on public.tasks;
create policy "read" on public.tasks for select to authenticated using (private.can_see_system(system_id));
drop policy if exists "update" on public.tasks;
create policy "update" on public.tasks for update to authenticated
  using (private.can_see_system(system_id)) with check (private.can_see_system(system_id));
drop policy if exists "insert" on public.tasks;
create policy "insert" on public.tasks for insert to authenticated with check (private.can_see_system(system_id));
drop policy if exists "read" on public.work_requests;
create policy "read" on public.work_requests for select to authenticated
  using (task_id is null or created_by = (select auth.uid())
         or private.can_see_system((select t.system_id from public.tasks t where t.id = task_id)));
