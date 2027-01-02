-- Two sign-ups: neither may gain supervisor or admin rights.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000001', 'first@example.com', '{"display_name":"First","role":"admin"}'),
  ('00000000-0000-0000-0000-000000000002', 'second@example.com', '{}');

create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.uid', '00000000-0000-0000-0000-00000000000' || n, false) $$;
create function pg_temp.denied(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when insufficient_privilege then return true; end $$;

do $$ begin
  assert (select count(*) = 2 and bool_and(role = 'maintainer') from public.profiles), 'sign-ups must start as maintainer';
end $$;

set role authenticated;
do $$ declare n int; begin
  perform pg_temp.act_as(1);
  assert pg_temp.denied($q$ update public.profiles set role = 'admin' where id = auth.uid() $q$), 'maintainer promoted themselves';
  assert pg_temp.denied($q$ insert into public.training_records (person_key, course_id, completed_on, signed_off_by) values ('ddg','DBR',current_date,auth.uid()) on conflict (person_key, course_id) do update set completed_on = excluded.completed_on $q$), 'maintainer signed off training';
  assert pg_temp.denied($q$ update public.tasks set owner_key = 'marsh' where id = 'T-2101' $q$), 'maintainer reassigned a task';
  update public.tasks set status = 'completed' where id = 'T-2101'; get diagnostics n = row_count;
  assert n = 1, 'maintainer must still update task status';
end $$;
reset role;

-- An admin promotes the second account by hand; supervisor rights then work.
select set_config('request.uid', '', false);
update public.profiles set role = 'supervisor' where id = '00000000-0000-0000-0000-000000000002';
update public.tasks set owner_key = 'carter' where id = 'T-2102'; -- no signed-in user: allowed
set role authenticated;
do $$ declare n int; begin
  perform pg_temp.act_as(2);
  update public.tasks set owner_key = 'marsh' where id = 'T-2101'; get diagnostics n = row_count;
  assert n = 1, 'supervisor must reassign tasks';
  insert into public.training_records (person_key, course_id, completed_on, signed_off_by) values ('ddg','DBR',current_date,auth.uid())
    on conflict (person_key, course_id) do update set completed_on = excluded.completed_on, signed_off_by = excluded.signed_off_by;
end $$;
\echo PASS
