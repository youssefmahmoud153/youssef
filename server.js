require('dotenv').config();

const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const PORT = process.env.PORT || 3456;

const DATA_DIR = path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'db.json');

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SUPABASE_BUCKET = process.env.SUPABASE_BUCKET || 'pmo-files';
const useSupabase = Boolean(SUPABASE_URL && SUPABASE_KEY);

const supabase = useSupabase
  ? createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } })
  : null;

if (!useSupabase) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  } catch (e) {
    console.warn('Local storage unavailable (read-only filesystem). Configure Supabase.');
  }
}

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));
if (!useSupabase) {
  app.use('/uploads', express.static(UPLOADS_DIR));
}

// Multer configuration: memory for Supabase Storage, disk for local mode
const storage = useSupabase
  ? multer.memoryStorage()
  : multer.diskStorage({
      destination: (req, file, cb) => cb(null, UPLOADS_DIR),
      filename: (req, file, cb) => {
        const ext = path.extname(file.originalname);
        const safeBase = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
        cb(null, `${Date.now()}-${safeBase}${ext}`);
      }
    });

const upload = multer({ storage, limits: { fileSize: 25 * 1024 * 1024 } });

// ---------------- Authentication & Team Users ----------------
const AUTH_SECRET = process.env.AUTH_SECRET ||
  crypto.createHash('sha256').update('pmo-auth:' + (SUPABASE_KEY || 'local-dev-secret')).digest('hex');
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'youssefboss648@gmail.com').trim().toLowerCase();
const USERS_PATH = path.join(DATA_DIR, 'users.json');
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}

function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(pw, salt, 64);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function signToken(user) {
  const payload = b64url(JSON.stringify({ id: user.id, email: user.email, role: user.role, exp: Date.now() + TOKEN_TTL_MS }));
  const sig = b64url(crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest());
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig) return null;
  const expected = b64url(crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    if (!data.exp || data.exp < Date.now()) return null;
    return data;
  } catch (e) {
    return null;
  }
}

function readLocalUsers() {
  try { return JSON.parse(fs.readFileSync(USERS_PATH, 'utf8')); } catch (e) { return []; }
}

function writeLocalUsers(users) {
  fs.writeFileSync(USERS_PATH, JSON.stringify(users, null, 2), 'utf8');
}

async function listUsers() {
  if (!useSupabase) return readLocalUsers();
  const { data, error } = await supabase.from('pmo_users').select('data');
  if (error) throw error;
  return (data || []).map((r) => r.data);
}

async function saveUser(user) {
  if (!useSupabase) {
    const users = readLocalUsers();
    const idx = users.findIndex((u) => u.id === user.id);
    if (idx === -1) users.push(user); else users[idx] = user;
    writeLocalUsers(users);
    return user;
  }
  const { error } = await supabase.from('pmo_users').upsert({ id: user.id, email: user.email, data: user });
  if (error) throw error;
  return user;
}

async function deleteUserById(id) {
  if (!useSupabase) {
    writeLocalUsers(readLocalUsers().filter((u) => u.id !== id));
    return;
  }
  const { error } = await supabase.from('pmo_users').delete().eq('id', id);
  if (error) throw error;
}

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, createdAt: u.createdAt });

const failDelay = () => new Promise((r) => setTimeout(r, 500));

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const user = verifyToken(header.startsWith('Bearer ') ? header.slice(7) : '');
  if (!user) return res.status(401).json({ error: 'غير مصرح - سجّل الدخول أولاً' });
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') return res.status(403).json({ error: 'هذه العملية للمدير فقط' });
  next();
}

const DEFAULT_STAGES = [
  'Discovery',
  'BRD & Blueprint',
  'Configuration & Dev',
  'Data Migration',
  'UAT',
  'Go-Live',
  'Handover & Support'
];

function createDefaultDocs() {
  const now = new Date().toISOString();
  return [
    { id: crypto.randomUUID(), docType: 'MoM', title: 'محضر اجتماع الاكتشاف (Kickoff MoM)', status: 'Not Started', version: 'v1.0', meetingDate: '', fileUrl: '', fileName: '', notes: '', updatedAt: now },
    { id: crypto.randomUUID(), docType: 'BRD', title: 'وثيقة متطلبات الأعمال (BRD)', status: 'Not Started', version: 'v1.0', meetingDate: '', fileUrl: '', fileName: '', notes: '', updatedAt: now },
    { id: crypto.randomUUID(), docType: 'Blueprint', title: 'وثيقة التصميم والمطابقة (Blueprint / Fit-Gap)', status: 'Not Started', version: 'v1.0', meetingDate: '', fileUrl: '', fileName: '', notes: '', updatedAt: now },
    { id: crypto.randomUUID(), docType: 'UAT', title: 'خطة وسجل اختبارات القبول (UAT)', status: 'Not Started', version: 'v1.0', meetingDate: '', fileUrl: '', fileName: '', notes: '', updatedAt: now },
    { id: crypto.randomUUID(), docType: 'Handover', title: 'محضر التسليم النهائي (Handover)', status: 'Not Started', version: 'v1.0', meetingDate: '', fileUrl: '', fileName: '', notes: '', updatedAt: now },
    { id: crypto.randomUUID(), docType: 'Sign-off', title: 'اعتماد الإطلاق النهائي (Go-Live Sign-off)', status: 'Not Started', version: 'v1.0', meetingDate: '', fileUrl: '', fileName: '', notes: '', updatedAt: now }
  ];
}

