const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { randomUUID } = require('crypto');
const initSqlJs = require('sql.js');

const APP_NAME = 'PersonalDashboard';
const APP_VERSION = require('./package.json').version;
const LOOPBACK_HOST = '127.0.0.1';
const DEFAULT_PORT = 3000;

function defaultDataDir() {
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), APP_NAME);
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', APP_NAME);
  }
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), APP_NAME);
}

const DATA_DIR = process.env.DASHBOARD_DATA_DIR || defaultDataDir();
const DB_PATH = process.env.DASHBOARD_DB_PATH || path.join(DATA_DIR, 'data.db');

// The original hardcoded backgrounds. Seeded into the backgrounds table once so
// they appear and behave like custom-added images. Keep in sync with script.js.
const DEFAULT_BACKGROUNDS = [
  'https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=1800&q=80',
  'https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1800&q=80',
  'https://images.unsplash.com/photo-1500534314209-a25ddb2bd429?auto=format&fit=crop&w=1800&q=80',
  'https://images.unsplash.com/photo-1470770841072-f978cf4d019e?auto=format&fit=crop&w=1800&q=80',
  'https://images.unsplash.com/photo-1469474968028-56623f02e42e?auto=format&fit=crop&w=1800&q=80',
  'https://images.unsplash.com/photo-1439853949127-fa647821eba0?auto=format&fit=crop&w=1800&q=80',
  'https://images.pexels.com/photos/417173/pexels-photo-417173.jpeg',
  'https://images.pexels.com/photos/30489052/pexels-photo-30489052.jpeg',
  'https://images.pexels.com/photos/30644958/pexels-photo-30644958.jpeg',
  'https://images.pexels.com/photos/16528447/pexels-photo-16528447.jpeg',
  'https://images.pexels.com/photos/1287124/pexels-photo-1287124.jpeg',
  'https://images.pexels.com/photos/914682/pexels-photo-914682.jpeg',
  'https://images.pexels.com/photos/3637060/pexels-photo-3637060.jpeg',
  'https://images.pexels.com/photos/5769308/pexels-photo-5769308.jpeg',
  'https://images.pexels.com/photos/552785/pexels-photo-552785.jpeg',
  'https://images.pexels.com/photos/3408744/pexels-photo-3408744.jpeg',
  'https://images.pexels.com/photos/547114/pexels-photo-547114.jpeg',
  'https://images.pexels.com/photos/460621/pexels-photo-460621.jpeg'
];

let db;
let SQL;

function ensureDbDirectory() {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
}

function ensureSchema() {
  db.run(`
    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      title TEXT,
      body TEXT,
      updated_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      name TEXT,
      hours REAL DEFAULT 0,
      date_key TEXT,
      order_num REAL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      title TEXT,
      time TEXT,
      desc TEXT,
      date_key TEXT
    );
    CREATE TABLE IF NOT EXISTS note_assets (
      id TEXT PRIMARY KEY,
      note_id TEXT,
      mime TEXT,
      data BLOB,
      created_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
    CREATE TABLE IF NOT EXISTS backgrounds (
      id TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      created_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS reminders (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      due_at INTEGER NOT NULL,
      notified_at INTEGER,
      completed_at INTEGER,
      created_at INTEGER
    );
  `);

  // Add order_num if missing.
  const cols = all("PRAGMA table_info('tasks')");
  const hasOrder = cols.some((c) => c.name === 'order_num');
  if (!hasOrder) {
    db.run('ALTER TABLE tasks ADD COLUMN order_num REAL DEFAULT 0;');
    db.run('UPDATE tasks SET order_num = rowid WHERE order_num IS NULL OR order_num = 0;');
  }
}

async function loadDb() {
  SQL = await initSqlJs({ locateFile: (f) => path.join(__dirname, 'node_modules/sql.js/dist/', f) });
  ensureDbDirectory();
  const fileBuffer = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH) : null;
  db = fileBuffer ? new SQL.Database(new Uint8Array(fileBuffer)) : new SQL.Database();
  ensureSchema();
  seedBackgrounds();
  if (!fileBuffer) persist();
}

