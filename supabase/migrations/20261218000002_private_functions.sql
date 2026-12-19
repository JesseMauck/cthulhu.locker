-- Move helper and trigger functions out of the exposed API schema, and fix the audit key.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.current_role_is(roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = any(roles));
$$;
revoke all on function private.current_role_is(text[]) from public, anon;
grant execute on function private.current_role_is(text[]) to authenticated;

drop policy "delete" on public.tasks;
create policy "delete" on public.tasks for delete to authenticated using (private.current_role_is(array['manager','admin']));
drop policy "supervisor insert" on public.training_records;
drop policy "supervisor update" on public.training_records;
create policy "supervisor insert" on public.training_records for insert to authenticated
  with check (private.current_role_is(array['supervisor','manager','admin']) and (signed_off_by is null or signed_off_by = (select auth.uid())));
create policy "supervisor update" on public.training_records for update to authenticated
  using (private.current_role_is(array['supervisor','manager','admin']))
  with check (signed_off_by is null or signed_off_by = (select auth.uid()));
drop policy "manage" on public.integrations;
create policy "manage" on public.integrations for all to authenticated
  using (private.current_role_is(array['manager','admin'])) with check (private.current_role_is(array['manager','admin']));
drop function public.current_role_is(text[]);

create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)),
          case when exists (select 1 from public.profiles) then 'supervisor' else 'admin' end);
  return new;
end $$;
drop trigger on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.handle_new_user();
drop function public.handle_new_user();

create or replace function private.touch_and_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r jsonb; k text;
begin
  if tg_op <> 'DELETE' then
    if to_jsonb(new) ? 'updated_at' then new.updated_at := now(); end if;
    r := to_jsonb(new);
  else
    r := to_jsonb(old);
  end if;
  k := case when tg_table_name = 'training_records' then (r->>'person_key') || '|' || (r->>'course_id') else r->>'id' end;
  insert into public.audit_log (actor, action, entity, entity_id, detail)
  values ((select auth.uid()), lower(tg_op), tg_table_name, k, r);
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger audit_tasks on public.tasks;
drop trigger audit_wr on public.work_requests;
drop trigger audit_trn on public.training_records;
drop trigger audit_int on public.integrations;
create trigger audit_tasks before insert or update or delete on public.tasks for each row execute function private.touch_and_audit();
create trigger audit_wr before insert or update or delete on public.work_requests for each row execute function private.touch_and_audit();
create trigger audit_trn before insert or update or delete on public.training_records for each row execute function private.touch_and_audit();
create trigger audit_int before insert or update or delete on public.integrations for each row execute function private.touch_and_audit();
drop function public.touch_and_audit();
revoke all on function private.handle_new_user() from public, anon, authenticated;
revoke all on function private.touch_and_audit() from public, anon, authenticated;
