# Cthulhu's Locker API

REST and MCP over the Supabase database. Each request runs as the signed-in user: send the user's Supabase access token as `Authorization: Bearer <token>`. Row-level security in Postgres decides what they can read and change, and every change lands in `audit_log`. The server holds no service-role key.

Environment: `SUPABASE_URL`, `SUPABASE_ANON_KEY` (publishable), optional `ALLOWED_ORIGINS` (comma-separated, `*.example.com` allowed), `PORT`.

## REST (`/api/v1`)

| Method | Path | |
|---|---|---|
| GET | `/me` | Your profile and role |
| GET | `/systems?platform=CVN-78` | Systems, worst health first |
| GET | `/systems/:id` | System with sensors, open tasks, contracts |
| GET | `/tasks?owner=&status=&system=&open=true` | Maintenance tasks |
| PATCH | `/tasks/:id` | `{status, owner_key}` (changing `owner_key`: supervisors) |
| GET | `/queue` | Open tasks grouped by owner |
| GET | `/sensors/:id/readings?hours=24` | Sensor trend |
| GET | `/training?person=` | Training records |
| GET | `/training/gaps` | Owners missing a qualification for their open work |
| POST | `/training/signoff` | `{person_key, course_id, completed_on?}` (supervisors) |
| GET | `/contracts?stage=` | Contract actions |
| POST | `/work-requests` | `{path: '2K'|'SHIPALT', task_id?, form}` |
| GET | `/audit?entity=&id=` | Change history |

## MCP (`POST /mcp`, streamable HTTP)

Tools: `list_systems`, `get_system`, `list_tasks`, `outstanding_actions`, `update_task`, `sensor_trend`, `training_gaps`, `training_records`, `sign_off_training`, `list_contracts`, `create_work_request`, `audit_log`.

```json
{ "mcpServers": { "cthulhu-locker": { "type": "http", "url": "https://<service>.up.railway.app/mcp", "headers": { "Authorization": "Bearer <supabase access token>" } } } }
```
