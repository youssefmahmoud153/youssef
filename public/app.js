const STAGES = [
  'Discovery',
  'BRD & Blueprint',
  'Configuration & Dev',
  'Data Migration',
  'UAT',
  'Go-Live',
  'Handover & Support'
];

const DOC_STATUS_CLASSES = {
  'Not Started': 'badge',
  'Draft': 'badge badge-info',
  'Waiting Client': 'badge badge-warning',
  'Approved': 'badge badge-success'
};

const DATA_STATUS_CLASSES = {
  'Requested': 'badge badge-warning',
  'Received': 'badge badge-info',
  'Needs Revision': 'badge badge-danger',
  'Imported': 'badge badge-success'
};

const TASK_STATUS_CLASSES = {
  'Todo': 'badge',
  'In Progress': 'badge badge-info',
  'Blocked': 'badge badge-danger',
  'Done': 'badge badge-success'
};

function docStatusText(v) { return (t('docStatus') && t('docStatus')[v]) || v; }
function dataStatusText(v) { return (t('dataStatus') && t('dataStatus')[v]) || v; }
function taskStatusText(v) { return (t('taskStatus') && t('taskStatus')[v]) || v; }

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
    throw new Error(t('sessionExpired'));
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
  applyLangDir();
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

function updateVoiceFabVisibility(show) {
  const fab = document.getElementById('voiceFab');
  if (!fab) return;
  if (show) fab.classList.add('visible');
  else fab.classList.remove('visible');
}

