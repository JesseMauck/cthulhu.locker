# Database

Postgres on Supabase. `migrations/` holds the schema (tables, row-level security, audit triggers, attachments bucket); `seed/` loads the prototype's sample data: run `seed.sql` first, then `contracts.sql` (the full contract files: offers, milestones, ratings and event log). All data is notional.

Signed in, the app shows contracts from the database, unless that browser has already moved one further along. Signed out, it uses the copy in `app/index.html`.

Roles (`profiles.role`): `maintainer`, `supervisor`, `manager`, `admin`. The first account to sign up becomes `admin`; later accounts start as `supervisor` (a prototype default). Only supervisors and above can sign off training; only managers and admins configure integrations or delete tasks.
