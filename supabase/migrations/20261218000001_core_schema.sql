-- Cthulhu Locker core schema. Prototype: sample data only, unclassified.

-- Who is signed in
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  person_key text,                       -- links a user to a crew directory entry
  role text not null default 'supervisor' check (role in ('maintainer','supervisor','manager','admin')),
  created_at timestamptz not null default now()
);

-- Crew directory (people who own work; not all of them have log-ins)
create table public.people (
  key text primary key,
  name text not null,
  role text not null,
  platform_id text
);

create table public.platforms (
  id text primary key,                   -- e.g. CVN-78
  name text not null,
  class text,
  homeport text
);

create table public.systems (
  id text primary key,                   -- e.g. LCH
  platform_id text not null references public.platforms(id),
  name text not null,
  health int check (health between 0 and 100),
  status text,
  facts jsonb not null default '[]'
);
create index on public.systems(platform_id);

create table public.sensors (
  id text primary key,
  system_id text not null references public.systems(id),
  name text not null,
  unit text,
  warn numeric,
  alarm numeric
);
create index on public.sensors(system_id);

create table public.sensor_readings (
  id bigint generated always as identity primary key,
  sensor_id text not null references public.sensors(id),
  ts timestamptz not null default now(),
  value numeric not null
);
create index on public.sensor_readings(sensor_id, ts desc);

create table public.tasks (
  id text primary key,                   -- e.g. T-2101
  system_id text not null references public.systems(id),
  title text not null,
  type text not null,                    -- Preventive, Corrective, ...
  priority text not null check (priority in ('critical','high','medium','low')),
  status text not null check (status in ('pending','scheduled','in progress','completed')),
  due_date date,
  man_hours numeric,
  owner_key text references public.people(key),
  jcn text,
  updated_at timestamptz not null default now()
);
create index on public.tasks(system_id);
create index on public.tasks(owner_key);

create table public.work_requests (
  id uuid primary key default gen_random_uuid(),
  task_id text references public.tasks(id) on delete set null,
  path text not null check (path in ('2K','SHIPALT')),
  form jsonb not null default '{}',
  step int not null default 0,
  history jsonb not null default '[]',
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.work_requests(task_id);
create index on public.work_requests(created_by);

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  work_request_id uuid not null references public.work_requests(id) on delete cascade,
  name text not null,
  kind text,
  category text,
  storage_path text not null,
  uploaded_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create index on public.attachments(work_request_id);
create index on public.attachments(uploaded_by);

create table public.contracts (
  id text primary key,
  system_id text references public.systems(id),
  title text not null,
  stage int not null check (stage between 0 and 7),
  vehicle text,
  estimate numeric,
  data jsonb not null default '{}'
);
create index on public.contracts(system_id);

create table public.training_courses (
  id text primary key,
  name text not null,
  source text,
  months int not null default 0          -- 0 = one-time qualification
);

create table public.training_records (
  person_key text not null references public.people(key),
  course_id text not null references public.training_courses(id),
  completed_on date,
  progress int check (progress between 0 and 100),
  scheduled_on date,
  signed_off_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  primary key (person_key, course_id)
);
create index on public.training_records(course_id);
create index on public.training_records(signed_off_by);

-- Connections to Navy systems of record. Credentials are never stored here: only a vault alias.
create table public.integrations (
  id text primary key,
  method text, network text, url text, auth text,
  credential_ref text check (credential_ref is null or credential_ref ~ '^vault://'),
  schedule text, scopes text[] not null default '{}',
  status text not null default 'Configured',
  last_test timestamptz,
  updated_by uuid default auth.uid() references auth.users(id)
);
create index on public.integrations(updated_by);

-- Append-only record of who changed what
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  action text not null,
  entity text not null,
  entity_id text,
  detail jsonb
);
create index on public.audit_log(entity, entity_id);

