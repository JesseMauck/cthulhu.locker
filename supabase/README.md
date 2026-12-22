# Database

Postgres on Supabase. `migrations/` holds the schema (tables, row-level security, audit triggers, attachments bucket); `seed/seed.sql` loads the prototype's sample data. All data is notional.

Roles (`profiles.role`): `maintainer`, `supervisor`, `manager`, `admin`. Every new account starts as `maintainer`, including the first. Only supervisors and above can sign off training or change a task's owner; only managers and admins configure integrations or delete tasks.

To grant a role, sign up in the app first, then run this in the Supabase SQL editor:

```sql
update public.profiles set role = 'admin'
where id = (select id from auth.users where email = 'you@example.com');
```

`tests/signup_role.sh` applies the migrations to a throwaway local Postgres and checks what each role can do.
