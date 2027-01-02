// Cthulhu Locker API: REST endpoints and an MCP server over the same data.
// Every request runs as the signed-in user: the caller's Supabase access token is
// forwarded to Postgres, so row-level security decides what they can read and change.
// The server holds no service-role key.
import express from 'express';
import cors from 'cors';
import { createClient } from '@supabase/supabase-js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

const { SUPABASE_URL, SUPABASE_ANON_KEY, PORT = 8080, ALLOWED_ORIGINS = '' } = process.env;
if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error('SUPABASE_URL and SUPABASE_ANON_KEY must be set');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
const origins = ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean);
app.use(cors({
  origin: (o, cb) => cb(null, !o || origins.length === 0 || origins.some(p => o === p || (p.startsWith('*.') && o.endsWith(p.slice(1))))),
  allowedHeaders: ['Authorization', 'Content-Type', 'Mcp-Session-Id', 'Mcp-Protocol-Version'],
  exposedHeaders: ['Mcp-Session-Id'],
}));

// ---------- auth ----------
const clientFor = token => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { headers: { Authorization: `Bearer ${token}` } },
  auth: { persistSession: false, autoRefreshToken: false },
});
async function auth(req, res, next) {
  const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
  if (!m) return res.status(401).set('WWW-Authenticate', 'Bearer').json({ error: 'Sign in and send your access token as a Bearer token.' });
  const db = clientFor(m[1]);
  const { data, error } = await db.auth.getUser(m[1]);
  if (error || !data?.user) return res.status(401).json({ error: 'Invalid or expired token.' });
  req.db = db; req.user = data.user; next();
}
const fail = (res, e, code = 400) => res.status(code).json({ error: e.message || String(e) });

// ---------- data access shared by REST and MCP ----------
const TASK_STATUS = ['pending', 'scheduled', 'in progress', 'completed'];
const api = {
  async systems(db, platform) {
    let q = db.from('systems').select('id,platform_id,name,health,status').order('health');
    if (platform) q = q.eq('platform_id', platform);
    return q;
  },
  async system(db, id) {
    const [s, sensors, tasks, contracts] = await Promise.all([
      db.from('systems').select('*').eq('id', id).maybeSingle(),
      db.from('sensors').select('*').eq('system_id', id),
      db.from('tasks').select('*').eq('system_id', id).neq('status', 'completed'),
      db.from('contracts').select('id,title,stage,vehicle,estimate').eq('system_id', id),
    ]);
    if (s.error) return s;
    if (!s.data) return { data: null, error: { message: `No system ${id}` } };
    return { data: { ...s.data, sensors: sensors.data, open_tasks: tasks.data, contracts: contracts.data }, error: null };
  },
  async tasks(db, { owner, status, system, open } = {}) {
    let q = db.from('tasks').select('*, owner:people(name,role)').order('due_date');
    if (owner) q = q.eq('owner_key', owner);
    if (status) q = q.eq('status', status);
    if (system) q = q.eq('system_id', system);
    if (open) q = q.neq('status', 'completed');
    return q;
  },
  async updateTask(db, id, patch) {
    const allowed = {};
    if (patch.status !== undefined) {
      if (!TASK_STATUS.includes(patch.status)) return { error: { message: `status must be one of ${TASK_STATUS.join(', ')}` } };
      allowed.status = patch.status;
    }
    if (patch.owner_key !== undefined) allowed.owner_key = patch.owner_key;
    if (!Object.keys(allowed).length) return { error: { message: 'Nothing to change: send status and/or owner_key.' } };
    return db.from('tasks').update(allowed).eq('id', id).select().maybeSingle();
  },
  async queue(db) {
    const { data, error } = await db.from('tasks').select('id,title,priority,due_date,status,system_id,owner_key,owner:people(name,role)').neq('status', 'completed').order('due_date');
    if (error) return { error };
    const by = {};
    for (const t of data) (by[t.owner_key || 'unassigned'] ??= { owner: t.owner, items: [] }).items.push(t);
    return { data: by, error: null };
  },
  async readings(db, sensor, hours = 24) {
    const since = new Date(Date.now() - hours * 3600e3).toISOString();
    return db.from('sensor_readings').select('ts,value').eq('sensor_id', sensor).gte('ts', since).order('ts');
  },
  async training(db, person) {
    let q = db.from('training_records').select('*, course:training_courses(name,source,months)');
    if (person) q = q.eq('person_key', person);
    return q;
  },
  async trainingGaps(db) {
    // expired, unstarted or in-progress qualifications held by the owner of an open task
    const [{ data: tasks, error: e1 }, { data: recs, error: e2 }, { data: courses, error: e3 }] = await Promise.all([
      db.from('tasks').select('id,title,system_id,owner_key').neq('status', 'completed'),
      db.from('training_records').select('*'),
      db.from('training_courses').select('*'),
    ]);
    const error = e1 || e2 || e3; if (error) return { error };
    const bySys = { LCH: ['EMALS', 'ELEC'], ARR: ['AAG', 'ELEC'], WELV: ['AWE', 'ELEC'], FUEL: ['JP5', 'GFE', 'HAZ'], VCHT: ['VCHT', 'GFE', 'HAZ'], CMB: ['DBR', 'ELEC'], 'DDG-GT': ['LM'], ELEC: ['ELEC'], DECK: ['FALL'], AELV: ['FALL'] };
    const today = new Date();
    const status = r => {
      if (!r) return 'not started';
      if (r.progress != null && !r.completed_on) return `in progress ${r.progress}%`;
      const c = courses.find(c => c.id === r.course_id);
      if (!c.months) return 'current';
      const due = new Date(r.completed_on); due.setMonth(due.getMonth() + c.months);
      return due < today ? `expired ${due.toISOString().slice(0, 10)}` : 'current';
    };
    const gaps = [];
    for (const t of tasks) for (const cid of ['3M301', 'TAG', ...(bySys[t.system_id] || [])]) {
      const r = recs.find(r => r.person_key === t.owner_key && r.course_id === cid);
      const s = status(r);
      if (s !== 'current') gaps.push({ task: t.id, title: t.title, owner: t.owner_key, course: cid, status: s });
    }
    return { data: gaps, error: null };
  },
  async signOff(db, user, { person_key, course_id, completed_on }) {
    return db.from('training_records').upsert({ person_key, course_id, completed_on: completed_on || new Date().toISOString().slice(0, 10), progress: null, signed_off_by: user.id }).select().maybeSingle();
  },
  async contracts(db, stage) {
    let q = db.from('contracts').select('id,system_id,title,stage,vehicle,estimate,data').order('id');
    if (stage !== undefined) q = q.eq('stage', stage);
    return q;
  },
  async createWorkRequest(db, user, { task_id, path, form }) {
    if (!['2K', 'SHIPALT'].includes(path)) return { error: { message: "path must be '2K' or 'SHIPALT'" } };
    return db.from('work_requests').insert({ task_id: task_id || null, path, form: form || {}, created_by: user.id, history: [{ t: new Date().toISOString(), w: user.email, x: 'Created via API' }] }).select().maybeSingle();
  },
  async audit(db, entity, id) {
    let q = db.from('audit_log').select('*').order('at', { ascending: false }).limit(50);
    if (entity) q = q.eq('entity', entity);
    if (id) q = q.eq('entity_id', id);
    return q;
  },
};
const send = (res, { data, error }, notFound) => error ? fail(res, error) : (data == null && notFound ? res.status(404).json({ error: notFound }) : res.json(data));