function createDefaultDataRequests() {
  const now = new Date().toISOString();
  return [
    { id: crypto.randomUUID(), title: 'شجرة الحسابات (Chart of Accounts)', category: 'Accounting', status: 'Requested', clientFileUrl: '', clientFileName: '', clientNote: '', pmNote: 'يفضل بصيغة Excel', dueDate: '', updatedAt: now },
    { id: crypto.randomUUID(), title: 'قائمة الأصناف والمنتجات (Products & BOMs)', category: 'Inventory', status: 'Requested', clientFileUrl: '', clientFileName: '', clientNote: '', pmNote: 'شاملة الباركود ووحدات القياس', dueDate: '', updatedAt: now },
    { id: crypto.randomUUID(), title: 'بيانات العملاء والموردين (Partners)', category: 'Sales/Purchase', status: 'Requested', clientFileUrl: '', clientFileName: '', clientNote: '', pmNote: 'مع الأرقام الضريبية وشروط الدفع', dueDate: '', updatedAt: now },
    { id: crypto.randomUUID(), title: 'الأرصدة الافتتاحية (Opening Balances & Stock)', category: 'Accounting', status: 'Requested', clientFileUrl: '', clientFileName: '', clientNote: '', pmNote: 'بتاريخ القطع المعتمد', dueDate: '', updatedAt: now },
    { id: crypto.randomUUID(), title: 'بيانات الموظفين والعقود (HR Employees)', category: 'HR', status: 'Requested', clientFileUrl: '', clientFileName: '', clientNote: '', pmNote: 'شاملة أرصدة الإجازات', dueDate: '', updatedAt: now }
  ];
}