async function renderLogin() {
  applyLangDir();
  updateVoiceFabVisibility(false);
  document.getElementById('headerActions').innerHTML = `${langButtonHtml()}`;
  renderInstallButton();
  let status = { setupRequired: false, adminEmail: '' };
  try { status = await api('/api/auth/status'); } catch (e) {}
  const setup = status.setupRequired;
  document.getElementById('appRoot').innerHTML = `
    <div class="login-wrap"><div class="login-card">
      <div class="login-logo">SD</div>
      <h2>${setup ? t('setupTitle') : t('loginTitle')}</h2>
      <p style="color:var(--muted);font-size:13px;margin:0 0 18px;">${setup ? t('setupSub') : t('loginSub')}</p>
      <form onsubmit="${setup ? 'submitSetup(event)' : 'submitLogin(event)'}">
        <div class="field"><label>${t('email')}</label>
          <input type="text" name="email" class="ltr" style="direction:ltr;" value="${setup ? esc(status.adminEmail) : ''}" ${setup ? 'readonly' : 'required'} autocomplete="username" /></div>
        <div class="field" style="margin-top:10px;"><label>${t('password')}</label>
          <input type="password" name="password" required minlength="${setup ? 8 : 1}" autocomplete="${setup ? 'new-password' : 'current-password'}" style="direction:ltr;" /></div>
        <div id="loginError" style="color:var(--danger);font-size:13px;margin-top:8px;min-height:18px;"></div>
        <button class="btn btn-primary" type="submit" style="width:100%;margin-top:8px;">${setup ? t('createAndLogin') : t('loginBtn')}</button>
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
  if (!currentUser) return langButtonHtml();
  return `
    ${langButtonHtml()}
    ${currentUser.role === 'admin' ? `<button class="btn btn-secondary" onclick="showTeamModal()">${t('teamBtn')}</button>` : ''}
    <button class="btn btn-secondary" onclick="showChangePasswordModal()">${t('passwordBtn')}</button>
    <button class="btn btn-danger" onclick="logout()">${t('logoutBtn')} (${esc(currentUser.name || currentUser.email)})</button>
  `;
}

async function showTeamModal() {
  const users = await api('/api/users');
  openModal(`
    <div class="modal-head"><h3>${t('teamModalTitle')}</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">${t('close')}</button></div>
    <div class="table-wrap"><table>
      <thead><tr><th>${t('name')}</th><th>${t('email')}</th><th>${t('role')}</th><th></th></tr></thead>
      <tbody>${users.map(u => `
        <tr><td>${esc(u.name)}</td><td class="ltr">${esc(u.email)}</td>
        <td><span class="badge ${u.role === 'admin' ? 'badge-primary' : ''}">${u.role === 'admin' ? t('admin') : t('member')}</span></td>
        <td style="white-space:nowrap;">
          <button class="btn btn-secondary btn-sm" onclick="resetUserPassword('${u.id}')">${t('changePassword')}</button>
          ${u.id !== currentUser.id ? `<button class="btn btn-danger btn-sm" onclick="removeUser('${u.id}')">${t('delete')}</button>` : ''}
        </td></tr>`).join('')}
      </tbody></table></div>
    <h4 style="margin:16px 0 8px;">${t('addMemberTitle')}</h4>
    <form onsubmit="addTeamUser(event)">
      <div class="form-grid">
        <div class="field"><label>${t('name')}</label><input type="text" name="name" required /></div>
        <div class="field"><label>${t('email')}</label><input type="text" name="email" required style="direction:ltr;" /></div>
        <div class="field"><label>${t('passwordMin8')}</label><input type="text" name="password" required minlength="8" style="direction:ltr;" /></div>
        <div class="field"><label>${t('role')}</label><select name="role"><option value="member">${t('member')}</option><option value="admin">${t('admin')}</option></select></div>
      </div>
      <div style="margin-top:12px;display:flex;justify-content:flex-end;"><button class="btn btn-primary" type="submit">${t('add')}</button></div>
    </form>
  `);
}

async function addTeamUser(e) {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  try {
    await api('/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    showToast(t('memberAdded'));
    await showTeamModal();
  } catch (err) { alert(err.message); }
}

async function removeUser(id) {
  if (!confirm(t('confirmDeleteUser'))) return;
  try {
    await api(`/api/users/${id}`, { method: 'DELETE' });
    await showTeamModal();
  } catch (err) { alert(err.message); }
}

async function resetUserPassword(id) {
  const password = prompt(t('newPasswordPrompt'));
  if (!password) return;
  try {
    await api(`/api/users/${id}/password`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    showToast(t('passwordChanged'));
  } catch (err) { alert(err.message); }
}

function showChangePasswordModal() {
  openModal(`
    <div class="modal-head"><h3>${t('changePassword')}</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">${t('close')}</button></div>
    <form onsubmit="changeMyPassword(event)">
      <div class="field"><label>${t('currentPassword')}</label><input type="password" name="currentPassword" required style="direction:ltr;" /></div>
      <div class="field" style="margin-top:10px;"><label>${t('newPassword')}</label><input type="password" name="newPassword" required minlength="8" style="direction:ltr;" /></div>
      <div style="margin-top:12px;display:flex;justify-content:flex-end;"><button class="btn btn-primary" type="submit">${t('save')}</button></div>
    </form>
  `);
}

async function changeMyPassword(e) {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  try {
    await api('/api/auth/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    closeModal();
    showToast(t('passwordChanged'));
  } catch (err) { alert(err.message); }
}

async function loadProjects() {
  state.projects = await api('/api/projects');
  renderAdmin();
}

function renderAdmin() {
  applyLangDir();
  updateVoiceFabVisibility(true);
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
    <button class="btn btn-primary" onclick="showNewProjectModal()">${t('newProjectBtn')}</button>
    ${userButtons()}
  `;
  renderInstallButton();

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
        <div class="stat-label">${t('kpiProjects')}</div>
        <div class="stat-value">${total}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">${t('kpiPendingData')}</div>
        <div class="stat-value" style="color:var(--warning);">${pendingData}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">${t('kpiPendingDocs')}</div>
        <div class="stat-value" style="color:var(--info);">${pendingDocs}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">${t('kpiClientTasks')}</div>
        <div class="stat-value" style="color:var(--danger);">${waitingClientTasks}</div>
      </div>
    </section>

    <section class="toolbar">
      <div class="filters">
        <input type="text" placeholder="${esc(t('searchPlaceholder'))}" value="${esc(state.search)}" oninput="state.search=this.value; renderDashboard()" />
        <select onchange="state.filterStage=this.value; renderDashboard()">
          <option value="">${t('allStages')}</option>
          ${STAGES.map(s => `<option value="${esc(s)}" ${state.filterStage === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
        </select>
        <select onchange="state.filterVersion=this.value; renderDashboard()">
          <option value="">${t('allVersions')}</option>
          ${['Odoo 16','Odoo 17','Odoo 18','Odoo 19','Odoo 20'].map(v => `<option value="${v}" ${state.filterVersion === v ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
      </div>
    </section>

    <section class="projects-grid">
      ${filtered.length === 0 ? `<div class="panel" style="grid-column:1/-1; text-align:center; color:var(--muted);">${t('noProjects')}</div>` : ''}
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
              <span class="badge">${p.servers.length} ${t('serversCount')}</span>
            </div>

            <div>
              <div style="display:flex; justify-content:space-between; font-size:12px; margin-bottom:4px;">
                <span style="color:var(--muted);">${t('progressLabel')}</span>
                <strong>${p.progress}%</strong>
              </div>
              <div class="progress-wrap"><div class="progress-bar" style="width:${p.progress}%"></div></div>
            </div>

            <div class="card-metrics">
              <div><strong>${docsDone}/${p.documents.length}</strong>${t('docsApproved')}</div>
              <div><strong>${dataDone}/${p.dataRequests.length}</strong>${t('dataReceived')}</div>
              <div><strong>${openTasks}</strong>${t('openTasks')}</div>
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
    <button class="btn btn-secondary" onclick="backToDashboard()">${t('backAllProjects')}</button>
    <button class="btn btn-primary" onclick="copyPortalLink('${esc(portalUrl)}')">${t('copyPortalLink')}</button>
    <a class="btn btn-success" href="${esc(portalUrl)}" target="_blank">${t('previewPortal')}</a>
    ${userButtons()}
  `;
  renderInstallButton();

  const currentStageIdx = STAGES.indexOf(p.stage);

  document.getElementById('appRoot').innerHTML = `
    <div class="detail-header">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px;">
        <div>
          <h2 style="margin:0 0 4px;">${esc(p.name)}</h2>
          <div style="color:var(--muted); font-size:13px;">
            ${t('clientLabel')}: <strong>${esc(p.clientName)}</strong> (${esc(p.clientContact)} - <span class="ltr">${esc(p.clientPhone)}</span>)
            • ${t('pmLabel')}: <strong>${esc(p.pm)}</strong>
          </div>
        </div>
        <div class="badges">
          <span class="badge badge-primary ltr">${esc(p.odooVersion)} ${esc(p.odooEdition)}</span>
          <span class="badge badge-info">${p.progress}% ${t('completedSuffix')}</span>
          <button class="btn btn-danger btn-sm" onclick="deleteProject('${p.id}')">${t('deleteProject')}</button>
        </div>
      </div>

      <div class="stage-stepper" title="${esc(t('stageHint'))}">
        ${STAGES.map((st, idx) => {
          const cls = idx < currentStageIdx ? 'done' : idx === currentStageIdx ? 'active' : '';
          return `<button class="stage-pill ${cls}" onclick="updateStage('${p.id}', '${esc(st)}')">${idx + 1}. ${esc(st)}</button>`;
        }).join('')}
      </div>
    </div>

    <div class="tabs">
      ${[
        ['overview', t('tabOverview')],
        ['servers', `${t('tabServers')} (${p.servers.length})`],
        ['documents', `${t('tabDocs')} (${p.documents.length})`],
        ['data', `${t('tabData')} (${p.dataRequests.length})`],
        ['tasks', `${t('tabTasks')} (${p.tasks.length})`],
        ['followups', `${t('tabFollowups')} (${p.followUps.length})`]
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
      <div class="panel-head"><h3>${t('overviewHeading')}</h3></div>
      <form onsubmit="saveProjectOverview(event, '${p.id}')">
        <div class="form-grid">
          <div class="field"><label>${t('projectName')}</label><input type="text" name="name" value="${esc(p.name)}" required /></div>
          <div class="field"><label>${t('clientName')}</label><input type="text" name="clientName" value="${esc(p.clientName)}" required /></div>
          <div class="field"><label>${t('clientContact')}</label><input type="text" name="clientContact" value="${esc(p.clientContact)}" /></div>
          <div class="field"><label>${t('clientPhone')}</label><input type="text" name="clientPhone" value="${esc(p.clientPhone)}" /></div>
          <div class="field"><label>${t('pmField')}</label><input type="text" name="pm" value="${esc(p.pm)}" /></div>
          <div class="field">
            <label>${t('odooVersion')}</label>
            <select name="odooVersion">
              ${['Odoo 16','Odoo 17','Odoo 18','Odoo 19','Odoo 20'].map(v => `<option value="${v}" ${p.odooVersion===v?'selected':''}>${v}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>${t('odooEdition')}</label>
            <select name="odooEdition">
              ${['Enterprise','Community'].map(e => `<option value="${e}" ${p.odooEdition===e?'selected':''}>${e}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>${t('progressPct')}</label><input type="number" min="0" max="100" name="progress" value="${p.progress}" /></div>
        </div>
        <div class="field" style="margin-top:12px;">
          <label>${t('modulesLabel')}</label>
          <input type="text" name="modules" value="${esc((p.modules || []).join(', '))}" />
        </div>
        <div class="field" style="margin-top:12px;">
          <label>${t('notesLabel')}</label>
          <textarea name="notes" rows="3">${esc(p.notes)}</textarea>
        </div>
        <div class="field" style="margin-top:12px;">
          <label>${t('portalUrlLabel')}</label>
          <input type="text" class="ltr" readonly value="${esc(portalUrl)}" onclick="this.select()" />
        </div>
        <div style="margin-top:14px;">
          <button class="btn btn-primary" type="submit">${t('saveChanges')}</button>
        </div>
      </form>
    </div>
  `;
}

function renderServersTab(panel, p) {
  panel.innerHTML = `
    <div class="panel">
      <div class="panel-head">
        <h3>${t('serversHeading')}</h3>
        <button class="btn btn-primary btn-sm" onclick="showAddServerModal('${p.id}')">${t('addServerBtn')}</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${t('envCol')}</th>
              <th>${t('hostingCol')}</th>
              <th>${t('urlCol')}</th>
              <th>${t('dbCol')}</th>
              <th>${t('ipCol')}</th>
              <th>${t('accessNotesCol')}</th>
              <th>${t('statusCol')}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${p.servers.length === 0 ? `<tr><td colspan="8" style="text-align:center;color:var(--muted);">${t('noServers')}</td></tr>` : ''}
            ${p.servers.map(s => `
              <tr>
                <td><span class="badge badge-primary">${esc(s.envType)}</span></td>
                <td>${esc(s.hosting)}</td>
                <td class="ltr">${s.url ? `<a href="${esc(s.url)}" target="_blank">${esc(s.url)}</a>` : '-'}</td>
                <td class="ltr"><code>${esc(s.dbName)}</code></td>
                <td class="ltr">${esc(s.ipAddress)}</td>
                <td>${esc(s.sshOrPanelNote)}</td>
                <td><span class="badge ${s.status==='Active'?'badge-success':'badge-warning'}">${esc(s.status)}</span></td>
                <td><button class="btn btn-danger btn-sm" onclick="deleteServer('${p.id}','${s.id}')">${t('delete')}</button></td>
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
        <h3>${t('docsHeading')}</h3>
        <button class="btn btn-primary btn-sm" onclick="showAddDocModal('${p.id}')">${t('addDocBtn')}</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${t('typeCol')}</th>
              <th>${t('docTitleCol')}</th>
              <th>${t('versionCol')}</th>
              <th>${t('statusCol')}</th>
              <th>${t('attachedFileCol')}</th>
              <th>${t('notesCol')}</th>
              <th>${t('uploadActionCol')}</th>
            </tr>
          </thead>
          <tbody>
            ${p.documents.map(d => `
              <tr>
                <td><span class="badge badge-primary">${esc(d.docType)}</span></td>
                <td><strong>${esc(d.title)}</strong>${d.meetingDate ? `<div style="font-size:11px;color:var(--muted);">${t('datePrefix')} ${esc(d.meetingDate)}</div>` : ''}</td>
                <td class="ltr">${esc(d.version)}</td>
                <td>
                  <select onchange="updateDocStatus('${p.id}','${d.id}',this.value)" style="width:auto;padding:5px 8px;font-size:12px;">
                    ${['Not Started','Draft','Waiting Client','Approved'].map(v => `<option value="${v}" ${d.status===v?'selected':''}>${docStatusText(v)}</option>`).join('')}
                  </select>
                </td>
                <td>${d.fileUrl ? `<a class="btn btn-secondary btn-sm" href="${esc(d.fileUrl)}" target="_blank">${t('download')} (${esc(d.fileName)})</a>` : `<span style="color:var(--muted);font-size:12px;">${t('noFile')}</span>`}</td>
                <td style="max-width:220px;font-size:12px;">${esc(d.notes)}</td>
                <td>
                  <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
                    ${t('uploadFile')}
                    <input type="file" style="display:none;" onchange="uploadDocFile('${p.id}','${d.id}',this)" />
                  </label>
                </td>
              </tr>
            `).join('')}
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
        <h3>${t('dataHeading')}</h3>
        <button class="btn btn-primary btn-sm" onclick="showAddDataReqModal('${p.id}')">${t('addDataReqBtn')}</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${t('reqItemCol')}</th>
              <th>${t('moduleCol')}</th>
              <th>${t('statusCol')}</th>
              <th>${t('clientFileCol')}</th>
              <th>${t('pmNoteCol')}</th>
              <th>${t('dueDateCol')}</th>
              <th>${t('actionCol')}</th>
            </tr>
          </thead>
          <tbody>
            ${p.dataRequests.map(r => `
              <tr>
                <td><strong>${esc(r.title)}</strong>${r.clientNote ? `<div style="font-size:11px;color:var(--info);">${t('clientNotePrefix')} ${esc(r.clientNote)}</div>` : ''}</td>
                <td><span class="badge">${esc(r.category)}</span></td>
                <td>
                  <select onchange="updateDataStatus('${p.id}','${r.id}',this.value)" style="width:auto;padding:5px 8px;font-size:12px;">
                    ${Object.keys(DATA_STATUS_CLASSES).map(v => `<option value="${v}" ${r.status===v?'selected':''}>${dataStatusText(v)}</option>`).join('')}
                  </select>
                </td>
                <td>${r.clientFileUrl ? `<a class="btn btn-secondary btn-sm" href="${esc(r.clientFileUrl)}" target="_blank">${esc(r.clientFileName)}</a>` : (r.clientFileName ? esc(r.clientFileName) : `<span style="color:var(--muted);font-size:12px;">${t('notUploadedYet')}</span>`)}</td>
                <td style="font-size:12px;">${esc(r.pmNote)}</td>
                <td class="ltr" style="font-size:12px;">${esc(r.dueDate || '-')}</td>
                <td><button class="btn btn-danger btn-sm" onclick="deleteDataReq('${p.id}','${r.id}')">${t('delete')}</button></td>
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
        <h3>${t('tasksHeading')}</h3>
        <button class="btn btn-primary btn-sm" onclick="showAddTaskModal('${p.id}')">${t('addTaskBtn')}</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${t('taskCol')}</th>
              <th>${t('ownerCol')}</th>
              <th>${t('assigneeCol')}</th>
              <th>${t('priorityCol')}</th>
              <th>${t('statusCol')}</th>
              <th>${t('dueDateCol')}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${p.tasks.length === 0 ? `<tr><td colspan="7" style="text-align:center;color:var(--muted);">${t('noTasks')}</td></tr>` : ''}
            ${p.tasks.map(tItem => `
              <tr>
                <td><strong>${esc(tItem.title)}</strong>${tItem.notes ? `<div style="font-size:11px;color:var(--muted);">${esc(tItem.notes)}</div>` : ''}</td>
                <td><span class="badge ${tItem.ownerType==='Waiting on Client'?'badge-warning':'badge-primary'}">${tItem.ownerType==='Waiting on Client'?t('waitingOnClient'):t('internalTeam')}</span></td>
                <td>${esc(tItem.assignee)}</td>
                <td><span class="badge ${tItem.priority==='High'?'badge-danger':''}">${esc(tItem.priority)}</span></td>
                <td>
                  <select onchange="updateTaskStatus('${p.id}','${tItem.id}',this.value)" style="width:auto;padding:5px 8px;font-size:12px;">
                    ${Object.keys(TASK_STATUS_CLASSES).map(v => `<option value="${v}" ${tItem.status===v?'selected':''}>${taskStatusText(v)}</option>`).join('')}
                  </select>
                </td>
                <td class="ltr" style="font-size:12px;">${esc(tItem.dueDate || '-')}</td>
                <td><button class="btn btn-danger btn-sm" onclick="deleteTask('${p.id}','${tItem.id}')">${t('delete')}</button></td>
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
        <h3>${t('followupsHeading')}</h3>
        <button class="btn btn-primary btn-sm" onclick="showAddFollowUpModal('${p.id}')">${t('addFollowupBtn')}</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>${t('dateCol')}</th><th>${t('channelCol')}</th><th>${t('summaryCol')}</th><th>${t('nextActionCol')}</th><th>${t('byCol')}</th></tr>
          </thead>
          <tbody>
            ${p.followUps.length === 0 ? `<tr><td colspan="5" style="text-align:center;color:var(--muted);">${t('noFollowups')}</td></tr>` : ''}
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
  applyLangDir();
  updateVoiceFabVisibility(false);
  document.getElementById('headerTitle').textContent = t('portalBrandTitle');
  document.getElementById('headerSub').textContent = t('portalBrandSub');
  document.getElementById('headerActions').innerHTML = `${langButtonHtml()}`;

  try {
    const data = await api(`/api/portal/${encodeURIComponent(token)}`);
    const currentStageIdx = STAGES.indexOf(data.stage);

    document.getElementById('appRoot').innerHTML = `
      <div class="detail-header">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;">
          <div>
            <h2 style="margin:0 0 4px;">${esc(data.name)}</h2>
            <div style="color:var(--muted);font-size:13px;">${t('clientLabel')}: <strong>${esc(data.clientName)}</strong> • ${t('pmLabel')}: <strong>${esc(data.pm)}</strong></div>
          </div>
          <div class="badges">
            <span class="badge badge-primary ltr">${esc(data.odooVersion)} ${esc(data.odooEdition)}</span>
            <span class="badge badge-success">${data.progress}% ${t('completedSuffix')}</span>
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
          <div class="panel-head"><h3>${t('portalEnvHeading')}</h3></div>
          <div class="badges">
            ${data.servers.map(s => `
              <a class="btn btn-secondary" href="${esc(s.url)}" target="_blank">${esc(s.envType)} — ${t('openSystem')}</a>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <div class="panel" style="margin-bottom:16px;">
        <div class="panel-head"><h3>${t('portalDataHeading')}</h3></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>${t('reqItemCol')}</th><th>${t('statusCol')}</th><th>${t('teamNotesCol')}</th><th>${t('uploadFile')}</th></tr></thead>
            <tbody>
              ${data.dataRequests.map(r => `
                <tr>
                  <td><strong>${esc(r.title)}</strong>${r.clientFileName ? `<div style="font-size:11px;color:var(--success);">${t('uploadedPrefix')} ${esc(r.clientFileName)}</div>` : ''}</td>
                  <td><span class="${DATA_STATUS_CLASSES[r.status] || 'badge'}">${dataStatusText(r.status)}</span></td>
                  <td style="font-size:12px;">${esc(r.pmNote || '-')}</td>
                  <td>
                    <label class="btn btn-primary btn-sm" style="cursor:pointer;">
                      ${r.clientFileName ? t('updateFile') : t('uploadFile')}
                      <input type="file" style="display:none;" onchange="portalUploadData('${esc(token)}','${r.id}',this)" />
                    </label>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel" style="margin-bottom:16px;">
        <div class="panel-head"><h3>${t('portalDocsHeading')}</h3></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>${t('typeCol')}</th><th>${t('docCol')}</th><th>${t('statusCol')}</th><th>${t('fileCol')}</th><th>${t('eSignCol')}</th></tr></thead>
            <tbody>
              ${data.documents.map(d => `
                <tr>
                  <td><span class="badge badge-primary">${esc(d.docType)}</span></td>
                  <td><strong>${esc(d.title)}</strong>${d.notes ? `<div style="font-size:11px;color:var(--muted);">${esc(d.notes)}</div>` : ''}</td>
                  <td><span class="${DOC_STATUS_CLASSES[d.status] || 'badge'}">${docStatusText(d.status)}</span></td>
                  <td>${d.fileUrl ? `<a class="btn btn-secondary btn-sm" href="${esc(d.fileUrl)}" target="_blank">${t('viewDownload')}</a>` : '-'}</td>
                  <td>
                    ${d.status === 'Waiting Client' ? `<button class="btn btn-success btn-sm" onclick="portalSignOff('${esc(token)}','${d.id}','${esc(data.clientContact || data.clientName)}')">${t('signOffBtn')}</button>` : (d.status === 'Approved' ? t('approvedCheck') : '-')}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      ${data.clientTasks.length ? `
        <div class="panel">
          <div class="panel-head"><h3>${t('portalTasksHeading')}</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>${t('itemCol')}</th><th>${t('priorityCol')}</th><th>${t('dueDateCol')}</th><th>${t('statusCol')}</th></tr></thead>
              <tbody>
                ${data.clientTasks.map(tItem => `
                  <tr>
                    <td><strong>${esc(tItem.title)}</strong></td>
                    <td>${esc(tItem.priority)}</td>
                    <td class="ltr">${esc(tItem.dueDate || '-')}</td>
                    <td><span class="${TASK_STATUS_CLASSES[tItem.status] || 'badge'}">${taskStatusText(tItem.status)}</span></td>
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
  navigator.clipboard.writeText(url).then(() => showToast(t('portalLinkCopied'))).catch(() => showToast(url));
}

function showNewProjectModal() {
  openModal(`
    <div class="modal-head"><h3>${t('newProjectModalTitle')}</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">${t('close')}</button></div>
    <form onsubmit="createProject(event)">
      <div class="form-grid">
        <div class="field"><label>${t('projectName')}</label><input type="text" name="name" required placeholder="${esc(t('projectNamePlaceholder'))}" /></div>
        <div class="field"><label>${t('clientName')}</label><input type="text" name="clientName" required /></div>
        <div class="field"><label>${t('clientContact')}</label><input type="text" name="clientContact" /></div>
        <div class="field"><label>${t('clientPhone')}</label><input type="text" name="clientPhone" /></div>
        <div class="field"><label>${t('pmLabel')}</label><input type="text" name="pm" value="Youssef Mahmoud Safwat" /></div>
        <div class="field">
          <label>${t('odooVersion')}</label>
          <select name="odooVersion">
            <option value="Odoo 19" selected>Odoo 19</option>
            <option value="Odoo 20">Odoo 20</option>
            <option value="Odoo 18">Odoo 18</option>
            <option value="Odoo 17">Odoo 17</option>
            <option value="Odoo 16">Odoo 16</option>
          </select>
        </div>
        <div class="field">
          <label>${t('odooEdition')}</label>
          <select name="odooEdition"><option value="Enterprise">Enterprise</option><option value="Community">Community</option></select>
        </div>
        <div class="field">
          <label>${t('currentStage')}</label>
          <select name="stage">${STAGES.map(s => `<option value="${s}">${s}</option>`).join('')}</select>
        </div>
      </div>
      <div style="margin-top:14px;display:flex;gap:8px;justify-content:flex-end;">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">${t('cancel')}</button>
        <button type="submit" class="btn btn-primary">${t('createProjectBtn')}</button>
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
  showToast(t('projectCreated'));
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
  showToast(t('projectSaved'));
  await loadProjects();
}

async function updateStage(id, stage) {
  await api(`/api/projects/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stage })
  });
  showToast(`${t('stageMovedTo')} ${stage}`);
  await loadProjects();
}

async function deleteProject(id) {
  if (!confirm(t('confirmDeleteProject'))) return;
  await api(`/api/projects/${id}`, { method: 'DELETE' });
  state.activeProjectId = null;
  showToast(t('projectDeleted'));
  await loadProjects();
}

function showAddServerModal(id) {
  openModal(`
    <div class="modal-head"><h3>${t('addServerModalTitle')}</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">${t('close')}</button></div>
    <form onsubmit="addServer(event, '${id}')">
      <div class="form-grid">
        <div class="field"><label>${t('envCol')}</label><select name="envType"><option>Staging</option><option>Production</option><option>Local</option></select></div>
        <div class="field"><label>${t('hostingCol')}</label><select name="hosting"><option>Odoo.sh</option><option>VPS</option><option>On-Premise</option></select></div>
        <div class="field"><label>${t('urlCol')}</label><input type="url" name="url" placeholder="https://..." /></div>
        <div class="field"><label>${t('dbCol')}</label><input type="text" name="dbName" /></div>
        <div class="field"><label>${t('ipCol')}</label><input type="text" name="ipAddress" /></div>
        <div class="field"><label>${t('accessNotesCol')}</label><input type="text" name="sshOrPanelNote" /></div>
      </div>
      <div style="margin-top:14px;display:flex;justify-content:flex-end;"><button class="btn btn-primary" type="submit">${t('saveServerBtn')}</button></div>
    </form>
  `);
}

async function addServer(e, id) {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  await api(`/api/projects/${id}/servers`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  closeModal();
  showToast(t('serverAdded'));
  await loadProjects();
}

async function deleteServer(id, srvId) {
  await api(`/api/projects/${id}/servers/${srvId}`, { method: 'DELETE' });
  await loadProjects();
}

function showAddDocModal(id) {
  openModal(`
    <div class="modal-head"><h3>${t('addDocModalTitle')}</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">${t('close')}</button></div>
    <form onsubmit="addDoc(event, '${id}')">
      <div class="form-grid">
        <div class="field"><label>${t('typeCol')}</label><select name="docType"><option>MoM</option><option>BRD</option><option>Blueprint</option><option>Fit-Gap</option><option>UAT</option><option>Handover</option><option>Sign-off</option></select></div>
        <div class="field"><label>${t('docTitleCol')}</label><input type="text" name="title" required /></div>
        <div class="field"><label>${t('versionCol')}</label><input type="text" name="version" value="v1.0" /></div>
        <div class="field"><label>${t('dateCol')}</label><input type="date" name="meetingDate" /></div>
        <div class="field"><label>${t('statusCol')}</label><select name="status"><option value="Draft">${docStatusText('Draft')}</option><option value="Waiting Client">${docStatusText('Waiting Client')}</option><option value="Approved">${docStatusText('Approved')}</option></select></div>
        <div class="field"><label>${t('optionalFile')}</label><input type="file" name="file" /></div>
      </div>
      <div class="field" style="margin-top:10px;"><label>${t('notesCol')}</label><textarea name="notes" rows="2"></textarea></div>
      <div style="margin-top:14px;display:flex;justify-content:flex-end;"><button class="btn btn-primary" type="submit">${t('addDocSubmit')}</button></div>
    </form>
  `);
}

async function addDoc(e, id) {
  e.preventDefault();
  const fd = new FormData(e.target);
  await api(`/api/projects/${id}/documents`, { method: 'POST', body: fd });
  closeModal();
  showToast(t('docAdded'));
  await loadProjects();
}

async function updateDocStatus(id, docId, status) {
  await api(`/api/projects/${id}/documents/${docId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status })
  });
  showToast(t('docUpdated'));
  await loadProjects();
}

async function uploadDocFile(id, docId, input) {
  if (!input.files[0]) return;
  const fd = new FormData();
  fd.append('file', input.files[0]);
  await api(`/api/projects/${id}/documents/${docId}`, { method: 'PATCH', body: fd });
  showToast(t('fileUploaded'));
  await loadProjects();
}

function showAddDataReqModal(id) {
  openModal(`
    <div class="modal-head"><h3>${t('addDataModalTitle')}</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">${t('close')}</button></div>
    <form onsubmit="addDataReq(event, '${id}')">
      <div class="form-grid">
        <div class="field"><label>${t('reqItemCol')}</label><input type="text" name="title" required placeholder="${esc(t('dataPlaceholder'))}" /></div>
        <div class="field"><label>${t('moduleCol')}</label><select name="category"><option>Accounting</option><option>Inventory</option><option>Sales/Purchase</option><option>HR</option><option>Manufacturing</option><option>Other</option></select></div>
        <div class="field"><label>${t('dueDateCol')}</label><input type="date" name="dueDate" /></div>
        <div class="field"><label>${t('noteForClient')}</label><input type="text" name="pmNote" /></div>
      </div>
      <div style="margin-top:14px;display:flex;justify-content:flex-end;"><button class="btn btn-primary" type="submit">${t('addDataSubmit')}</button></div>
    </form>
  `);
}

async function addDataReq(e, id) {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  await api(`/api/projects/${id}/data-requests`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  closeModal();
  showToast(t('dataAdded'));
  await loadProjects();
}

async function updateDataStatus(id, itemId, status) {
  await api(`/api/projects/${id}/data-requests/${itemId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status })
  });
  showToast(t('dataUpdated'));
  await loadProjects();
}

async function deleteDataReq(id, itemId) {
  await api(`/api/projects/${id}/data-requests/${itemId}`, { method: 'DELETE' });
  await loadProjects();
}

function showAddTaskModal(id) {
  openModal(`
    <div class="modal-head"><h3>${t('addTaskModalTitle')}</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">${t('close')}</button></div>
    <form onsubmit="addTask(event, '${id}')">
      <div class="form-grid">
        <div class="field"><label>${t('taskTitle')}</label><input type="text" name="title" required /></div>
        <div class="field"><label>${t('ownerCol')}</label><select name="ownerType"><option value="Internal Team">${t('internalTeam')}</option><option value="Waiting on Client">${t('waitingOnClient')}</option></select></div>
        <div class="field"><label>${t('assigneeCol')}</label><input type="text" name="assignee" value="Youssef Mahmoud Safwat" /></div>
        <div class="field"><label>${t('priorityCol')}</label><select name="priority"><option>High</option><option selected>Medium</option><option>Low</option></select></div>
        <div class="field"><label>${t('dueDateCol')}</label><input type="date" name="dueDate" /></div>
      </div>
      <div class="field" style="margin-top:10px;"><label>${t('notesCol')}</label><textarea name="notes" rows="2"></textarea></div>
      <div style="margin-top:14px;display:flex;justify-content:flex-end;"><button class="btn btn-primary" type="submit">${t('saveTaskBtn')}</button></div>
    </form>
  `);
}

async function addTask(e, id) {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  await api(`/api/projects/${id}/tasks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  closeModal();
  showToast(t('taskAdded'));
  await loadProjects();
}

async function updateTaskStatus(id, taskId, status) {
  await api(`/api/projects/${id}/tasks/${taskId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status })
  });
  showToast(t('taskUpdated'));
  await loadProjects();
}

async function deleteTask(id, taskId) {
  await api(`/api/projects/${id}/tasks/${taskId}`, { method: 'DELETE' });
  await loadProjects();
}

function showAddFollowUpModal(id) {
  openModal(`
    <div class="modal-head"><h3>${t('addFollowupModalTitle')}</h3><button class="btn btn-secondary btn-sm" onclick="closeModal()">${t('close')}</button></div>
    <form onsubmit="addFollowUp(event, '${id}')">
      <div class="form-grid">
        <div class="field"><label>${t('dateCol')}</label><input type="date" name="date" value="${new Date().toISOString().slice(0,10)}" /></div>
        <div class="field"><label>${t('channelCol')}</label><select name="channel"><option>WhatsApp</option><option>Meeting</option><option>Call</option><option>Email</option></select></div>
        <div class="field"><label>${t('byCol')}</label><input type="text" name="by" value="Youssef Mahmoud Safwat" /></div>
      </div>
      <div class="field" style="margin-top:10px;"><label>${t('summaryCol')}</label><textarea name="summary" rows="2" required></textarea></div>
      <div class="field" style="margin-top:10px;"><label>${t('nextActionCol')}</label><input type="text" name="nextAction" /></div>
      <div style="margin-top:14px;display:flex;justify-content:flex-end;"><button class="btn btn-primary" type="submit">${t('saveFollowupBtn')}</button></div>
    </form>
  `);
}

async function addFollowUp(e, id) {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  await api(`/api/projects/${id}/followups`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  closeModal();
  showToast(t('followupAdded'));
  await loadProjects();
}

async function portalUploadData(token, itemId, input) {
  if (!input.files[0]) return;
  const note = prompt(t('portalUploadNotePrompt')) || '';
  const fd = new FormData();
  fd.append('file', input.files[0]);
  fd.append('clientNote', note);
  await api(`/api/portal/${encodeURIComponent(token)}/data/${itemId}/upload`, { method: 'POST', body: fd });
  showToast(t('portalFileSent'));
  await renderClientPortal(token);
}

async function portalSignOff(token, docId, defaultName) {
  const signerName = prompt(t('portalSignPrompt'), defaultName);
  if (!signerName) return;
  await api(`/api/portal/${encodeURIComponent(token)}/documents/${docId}/signoff`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ signerName })
  });
  showToast(t('portalSignedOk'));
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
  btn.textContent = t('installApp');
  btn.onclick = async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    btn.remove();
  };
  container.prepend(btn);
}

// --- Smart Voice Capture ---
let voiceRec = null;
let voiceIsRecording = false;
let voiceParsedItems = [];

function openVoiceModal() {
  if (!state.projects.length) {
    showToast(t('noProjects'));
    return;
  }
  voiceParsedItems = [];
  const defaultProjectId = state.activeProjectId || state.projects[0].id;
  const defaultSpeechLang = getLang() === 'en' ? 'en-US' : 'ar-EG';
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

  openModal(`
    <div class="modal-head">
      <h3>${t('voiceModalTitle')}</h3>
      <button class="btn btn-secondary btn-sm" onclick="stopVoiceRec(); closeModal()">${t('close')}</button>
    </div>

    <div class="form-grid" style="margin-bottom:12px;">
      <div class="field">
        <label>${t('voiceTargetProject')}</label>
        <select id="voiceProjectSelect">
          ${state.projects.map(p => `<option value="${p.id}" ${p.id === defaultProjectId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label>${t('voiceSpeechLang')}</label>
        <select id="voiceSpeechLang">
          <option value="ar-EG" ${defaultSpeechLang === 'ar-EG' ? 'selected' : ''}>العربية (مصر / عام)</option>
          <option value="ar-SA">العربية (الخليج)</option>
          <option value="en-US" ${defaultSpeechLang === 'en-US' ? 'selected' : ''}>English</option>
        </select>
      </div>
    </div>

    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px;">
      ${SpeechRec
        ? `<button type="button" id="voiceToggleBtn" class="btn btn-primary voice-mic-btn" onclick="toggleVoiceRec()">${t('voiceStart')}</button>`
        : `<span style="color:var(--warning);font-size:12px;">${t('voiceNotSupported')}</span>`
      }
      <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer;">
        <input type="checkbox" id="voiceAutoSaveChk" checked style="width:auto;" />
        ${t('voiceAutoSave')}
      </label>
      <span id="voiceStatusText" style="font-size:12px;color:var(--muted);"></span>
    </div>

    <div class="field">
      <textarea id="voiceTranscript" rows="4" placeholder="${esc(t('voicePlaceholder'))}"></textarea>
    </div>

    <div style="margin-top:10px;display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
      <button type="button" class="btn btn-secondary" onclick="parseVoiceTranscript(false)">${t('voiceParseBtn')}</button>
    </div>

    <div id="voicePreviewArea" style="margin-top:14px;"></div>
  `);
}

function toggleVoiceRec() {
  if (voiceIsRecording) stopVoiceRec();
  else startVoiceRec();
}

function voiceErrorMessage(code) {
  const isEn = getLang() === 'en';
  const map = {
    'not-allowed': isEn ? 'Microphone permission denied. Allow mic access in browser settings.' : 'تم رفض صلاحية الميكروفون. اسمح بالميكروفون من أيقونة القفل بجانب الرابط.',
    'service-not-allowed': isEn ? 'Voice service is blocked in this embedded browser. Open the link in Chrome/Edge or mobile browser, or press Win+H in the text box.' : 'هذا المتصفح المدمج يمنع التسجيل المباشر. افتح الرابط في Chrome العادي أو الموبايل، أو اضغط داخل مربع النص واضغط Win+H (أو ميكروفون الكيبورد).',
    'network': isEn ? 'Speech service network error (common in embedded browsers). Open in Chrome/Edge or use Win+H / keyboard mic in the text box.' : 'تعذر الاتصال بخدمة الصوت في هذا المتصفح. افتح الرابط في Google Chrome العادي أو الموبايل، أو استخدم Win+H داخل مربع النص ثم اضغط تحليل وتصنيف.',
    'audio-capture': isEn ? 'No microphone detected on this device.' : 'لم يتم العثور على ميكروفون متصل بهذا الجهاز.',
    'no-speech': isEn ? 'No speech detected. Try speaking closer to the mic.' : 'لم يتم سماع صوت. حاول التحدث بصوت أوضح.'
  };
  return map[code] || (isEn ? `Voice error: ${code}` : `خطأ في التسجيل: ${code}`);
}

function startVoiceRec() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const st = document.getElementById('voiceStatusText');
  if (!SpeechRec) {
    if (st) { st.style.color = 'var(--danger)'; st.textContent = t('voiceNotSupported'); }
    return;
  }
  stopVoiceRec();

  try {
    const rec = new SpeechRec();
    rec.lang = document.getElementById('voiceSpeechLang')?.value || 'ar-EG';
    rec.continuous = true;
    rec.interimResults = true;

    const ta = document.getElementById('voiceTranscript');
    const baseText = ta ? ta.value.trim() : '';
    let finalText = baseText ? baseText + ' ' : '';

    rec.onstart = () => {
      voiceIsRecording = true;
      const btn = document.getElementById('voiceToggleBtn');
      const stEl = document.getElementById('voiceStatusText');
      if (btn) { btn.textContent = t('voiceStop'); btn.classList.add('recording'); }
      if (stEl) { stEl.style.color = 'var(--accent)'; stEl.textContent = t('voiceListening'); }
    };

    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const part = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalText += part + ' ';
        else interim += part;
      }
      if (ta) ta.value = (finalText + interim).trim();
    };

    rec.onerror = (e) => {
      voiceIsRecording = false;
      voiceRec = null;
      const btn = document.getElementById('voiceToggleBtn');
      const stEl = document.getElementById('voiceStatusText');
      if (btn) { btn.textContent = t('voiceStart'); btn.classList.remove('recording'); }
      if (stEl) { stEl.style.color = 'var(--danger)'; stEl.textContent = voiceErrorMessage(e.error); }
    };

    rec.onend = () => {
      const wasRecording = voiceIsRecording;
      voiceIsRecording = false;
      voiceRec = null;
      const btn = document.getElementById('voiceToggleBtn');
      if (btn) { btn.textContent = t('voiceStart'); btn.classList.remove('recording'); }

      const text = document.getElementById('voiceTranscript')?.value.trim();
      if (wasRecording && text) {
        const autoSave = document.getElementById('voiceAutoSaveChk')?.checked;
        parseVoiceTranscript(Boolean(autoSave));
      }
    };

    voiceRec = rec;
    rec.start();
  } catch (err) {
    voiceIsRecording = false;
    voiceRec = null;
    if (st) { st.style.color = 'var(--danger)'; st.textContent = err.message || 'Voice start failed'; }
  }
}

function stopVoiceRec() {
  if (voiceRec) {
    try { voiceRec.stop(); } catch (e) {}
    voiceRec = null;
  }
  voiceIsRecording = false;
}

async function parseVoiceTranscript(autoSave) {
  const transcript = document.getElementById('voiceTranscript')?.value.trim();
  if (!transcript) return;
  const projectId = document.getElementById('voiceProjectSelect')?.value || state.activeProjectId || '';
  try {
    const res = await api('/api/voice-parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript, projectId })
    });
    if (res.projectId) {
      const sel = document.getElementById('voiceProjectSelect');
      if (sel) sel.value = res.projectId;
    }
    voiceParsedItems = res.items || [];
    if (autoSave && voiceParsedItems.length) {
      await saveAllVoiceItems();
      return;
    }
    renderVoicePreview();
  } catch (err) {
    alert(err.message);
  }
}

function renderVoicePreview() {
  const area = document.getElementById('voicePreviewArea');
  if (!area) return;
  if (!voiceParsedItems.length) { area.innerHTML = ''; return; }
  const kindLabels = t('voiceKindLabels') || {};
  area.innerHTML = `
    ${voiceParsedItems.map((item, idx) => `
      <div class="voice-item-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
          <select onchange="voiceParsedItems[${idx}].kind=this.value" style="width:auto;padding:4px 8px;font-size:12px;font-weight:700;">
            ${['task','data','document','followup','server'].map(k => `<option value="${k}" ${item.kind===k?'selected':''}>${esc(kindLabels[k] || k)}</option>`).join('')}
          </select>
          <div class="badges">
            ${item.priority ? `<span class="badge ${item.priority==='High'?'badge-danger':''}">${esc(item.priority)}</span>` : ''}
            ${item.ownerType ? `<span class="badge badge-warning">${item.ownerType==='Waiting on Client'?t('waitingOnClient'):t('internalTeam')}</span>` : ''}
            ${item.docType ? `<span class="badge badge-primary">${esc(item.docType)}</span>` : ''}
            ${item.category ? `<span class="badge badge-info">${esc(item.category)}</span>` : ''}
            ${item.channel ? `<span class="badge badge-info">${esc(item.channel)}</span>` : ''}
            ${item.dueDate ? `<span class="badge ltr">${esc(item.dueDate)}</span>` : ''}
            <button type="button" class="btn btn-danger btn-sm" onclick="voiceParsedItems.splice(${idx},1); renderVoicePreview()">${t('delete')}</button>
          </div>
        </div>
        <div style="font-size:13px;font-weight:600;">${esc(item.title || item.summary || item.sshOrPanelNote || '')}</div>
      </div>
    `).join('')}
    <div style="display:flex;justify-content:flex-end;margin-top:10px;">
      <button type="button" class="btn btn-success" onclick="saveAllVoiceItems()">${t('voiceSaveAllBtn')} (${voiceParsedItems.length})</button>
    </div>
  `;
}

async function saveAllVoiceItems() {
  const projectId = document.getElementById('voiceProjectSelect')?.value || state.activeProjectId;
  if (!projectId || !voiceParsedItems.length) return;
  let lastTab = 'tasks';
  for (const item of voiceParsedItems) {
    if (item.kind === 'task') {
      await api(`/api/projects/${projectId}/tasks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item) });
      lastTab = 'tasks';
    } else if (item.kind === 'data') {
      await api(`/api/projects/${projectId}/data-requests`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item) });
      lastTab = 'data';
    } else if (item.kind === 'document') {
      const fd = new FormData();
      fd.append('docType', item.docType || 'MoM');
      fd.append('title', item.title || item.summary || 'MoM');
      fd.append('status', item.status || 'Draft');
      fd.append('version', item.version || 'v1.0');
      fd.append('meetingDate', item.meetingDate || new Date().toISOString().slice(0, 10));
      fd.append('notes', item.notes || '');
      await api(`/api/projects/${projectId}/documents`, { method: 'POST', body: fd });
      lastTab = 'documents';
    } else if (item.kind === 'followup') {
      await api(`/api/projects/${projectId}/followups`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        date: item.date || new Date().toISOString().slice(0, 10),
        channel: item.channel || 'WhatsApp',
        summary: item.summary || item.title || '',
        nextAction: item.nextAction || '',
        by: item.by || 'Youssef Mahmoud Safwat'
      }) });
      lastTab = 'followups';
    } else if (item.kind === 'server') {
      await api(`/api/projects/${projectId}/servers`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item) });
      lastTab = 'servers';
    }
  }
  const savedCount = voiceParsedItems.length;
  voiceParsedItems = [];
  closeModal();
  state.activeProjectId = projectId;
  state.activeTab = lastTab;
  showToast(`${t('voiceSavedCount')} ${savedCount}`);
  await loadProjects();
}

init();