// Insert the original hardcoded backgrounds once, so they show up in Settings
// alongside custom images. Guarded by a flag so removed defaults stay removed.
function seedBackgrounds() {
  if (getSetting('backgrounds_seeded')) return;
  const existing = new Set(all('SELECT url FROM backgrounds').map((r) => r.url));
  let createdAt = Date.now();
  for (const url of DEFAULT_BACKGROUNDS) {
    if (existing.has(url)) continue;
    run('INSERT INTO backgrounds (id, url, created_at) VALUES (?, ?, ?)', [randomUUID(), url, createdAt++]);
  }
  setSetting('backgrounds_seeded', '1');
}

function persist() {
  ensureDbDirectory();
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(DB_PATH, buffer);
}

function all(stmt, params = []) {
  const res = [];
  const q = db.prepare(stmt, params);
  while (q.step()) res.push(q.getAsObject());
  q.free();
  return res;
}

function get(stmt, params = []) {
  const q = db.prepare(stmt, params);
  const row = q.step() ? q.getAsObject() : null;
  q.free();
  return row;
}

function run(stmt, params = []) {
  db.run(stmt, params);
  persist();
}

function getSetting(key) {
  const row = get('SELECT value FROM settings WHERE key=?', [key]);
  return row ? row.value : null;
}

function setSetting(key, value) {
  run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value]);
}

function deleteSetting(key) {
  run('DELETE FROM settings WHERE key=?', [key]);
}

function hasRequiredTables(candidateDb) {
  const required = new Set(['notes', 'tasks', 'events', 'note_assets']);
  const q = candidateDb.prepare("SELECT name FROM sqlite_master WHERE type='table'");
  while (q.step()) {
    const row = q.getAsObject();
    required.delete(row.name);
  }
  q.free();
  return Array.from(required);
}