function createSeedProjects() {
  const now = new Date().toISOString();
  return [
    {
      id: crypto.randomUUID(),
      name: 'مصنع النور للأبواب الخشبية - تطبيق ERP متكامل',
      clientName: 'مصنع النور للأبواب',
      clientContact: 'أ. محمود عبد الرحمن',
      clientPhone: '+20 100 555 0192',
      pm: 'يوسف محمود صفوت',
      odooVersion: 'Odoo 19',
      odooEdition: 'Enterprise',
      stage: 'BRD & Blueprint',
      progress: 35,
      modules: ['Accounting', 'Inventory', 'Manufacturing', 'Purchase', 'Sales', 'HR'],
      portalToken: 'alnoor-doors-2026',
      notes: 'مشروع تصنيع أبواب خشبية - التركيز على Landed Costs للخشب المستورد و Subcontracting للطلاء.',
      createdAt: now,
      updatedAt: now,
      servers: [
        { id: crypto.randomUUID(), envType: 'Staging', hosting: 'Odoo.sh', url: 'https://alnoor-staging.odoo.com', dbName: 'alnoor_stg_19', ipAddress: 'Odoo.sh Branch: staging', sshOrPanelNote: 'فرع التطوير والاختبار UAT', status: 'Active' },
        { id: crypto.randomUUID(), envType: 'Production', hosting: 'Odoo.sh', url: 'https://alnoor-erp.odoo.com', dbName: 'alnoor_prod_19', ipAddress: 'Odoo.sh Branch: main', sshOrPanelNote: 'جاهز للتهيئة بعد اعتماد Blueprint', status: 'Maintenance' }
      ],
      documents: [
        { id: crypto.randomUUID(), docType: 'MoM', title: 'محضر ورشة اكتشاف المشتريات والمخازن', status: 'Approved', version: 'v1.0', meetingDate: '2026-11-28', fileUrl: '', fileName: '', notes: 'تم اعتماد دورة الشراء الثلاثية', updatedAt: now },
        { id: crypto.randomUUID(), docType: 'BRD', title: 'وثيقة متطلبات الأعمال (BRD)', status: 'Waiting Client', version: 'v1.2', meetingDate: '2026-12-01', fileUrl: '', fileName: '', notes: 'بانتظار توقيع المدير المالي على سقوف الاعتماد', updatedAt: now },
        { id: crypto.randomUUID(), docType: 'Blueprint', title: 'وثيقة التصميم (Blueprint & Fit-Gap)', status: 'Draft', version: 'v0.9', meetingDate: '', fileUrl: '', fileName: '', notes: 'جاري استكمال قسم التصنيع', updatedAt: now },
        { id: crypto.randomUUID(), docType: 'UAT', title: 'سيناريوهات اختبارات القبول (UAT)', status: 'Not Started', version: 'v1.0', meetingDate: '', fileUrl: '', fileName: '', notes: '', updatedAt: now },
        { id: crypto.randomUUID(), docType: 'Handover', title: 'محضر التسليم النهائي (Handover)', status: 'Not Started', version: 'v1.0', meetingDate: '', fileUrl: '', fileName: '', notes: '', updatedAt: now },
        { id: crypto.randomUUID(), docType: 'Sign-off', title: 'اعتماد الإطلاق (Go-Live Sign-off)', status: 'Not Started', version: 'v1.0', meetingDate: '', fileUrl: '', fileName: '', notes: '', updatedAt: now }
      ],
      dataRequests: [
        { id: crypto.randomUUID(), title: 'شجرة الحسابات (COA)', category: 'Accounting', status: 'Imported', clientFileUrl: '', clientFileName: 'COA_Alnoor.xlsx', clientNote: 'تم الإرسال بعد المراجعة', pmNote: 'تم الرفع على Staging بنجاح', dueDate: '2026-12-02', updatedAt: now },
        { id: crypto.randomUUID(), title: 'قائمة الأصناف وقوائم المواد (BOMs)', category: 'Inventory', status: 'Needs Revision', clientFileUrl: '', clientFileName: 'Products_v1.xlsx', clientNote: '', pmNote: 'ينقصها وحدات القياس للألواح الخشبية', dueDate: '2026-12-06', updatedAt: now },
        { id: crypto.randomUUID(), title: 'أرصدة الموردين والعملاء الافتتاحية', category: 'Accounting', status: 'Requested', clientFileUrl: '', clientFileName: '', clientNote: '', pmNote: 'مطلوب قبل بدء UAT', dueDate: '2026-12-10', updatedAt: now }
      ],
      tasks: [
        { id: crypto.randomUUID(), title: 'ضبط قواعد Landed Costs وتكاليف التخليص الجمركي', ownerType: 'Internal Team', assignee: 'يوسف محمود صفوت', priority: 'High', status: 'In Progress', dueDate: '2026-12-07', notes: 'توزيع حسب القيمة والوزن' },
        { id: crypto.randomUUID(), title: 'مراجعة واعتماد وثيقة BRD وإرسال تعديل شيت الأصناف', ownerType: 'Waiting on Client', assignee: 'أ. محمود عبد الرحمن', priority: 'High', status: 'Blocked', dueDate: '2026-12-06', notes: 'متوقف عليها بناء الـ BOMs' }
      ],
      followUps: [
        { id: crypto.randomUUID(), date: '2026-12-03', channel: 'Meeting', summary: 'مراجعة مسودة BRD وتوضيح ملاحظات شيت الأصناف', nextAction: 'متابعة استلام تعديل الأصناف يوم السبت', by: 'يوسف محمود صفوت' }
      ]
    },
    {
      id: crypto.randomUUID(),
      name: 'شركة الأمل للتجارة والتوزيع - Odoo 20',
      clientName: 'شركة الأمل للتوزيع',
      clientContact: 'م. كريم طارق',
      clientPhone: '+20 111 222 3344',
      pm: 'يوسف محمود صفوت',
      odooVersion: 'Odoo 20',
      odooEdition: 'Enterprise',
      stage: 'UAT',
      progress: 75,
      modules: ['Sales', 'Purchase', 'Inventory', 'Accounting', 'Project'],
      portalToken: 'alamal-dist-2026',
      notes: 'تطبيق متعدد الفروع مع ربط الفوترة الإلكترونية.',
      createdAt: now,
      updatedAt: now,
      servers: [
        { id: crypto.randomUUID(), envType: 'Staging', hosting: 'VPS', url: 'https://test.alamal-erp.com', dbName: 'alamal_uat', ipAddress: '185.22.104.18', sshOrPanelNote: 'Ubuntu 24.04 + Nginx SSL', status: 'Active' },
        { id: crypto.randomUUID(), envType: 'Production', hosting: 'VPS', url: 'https://erp.alamal-erp.com', dbName: 'alamal_prod', ipAddress: '185.22.104.19', sshOrPanelNote: 'تجهيز النسخ الاحتياطي اليومي', status: 'Active' }
      ],
      documents: createDefaultDocs().map((d) => {
        if (['MoM', 'BRD', 'Blueprint'].includes(d.docType)) return { ...d, status: 'Approved' };
        if (d.docType === 'UAT') return { ...d, status: 'Waiting Client', notes: 'تم تسليم حسابات الاختبار للفريق' };
        return d;
      }),
      dataRequests: createDefaultDataRequests().map((r, idx) => (idx < 3 ? { ...r, status: 'Imported' } : r)),
      tasks: [
        { id: crypto.randomUUID(), title: 'تدريب فريق المخازن على الجرد والباركود', ownerType: 'Internal Team', assignee: 'فريق التنفيذ - soldev.tech', priority: 'Medium', status: 'Todo', dueDate: '2026-12-08', notes: '' },
        { id: crypto.randomUUID(), title: 'توقيع محضر اختبارات القبول UAT', ownerType: 'Waiting on Client', assignee: 'م. كريم طارق', priority: 'High', status: 'Todo', dueDate: '2026-12-09', notes: '' }
      ],
      followUps: [
        { id: crypto.randomUUID(), date: '2026-12-02', channel: 'WhatsApp', summary: 'إرسال رابط بوابة العميل لرفع الأرصدة الافتتاحية النهائية', nextAction: 'تأكيد استلام الأرصدة قبل Go-Live', by: 'يوسف محمود صفوت' }
      ]
    }
  ];
}

// --- Storage Abstraction (Supabase Postgres/Storage OR Local JSON/Disk) ---

function readLocalDb() {
  if (!fs.existsSync(DB_PATH)) {
    const db = { projects: createSeedProjects() };
    fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
    return db;
  }
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
}