-- Helpers
create or replace function public.current_role_is(roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = any(roles));
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- the first account becomes admin; later accounts start as supervisors (prototype default)
  insert into public.profiles (id, display_name, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)),
          case when exists (select 1 from public.profiles) then 'supervisor' else 'admin' end);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.touch_and_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  if tg_op <> 'DELETE' and to_jsonb(new) ? 'updated_at' then new.updated_at := now(); end if;
  k := case tg_table_name
         when 'training_records' then coalesce(new.person_key, old.person_key) || '|' || coalesce(new.course_id, old.course_id)
         else coalesce(to_jsonb(new)->>'id', to_jsonb(old)->>'id') end;
  insert into public.audit_log (actor, action, entity, entity_id, detail)
  values ((select auth.uid()), lower(tg_op), tg_table_name, k,
          case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end);
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger audit_tasks before insert or update or delete on public.tasks for each row execute function public.touch_and_audit();
create trigger audit_wr before insert or update or delete on public.work_requests for each row execute function public.touch_and_audit();
create trigger audit_trn before insert or update or delete on public.training_records for each row execute function public.touch_and_audit();
create trigger audit_int before insert or update or delete on public.integrations for each row execute function public.touch_and_audit();

-- Row-level security: nothing is readable without signing in.
alter table public.profiles enable row level security;
alter table public.people enable row level security;
alter table public.platforms enable row level security;
alter table public.systems enable row level security;
alter table public.sensors enable row level security;
alter table public.sensor_readings enable row level security;
alter table public.tasks enable row level security;
alter table public.work_requests enable row level security;
alter table public.attachments enable row level security;
alter table public.contracts enable row level security;
alter table public.training_courses enable row level security;
alter table public.training_records enable row level security;
alter table public.integrations enable row level security;
alter table public.audit_log enable row level security;

-- Profiles: read the crew's profiles, change only your own name (role changes are an admin task)
create policy "profiles read" on public.profiles for select to authenticated using (true);
create policy "profiles self update" on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()) and role = (select p.role from public.profiles p where p.id = (select auth.uid())));

-- Reference data: read-only for signed-in users
create policy "read" on public.people for select to authenticated using (true);
create policy "read" on public.platforms for select to authenticated using (true);
create policy "read" on public.systems for select to authenticated using (true);
create policy "read" on public.sensors for select to authenticated using (true);
create policy "read" on public.sensor_readings for select to authenticated using (true);
create policy "read" on public.contracts for select to authenticated using (true);
create policy "read" on public.training_courses for select to authenticated using (true);

-- Tasks: anyone signed in can read, create and update (status, owner); only managers delete
create policy "read" on public.tasks for select to authenticated using (true);
create policy "insert" on public.tasks for insert to authenticated with check (true);
create policy "update" on public.tasks for update to authenticated using (true) with check (true);
create policy "delete" on public.tasks for delete to authenticated using (public.current_role_is(array['manager','admin']));

-- Work requests and attachments
create policy "read" on public.work_requests for select to authenticated using (true);
create policy "insert" on public.work_requests for insert to authenticated with check (created_by = (select auth.uid()));
create policy "update" on public.work_requests for update to authenticated using (true) with check (true);
create policy "read" on public.attachments for select to authenticated using (true);
create policy "insert" on public.attachments for insert to authenticated with check (uploaded_by = (select auth.uid()));
create policy "delete own" on public.attachments for delete to authenticated using (uploaded_by = (select auth.uid()));

-- Training: everyone reads; only supervisors and above record or schedule, and they sign as themselves
create policy "read" on public.training_records for select to authenticated using (true);
create policy "supervisor insert" on public.training_records for insert to authenticated
  with check (public.current_role_is(array['supervisor','manager','admin']) and (signed_off_by is null or signed_off_by = (select auth.uid())));
create policy "supervisor update" on public.training_records for update to authenticated
  using (public.current_role_is(array['supervisor','manager','admin']))
  with check (signed_off_by is null or signed_off_by = (select auth.uid()));

-- Integrations: everyone reads; managers configure
create policy "read" on public.integrations for select to authenticated using (true);
create policy "manage" on public.integrations for all to authenticated
  using (public.current_role_is(array['manager','admin'])) with check (public.current_role_is(array['manager','admin']));

-- Audit log: readable, written only by the trigger
create policy "read" on public.audit_log for select to authenticated using (true);

-- Private bucket for work request attachments
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 26214400) on conflict (id) do nothing;
create policy "attachments read" on storage.objects for select to authenticated using (bucket_id = 'attachments');
create policy "attachments upload" on storage.objects for insert to authenticated with check (bucket_id = 'attachments' and owner = (select auth.uid()));
create policy "attachments delete own" on storage.objects for delete to authenticated using (bucket_id = 'attachments' and owner = (select auth.uid()));

-- Live updates for the queue and training
alter publication supabase_realtime add table public.tasks, public.training_records, public.work_requests;