// ---------- REST ----------
app.get('/health', (_req, res) => res.json({ ok: true, service: 'cthulhu-locker-api' }));
const r = express.Router();
r.use(auth);
r.get('/me', async (req, res) => send(res, await req.db.from('profiles').select('*').eq('id', req.user.id).maybeSingle()));
r.get('/systems', async (req, res) => send(res, await api.systems(req.db, req.query.platform)));
r.get('/systems/:id', async (req, res) => send(res, await api.system(req.db, req.params.id), 'Not found'));
r.get('/tasks', async (req, res) => send(res, await api.tasks(req.db, { owner: req.query.owner, status: req.query.status, system: req.query.system, open: req.query.open === 'true' })));
r.patch('/tasks/:id', async (req, res) => send(res, await api.updateTask(req.db, req.params.id, req.body || {}), 'Not found or not allowed'));
r.get('/queue', async (req, res) => send(res, await api.queue(req.db)));
r.get('/sensors/:id/readings', async (req, res) => send(res, await api.readings(req.db, req.params.id, Math.min(720, +req.query.hours || 24))));
r.get('/training', async (req, res) => send(res, await api.training(req.db, req.query.person)));
r.get('/training/gaps', async (req, res) => send(res, await api.trainingGaps(req.db)));
r.post('/training/signoff', async (req, res) => send(res, await api.signOff(req.db, req.user, req.body || {}), 'Not allowed: supervisor sign-off required'));
r.get('/contracts', async (req, res) => send(res, await api.contracts(req.db, req.query.stage !== undefined ? +req.query.stage : undefined)));
r.post('/work-requests', async (req, res) => send(res, await api.createWorkRequest(req.db, req.user, req.body || {})));
r.get('/audit', async (req, res) => send(res, await api.audit(req.db, req.query.entity, req.query.id)));
app.use('/api/v1', r);