async function main() {
  await loadDb();

  const app = express();
  app.disable('x-powered-by');
  app.use(cors({
    origin: (origin, cb) => {
      if (!origin || origin === 'null') return cb(null, true);
      try {
        const u = new URL(origin);
        if (u.protocol === 'chrome-extension:' || u.protocol === 'moz-extension:') return cb(null, true);
        if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return cb(null, true);
      } catch {}
      return cb(new Error('Not allowed by CORS'));
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
  }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    next();
  });
  app.use(express.json());
  app.use((req, res, next) => {
    const p = req.path.toLowerCase();
    if (
      p === '/data.db' ||
      p === '/server.js' ||
      p === '/package.json' ||
      p === '/package-lock.json' ||
      p.startsWith('/node_modules') ||
      p.startsWith('/.git') ||
      p.startsWith('/.env')
    ) {
      return res.status(404).end();
    }
    next();
  });
  app.use(express.static(path.join(__dirname), { dotfiles: 'ignore' }));
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
  const dbImportUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      version: APP_VERSION,
      uptime_sec: Math.floor(process.uptime())
    });
  });

  app.get('/api/version', (_req, res) => {
    res.json({
      name: APP_NAME,
      version: APP_VERSION
    });
  });

  app.get('/api/db/export', (_req, res) => {
    const buffer = Buffer.from(db.export());
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="data.db"');
    res.end(buffer);
  });

  app.post('/api/db/import', dbImportUpload.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'file required' });
    try {
      const candidateDb = new SQL.Database(new Uint8Array(req.file.buffer));
      const missing = hasRequiredTables(candidateDb);
      if (missing.length > 0) {
        candidateDb.close();
        return res.status(400).json({ error: `missing required tables: ${missing.join(', ')}` });
      }

      if (db?.close) db.close();
      db = candidateDb;
      ensureSchema();
      persist();
      return res.json({ ok: true, db_path: DB_PATH });
    } catch (err) {
      return res.status(400).json({ error: 'invalid sqlite database file' });
    }
  });

  // Notes
  app.get('/api/notes', (_req, res) => {
    res.json(all('SELECT * FROM notes ORDER BY updated_at DESC'));
  });

  app.post('/api/notes', (req, res) => {
    const id = randomUUID();
    const { title = 'Untitled', body = '' } = req.body || {};
    const updated_at = Date.now();
    run('INSERT INTO notes (id, title, body, updated_at) VALUES (?, ?, ?, ?)', [id, title, body, updated_at]);
    res.json({ id, title, body, updated_at });
  });

  app.put('/api/notes/:id', (req, res) => {
    const { id } = req.params;
    const { title = 'Untitled', body = '' } = req.body || {};
    const updated_at = Date.now();
    run('UPDATE notes SET title=?, body=?, updated_at=? WHERE id=?', [title, body, updated_at, id]);
    res.json({ id, title, body, updated_at });
  });

  app.delete('/api/notes/:id', (req, res) => {
    run('DELETE FROM notes WHERE id=?', [req.params.id]);
    res.json({ ok: true });
  });

  // Note assets
  app.post('/api/notes/:id/assets', upload.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'file required' });
    if (!req.file.mimetype || !req.file.mimetype.startsWith('image/')) {
      return res.status(400).json({ error: 'image uploads only' });
    }
    const { id: note_id } = req.params;
    const assetId = randomUUID();
    const mime = req.file.mimetype || 'application/octet-stream';
    const created_at = Date.now();
    run('INSERT INTO note_assets (id, note_id, mime, data, created_at) VALUES (?, ?, ?, ?, ?)', [
      assetId,
      note_id,
      mime,
      req.file.buffer,
      created_at
    ]);
    res.json({ assetId, mime, created_at });
  });

  app.get('/api/assets/:id', (req, res) => {
    const row = get('SELECT mime, data FROM note_assets WHERE id=?', [req.params.id]);
    if (!row) return res.status(404).end();
    res.setHeader('Content-Type', row.mime || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const buf = Buffer.from(row.data);
    res.end(buf);
  });

  // Tasks
  app.get('/api/tasks', (req, res) => {
    const { date } = req.query;
    const rows = date
      ? all('SELECT * FROM tasks WHERE date_key=? ORDER BY order_num ASC, rowid ASC', [date])
      : all('SELECT * FROM tasks ORDER BY date_key ASC, order_num ASC, rowid ASC');
    res.json(rows);
  });

  app.post('/api/tasks', (req, res) => {
    const { name = 'Untitled task', hours = 0, date_key = null } = req.body || {};
    const id = randomUUID();
    const next = get('SELECT COALESCE(MAX(order_num),0)+1 AS n FROM tasks WHERE date_key=?', [date_key])?.n || 1;
    run('INSERT INTO tasks (id, name, hours, date_key, order_num) VALUES (?, ?, ?, ?, ?)', [id, name, hours, date_key, next]);
    res.json({ id, name, hours, date_key, order_num: next });
  });

  app.put('/api/tasks/:id', (req, res) => {
    const { id } = req.params;
    const { name, hours, order_num } = req.body || {};
    if (name !== undefined) run('UPDATE tasks SET name=? WHERE id=?', [name, id]);
    if (hours !== undefined) run('UPDATE tasks SET hours=? WHERE id=?', [hours, id]);
    if (order_num !== undefined) run('UPDATE tasks SET order_num=? WHERE id=?', [order_num, id]);
    res.json(get('SELECT * FROM tasks WHERE id=?', [id]) || {});
  });

  app.delete('/api/tasks/:id', (req, res) => {
    run('DELETE FROM tasks WHERE id=?', [req.params.id]);
    res.json({ ok: true });
  });

  app.post('/api/tasks/reorder', (req, res) => {
    const { date_key, order } = req.body || {};
    if (!date_key || !Array.isArray(order)) return res.status(400).json({ error: 'date_key and order[] required' });
    order.forEach((id, idx) => {
      run('UPDATE tasks SET order_num=? WHERE id=? AND date_key=?', [idx + 1, id, date_key]);
    });
    res.json({ ok: true });
  });

  // Events
  app.get('/api/events', (req, res) => {
    const { date } = req.query;
    const rows = date
      ? all('SELECT * FROM events WHERE date_key=? ORDER BY time ASC', [date])
      : all('SELECT * FROM events ORDER BY date_key ASC, time ASC');
    res.json(rows);
  });

  app.post('/api/events', (req, res) => {
    const { title = 'Untitled event', time = '', desc = '', date_key = null } = req.body || {};
    const id = randomUUID();
    run('INSERT INTO events (id, title, time, desc, date_key) VALUES (?, ?, ?, ?, ?)', [id, title, time, desc, date_key]);
    res.json({ id, title, time, desc, date_key });
  });

  app.put('/api/events/:id', (req, res) => {
    const { id } = req.params;
    const { title, time, desc } = req.body || {};
    if (title !== undefined) run('UPDATE events SET title=? WHERE id=?', [title, id]);
    if (time !== undefined) run('UPDATE events SET time=? WHERE id=?', [time, id]);
    if (desc !== undefined) run('UPDATE events SET desc=? WHERE id=?', [desc, id]);
    res.json(get('SELECT * FROM events WHERE id=?', [id]) || {});
  });

  app.delete('/api/events/:id', (req, res) => {
    run('DELETE FROM events WHERE id=?', [req.params.id]);
    res.json({ ok: true });
  });

  // Backgrounds
  app.get('/api/backgrounds', (_req, res) => {
    const urls = all('SELECT id, url FROM backgrounds ORDER BY created_at ASC, rowid ASC');
    const rotate_sec = Number(getSetting('background_rotate_sec')) || 0;
    res.json({ urls, rotate_sec });
  });

  app.post('/api/backgrounds', (req, res) => {
    const { url } = req.body || {};
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return res.status(400).json({ error: 'invalid url' });
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return res.status(400).json({ error: 'url must be http or https' });
    }
    const id = randomUUID();
    run('INSERT INTO backgrounds (id, url, created_at) VALUES (?, ?, ?)', [id, url, Date.now()]);
    res.json({ id, url });
  });

  app.delete('/api/backgrounds/:id', (req, res) => {
    run('DELETE FROM backgrounds WHERE id=?', [req.params.id]);
    res.json({ ok: true });
  });

  app.put('/api/backgrounds/rotation', (req, res) => {
    const raw = Number((req.body || {}).rotate_sec);
    if (!Number.isFinite(raw) || raw < 0) return res.status(400).json({ error: 'rotate_sec must be a number >= 0' });
    const rotate_sec = Math.min(Math.floor(raw), 86400);
    setSetting('background_rotate_sec', String(rotate_sec));
    res.json({ rotate_sec });
  });

  // Azure DevOps
  const azureConfigPayload = () => {
    const org_url = getSetting('azure_org_url');
    const project = getSetting('azure_project');
    const pat_set = getSetting('azure_pat') !== null;
    return { configured: Boolean(org_url && project && pat_set), org_url, project, pat_set };
  };

  app.get('/api/azure/config', (_req, res) => {
    res.json(azureConfigPayload());
  });

  app.put('/api/azure/config', (req, res) => {
    const { org_url, project, pat } = req.body || {};
    if (org_url !== undefined && org_url !== '') {
      let parsed;
      try {
        parsed = new URL(org_url);
      } catch {
        return res.status(400).json({ error: 'invalid org_url' });
      }
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return res.status(400).json({ error: 'org_url must be http or https' });
      }
      setSetting('azure_org_url', org_url.replace(/\/+$/, ''));
    }
    if (project !== undefined && project !== '') setSetting('azure_project', project);
    // Empty/omitted PAT means "leave unchanged" so the form can resave org/project.
    if (pat) setSetting('azure_pat', pat);
    clearAzureCache();
    res.json(azureConfigPayload());
  });

  app.delete('/api/azure/config', (_req, res) => {
    deleteSetting('azure_org_url');
    deleteSetting('azure_project');
    deleteSetting('azure_pat');
    clearAzureCache();
    res.json({ ok: true });
  });

  async function azureRequest(pathAndQuery, { method = 'GET', body } = {}) {
    const orgUrl = getSetting('azure_org_url');
    const project = getSetting('azure_project');
    const pat = getSetting('azure_pat');
    const url = `${orgUrl}/${encodeURIComponent(project)}/_apis/${pathAndQuery}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          Authorization: 'Basic ' + Buffer.from(':' + pat).toString('base64'),
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });
    } catch {
      throw { code: 'azure_unreachable', message: 'Could not reach Azure DevOps (network error or timeout).' };
    } finally {
      clearTimeout(timer);
    }
    const contentType = response.headers.get('content-type') || '';
    // A bad/expired PAT often yields 203 + an HTML sign-in page instead of 401.
    if (response.status === 401 || response.status === 403 || !contentType.includes('application/json')) {
      throw { code: 'azure_auth', message: 'Azure DevOps rejected the PAT. It may be expired or missing the Work Items (Read) scope.' };
    }
    if (!response.ok) {
      throw { code: 'azure_error', message: `Azure DevOps returned status ${response.status}.` };
    }
    return response.json();
  }

  // Work items are cached briefly: the Morning Briefing loads on every new tab,
  // and ADO data doesn't change second to second. `?refresh=1` bypasses it.
  const AZURE_CACHE_TTL_MS = 60 * 1000;
  let azureItemsCache = null;
  const clearAzureCache = () => { azureItemsCache = null; };

  // Identity fields come back as { displayName, uniqueName, ... } objects.
  const identityName = (v) => (v && typeof v === 'object' ? v.displayName || null : v || null);
  const numOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

  // Closed work is fetched separately and only for a recent window, so it can
  // never inflate the open-item counts (overdue, blocked, stale, ...).
  const CLOSED_WINDOW_DAYS = 30;

  const WORK_ITEM_FIELDS = [
    'System.Id', 'System.Title', 'System.WorkItemType', 'System.State', 'System.ChangedDate',
    'System.ChangedBy', 'System.AssignedTo', 'System.IterationPath', 'System.Tags',
    'Microsoft.VSTS.Common.Priority', 'Microsoft.VSTS.Common.StateChangeDate',
    'Microsoft.VSTS.Common.ClosedDate',
    'Microsoft.VSTS.Scheduling.RemainingWork', 'Microsoft.VSTS.Scheduling.CompletedWork',
    'Microsoft.VSTS.Scheduling.OriginalEstimate',
    'Custom.MandatoryDate', 'Custom.MandatoryReason'
  ].join(',');

  // Run a WIQL query and expand the matching ids into full work items.
  async function fetchWorkItems(query, limit, cfg) {
    const wiql = await azureRequest('wit/wiql?api-version=7.1', { method: 'POST', body: { query } });
    const ids = (wiql.workItems || []).map((w) => w.id).slice(0, limit);
    const items = [];
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const batch = await azureRequest(`wit/workitems?ids=${chunk.join(',')}&fields=${WORK_ITEM_FIELDS}&api-version=7.1`);
      for (const wi of batch.value || []) {
        const f = wi.fields;
        items.push({
          id: wi.id,
          title: f['System.Title'],
          type: f['System.WorkItemType'],
          state: f['System.State'],
          changed_date: f['System.ChangedDate'],
          changed_by: identityName(f['System.ChangedBy']),
          assigned_to: identityName(f['System.AssignedTo']),
          state_changed_date: f['Microsoft.VSTS.Common.StateChangeDate'] || null,
          closed_date: f['Microsoft.VSTS.Common.ClosedDate'] || null,
          iteration_path: f['System.IterationPath'] || '',
          priority: numOrNull(f['Microsoft.VSTS.Common.Priority']),
          tags: f['System.Tags'] || '',
          mandatory_date: f['Custom.MandatoryDate'] || null,
          mandatory_reason: f['Custom.MandatoryReason'] || null,
          remaining_hours: numOrNull(f['Microsoft.VSTS.Scheduling.RemainingWork']),
          completed_hours: numOrNull(f['Microsoft.VSTS.Scheduling.CompletedWork']),
          original_hours: numOrNull(f['Microsoft.VSTS.Scheduling.OriginalEstimate']),
          url: `${cfg.org_url}/${encodeURIComponent(cfg.project)}/_workitems/edit/${wi.id}`
        });
      }
    }
    return items;
  }

  const azureResponse = (cache, extra = {}) => ({
    ok: true,
    items: cache.items,
    closed_items: cache.closed_items,
    closed_window_days: CLOSED_WINDOW_DAYS,
    fetched_at: cache.at,
    ...extra
  });

  app.get('/api/azure/workitems', async (req, res) => {
    const cfg = azureConfigPayload();
    if (!cfg.configured) {
      return res.json({ ok: false, error: 'not_configured', message: 'Azure DevOps is not configured.' });
    }
    if (!req.query.refresh && azureItemsCache && Date.now() - azureItemsCache.at < AZURE_CACHE_TTL_MS) {
      return res.json(azureResponse(azureItemsCache, { cached: true }));
    }
    try {
      const items = await fetchWorkItems(
        "SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = @Me AND [System.State] NOT IN ('Closed','Done','Removed') ORDER BY [System.ChangedDate] DESC",
        400,
        cfg
      );
      // Newest activity first (the batch endpoint doesn't guarantee WIQL order).
      items.sort((a, b) => String(b.changed_date).localeCompare(String(a.changed_date)));

      // Recently closed work. A failure here must not hide the open items.
      let closed_items = [];
      try {
        closed_items = await fetchWorkItems(
          `SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = @Me AND [System.State] IN ('Closed','Done') AND [Microsoft.VSTS.Common.ClosedDate] >= @Today - ${CLOSED_WINDOW_DAYS} ORDER BY [Microsoft.VSTS.Common.ClosedDate] DESC`,
          300,
          cfg
        );
        closed_items.sort((a, b) => String(b.closed_date || b.changed_date).localeCompare(String(a.closed_date || a.changed_date)));
      } catch (closedErr) {
        console.warn('[dashboard] could not load closed work items:', closedErr && closedErr.code ? closedErr.code : 'unknown');
      }

      azureItemsCache = { at: Date.now(), items, closed_items };
      res.json(azureResponse(azureItemsCache));
    } catch (err) {
      const code = err && err.code ? err.code : 'azure_error';
      const message = err && err.message && err.code ? err.message : 'Unexpected error talking to Azure DevOps.';
      res.json({ ok: false, error: code, message });
    }
  });

  // Reminders
  app.get('/api/reminders', (req, res) => {
    const { status = 'all' } = req.query;
    let where = '';
    if (status === 'open') where = 'WHERE completed_at IS NULL';
    else if (status === 'completed') where = 'WHERE completed_at IS NOT NULL';
    res.json(all(`SELECT * FROM reminders ${where} ORDER BY completed_at IS NULL DESC, due_at ASC`));
  });

  app.post('/api/reminders', (req, res) => {
    const { title, due_at } = req.body || {};
    if (!title || !String(title).trim()) return res.status(400).json({ error: 'title required' });
    if (!Number.isFinite(Number(due_at))) return res.status(400).json({ error: 'due_at must be epoch ms' });
    const id = randomUUID();
    const created_at = Date.now();
    run('INSERT INTO reminders (id, title, due_at, notified_at, completed_at, created_at) VALUES (?, ?, ?, NULL, NULL, ?)', [
      id,
      String(title).trim(),
      Number(due_at),
      created_at
    ]);
    res.json(get('SELECT * FROM reminders WHERE id=?', [id]));
  });

  app.put('/api/reminders/:id', (req, res) => {
    const { id } = req.params;
    const { title, due_at, completed } = req.body || {};
    if (title !== undefined) run('UPDATE reminders SET title=? WHERE id=?', [String(title), id]);
    if (due_at !== undefined) {
      if (!Number.isFinite(Number(due_at))) return res.status(400).json({ error: 'due_at must be epoch ms' });
      // Reset notified_at so an edited reminder fires again at its new time.
      run('UPDATE reminders SET due_at=?, notified_at=NULL WHERE id=?', [Number(due_at), id]);
    }
    if (completed !== undefined) {
      run('UPDATE reminders SET completed_at=? WHERE id=?', [completed ? Date.now() : null, id]);
    }
    res.json(get('SELECT * FROM reminders WHERE id=?', [id]) || {});
  });

  app.post('/api/reminders/:id/snooze', (req, res) => {
    const { id } = req.params;
    const raw = Number((req.body || {}).minutes);
    const minutes = Number.isFinite(raw) && raw > 0 ? raw : 10;
    const due_at = Date.now() + minutes * 60000;
    run('UPDATE reminders SET due_at=?, notified_at=NULL, completed_at=NULL WHERE id=?', [due_at, id]);
    res.json(get('SELECT * FROM reminders WHERE id=?', [id]) || {});
  });

  app.delete('/api/reminders/:id', (req, res) => {
    run('DELETE FROM reminders WHERE id=?', [req.params.id]);
    res.json({ ok: true });
  });

  // Claim due reminders: each reminder is returned to exactly one caller,
  // so multiple polling extensions never double-notify.
  app.post('/api/reminders/due', (_req, res) => {
    const now = Date.now();
    const due = all('SELECT * FROM reminders WHERE due_at <= ? AND notified_at IS NULL AND completed_at IS NULL', [now]);
    for (const r of due) {
      run('UPDATE reminders SET notified_at=? WHERE id=?', [now, r.id]);
    }
    res.json({ reminders: due });
  });

  const PORT = Number(process.env.PORT) || DEFAULT_PORT;
  app.listen(PORT, LOOPBACK_HOST, () => {
    console.log(`[dashboard] API running at http://${LOOPBACK_HOST}:${PORT}`);
    console.log(`[dashboard] DB path: ${DB_PATH}`);
    console.log(`[dashboard] Version: ${APP_VERSION}`);
  });
}

main().catch((err) => {
  console.error('Failed to start server', err);
  process.exit(1);
});
