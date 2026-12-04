const STAGES = [
  'Discovery',
  'BRD & Blueprint',
  'Configuration & Dev',
  'Data Migration',
  'UAT',
  'Go-Live',
  'Handover & Support'
];

const DOC_STATUS_LABELS = {
  'Not Started': { text: 'لم يبدأ', cls: 'badge' },
  'Draft': { text: 'مسودة', cls: 'badge badge-info' },
  'Waiting Client': { text: 'بانتظار العميل', cls: 'badge badge-warning' },
  'Approved': { text: 'معتمد', cls: 'badge badge-success' }
};

const DATA_STATUS_LABELS = {
  'Requested': { text: 'مطلوب من العميل', cls: 'badge badge-warning' },
  'Received': { text: 'تم الاستلام', cls: 'badge badge-info' },
  'Needs Revision': { text: 'مطلوب تعديل', cls: 'badge badge-danger' },
  'Imported': { text: 'تم الرفع على السيرفر', cls: 'badge badge-success' }
};

const TASK_STATUS_LABELS = {
  'Todo': { text: 'قيد الانتظار', cls: 'badge' },
  'In Progress': { text: 'جاري التنفيذ', cls: 'badge badge-info' },
  'Blocked': { text: 'معلق / متوقف', cls: 'badge badge-danger' },
  'Done': { text: 'مكتمل', cls: 'badge badge-success' }
};

let state = {
  projects: [],
  activeProjectId: null,
  activeTab: 'overview',
  search: '',
  filterStage: '',
  filterVersion: ''
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg) {
  const el = document.getElementById('toastMsg');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2800);
}

function openModal(html) {
  document.getElementById('modalContent').innerHTML = html;
  document.getElementById('modalBackdrop').classList.add('open');
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.remove('open');
}

document.getElementById('modalBackdrop').addEventListener('click', (e) => {
  if (e.target.id === 'modalBackdrop') closeModal();
});

let currentUser = null;

function getAuthToken() {
  return localStorage.getItem('pmoToken') || '';
}

async function api(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  const token = getAuthToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { ...options, headers });
  if (res.status === 401 && !url.startsWith('/api/auth/login') && !url.startsWith('/api/portal/')) {
    localStorage.removeItem('pmoToken');
    currentUser = null;
    renderLogin();
    throw new Error('انتهت الجلسة - سجّل الدخول مرة أخرى');
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Request failed' }));
    throw new Error(err.error || 'Request failed');
  }
  return res.json();
}

function getPortalToken() {
  const params = new URLSearchParams(window.location.search);
  return params.get('portal');
}

// --- Init ---
async function init() {
  const portalToken = getPortalToken();
  if (portalToken) {
    await renderClientPortal(portalToken);
    return;
  }
  if (getAuthToken()) {
    try {
      const me = await api('/api/auth/me');
      currentUser = me.user;
      await loadProjects();
      return;
    } catch (e) {
      localStorage.removeItem('pmoToken');
    }
  }
  await renderLogin();
}

async function renderLogin() {
  document.getElementById('headerActions').innerHTML = '';
  let status = { setupRequired: false, adminEmail: '' };
  try { status = await api('/api/auth/status'); } catch (e) {}
  const setup = status.setupRequired;
  document.getElementById('appRoot').innerHTML = `
    <div class="login-wrap"><div class="login-card">
      <div class="login-logo">SD</div>
      <h2>${setup ? 'إعداد حساب المدير الأول' : 'Soldev.tech Project Management'}</h2>
      <p style="color:var(--muted);font-size:13px;margin:0 0 18px;">${setup ? 'اختر كلمة مرور قوية (8 أحرف على الأقل) لحساب المدير.' : 'Youssef Mahmoud Safwat — إدارة مشاريع Odoo'}</p>
      <form onsubmit="${setup ? 'submitSetup(event)' : 'submitLogin(event)'}">
        <div class="field"><label>البريد الإلكتروني</label>
          <input type="text" name="email" class="ltr" style="direction:ltr;" value="${setup ? esc(status.adminEmail) : ''}" ${setup ? 'readonly' : 'required'} autocomplete="username" /></div>
        <div class="field" style="margin-top:10px;"><label>كلمة المرور</label>
          <input type="password" name="password" required minlength="${setup ? 8 : 1}" autocomplete="${setup ? 'new-password' : 'current-password'}" style="direction:ltr;width:100%;padding:9px 12px;border:1px solid var(--border);border-radius:10px;" /></div>
        <div id="loginError" style="color:var(--danger);font-size:13px;margin-top:8px;min-height:18px;"></div>
        <button class="btn btn-primary" type="submit" style="width:100%;margin-top:8px;">${setup ? 'إنشاء الحساب والدخول' : 'دخول'}</button>
      </form>
    </div></div>
  `;
}