function writeLocalDb(db) {
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

async function listProjects() {
  if (!useSupabase) {
    return readLocalDb().projects;
  }
  const { data, error } = await supabase
    .from('pmo_projects')
    .select('data')
    .order('updated_at', { ascending: false });
  if (error) throw error;

  if (!data || data.length === 0) {
    const seeded = createSeedProjects();
    for (const p of seeded) {
      await upsertProject(p);
    }
    return seeded;
  }
  return data.map((row) => row.data);
}

async function getProjectById(id) {
  if (!useSupabase) {
    return readLocalDb().projects.find((p) => p.id === id) || null;
  }
  const { data, error } = await supabase
    .from('pmo_projects')
    .select('data')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data ? data.data : null;
}

async function getProjectByToken(token) {
  if (!useSupabase) {
    return readLocalDb().projects.find((p) => p.portalToken === token) || null;
  }
  const { data, error } = await supabase
    .from('pmo_projects')
    .select('data')
    .eq('portal_token', token)
    .maybeSingle();
  if (error) throw error;
  return data ? data.data : null;
}

async function upsertProject(project) {
  project.updatedAt = new Date().toISOString();
  if (!useSupabase) {
    const db = readLocalDb();
    const idx = db.projects.findIndex((p) => p.id === project.id);
    if (idx === -1) db.projects.unshift(project);
    else db.projects[idx] = project;
    writeLocalDb(db);
    return project;
  }
  const { error } = await supabase.from('pmo_projects').upsert({
    id: project.id,
    portal_token: project.portalToken,
    data: project,
    updated_at: project.updatedAt
  });
  if (error) throw error;
  return project;
}

async function removeProject(id) {
  if (!useSupabase) {
    const db = readLocalDb();
    const idx = db.projects.findIndex((p) => p.id === id);
    if (idx === -1) return false;
    db.projects.splice(idx, 1);
    writeLocalDb(db);
    return true;
  }
  const { error } = await supabase.from('pmo_projects').delete().eq('id', id);
  if (error) throw error;
  return true;
}

async function saveUploadedFile(file, folder) {
  if (!file) return null;
  if (!useSupabase) {
    return {
      url: `/uploads/${file.filename}`,
      name: file.originalname
    };
  }
  const ext = path.extname(file.originalname);
  const safeBase = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  const storagePath = `${folder}/${Date.now()}-${safeBase}${ext}`;
  const { error } = await supabase.storage
    .from(SUPABASE_BUCKET)
    .upload(storagePath, file.buffer, {
      contentType: file.mimetype || 'application/octet-stream',
      upsert: false
    });
  if (error) throw error;
  const { data } = supabase.storage.from(SUPABASE_BUCKET).getPublicUrl(storagePath);
  return {
    url: data.publicUrl,
    name: file.originalname
  };
}

const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((err) => {
    console.error(err);
    res.status(500).json({ error: err.message || 'Internal server error' });
  });

// Public endpoints: health, meta, auth, client portal (token link). Everything else needs login.
app.use('/api', (req, res, next) => {
  const p = req.path;
  if (p === '/health' || p === '/meta' || p.startsWith('/auth/') || p.startsWith('/portal/')) return next();
  return requireAuth(req, res, next);
});

app.get('/api/auth/status', wrap(async (req, res) => {
  const users = await listUsers();
  res.json({ setupRequired: users.length === 0, adminEmail: ADMIN_EMAIL });
}));

app.post('/api/auth/setup', wrap(async (req, res) => {
  const users = await listUsers();
  if (users.length > 0) return res.status(403).json({ error: 'تم إعداد النظام بالفعل' });
  const password = String(req.body.password || '');
  if (password.length < 8) return res.status(400).json({ error: 'كلمة المرور يجب ألا تقل عن 8 أحرف' });
  const user = {
    id: crypto.randomUUID(),
    name: String(req.body.name || 'يوسف محمود صفوت').trim(),
    email: ADMIN_EMAIL,
    role: 'admin',
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString()
  };
  await saveUser(user);
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = (await listUsers()).find((u) => u.email === email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    await failDelay();
    return res.status(401).json({ error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة' });
  }
  res.json({ token: signToken(user), user: publicUser(user) });
}));

app.get('/api/auth/me', requireAuth, wrap(async (req, res) => {
  const user = (await listUsers()).find((u) => u.id === req.user.id);
  if (!user) return res.status(401).json({ error: 'الحساب غير موجود' });
  res.json({ user: publicUser(user) });
}));

app.post('/api/auth/change-password', requireAuth, wrap(async (req, res) => {
  const user = (await listUsers()).find((u) => u.id === req.user.id);
  if (!user || !verifyPassword(String(req.body.currentPassword || ''), user.passwordHash)) {
    await failDelay();
    return res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة' });
  }
  const next = String(req.body.newPassword || '');
  if (next.length < 8) return res.status(400).json({ error: 'كلمة المرور الجديدة يجب ألا تقل عن 8 أحرف' });
  user.passwordHash = hashPassword(next);
  await saveUser(user);
  res.json({ ok: true });
}));

app.get('/api/users', requireAuth, requireAdmin, wrap(async (req, res) => {
  res.json((await listUsers()).map(publicUser));
}));

app.post('/api/users', requireAuth, requireAdmin, wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'بريد إلكتروني غير صالح' });
  if (password.length < 8) return res.status(400).json({ error: 'كلمة المرور يجب ألا تقل عن 8 أحرف' });
  if ((await listUsers()).some((u) => u.email === email)) return res.status(400).json({ error: 'هذا البريد مسجل بالفعل' });
  const user = {
    id: crypto.randomUUID(),
    name: String(req.body.name || email).trim(),
    email,
    role: req.body.role === 'admin' ? 'admin' : 'member',
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString()
  };
  await saveUser(user);
  res.status(201).json(publicUser(user));
}));