// ---------- MCP (streamable HTTP, stateless) ----------
const text = v => ({ content: [{ type: 'text', text: JSON.stringify(v, null, 2) }] });
const out = ({ data, error }) => error ? { isError: true, content: [{ type: 'text', text: error.message }] } : text(data);
function mcpFor(db, user) {
  const s = new McpServer({ name: 'cthulhu-locker', version: '0.1.0' });
  s.registerTool('list_systems', { title: 'List systems', description: 'Ship systems with health and status, worst first. Optional platform filter such as CVN-78.', inputSchema: { platform: z.string().optional() }, annotations: { readOnlyHint: true } }, async ({ platform }) => out(await api.systems(db, platform)));
  s.registerTool('get_system', { title: 'Get system', description: 'One system with subsystems, sensors, open tasks and contracts.', inputSchema: { id: z.string() }, annotations: { readOnlyHint: true } }, async ({ id }) => out(await api.system(db, id)));
  s.registerTool('list_tasks', { title: 'List maintenance tasks', description: 'Maintenance tasks, filterable by owner key, status or system. open=true hides completed work.', inputSchema: { owner: z.string().optional(), status: z.enum(TASK_STATUS).optional(), system: z.string().optional(), open: z.boolean().optional() }, annotations: { readOnlyHint: true } }, async a => out(await api.tasks(db, a)));
  s.registerTool('outstanding_actions', { title: 'Outstanding actions by owner', description: 'Open tasks grouped by who owns them.', inputSchema: {}, annotations: { readOnlyHint: true } }, async () => out(await api.queue(db)));
  s.registerTool('update_task', { title: 'Update a task', description: 'Change a task status and/or reassign it (owner_key from the crew directory; only supervisors and above can reassign). Changes are written to the audit log under the signed-in user.', inputSchema: { id: z.string(), status: z.enum(TASK_STATUS).optional(), owner_key: z.string().optional() }, annotations: { destructiveHint: false, idempotentHint: true } }, async ({ id, ...p }) => out(await api.updateTask(db, id, p)));
  s.registerTool('sensor_trend', { title: 'Sensor trend', description: 'Readings for one sensor over the last N hours (default 24).', inputSchema: { sensor: z.string(), hours: z.number().int().min(1).max(720).optional() }, annotations: { readOnlyHint: true } }, async ({ sensor, hours }) => out(await api.readings(db, sensor, hours)));
  s.registerTool('training_gaps', { title: 'Training gaps on open work', description: 'Open tasks whose owner lacks a current qualification for that system.', inputSchema: {}, annotations: { readOnlyHint: true } }, async () => out(await api.trainingGaps(db)));
  s.registerTool('training_records', { title: 'Training records', description: 'Training records, optionally for one person key.', inputSchema: { person: z.string().optional() }, annotations: { readOnlyHint: true } }, async ({ person }) => out(await api.training(db, person)));
  s.registerTool('sign_off_training', { title: 'Record a training completion', description: 'Supervisor sign-off for a course. Only supervisors and above can do this; the sign-off is recorded under the signed-in user.', inputSchema: { person_key: z.string(), course_id: z.string(), completed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() } }, async a => out(await api.signOff(db, user, a)));
  s.registerTool('list_contracts', { title: 'List contract actions', description: 'Contract actions with stage (0 requirement … 7 closeout).', inputSchema: { stage: z.number().int().min(0).max(7).optional() }, annotations: { readOnlyHint: true } }, async ({ stage }) => out(await api.contracts(db, stage)));
  s.registerTool('create_work_request', { title: 'Create a work request', description: "Draft an OPNAV 4790/2K work candidate (path '2K') or a SHIPALT request (path 'SHIPALT'). It enters the routing chain for human approval.", inputSchema: { path: z.enum(['2K', 'SHIPALT']), task_id: z.string().optional(), form: z.record(z.string(), z.any()).optional() } }, async a => out(await api.createWorkRequest(db, user, a)));
  s.registerTool('audit_log', { title: 'Audit log', description: 'Recent changes, optionally for one entity (tasks, work_requests, training_records, integrations) and id.', inputSchema: { entity: z.string().optional(), id: z.string().optional() }, annotations: { readOnlyHint: true } }, async ({ entity, id }) => out(await api.audit(db, entity, id)));
  return s;
}
app.post('/mcp', auth, async (req, res) => {
  try {
    const server = mcpFor(req.db, req.user);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    console.error('mcp error', e);
    if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
  }
});
app.all('/mcp', (_req, res) => res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Use POST' }, id: null }));

app.listen(PORT, () => console.log(`cthulhu-locker-api listening on ${PORT}`));
