# Database

Postgres on Supabase. `migrations/` holds the schema (tables, row-level security, audit triggers, attachments bucket); `seed/seed.sql` loads the prototype's sample data. All data is notional.

Roles (`profiles.role`): `maintainer`, `supervisor`, `manager`, `admin`. The first account to sign up becomes `admin`; later accounts start as `supervisor` (a prototype default). Only supervisors and above can sign off training; only managers and admins configure integrations or delete tasks.