app.patch('/api/users/:id/password', requireAuth, requireAdmin, wrap(async (req, res) => {
  const user = (await listUsers()).find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ error: 'المستخدم غير موجود' });
  const password = String(req.body.password || '');
  if (password.length < 8) return res.status(400).json({ error: 'كلمة المرور يجب ألا تقل عن 8 أحرف' });
  user.passwordHash = hashPassword(password);
  await saveUser(user);
  res.json({ ok: true });
}));

app.delete('/api/users/:id', requireAuth, requireAdmin, wrap(async (req, res) => {
  if (req.params.id === req.user.id) return res.status(400).json({ error: 'لا يمكنك حذف حسابك الحالي' });
  await deleteUserById(req.params.id);
  res.json({ ok: true });
}));

// --- Health & Meta ---

app.get('/api/health', (req, res) => {
  res.json({ ok: true, storage: useSupabase ? 'supabase' : 'local' });
});

app.get('/api/meta', (req, res) => {
  res.json({
    stages: DEFAULT_STAGES,
    versions: ['Odoo 16', 'Odoo 17', 'Odoo 18', 'Odoo 19', 'Odoo 20'],
    editions: ['Enterprise', 'Community'],
    docTypes: ['MoM', 'BRD', 'Blueprint', 'Fit-Gap', 'UAT', 'Handover', 'Sign-off'],
    docStatuses: ['Not Started', 'Draft', 'Waiting Client', 'Approved'],
    dataStatuses: ['Requested', 'Received', 'Needs Revision', 'Imported'],
    storage: useSupabase ? 'supabase' : 'local'
  });
});

// --- Admin / PMO API ---

app.get('/api/projects', wrap(async (req, res) => {
  res.json(await listProjects());
}));

app.get('/api/projects/:id', wrap(async (req, res) => {
  const project = await getProjectById(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  res.json(project);
}));

app.post('/api/projects', wrap(async (req, res) => {
  const now = new Date().toISOString();
  const body = req.body || {};
  const slug = (body.clientName || body.name || 'client')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 20) || 'project';
  const token = `${slug}-${crypto.randomBytes(3).toString('hex')}`;

  const project = {
    id: crypto.randomUUID(),
    name: body.name || 'مشروع جديد',
    clientName: body.clientName || '',
    clientContact: body.clientContact || '',
    clientPhone: body.clientPhone || '',
    pm: body.pm || 'يوسف محمود صفوت',
    odooVersion: body.odooVersion || 'Odoo 19',
    odooEdition: body.odooEdition || 'Enterprise',
    stage: body.stage || 'Discovery',
    progress: Number(body.progress) || 10,
    modules: Array.isArray(body.modules) ? body.modules : ['Accounting', 'Sales', 'Purchase', 'Inventory'],
    portalToken: token,
    notes: body.notes || '',
    createdAt: now,
    updatedAt: now,
    servers: [],
    documents: createDefaultDocs(),
    dataRequests: createDefaultDataRequests(),
    tasks: [],
    followUps: []
  };

  await upsertProject(project);
  res.status(201).json(project);
}));

app.patch('/api/projects/:id', wrap(async (req, res) => {
  const project = await getProjectById(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });

  const allowed = ['name', 'clientName', 'clientContact', 'clientPhone', 'pm', 'odooVersion', 'odooEdition', 'stage', 'progress', 'modules', 'notes'];
  for (const key of allowed) {
    if (req.body[key] !== undefined) project[key] = req.body[key];
  }
  await upsertProject(project);
  res.json(project);
}));

app.delete('/api/projects/:id', wrap(async (req, res) => {
  const removed = await removeProject(req.params.id);
  if (!removed) return res.status(404).json({ error: 'Project not found' });
  res.json({ ok: true });
}));