async function submitLogin(e) {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  try {
    const r = await api('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    localStorage.setItem('pmoToken', r.token);
    currentUser = r.user;
    await loadProjects();
  } catch (err) {
    document.getElementById('loginError').textContent = err.message;
  }
}

async function submitSetup(e) {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  try {
    const r = await api('/api/auth/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: body.password }) });
    localStorage.setItem('pmoToken', r.token);
    currentUser = r.user;
    await loadProjects();
  } catch (err) {
    document.getElementById('loginError').textContent = err.message;
  }
}

function logout() {
  localStorage.removeItem('pmoToken');
  currentUser = null;
  state.activeProjectId = null;
  renderLogin();
}

function userButtons() {
  if (!currentUser) return '';
  return `
    ${currentUser.role === 'admin' ? '<button class="btn btn-secondary" onclick="showTeamModal()">فريق العمل</button>' : ''}
    <button class="btn btn-secondary" onclick="showChangePasswordModal()">كلمة المرور</button>
    <button class="btn btn-danger" onclick="logout()">خروج (${esc(currentUser.name || currentUser.email)})</button>
  `;
}

async function showTeamModal() {
  const users = await api('/api/users');
  openModal(`
    <div class="modal-head"><h3>فريق العمل والمستخدمون</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">إغلاق</button></div>
    <div class="table-wrap"><table>
      <thead><tr><th>الاسم</th><th>البريد</th><th>الدور</th><th></th></tr></thead>
      <tbody>${users.map(u => `
        <tr><td>${esc(u.name)}</td><td class="ltr">${esc(u.email)}</td>
        <td><span class="badge ${u.role === 'admin' ? 'badge-primary' : ''}">${u.role === 'admin' ? 'مدير' : 'عضو فريق'}</span></td>
        <td style="white-space:nowrap;">
          <button class="btn btn-secondary btn-sm" onclick="resetUserPassword('${u.id}')">تغيير كلمة المرور</button>
          ${u.id !== currentUser.id ? `<button class="btn btn-danger btn-sm" onclick="removeUser('${u.id}')">حذف</button>` : ''}
        </td></tr>`).join('')}
      </tbody></table></div>
    <h4 style="margin:16px 0 8px;">إضافة عضو جديد</h4>
    <form onsubmit="addTeamUser(event)">
      <div class="form-grid">
        <div class="field"><label>الاسم</label><input type="text" name="name" required /></div>
        <div class="field"><label>البريد الإلكتروني</label><input type="text" name="email" required style="direction:ltr;" /></div>
        <div class="field"><label>كلمة المرور (8 أحرف+)</label><input type="text" name="password" required minlength="8" style="direction:ltr;" /></div>
        <div class="field"><label>الدور</label><select name="role"><option value="member">عضو فريق</option><option value="admin">مدير</option></select></div>
      </div>
      <div style="margin-top:12px;text-align:left;"><button class="btn btn-primary" type="submit">إضافة</button></div>
    </form>
  `);
}

async function addTeamUser(e) {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  try {
    await api('/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    showToast('تمت إضافة العضو');
    await showTeamModal();
  } catch (err) { alert(err.message); }
}

async function removeUser(id) {
  if (!confirm('حذف هذا المستخدم؟')) return;
  try {
    await api(`/api/users/${id}`, { method: 'DELETE' });
    await showTeamModal();
  } catch (err) { alert(err.message); }
}

async function resetUserPassword(id) {
  const password = prompt('كلمة المرور الجديدة (8 أحرف على الأقل):');
  if (!password) return;
  try {
    await api(`/api/users/${id}/password`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    showToast('تم تغيير كلمة المرور');
  } catch (err) { alert(err.message); }
}

function showChangePasswordModal() {
  openModal(`
    <div class="modal-head"><h3>تغيير كلمة المرور</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">إغلاق</button></div>
    <form onsubmit="changeMyPassword(event)">
      <div class="field"><label>كلمة المرور الحالية</label><input type="password" name="currentPassword" required style="direction:ltr;" /></div>
      <div class="field" style="margin-top:10px;"><label>كلمة المرور الجديدة (8 أحرف+)</label><input type="password" name="newPassword" required minlength="8" style="direction:ltr;" /></div>
      <div style="margin-top:12px;text-align:left;"><button class="btn btn-primary" type="submit">حفظ</button></div>
    </form>
  `);
}

async function changeMyPassword(e) {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  try {
    await api('/api/auth/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    closeModal();
    showToast('تم تغيير كلمة المرور');
  } catch (err) { alert(err.message); }
}

async function loadProjects() {
  state.projects = await api('/api/projects');
  renderAdmin();
}

function renderAdmin() {
  if (state.activeProjectId) {
    const project = state.projects.find((p) => p.id === state.activeProjectId);
    if (project) {
      renderProjectDetail(project);
      return;
    }
    state.activeProjectId = null;
  }
  renderDashboard();
}

// --- Dashboard View ---
function renderDashboard() {
  const headerActions = document.getElementById('headerActions');
  headerActions.innerHTML = `
    <button class="btn btn-primary" onclick="showNewProjectModal()">+ مشروع جديد</button>
    ${userButtons()}
  `;

  const projects = state.projects;
  const total = projects.length;
  const waitingClientTasks = projects.reduce((acc, p) => acc + p.tasks.filter(t => t.ownerType === 'Waiting on Client' && t.status !== 'Done').length, 0);
  const pendingDocs = projects.reduce((acc, p) => acc + p.documents.filter(d => d.status === 'Waiting Client').length, 0);
  const pendingData = projects.reduce((acc, p) => acc + p.dataRequests.filter(r => r.status === 'Requested' || r.status === 'Needs Revision').length, 0);

  const filtered = projects.filter((p) => {
    const q = state.search.trim().toLowerCase();
    const matchQ = !q || p.name.toLowerCase().includes(q) || p.clientName.toLowerCase().includes(q) || (p.pm || '').toLowerCase().includes(q);
    const matchStage = !state.filterStage || p.stage === state.filterStage;
    const matchVer = !state.filterVersion || p.odooVersion === state.filterVersion;
    return matchQ && matchStage && matchVer;
  });

  document.getElementById('appRoot').innerHTML = `
    <section class="stats-grid">
      <div class="stat-card">
        <div class="stat-label">إجمالي المشاريع النشطة</div>
        <div class="stat-value">${total}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">ملفات داتا مطلوبة من العملاء</div>
        <div class="stat-value" style="color:var(--warning);">${pendingData}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">وثائق بانتظار اعتماد العميل</div>
        <div class="stat-value" style="color:var(--info);">${pendingDocs}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">مهام معلقة على العملاء</div>
        <div class="stat-value" style="color:var(--danger);">${waitingClientTasks}</div>
      </div>
    </section>

    <section class="toolbar">
      <div class="filters">
        <input type="text" placeholder="ابحث باسم المشروع أو العميل..." value="${esc(state.search)}" oninput="state.search=this.value; renderDashboard()" />
        <select onchange="state.filterStage=this.value; renderDashboard()">
          <option value="">كل المراحل</option>
          ${STAGES.map(s => `<option value="${esc(s)}" ${state.filterStage === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
        </select>
        <select onchange="state.filterVersion=this.value; renderDashboard()">
          <option value="">كل إصدارات Odoo</option>
          ${['Odoo 16','Odoo 17','Odoo 18','Odoo 19','Odoo 20'].map(v => `<option value="${v}" ${state.filterVersion === v ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
      </div>
    </section>

    <section class="projects-grid">
      ${filtered.length === 0 ? `<div class="panel" style="grid-column:1/-1; text-align:center; color:var(--muted);">لا توجد مشاريع مطابقة للبحث.</div>` : ''}
      ${filtered.map(p => {
        const docsDone = p.documents.filter(d => d.status === 'Approved').length;
        const dataDone = p.dataRequests.filter(r => r.status === 'Imported' || r.status === 'Received').length;
        const openTasks = p.tasks.filter(t => t.status !== 'Done').length;
        return `
          <article class="project-card" onclick="openProject('${p.id}')">
            <div class="card-top">
              <div>
                <h2 class="card-title">${esc(p.name)}</h2>
                <div class="card-sub">${esc(p.clientName)} • ${esc(p.pm)}</div>
              </div>
              <span class="badge badge-primary ltr">${esc(p.odooVersion)}</span>
            </div>

            <div class="badges">
              <span class="badge badge-info">${esc(p.stage)}</span>
              <span class="badge">${esc(p.odooEdition)}</span>
              <span class="badge">${p.servers.length} سيرفر</span>
            </div>

            <div>
              <div style="display:flex; justify-content:space-between; font-size:12px; margin-bottom:4px;">
                <span style="color:var(--muted);">نسبة الإنجاز</span>
                <strong>${p.progress}%</strong>
              </div>
              <div class="progress-wrap"><div class="progress-bar" style="width:${p.progress}%"></div></div>
            </div>

            <div class="card-metrics">
              <div><strong>${docsDone}/${p.documents.length}</strong>وثائق معتمدة</div>
              <div><strong>${dataDone}/${p.dataRequests.length}</strong>داتا مستلمة</div>
              <div><strong>${openTasks}</strong>مهام مفتوحة</div>
            </div>
          </article>
        `;
      }).join('')}
    </section>
  `;
}

function openProject(id) {
  state.activeProjectId = id;
  state.activeTab = 'overview';
  renderAdmin();
}

function backToDashboard() {
  state.activeProjectId = null;
  renderAdmin();
}

// --- Project 360 Detail View ---
function renderProjectDetail(p) {
  const portalUrl = `${window.location.origin}/?portal=${encodeURIComponent(p.portalToken)}`;
  document.getElementById('headerActions').innerHTML = `
    <button class="btn btn-secondary" onclick="backToDashboard()">← كل المشاريع</button>
    <button class="btn btn-primary" onclick="copyPortalLink('${esc(portalUrl)}')">نسخ رابط بوابة العميل</button>
    <a class="btn btn-success" href="${esc(portalUrl)}" target="_blank">معاينة بوابة العميل</a>
    ${userButtons()}
  `;

  const currentStageIdx = STAGES.indexOf(p.stage);

  document.getElementById('appRoot').innerHTML = `
    <div class="detail-header">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px;">
        <div>
          <h2 style="margin:0 0 4px;">${esc(p.name)}</h2>
          <div style="color:var(--muted); font-size:13px;">
            العميل: <strong>${esc(p.clientName)}</strong> (${esc(p.clientContact)} - <span class="ltr">${esc(p.clientPhone)}</span>)
            • مدير المشروع: <strong>${esc(p.pm)}</strong>
          </div>
        </div>
        <div class="badges">
          <span class="badge badge-primary ltr">${esc(p.odooVersion)} ${esc(p.odooEdition)}</span>
          <span class="badge badge-info">${p.progress}% مكتمل</span>
          <button class="btn btn-danger btn-sm" onclick="deleteProject('${p.id}')">حذف المشروع</button>
        </div>
      </div>

      <div class="stage-stepper" title="اضغط لتغيير مرحلة المشروع">
        ${STAGES.map((st, idx) => {
          const cls = idx < currentStageIdx ? 'done' : idx === currentStageIdx ? 'active' : '';
          return `<button class="stage-pill ${cls}" onclick="updateStage('${p.id}', '${esc(st)}')">${idx + 1}. ${esc(st)}</button>`;
        }).join('')}
      </div>
    </div>

    <div class="tabs">
      ${[
        ['overview', 'نظرة عامة والإصدار'],
        ['servers', `السيرفرات والبيئات (${p.servers.length})`],
        ['documents', `الوثائق MoM/BRD/Sign-off (${p.documents.length})`],
        ['data', `داتا العميل (${p.dataRequests.length})`],
        ['tasks', `المهام والمتابعة (${p.tasks.length})`],
        ['followups', `سجل تواصل العميل (${p.followUps.length})`]
      ].map(([key, label]) => `
        <button class="tab-btn ${state.activeTab === key ? 'active' : ''}" onclick="state.activeTab='${key}'; renderAdmin()">${label}</button>
      `).join('')}
    </div>

    <div id="tabPanel"></div>
  `;

  const panel = document.getElementById('tabPanel');
  if (state.activeTab === 'overview') renderOverviewTab(panel, p);
  if (state.activeTab === 'servers') renderServersTab(panel, p);
  if (state.activeTab === 'documents') renderDocumentsTab(panel, p);
  if (state.activeTab === 'data') renderDataTab(panel, p);
  if (state.activeTab === 'tasks') renderTasksTab(panel, p);
  if (state.activeTab === 'followups') renderFollowUpsTab(panel, p);
}

function renderOverviewTab(panel, p) {
  const portalUrl = `${window.location.origin}/?portal=${encodeURIComponent(p.portalToken)}`;
  panel.innerHTML = `
    <div class="panel">
      <div class="panel-head">
        <h3>بيانات المشروع الأساسية وإصدار أودو</h3>
      </div>
      <form onsubmit="saveProjectOverview(event, '${p.id}')">
        <div class="form-grid">
          <div class="field"><label>اسم المشروع</label><input type="text" name="name" value="${esc(p.name)}" required /></div>
          <div class="field"><label>اسم العميل</label><input type="text" name="clientName" value="${esc(p.clientName)}" required /></div>
          <div class="field"><label>مسؤول العميل</label><input type="text" name="clientContact" value="${esc(p.clientContact)}" /></div>
          <div class="field"><label>هاتف العميل</label><input type="text" name="clientPhone" value="${esc(p.clientPhone)}" /></div>
          <div class="field"><label>مدير المشروع (PM)</label><input type="text" name="pm" value="${esc(p.pm)}" /></div>
          <div class="field">
            <label>إصدار Odoo</label>
            <select name="odooVersion">
              ${['Odoo 16','Odoo 17','Odoo 18','Odoo 19','Odoo 20'].map(v => `<option value="${v}" ${p.odooVersion===v?'selected':''}>${v}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>النسخة (Edition)</label>
            <select name="odooEdition">
              ${['Enterprise','Community'].map(e => `<option value="${e}" ${p.odooEdition===e?'selected':''}>${e}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>نسبة الإنجاز (%)</label><input type="number" min="0" max="100" name="progress" value="${p.progress}" /></div>
        </div>
        <div class="field" style="margin-top:12px;">
          <label>الموديولات المطلوبة (مفصولة بفاصلة)</label>
          <input type="text" name="modules" value="${esc((p.modules || []).join(', '))}" />
        </div>
        <div class="field" style="margin-top:12px;">
          <label>ملاحظات فنية وإدارية</label>
          <textarea name="notes" rows="3">${esc(p.notes)}</textarea>
        </div>
        <div class="field" style="margin-top:12px;">
          <label>رابط بوابة العميل المباشر (شارك هذا الرابط مع العميل)</label>
          <input type="text" class="ltr" readonly value="${esc(portalUrl)}" onclick="this.select()" />
        </div>
        <div style="margin-top:14px;">
          <button class="btn btn-primary" type="submit">حفظ التعديلات</button>
        </div>
      </form>
    </div>
  `;
}

function renderServersTab(panel, p) {
  panel.innerHTML = `
    <div class="panel">
      <div class="panel-head">
        <h3>السيرفرات والبيئات (Local / Staging / Production)</h3>
        <button class="btn btn-primary btn-sm" onclick="showAddServerModal('${p.id}')">+ إضافة سيرفر</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>البيئة</th>
              <th>الاستضافة</th>
              <th>الرابط (URL)</th>
              <th>قاعدة البيانات</th>
              <th>IP / Branch</th>
              <th>ملاحظات الوصول</th>
              <th>الحالة</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${p.servers.length === 0 ? `<tr><td colspan="8" style="text-align:center;color:var(--muted);">لم يتم إضافة سيرفرات بعد</td></tr>` : ''}
            ${p.servers.map(s => `
              <tr>
                <td><span class="badge badge-primary">${esc(s.envType)}</span></td>
                <td>${esc(s.hosting)}</td>
                <td class="ltr">${s.url ? `<a href="${esc(s.url)}" target="_blank">${esc(s.url)}</a>` : '-'}</td>
                <td class="ltr"><code>${esc(s.dbName)}</code></td>
                <td class="ltr">${esc(s.ipAddress)}</td>
                <td>${esc(s.sshOrPanelNote)}</td>
                <td><span class="badge ${s.status==='Active'?'badge-success':'badge-warning'}">${esc(s.status)}</span></td>
                <td><button class="btn btn-danger btn-sm" onclick="deleteServer('${p.id}','${s.id}')">حذف</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderDocumentsTab(panel, p) {
  panel.innerHTML = `
    <div class="panel">
      <div class="panel-head">
        <h3>وثائق المشروع (MoM, BRD, Blueprint, Fit-Gap, UAT, Handover, Sign-off)</h3>
        <button class="btn btn-primary btn-sm" onclick="showAddDocModal('${p.id}')">+ إضافة وثيقة / محضر MoM</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>النوع</th>
              <th>عنوان الوثيقة</th>
              <th>الإصدار</th>
              <th>الحالة</th>
              <th>الملف المرفق</th>
              <th>ملاحظات</th>
              <th>تحديث / رفع ملف</th>
            </tr>
          </thead>
          <tbody>
            ${p.documents.map(d => {
              const st = DOC_STATUS_LABELS[d.status] || { text: d.status, cls: 'badge' };
              return `
                <tr>
                  <td><span class="badge badge-primary">${esc(d.docType)}</span></td>
                  <td><strong>${esc(d.title)}</strong>${d.meetingDate ? `<div style="font-size:11px;color:var(--muted);">تاريخ: ${esc(d.meetingDate)}</div>` : ''}</td>
                  <td class="ltr">${esc(d.version)}</td>
                  <td>
                    <select onchange="updateDocStatus('${p.id}','${d.id}',this.value)" style="width:auto;padding:5px 8px;font-size:12px;">
                      ${['Not Started','Draft','Waiting Client','Approved'].map(v => `<option value="${v}" ${d.status===v?'selected':''}>${DOC_STATUS_LABELS[v].text}</option>`).join('')}
                    </select>
                  </td>
                  <td>${d.fileUrl ? `<a class="btn btn-secondary btn-sm" href="${esc(d.fileUrl)}" target="_blank">تنزيل (${esc(d.fileName)})</a>` : '<span style="color:var(--muted);font-size:12px;">لا يوجد ملف</span>'}</td>
                  <td style="max-width:220px;font-size:12px;">${esc(d.notes)}</td>
                  <td>
                    <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
                      رفع ملف
                      <input type="file" style="display:none;" onchange="uploadDocFile('${p.id}','${d.id}',this)" />
                    </label>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderDataTab(panel, p) {
  panel.innerHTML = `
    <div class="panel">
      <div class="panel-head">
        <h3>متابعة استلام داتا العميل (Client Data Checklist)</h3>
        <button class="btn btn-primary btn-sm" onclick="showAddDataReqModal('${p.id}')">+ طلب داتا جديد</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>البند المطلوب</th>
              <th>الموديول</th>
              <th>الحالة</th>
              <th>ملف العميل</th>
              <th>ملاحظة PM للعميل</th>
              <th>تاريخ الاستحقاق</th>
              <th>إجراء</th>
            </tr>
          </thead>
          <tbody>
            ${p.dataRequests.map(r => `
              <tr>
                <td><strong>${esc(r.title)}</strong>${r.clientNote ? `<div style="font-size:11px;color:var(--info);">ملاحظة العميل: ${esc(r.clientNote)}</div>` : ''}</td>
                <td><span class="badge">${esc(r.category)}</span></td>
                <td>
                  <select onchange="updateDataStatus('${p.id}','${r.id}',this.value)" style="width:auto;padding:5px 8px;font-size:12px;">
                    ${Object.keys(DATA_STATUS_LABELS).map(v => `<option value="${v}" ${r.status===v?'selected':''}>${DATA_STATUS_LABELS[v].text}</option>`).join('')}
                  </select>
                </td>
                <td>${r.clientFileUrl ? `<a class="btn btn-secondary btn-sm" href="${esc(r.clientFileUrl)}" target="_blank">${esc(r.clientFileName)}</a>` : (r.clientFileName ? esc(r.clientFileName) : '<span style="color:var(--muted);font-size:12px;">لم يُرفع بعد</span>')}</td>
                <td style="font-size:12px;">${esc(r.pmNote)}</td>
                <td class="ltr" style="font-size:12px;">${esc(r.dueDate || '-')}</td>
                <td><button class="btn btn-danger btn-sm" onclick="deleteDataReq('${p.id}','${r.id}')">حذف</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderTasksTab(panel, p) {
  panel.innerHTML = `
    <div class="panel">
      <div class="panel-head">
        <h3>المهام والتاسكات (فريق التنفيذ vs معلق على العميل)</h3>
        <button class="btn btn-primary btn-sm" onclick="showAddTaskModal('${p.id}')">+ مهمة جديدة</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>المهمة</th>
              <th>المسؤولية</th>
              <th>المُكلف</th>
              <th>الأولوية</th>
              <th>الحالة</th>
              <th>الاستحقاق</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${p.tasks.length === 0 ? `<tr><td colspan="7" style="text-align:center;color:var(--muted);">لا توجد مهام مسجلة</td></tr>` : ''}
            ${p.tasks.map(t => `
              <tr>
                <td><strong>${esc(t.title)}</strong>${t.notes ? `<div style="font-size:11px;color:var(--muted);">${esc(t.notes)}</div>` : ''}</td>
                <td><span class="badge ${t.ownerType==='Waiting on Client'?'badge-warning':'badge-primary'}">${t.ownerType==='Waiting on Client'?'بانتظار العميل':'فريق التنفيذ'}</span></td>
                <td>${esc(t.assignee)}</td>
                <td><span class="badge ${t.priority==='High'?'badge-danger':''}">${esc(t.priority)}</span></td>
                <td>
                  <select onchange="updateTaskStatus('${p.id}','${t.id}',this.value)" style="width:auto;padding:5px 8px;font-size:12px;">
                    ${Object.keys(TASK_STATUS_LABELS).map(v => `<option value="${v}" ${t.status===v?'selected':''}>${TASK_STATUS_LABELS[v].text}</option>`).join('')}
                  </select>
                </td>
                <td class="ltr" style="font-size:12px;">${esc(t.dueDate || '-')}</td>
                <td><button class="btn btn-danger btn-sm" onclick="deleteTask('${p.id}','${t.id}')">حذف</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderFollowUpsTab(panel, p) {
  panel.innerHTML = `
    <div class="panel">
      <div class="panel-head">
        <h3>سجل متابعة العميل والاجتماعات</h3>
        <button class="btn btn-primary btn-sm" onclick="showAddFollowUpModal('${p.id}')">+ تسجيل متابعة</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>التاريخ</th><th>القناة</th><th>ملخص المتابعة</th><th>الخطوة التالية</th><th>بواسطة</th></tr>
          </thead>
          <tbody>
            ${p.followUps.length === 0 ? `<tr><td colspan="5" style="text-align:center;color:var(--muted);">لا توجد متابعات مسجلة</td></tr>` : ''}
            ${p.followUps.map(f => `
              <tr>
                <td class="ltr">${esc(f.date)}</td>
                <td><span class="badge badge-info">${esc(f.channel)}</span></td>
                <td>${esc(f.summary)}</td>
                <td><strong>${esc(f.nextAction)}</strong></td>
                <td>${esc(f.by)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

// --- Client Portal View ---
async function renderClientPortal(token) {
  document.getElementById('headerTitle').textContent = 'Soldev.tech Project Management — بوابة العميل';
  document.getElementById('headerSub').textContent = 'Youssef Mahmoud Safwat — Odoo Implementation Portal';
  document.getElementById('headerActions').innerHTML = '';

  try {
    const data = await api(`/api/portal/${encodeURIComponent(token)}`);
    const currentStageIdx = STAGES.indexOf(data.stage);

    document.getElementById('appRoot').innerHTML = `
      <div class="detail-header">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;">
          <div>
            <h2 style="margin:0 0 4px;">${esc(data.name)}</h2>
            <div style="color:var(--muted);font-size:13px;">العميل: <strong>${esc(data.clientName)}</strong> • مدير المشروع: <strong>${esc(data.pm)}</strong></div>
          </div>
          <div class="badges">
            <span class="badge badge-primary ltr">${esc(data.odooVersion)} ${esc(data.odooEdition)}</span>
            <span class="badge badge-success">${data.progress}% مكتمل</span>
          </div>
        </div>
        <div class="stage-stepper">
          ${STAGES.map((st, idx) => {
            const cls = idx < currentStageIdx ? 'done' : idx === currentStageIdx ? 'active' : '';
            return `<span class="stage-pill ${cls}" style="cursor:default;">${idx + 1}. ${esc(st)}</span>`;
          }).join('')}
        </div>
      </div>

      ${data.servers.length ? `
        <div class="panel" style="margin-bottom:16px;">
          <div class="panel-head"><h3>روابط بيئات العمل والاختبار (Odoo Links)</h3></div>
          <div class="badges">
            ${data.servers.map(s => `
              <a class="btn btn-secondary" href="${esc(s.url)}" target="_blank">${esc(s.envType)} — فتح النظام</a>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <div class="panel" style="margin-bottom:16px;">
        <div class="panel-head"><h3>1. البيانات والملفات المطلوبة منكم (Data Migration)</h3></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>البيان المطلوب</th><th>الحالة</th><th>ملاحظات الفريق</th><th>رفع الملف</th></tr></thead>
            <tbody>
              ${data.dataRequests.map(r => {
                const st = DATA_STATUS_LABELS[r.status] || { text: r.status, cls: 'badge' };
                return `
                  <tr>
                    <td><strong>${esc(r.title)}</strong>${r.clientFileName ? `<div style="font-size:11px;color:var(--success);">تم رفع: ${esc(r.clientFileName)}</div>` : ''}</td>
                    <td><span class="${st.cls}">${st.text}</span></td>
                    <td style="font-size:12px;">${esc(r.pmNote || '-')}</td>
                    <td>
                      <label class="btn btn-primary btn-sm" style="cursor:pointer;">
                        ${r.clientFileName ? 'تحديث الملف' : 'رفع الملف'}
                        <input type="file" style="display:none;" onchange="portalUploadData('${esc(token)}','${r.id}',this)" />
                      </label>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel" style="margin-bottom:16px;">
        <div class="panel-head"><h3>2. وثائق المشروع والاعتماد (BRD / Blueprint / UAT / Sign-off)</h3></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>النوع</th><th>الوثيقة</th><th>الحالة</th><th>الملف</th><th>اعتماد إلكتروني</th></tr></thead>
            <tbody>
              ${data.documents.map(d => {
                const st = DOC_STATUS_LABELS[d.status] || { text: d.status, cls: 'badge' };
                return `
                  <tr>
                    <td><span class="badge badge-primary">${esc(d.docType)}</span></td>
                    <td><strong>${esc(d.title)}</strong>${d.notes ? `<div style="font-size:11px;color:var(--muted);">${esc(d.notes)}</div>` : ''}</td>
                    <td><span class="${st.cls}">${st.text}</span></td>
                    <td>${d.fileUrl ? `<a class="btn btn-secondary btn-sm" href="${esc(d.fileUrl)}" target="_blank">عرض / تنزيل</a>` : '-'}</td>
                    <td>
                      ${d.status === 'Waiting Client' ? `<button class="btn btn-success btn-sm" onclick="portalSignOff('${esc(token)}','${d.id}','${esc(data.clientContact || data.clientName)}')">اعتماد وتوقيع</button>` : (d.status === 'Approved' ? '✓ معتمد' : '-')}
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>

      ${data.clientTasks.length ? `
        <div class="panel">
          <div class="panel-head"><h3>3. بنود معلقة بانتظار ردكم</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>البند</th><th>الأولوية</th><th>تاريخ الاستحقاق</th><th>الحالة</th></tr></thead>
              <tbody>
                ${data.clientTasks.map(t => `
                  <tr>
                    <td><strong>${esc(t.title)}</strong></td>
                    <td>${esc(t.priority)}</td>
                    <td class="ltr">${esc(t.dueDate || '-')}</td>
                    <td><span class="${(TASK_STATUS_LABELS[t.status]||{cls:'badge'}).cls}">${(TASK_STATUS_LABELS[t.status]||{text:t.status}).text}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}
    `;
  } catch (err) {
    document.getElementById('appRoot').innerHTML = `<div class="panel" style="text-align:center;color:var(--danger);">${esc(err.message)}</div>`;
  }
}

// --- Actions & Modals ---
function copyPortalLink(url) {
  navigator.clipboard.writeText(url).then(() => showToast('تم نسخ رابط بوابة العميل')).catch(() => showToast(url));
}

function showNewProjectModal() {
  openModal(`
    <div class="modal-head"><h3>إضافة مشروع Odoo جديد</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">إغلاق</button></div>
    <form onsubmit="createProject(event)">
      <div class="form-grid">
        <div class="field"><label>اسم المشروع</label><input type="text" name="name" required placeholder="مثال: مصنع السلام - Odoo 19" /></div>
        <div class="field"><label>اسم العميل</label><input type="text" name="clientName" required /></div>
        <div class="field"><label>مسؤول العميل</label><input type="text" name="clientContact" /></div>
        <div class="field"><label>هاتف العميل</label><input type="text" name="clientPhone" /></div>
        <div class="field"><label>مدير المشروع</label><input type="text" name="pm" value="يوسف محمود صفوت" /></div>
        <div class="field">
          <label>إصدار Odoo</label>
          <select name="odooVersion">
            <option value="Odoo 19" selected>Odoo 19</option>
            <option value="Odoo 20">Odoo 20</option>
            <option value="Odoo 18">Odoo 18</option>
            <option value="Odoo 17">Odoo 17</option>
            <option value="Odoo 16">Odoo 16</option>
          </select>
        </div>
        <div class="field">
          <label>النسخة</label>
          <select name="odooEdition"><option value="Enterprise">Enterprise</option><option value="Community">Community</option></select>
        </div>
        <div class="field">
          <label>المرحلة الحالية</label>
          <select name="stage">${STAGES.map(s => `<option value="${s}">${s}</option>`).join('')}</select>
        </div>
      </div>
      <div style="margin-top:14px;display:flex;gap:8px;justify-content:flex-end;">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">إلغاء</button>
        <button type="submit" class="btn btn-primary">إنشاء المشروع</button>
      </div>
    </form>
  `);
}

async function createProject(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const body = Object.fromEntries(fd.entries());
  const created = await api('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  closeModal();
  showToast('تم إنشاء المشروع بنجاح');
  state.activeProjectId = created.id;
  await loadProjects();
}

async function saveProjectOverview(e, id) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const body = Object.fromEntries(fd.entries());
  body.progress = Number(body.progress) || 0;
  body.modules = body.modules.split(',').map(s => s.trim()).filter(Boolean);
  await api(`/api/projects/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  showToast('تم حفظ بيانات المشروع');
  await loadProjects();
}

async function updateStage(id, stage) {
  await api(`/api/projects/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stage })
  });
  showToast(`تم نقل المرحلة إلى: ${stage}`);
  await loadProjects();
}

async function deleteProject(id) {
  if (!confirm('هل أنت متأكد من حذف المشروع نهائياً؟')) return;
  await api(`/api/projects/${id}`, { method: 'DELETE' });
  state.activeProjectId = null;
  showToast('تم حذف المشروع');
  await loadProjects();
}

function showAddServerModal(id) {
  openModal(`
    <div class="modal-head"><h3>إضافة سيرفر / بيئة</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">إغلاق</button></div>
    <form onsubmit="addServer(event, '${id}')">
      <div class="form-grid">
        <div class="field"><label>البيئة</label><select name="envType"><option>Staging</option><option>Production</option><option>Local</option></select></div>
        <div class="field"><label>الاستضافة</label><select name="hosting"><option>Odoo.sh</option><option>VPS</option><option>On-Premise</option></select></div>
        <div class="field"><label>الرابط (URL)</label><input type="url" name="url" placeholder="https://..." /></div>
        <div class="field"><label>اسم قاعدة البيانات</label><input type="text" name="dbName" /></div>
        <div class="field"><label>IP / Branch</label><input type="text" name="ipAddress" /></div>
        <div class="field"><label>ملاحظات الوصول</label><input type="text" name="sshOrPanelNote" /></div>
      </div>
      <div style="margin-top:14px;text-align:left;"><button class="btn btn-primary" type="submit">حفظ السيرفر</button></div>
    </form>
  `);
}

async function addServer(e, id) {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  await api(`/api/projects/${id}/servers`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  closeModal();
  showToast('تم إضافة السيرفر');
  await loadProjects();
}

async function deleteServer(id, srvId) {
  await api(`/api/projects/${id}/servers/${srvId}`, { method: 'DELETE' });
  await loadProjects();
}

function showAddDocModal(id) {
  openModal(`
    <div class="modal-head"><h3>إضافة وثيقة أو محضر اجتماع MoM</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">إغلاق</button></div>
    <form onsubmit="addDoc(event, '${id}')">
      <div class="form-grid">
        <div class="field"><label>نوع الوثيقة</label><select name="docType"><option>MoM</option><option>BRD</option><option>Blueprint</option><option>Fit-Gap</option><option>UAT</option><option>Handover</option><option>Sign-off</option></select></div>
        <div class="field"><label>عنوان الوثيقة</label><input type="text" name="title" required /></div>
        <div class="field"><label>الإصدار</label><input type="text" name="version" value="v1.0" /></div>
        <div class="field"><label>التاريخ</label><input type="date" name="meetingDate" /></div>
        <div class="field"><label>الحالة</label><select name="status"><option value="Draft">مسودة</option><option value="Waiting Client">بانتظار العميل</option><option value="Approved">معتمد</option></select></div>
        <div class="field"><label>ملف مرفق (اختياري)</label><input type="file" name="file" /></div>
      </div>
      <div class="field" style="margin-top:10px;"><label>ملاحظات</label><textarea name="notes" rows="2"></textarea></div>
      <div style="margin-top:14px;text-align:left;"><button class="btn btn-primary" type="submit">إضافة الوثيقة</button></div>
    </form>
  `);
}

async function addDoc(e, id) {
  e.preventDefault();
  const fd = new FormData(e.target);
  await api(`/api/projects/${id}/documents`, { method: 'POST', body: fd });
  closeModal();
  showToast('تمت إضافة الوثيقة');
  await loadProjects();
}

async function updateDocStatus(id, docId, status) {
  await api(`/api/projects/${id}/documents/${docId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status })
  });
  showToast('تم تحديث حالة الوثيقة');
  await loadProjects();
}

async function uploadDocFile(id, docId, input) {
  if (!input.files[0]) return;
  const fd = new FormData();
  fd.append('file', input.files[0]);
  await api(`/api/projects/${id}/documents/${docId}`, { method: 'PATCH', body: fd });
  showToast('تم رفع الملف بنجاح');
  await loadProjects();
}

function showAddDataReqModal(id) {
  openModal(`
    <div class="modal-head"><h3>إضافة طلب بيانات من العميل</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">إغلاق</button></div>
    <form onsubmit="addDataReq(event, '${id}')">
      <div class="form-grid">
        <div class="field"><label>البيان المطلوب</label><input type="text" name="title" required placeholder="مثال: أرصدة المخزون الافتتاحية" /></div>
        <div class="field"><label>الموديول</label><select name="category"><option>Accounting</option><option>Inventory</option><option>Sales/Purchase</option><option>HR</option><option>Manufacturing</option><option>Other</option></select></div>
        <div class="field"><label>تاريخ الاستحقاق</label><input type="date" name="dueDate" /></div>
        <div class="field"><label>ملاحظة للعميل</label><input type="text" name="pmNote" /></div>
      </div>
      <div style="margin-top:14px;text-align:left;"><button class="btn btn-primary" type="submit">إضافة الطلب</button></div>
    </form>
  `);
}

async function addDataReq(e, id) {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  await api(`/api/projects/${id}/data-requests`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  closeModal();
  showToast('تم إضافة طلب البيانات');
  await loadProjects();
}

async function updateDataStatus(id, itemId, status) {
  await api(`/api/projects/${id}/data-requests/${itemId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status })
  });
  showToast('تم تحديث حالة البيانات');
  await loadProjects();
}

async function deleteDataReq(id, itemId) {
  await api(`/api/projects/${id}/data-requests/${itemId}`, { method: 'DELETE' });
  await loadProjects();
}

function showAddTaskModal(id) {
  openModal(`
    <div class="modal-head"><h3>إضافة مهمة جديدة</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">إغلاق</button></div>
    <form onsubmit="addTask(event, '${id}')">
      <div class="form-grid">
        <div class="field"><label>عنوان المهمة</label><input type="text" name="title" required /></div>
        <div class="field"><label>المسؤولية</label><select name="ownerType"><option value="Internal Team">فريق التنفيذ</option><option value="Waiting on Client">معلق على العميل</option></select></div>
        <div class="field"><label>المُكلف</label><input type="text" name="assignee" value="يوسف محمود صفوت" /></div>
        <div class="field"><label>الأولوية</label><select name="priority"><option>High</option><option selected>Medium</option><option>Low</option></select></div>
        <div class="field"><label>الاستحقاق</label><input type="date" name="dueDate" /></div>
      </div>
      <div class="field" style="margin-top:10px;"><label>ملاحظات</label><textarea name="notes" rows="2"></textarea></div>
      <div style="margin-top:14px;text-align:left;"><button class="btn btn-primary" type="submit">حفظ المهمة</button></div>
    </form>
  `);
}

async function addTask(e, id) {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  await api(`/api/projects/${id}/tasks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  closeModal();
  showToast('تمت إضافة المهمة');
  await loadProjects();
}

async function updateTaskStatus(id, taskId, status) {
  await api(`/api/projects/${id}/tasks/${taskId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status })
  });
  showToast('تم تحديث المهمة');
  await loadProjects();
}

async function deleteTask(id, taskId) {
  await api(`/api/projects/${id}/tasks/${taskId}`, { method: 'DELETE' });
  await loadProjects();
}

function showAddFollowUpModal(id) {
  openModal(`
    <div class="modal-head"><h3>تسجيل متابعة مع العميل</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">إغلاق</button></div>
    <form onsubmit="addFollowUp(event, '${id}')">
      <div class="form-grid">
        <div class="field"><label>التاريخ</label><input type="date" name="date" value="${new Date().toISOString().slice(0,10)}" /></div>
        <div class="field"><label>القناة</label><select name="channel"><option>WhatsApp</option><option>Meeting</option><option>Call</option><option>Email</option></select></div>
        <div class="field"><label>بواسطة</label><input type="text" name="by" value="يوسف محمود صفوت" /></div>
      </div>
      <div class="field" style="margin-top:10px;"><label>ملخص المتابعة</label><textarea name="summary" rows="2" required></textarea></div>
      <div class="field" style="margin-top:10px;"><label>الخطوة التالية</label><input type="text" name="nextAction" /></div>
      <div style="margin-top:14px;text-align:left;"><button class="btn btn-primary" type="submit">حفظ المتابعة</button></div>
    </form>
  `);
}

async function addFollowUp(e, id) {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  await api(`/api/projects/${id}/followups`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  closeModal();
  showToast('تم تسجيل المتابعة');
  await loadProjects();
}

async function portalUploadData(token, itemId, input) {
  if (!input.files[0]) return;
  const note = prompt('هل تود إضافة ملاحظة مع الملف؟ (اختياري)') || '';
  const fd = new FormData();
  fd.append('file', input.files[0]);
  fd.append('clientNote', note);
  await api(`/api/portal/${encodeURIComponent(token)}/data/${itemId}/upload`, { method: 'POST', body: fd });
  showToast('تم رفع الملف وإرساله للفريق بنجاح');
  await renderClientPortal(token);
}

async function portalSignOff(token, docId, defaultName) {
  const signerName = prompt('اكتب اسمك الكامل لتأكيد الاعتماد الإلكتروني:', defaultName);
  if (!signerName) return;
  await api(`/api/portal/${encodeURIComponent(token)}/documents/${docId}/signoff`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ signerName })
  });
  showToast('تم الاعتماد الإلكتروني بنجاح');
  await renderClientPortal(token);
}

let deferredInstallPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  renderInstallButton();
});

function renderInstallButton() {
  const container = document.getElementById('headerActions');
  if (!container || document.getElementById('installAppBtn') || !deferredInstallPrompt) return;
  const btn = document.createElement('button');
  btn.id = 'installAppBtn';
  btn.className = 'btn btn-secondary';
  btn.textContent = 'تثبيت التطبيق';
  btn.onclick = async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    btn.remove();
  };
  container.prepend(btn);
}

init();
