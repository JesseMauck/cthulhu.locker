-- New accounts start with the least access. Anyone can sign up on the public site, so a
-- sign-up must never grant supervisor or admin rights: those are given by hand (see supabase/README.md).
-- Existing accounts keep the role they have.

alter table public.profiles alter column role set default 'maintainer';

create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)), 'maintainer');
  return new;
end $$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

-- Maintainers can still update a task's status, but only supervisors and above can change its owner.
-- Row-level security can't compare old and new values, so this is a trigger. Changes made without
-- a signed-in user (SQL editor, seeds) are not affected.
create or replace function private.guard_task_owner()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.owner_key is distinct from old.owner_key
     and (select auth.uid()) is not null
     and not private.current_role_is(array['supervisor','manager','admin']) then
    raise exception 'Only supervisors can reassign tasks' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.guard_task_owner() from public, anon, authenticated;

drop trigger if exists guard_task_owner on public.tasks;
create trigger guard_task_owner before update on public.tasks
  for each row execute function private.guard_task_owner();