// Servers CRUD
app.post('/api/projects/:id/servers', wrap(async (req, res) => {
  const project = await getProjectById(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const srv = {
    id: crypto.randomUUID(),
    envType: req.body.envType || 'Staging',
    hosting: req.body.hosting || 'Odoo.sh',
    url: req.body.url || '',
    dbName: req.body.dbName || '',
    ipAddress: req.body.ipAddress || '',
    sshOrPanelNote: req.body.sshOrPanelNote || '',
    status: req.body.status || 'Active'
  };
  project.servers.push(srv);
  await upsertProject(project);
  res.status(201).json(srv);
}));

app.delete('/api/projects/:id/servers/:srvId', wrap(async (req, res) => {
  const project = await getProjectById(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  project.servers = project.servers.filter((s) => s.id !== req.params.srvId);
  await upsertProject(project);
  res.json({ ok: true });
}));

// Documents CRUD + File Upload
app.post('/api/projects/:id/documents', upload.single('file'), wrap(async (req, res) => {
  const project = await getProjectById(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const uploaded = await saveUploadedFile(req.file, `${project.id}/docs`);
  const now = new Date().toISOString();
  const doc = {
    id: crypto.randomUUID(),
    docType: req.body.docType || 'MoM',
    title: req.body.title || req.body.docType || 'مستند جديد',
    status: req.body.status || 'Draft',
    version: req.body.version || 'v1.0',
    meetingDate: req.body.meetingDate || '',
    fileUrl: uploaded ? uploaded.url : '',
    fileName: uploaded ? uploaded.name : '',
    notes: req.body.notes || '',
    updatedAt: now
  };
  project.documents.push(doc);
  await upsertProject(project);
  res.status(201).json(doc);
}));

app.patch('/api/projects/:id/documents/:docId', upload.single('file'), wrap(async (req, res) => {
  const project = await getProjectById(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const doc = project.documents.find((d) => d.id === req.params.docId);
  if (!doc) return res.status(404).json({ error: 'Document not found' });

  for (const key of ['docType', 'title', 'status', 'version', 'meetingDate', 'notes']) {
    if (req.body[key] !== undefined) doc[key] = req.body[key];
  }
  if (req.file) {
    const uploaded = await saveUploadedFile(req.file, `${project.id}/docs`);
    doc.fileUrl = uploaded.url;
    doc.fileName = uploaded.name;
  }
  doc.updatedAt = new Date().toISOString();
  await upsertProject(project);
  res.json(doc);
}));

app.delete('/api/projects/:id/documents/:docId', wrap(async (req, res) => {
  const project = await getProjectById(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  project.documents = project.documents.filter((d) => d.id !== req.params.docId);
  await upsertProject(project);
  res.json({ ok: true });
}));

// Client Data Requests CRUD
app.post('/api/projects/:id/data-requests', wrap(async (req, res) => {
  const project = await getProjectById(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const now = new Date().toISOString();
  const item = {
    id: crypto.randomUUID(),
    title: req.body.title || 'ملف بيانات مطلوب',
    category: req.body.category || 'Other',
    status: req.body.status || 'Requested',
    clientFileUrl: '',
    clientFileName: '',
    clientNote: '',
    pmNote: req.body.pmNote || '',
    dueDate: req.body.dueDate || '',
    updatedAt: now
  };
  project.dataRequests.push(item);
  await upsertProject(project);
  res.status(201).json(item);
}));

app.patch('/api/projects/:id/data-requests/:itemId', upload.single('file'), wrap(async (req, res) => {
  const project = await getProjectById(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const item = project.dataRequests.find((r) => r.id === req.params.itemId);
  if (!item) return res.status(404).json({ error: 'Data request not found' });

  for (const key of ['title', 'category', 'status', 'pmNote', 'clientNote', 'dueDate']) {
    if (req.body[key] !== undefined) item[key] = req.body[key];
  }
  if (req.file) {
    const uploaded = await saveUploadedFile(req.file, `${project.id}/client-data`);
    item.clientFileUrl = uploaded.url;
    item.clientFileName = uploaded.name;
  }
  item.updatedAt = new Date().toISOString();
  await upsertProject(project);
  res.json(item);
}));

app.delete('/api/projects/:id/data-requests/:itemId', wrap(async (req, res) => {
  const project = await getProjectById(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  project.dataRequests = project.dataRequests.filter((r) => r.id !== req.params.itemId);
  await upsertProject(project);
  res.json({ ok: true });
}));

// Tasks CRUD
app.post('/api/projects/:id/tasks', wrap(async (req, res) => {
  const project = await getProjectById(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const task = {
    id: crypto.randomUUID(),
    title: req.body.title || 'مهمة جديدة',
    ownerType: req.body.ownerType || 'Internal Team',
    assignee: req.body.assignee || project.pm,
    priority: req.body.priority || 'Medium',
    status: req.body.status || 'Todo',
    dueDate: req.body.dueDate || '',
    notes: req.body.notes || ''
  };
  project.tasks.unshift(task);
  await upsertProject(project);
  res.status(201).json(task);
}));

app.patch('/api/projects/:id/tasks/:taskId', wrap(async (req, res) => {
  const project = await getProjectById(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const task = project.tasks.find((t) => t.id === req.params.taskId);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  for (const key of ['title', 'ownerType', 'assignee', 'priority', 'status', 'dueDate', 'notes']) {
    if (req.body[key] !== undefined) task[key] = req.body[key];
  }
  await upsertProject(project);
  res.json(task);
}));

app.delete('/api/projects/:id/tasks/:taskId', wrap(async (req, res) => {
  const project = await getProjectById(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  project.tasks = project.tasks.filter((t) => t.id !== req.params.taskId);
  await upsertProject(project);
  res.json({ ok: true });
}));

// Follow-ups CRUD
app.post('/api/projects/:id/followups', wrap(async (req, res) => {
  const project = await getProjectById(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const entry = {
    id: crypto.randomUUID(),
    date: req.body.date || new Date().toISOString().slice(0, 10),
    channel: req.body.channel || 'WhatsApp',
    summary: req.body.summary || '',
    nextAction: req.body.nextAction || '',
    by: req.body.by || project.pm
  };
  project.followUps.unshift(entry);
  await upsertProject(project);
  res.status(201).json(entry);
}));

// --- Smart Voice Note Parser (Auto-classifies Tasks, Data Requests, Docs/MoM, Follow-ups, Servers) ---
function computeRelativeDate(text) {
  const now = new Date();
  const addDays = (d) => {
    const dt = new Date(now);
    dt.setDate(dt.getDate() + d);
    return dt.toISOString().slice(0, 10);
  };
  if (/(بعد بكره|بعد بكرة|بعد غد|day after tomorrow)/i.test(text)) return addDays(2);
  if (/(بكره|بكرة|غدا|غداً|tomorrow)/i.test(text)) return addDays(1);
  if (/(النهارده|النهاردة|اليوم|today)/i.test(text)) return addDays(0);
  const m = text.match(/(?:بعد|خلال|in)\s+(\d+)\s+(?:يوم|أيام|ايام|days?)/i);
  if (m) return addDays(parseInt(m[1], 10));
  if (/(الاسبوع الجاي|الأسبوع الجاي|الأسبوع القادم|next week)/i.test(text)) return addDays(7);
  return '';
}

function classifyVoiceClause(rawText, defaultAssignee) {
  const text = rawText.trim();
  const lower = text.toLowerCase();
  const dueDate = computeRelativeDate(text);

  // 1. Document / MoM / BRD / Blueprint / UAT / Handover / Sign-off
  if (/(محضر|اجتماع|\bmom\b|\bbrd\b|blueprint|fit-?gap|\buat\b|handover|sign-?off|اعتماد وثيقة|تسليم نهائي)/i.test(text)) {
    let docType = 'MoM';
    if (/\bbrd\b|متطلبات الأعمال/i.test(text)) docType = 'BRD';
    else if (/blueprint/i.test(text)) docType = 'Blueprint';
    else if (/fit-?gap/i.test(text)) docType = 'Fit-Gap';
    else if (/\buat\b|اختبار قبول/i.test(text)) docType = 'UAT';
    else if (/handover|تسليم نهائي/i.test(text)) docType = 'Handover';
    else if (/sign-?off|توقيع الإطلاق/i.test(text)) docType = 'Sign-off';
    const status = /(معتمد|تم الاعتماد|approved)/i.test(text)
      ? 'Approved'
      : /(بانتظار العميل|عند العميل|waiting)/i.test(text) ? 'Waiting Client' : 'Draft';
    return {
      kind: 'document',
      docType,
      title: text.slice(0, 120),
      status,
      version: 'v1.0',
      meetingDate: new Date().toISOString().slice(0, 10),
      notes: 'مسجل صوتياً (Voice Capture)'
    };
  }

  // 2. Client Data Request (Excel, COA, Opening balances, Products, Employees)
  if (/(داتا|شيت|اكسيل|إكسل|excel|شجرة الحسابات|coa|أرصدة|ارصدة|افتتاحية|قائمة الأصناف|الأصناف|بيانات الموظفين|يبعت ملف|ملف من العميل|data migration)/i.test(text)) {
    let category = 'Other';
    if (/(حسابات|coa|أرصدة|ارصدة|ميزان|ضرائب|accounting)/i.test(text)) category = 'Accounting';
    else if (/(أصناف|اصناف|مخزن|مخزون|منتجات|bom|inventory)/i.test(text)) category = 'Inventory';
    else if (/(عملاء|موردين|مبيعات|مشتريات|sales|purchase)/i.test(text)) category = 'Sales/Purchase';
    else if (/(موظفين|رواتب|عقود|إجازات|hr)/i.test(text)) category = 'HR';
    else if (/(تصنيع|إنتاج|manufacturing)/i.test(text)) category = 'Manufacturing';
    const status = /(تم الرفع|اترفع|imported)/i.test(text)
      ? 'Imported'
      : /(تعديل|ناقص|مراجعة|revision)/i.test(text)
        ? 'Needs Revision'
        : /(استلمت|وصلت|بعت|received)/i.test(text) ? 'Received' : 'Requested';
    return {
      kind: 'data',
      title: text.slice(0, 120),
      category,
      status,
      dueDate,
      pmNote: 'مسجل صوتياً (Voice Capture)'
    };
  }

  // 3. Follow-up Log (Call / WhatsApp / Meeting with client)
  if (/(كلمت|اتصلت|تواصلت|بعت للعميل|بعتله|واتساب|واتس|مكالمة|متابعة مع|called|whatsapp|emailed|followed up)/i.test(text)) {
    let channel = 'WhatsApp';
    if (/(مكالمة|اتصلت|كلمت|تليفون|call|phone)/i.test(text)) channel = 'Call';
    else if (/(ميتنج|اجتماع|زيارة|meeting|zoom|teams)/i.test(text)) channel = 'Meeting';
    else if (/(إيميل|ايميل|بريد|email|mail)/i.test(text)) channel = 'Email';
    return {
      kind: 'followup',
      date: new Date().toISOString().slice(0, 10),
      channel,
      summary: text,
      nextAction: dueDate ? `متابعة بتاريخ ${dueDate}` : '',
      by: defaultAssignee
    };
  }

  // 4. Server / Environment
  if (/(سيرفر|server|staging|production|odoo\.sh|vps|داتابيز|قاعدة بيانات)/i.test(lower)) {
    const envType = /(prod|production|لايف|إنتاج)/i.test(lower) ? 'Production' : /(local|محلي)/i.test(lower) ? 'Local' : 'Staging';
    const hosting = /(odoo\.sh)/i.test(lower) ? 'Odoo.sh' : /(on-?prem|داخلي)/i.test(lower) ? 'On-Premise' : 'VPS';
    const urlMatch = text.match(/https?:\/\/[^\s]+/i);
    return {
      kind: 'server',
      envType,
      hosting,
      url: urlMatch ? urlMatch[0] : '',
      dbName: '',
      ipAddress: '',
      sshOrPanelNote: text,
      status: 'Active'
    };
  }

  // 5. Default -> Task
  const isClient = /(معلق على العميل|بانتظار العميل|على العميل|من العميل|مستني العميل|waiting on client|client needs)/i.test(text);
  const priority = /(عاجل|ضروري|مهم جدا|مهم جداً|أولوية عالية|اولوية عالية|high|urgent|asap)/i.test(text)
    ? 'High'
    : /(بسيط|منخفض|مش مستعجل|low)/i.test(text) ? 'Low' : 'Medium';
  const status = /(معلق|متوقف|blocked)/i.test(text)
    ? 'Blocked'
    : /(شغال|جاري|in progress)/i.test(text)
      ? 'In Progress'
      : /(خلص|تم|مكتمل|done)/i.test(text) ? 'Done' : 'Todo';
  return {
    kind: 'task',
    title: text.slice(0, 140),
    ownerType: isClient ? 'Waiting on Client' : 'Internal Team',
    assignee: isClient ? 'العميل' : defaultAssignee,
    priority,
    status,
    dueDate,
    notes: 'مسجل صوتياً (Voice Capture)'
  };
}

app.post('/api/voice-parse', wrap(async (req, res) => {
  const transcript = String(req.body.transcript || '').trim();
  if (!transcript) return res.status(400).json({ error: 'النص الصوتي فارغ' });

  const projects = await listProjects();
  let matchedProjectId = req.body.projectId || '';
  if (!matchedProjectId && projects.length) {
    const lower = transcript.toLowerCase();
    const found = projects.find((p) => {
      const tokens = `${p.name} ${p.clientName}`.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
      return tokens.some((w) => lower.includes(w));
    });
    matchedProjectId = found ? found.id : projects[0].id;
  }

  const defaultAssignee = (req.user && req.user.email) ? 'Youssef Mahmoud Safwat' : 'Youssef Mahmoud Safwat';
  // Split multi-item voice notes by natural separators
  const clauses = transcript
    .split(/(?:\n+|،|\.|؛|\s+وكمان\s+|\s+وأيضاً\s+|\s+وايضا\s+|\s+وبعدين\s+|\s+and also\s+)/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);

  const items = (clauses.length ? clauses : [transcript]).map((c) => classifyVoiceClause(c, defaultAssignee));
  res.json({ projectId: matchedProjectId, items });
}));

// --- Client Portal API (Public via shareable token) ---

app.get('/api/portal/:token', wrap(async (req, res) => {
  const project = await getProjectByToken(req.params.token);
  if (!project) return res.status(404).json({ error: 'بوابة المشروع غير موجودة أو الرابط غير صحيح' });

  res.json({
    name: project.name,
    clientName: project.clientName,
    clientContact: project.clientContact,
    pm: project.pm,
    odooVersion: project.odooVersion,
    odooEdition: project.odooEdition,
    stage: project.stage,
    progress: project.progress,
    modules: project.modules,
    servers: project.servers.map((s) => ({
      envType: s.envType,
      url: s.url,
      status: s.status
    })),
    documents: project.documents,
    dataRequests: project.dataRequests,
    clientTasks: project.tasks.filter((t) => t.ownerType === 'Waiting on Client')
  });
}));

app.post('/api/portal/:token/data/:itemId/upload', upload.single('file'), wrap(async (req, res) => {
  const project = await getProjectByToken(req.params.token);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const item = project.dataRequests.find((r) => r.id === req.params.itemId);
  if (!item) return res.status(404).json({ error: 'Item not found' });

  if (req.file) {
    const uploaded = await saveUploadedFile(req.file, `${project.id}/client-data`);
    item.clientFileUrl = uploaded.url;
    item.clientFileName = uploaded.name;
  }
  if (req.body.clientNote !== undefined) {
    item.clientNote = req.body.clientNote;
  }
  item.status = 'Received';
  item.updatedAt = new Date().toISOString();
  await upsertProject(project);
  res.json(item);
}));

app.post('/api/portal/:token/documents/:docId/signoff', wrap(async (req, res) => {
  const project = await getProjectByToken(req.params.token);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const doc = project.documents.find((d) => d.id === req.params.docId);
  if (!doc) return res.status(404).json({ error: 'Document not found' });

  const signerName = (req.body.signerName || project.clientContact || 'العميل').trim();
  const stamp = new Date().toLocaleDateString('en-CA');
  doc.status = 'Approved';
  doc.notes = `${doc.notes ? doc.notes + ' | ' : ''}تم الاعتماد إلكترونياً بواسطة: ${signerName} (${stamp})`;
  doc.updatedAt = new Date().toISOString();
  await upsertProject(project);
  res.json(doc);
}));

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`soldev.tech PMO Hub running at http://localhost:${PORT} [storage: ${useSupabase ? 'supabase' : 'local'}]`);
  });
}

module.exports = app;
