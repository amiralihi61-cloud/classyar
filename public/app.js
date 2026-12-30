const app = document.querySelector('#app');
const roomBase = location.pathname.startsWith('/classyar-room/') ? '/classyar-room' : '';
const roomUrl = (path) => `${roomBase}${path}`;
const brandLogoUrl = `${roomBase}/assets/classyar-logo.webp`;
let iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
let state = { user: null, returnUrl: null, demoAccounts: false, wpOnly: false, wordpressUrl: '', bootError: null, roles: [], classes: [], users: [], attendance: [], room: null, chatTargetId: null, chatOpen: true, usersOpen: true, videoQuality: '720', boardTool: 'pen', boardColor: '#243449', activePage: 'overview', eventSource: null, screenStream: null, tools: new Map(), peers: new Map(), voiceMonitor: null, audioPlaybackBlocked: false, roomStartedAt: null, timer: null, canvasCtx: null, boardResizeHandler: null };

window.addEventListener('pagehide', () => {
  if (state.room) fetch(roomUrl(`/api/room/${state.room.room.id}/attendance`), { method: 'DELETE', keepalive: true }).catch(() => {});
});

async function api(path, options = {}) {
  const response = await fetch(roomUrl(path), { headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'خطا در ارتباط با سرور');
  return data;
}

function esc(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#039;', '"': '&quot;' }[ch]));
}
function icon(name, cls = '') { return `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`; }
function toast(message, duration = 2800) {
  const node = document.createElement('div');
  node.className = 'toast';
  node.textContent = message;
  document.body.append(node);
  setTimeout(() => node.remove(), duration);
}
function parseDate(value) {
  const text = String(value || '');
  return new Date(text.includes('T') ? text : `${text.replace(' ', 'T')}Z`);
}
function formatTime(value, withDate = false) {
  const date = parseDate(value);
  if (Number.isNaN(date.getTime())) return '';
  return withDate ? date.toLocaleString('fa-IR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : date.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
}
function roleByKey(key) {
  return state.roles.find((role) => role.key === key) || { key, label: key, color: '#e0e0e6', can_manage: 0, can_admin: 0, system: 0 };
}
function myRole() { return roleByKey(state.room?.me?.role || state.user?.role); }
function canManage() { return Boolean(myRole().can_manage); }
function canAdmin() { return Boolean(myRole().can_admin); }
function canPresent() { return canManage() || myRole().key === 'presenter'; }
function canUseRoomPermission(permission) { return canPresent() || state.room?.permissions?.some((item) => item.permission === permission && item.status === 'granted'); }
function roleTag(key) {
  const role = roleByKey(key);
  return `<span class="role-tag" style="color:${esc(role.color)}">${esc(role.label)}</span>`;
}

function render() {
  if (!state.user) return renderLogin();
  if (state.room) return renderRoom();
  return renderPanel();
}

function renderLoading(label = 'در حال آماده‌سازی کلاس‌یار...') {
  app.innerHTML = `<div class="app-loading" role="status" aria-live="polite"><span class="app-spinner" aria-hidden="true"></span><span>${esc(label)}</span></div>`;
}

/* ---------- login ---------- */

function renderLogin() {
  if (state.bootError) {
    app.innerHTML = `<div class="login-page"><div class="classyar-start-error" role="alert"><span class="vendor-name">اتصال کلاس‌یار برقرار نشد</span><p>${esc(state.bootError)}</p><button class="btn blue" id="retry-boot" type="button">تلاش دوباره</button></div></div>`;
    document.querySelector('#retry-boot').addEventListener('click', boot);
    return;
  }
  if (state.wpOnly) {
    const home = state.wordpressUrl ? `<a class="btn blue" href="${esc(state.wordpressUrl)}">رفتن به سایت مدرسه</a>` : '';
    app.innerHTML = `<div class="login-page"><div class="login-title"><div class="vendor-name">کلاس‌یار</div><div class="login-room">برای ورود، کلاس را از سایت مدرسه باز کنید.</div></div>${home}</div>`;
    return;
  }
  app.innerHTML = `<div class="login-page" id="page_login">
    <div class="login-title">
      <div class="brand-mark big"><img src="${brandLogoUrl}" alt="لوگوی کلاس‌یار" /></div>
      <div class="vendor-name">کلاس‌یار</div>
      <div class="login-room">سامانه کلاس آنلاین مدرسه</div>
    </div>
    <form class="login-box" id="login-form" autocomplete="off">
      <input name="username" placeholder="نام کاربری" autocomplete="username" required />
      <input name="password" type="password" placeholder="گذرواژه" autocomplete="current-password" required />
      <button class="blue" type="submit">ورود به کلاس</button>
    </form>
    <p class="login-desc">نام کاربری و گذرواژه خود را وارد کنید</p>
    ${state.demoAccounts ? `<section class="login-demo" aria-label="حساب‌های آزمایشی">
      <h2>حساب‌های آزمایشی</h2>
      <div class="login-demo-list">
        ${[['admin', 'classyar'], ['teacher', 'classyar'], ['operator', 'classyar'], ['presenter', 'classyar'], ['student', 'classyar']].map(([username, password]) => `<button class="login-demo-account" type="button" data-demo-username="${username}" data-demo-password="${password}"><span>${username}</span><code>${password}</code></button>`).join('')}
      </div>
    </section>` : ''}
  </div>`;
  document.querySelectorAll('.login-demo-account').forEach((account) => account.addEventListener('click', () => {
    const form = document.querySelector('#login-form');
    form.elements.username.value = account.dataset.demoUsername;
    form.elements.password.value = account.dataset.demoPassword;
    form.elements.password.focus();
  }));
  document.querySelector('#login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const result = await api('/api/auth/login', { method: 'POST', body: JSON.stringify(Object.fromEntries(form)) });
      state.user = result.user;
      state.activePage = 'overview';
      await loadAll();
      render();
    } catch (error) { toast(error.message); }
  });
}

async function loadAll() {
  const [roles, classes] = await Promise.all([api('/api/roles'), api('/api/classes')]);
  state.roles = roles.roles;
  state.classes = classes.classes;
  state.users = [];
  state.attendance = [];
  if (canManage()) {
    try {
      const [users, attendance] = await Promise.all([api('/api/users'), api('/api/attendance')]);
      state.users = users.users;
      state.attendance = attendance.attendance;
    } catch {}
  }
}

async function logout() {
  if (state.room) {
    try { await api(`/api/room/${state.room.room.id}/attendance`, { method: 'DELETE' }); } catch {}
  }
  try { await api('/api/auth/logout', { method: 'POST' }); } catch {}
  stopRoomMedia();
  if (state.eventSource) { state.eventSource.close(); state.eventSource = null; }
  if (state.timer) { clearInterval(state.timer); state.timer = null; }
  state = { user: null, returnUrl: null, demoAccounts: state.demoAccounts, wpOnly: state.wpOnly, wordpressUrl: state.wordpressUrl, roles: [], classes: [], users: [], attendance: [], room: null, chatTargetId: null, chatOpen: true, usersOpen: true, videoQuality: '720', boardTool: 'pen', boardColor: '#243449', activePage: 'overview', eventSource: null, screenStream: null, tools: new Map(), peers: new Map(), voiceMonitor: null, audioPlaybackBlocked: false, roomStartedAt: null, timer: null, canvasCtx: null, boardResizeHandler: null };
  render();
}

/* ---------- school panel ---------- */

function navItems() {
  const nav = [['overview', 'school', 'نمای کلی'], ['classes', 'users', 'کلاس‌ها']];
  if (canManage()) nav.push(['users', 'user', 'کاربران'], ['attendance', 'clock', 'حضور و غیاب'], ['reports', 'report', 'گزارش‌ها']);
  if (canAdmin()) nav.push(['roles', 'key', 'نقش‌ها']);
  nav.push(['settings', 'gear', 'تنظیمات']);
  return nav;
}

function shell(content) {
  const role = myRole();
  app.innerHTML = `<div class="panel-page">
    <header class="top-header">
      <div class="brand-wrap"><span class="brand-mark"><img src="${brandLogoUrl}" alt="لوگوی کلاس‌یار" /></span><span>کلاس‌یار</span></div>
      <div class="header-user">
        <span class="avatar">${esc(state.user.display_name.slice(0, 1))}</span>
        <span>${esc(state.user.display_name)}</span>
        <span class="role-tag" style="color:${esc(role.color)}">${esc(role.label)}</span>
        <button class="btn ghost sm" id="logout">${icon('exit', 'small')}<span>خروج</span></button>
      </div>
    </header>
    <div class="panel-layout">
      <aside class="panel-sidebar"><div class="sidebar-section-title">پنل مدیریت</div>${navItems().map(([id, ico, label]) => `<button class="nav-item ${state.activePage === id ? 'active' : ''}" data-page="${id}">${icon(ico, 'small')}<span>${label}</span></button>`).join('')}</aside>
      <main class="panel-content">${content}</main>
    </div>
  </div>`;
  document.querySelector('#logout').addEventListener('click', logout);
  document.querySelectorAll('.panel-sidebar [data-page]').forEach((node) => node.addEventListener('click', () => { state.activePage = node.dataset.page; render(); }));
}

function bindPageLinks() {
  document.querySelectorAll('.panel-content [data-page]').forEach((node) => node.addEventListener('click', () => { state.activePage = node.dataset.page; render(); }));
}

function bindClassActions() {
  document.querySelectorAll('.open-class').forEach((node) => node.addEventListener('click', () => openRoom(Number(node.dataset.classId))));
  document.querySelector('#new-class')?.addEventListener('click', () => openModal('new-class'));
}

function renderPanel() {
  if (state.activePage === 'classes') return renderClassesPage();
  if (state.activePage === 'users') return renderUsersPage();
  if (state.activePage === 'roles') return renderRolesPage();
  if (state.activePage === 'attendance') return renderAttendancePage();
  if (state.activePage === 'reports') return renderReportsPage();
  if (state.activePage === 'settings') return renderSettingsPage();
  return renderOverview();
}

function classRow(item) {
  return `<tr><td>${esc(item.title)}</td><td>${esc(item.slug)}</td><td>${esc(item.owner_name)}</td><td><span class="status">${item.status === 'active' ? 'فعال' : 'بسته'}</span></td><td>${item.member_count}</td><td><button class="btn blue sm open-class" data-class-id="${item.id}">${icon('grid', 'small')}<span>ورود به کلاس</span></button></td></tr>`;
}

function renderOverview() {
  const active = state.classes.filter((item) => item.status === 'active').length;
  const cards = canManage()
    ? [['کلاس‌های فعال', active], ['کاربران ثبت‌شده', state.users.length], ['مدرس‌ها', state.users.filter((u) => roleByKey(u.role).can_manage && !roleByKey(u.role).can_admin).length], ['کل کلاس‌ها', state.classes.length]]
    : [['کلاس‌های فعال', active], ['کلاس‌های من', state.classes.length]];
  shell(`<div class="page-head"><div><h1>داشبورد</h1><p>وضعیت کلاس‌ها${canManage() ? '، کاربران و نشست‌های امروز' : ' و کلاس‌های شما'}</p></div>${canAdmin() ? `<button class="btn blue" id="new-class">${icon('plus', 'small')}<span>ساخت کلاس</span></button>` : ''}</div>
    <section class="cards" style="grid-template-columns:repeat(${cards.length}, minmax(0, 1fr))">${cards.map(([label, value]) => `<div class="stat-card"><span>${label}</span><strong>${value}</strong></div>`).join('')}</section>
    <section class="grid-2">
      <div class="panel"><div class="panel-head"><h2>کلاس‌های اخیر</h2><button class="btn ghost sm" data-page="classes">مشاهده همه</button></div><div class="table-wrap"><table><thead><tr><th>عنوان</th><th>مسئول</th><th>وضعیت</th><th>اعضا</th><th></th></tr></thead><tbody>${state.classes.slice(0, 6).map(classRow).join('') || '<tr><td colspan="5">کلاسی وجود ندارد.</td></tr>'}</tbody></table></div></div>
      ${canManage() ? `<div class="panel"><div class="panel-head"><h2>کاربران اخیر</h2><button class="btn ghost sm" data-page="users">مدیریت</button></div><div class="panel-body">${state.users.slice(0, 6).map((user) => `<div class="member"><div class="member-main"><span class="role-dot" style="background:${esc(roleByKey(user.role).color)}"></span><span>${esc(user.display_name)}</span></div>${roleTag(user.role)}</div>`).join('') || '<div class="empty">کاربری وجود ندارد.</div>'}</div></div>` : ''}
    </section>`);
  bindClassActions();
  bindPageLinks();
}

function renderClassesPage() {
  shell(`<div class="page-head"><div><h1>کلاس‌ها</h1><p>${canAdmin() ? 'ایجاد، مشاهده و ورود به اتاق‌های مدرسه' : 'کلاس‌هایی که عضو آن‌ها هستید'}</p></div>${canAdmin() ? `<button class="btn blue" id="new-class">${icon('plus', 'small')}<span>ساخت کلاس</span></button>` : ''}</div>
    <div class="panel"><div class="panel-head"><h2>فهرست کلاس‌ها</h2><input class="search-input" id="class-search" placeholder="جستجو در کلاس‌ها" /></div><div class="table-wrap"><table><thead><tr><th>عنوان</th><th>پیوند</th><th>مسئول</th><th>وضعیت</th><th>اعضا</th><th>عملیات</th></tr></thead><tbody id="class-table">${state.classes.map(classRow).join('') || '<tr><td colspan="6">کلاسی وجود ندارد.</td></tr>'}</tbody></table></div></div>`);
  bindClassActions();
  document.querySelector('#class-search')?.addEventListener('input', (event) => {
    const q = event.target.value.trim().toLowerCase();
    const rows = state.classes.filter((item) => `${item.title} ${item.slug}`.toLowerCase().includes(q));
    document.querySelector('#class-table').innerHTML = rows.map(classRow).join('') || '<tr><td colspan="6">کلاسی پیدا نشد.</td></tr>';
    bindClassActions();
  });
}

function userRow(user) {
  const roleCell = canAdmin()
    ? `<select class="role-select" data-user-id="${user.id}">${state.roles.map((role) => `<option value="${esc(role.key)}" ${role.key === user.role ? 'selected' : ''}>${esc(role.label)}</option>`).join('')}</select>`
    : roleTag(user.role);
  const created = parseDate(user.created_at);
  return `<tr><td>${esc(user.username)}</td><td>${esc(user.display_name)}</td><td>${roleCell}</td><td><span class="status">${user.active ? 'فعال' : 'غیرفعال'}</span></td><td>${Number.isNaN(created.getTime()) ? '' : created.toLocaleDateString('fa-IR')}</td></tr>`;
}

function bindUserRoleSelects() {
  document.querySelectorAll('.role-select').forEach((select) => select.addEventListener('change', async () => {
    try {
      await api(`/api/users/${select.dataset.userId}`, { method: 'PATCH', body: JSON.stringify({ role: select.value }) });
      toast('نقش کاربر تغییر کرد');
    } catch (error) { toast(error.message); }
    await loadAll();
    render();
  }));
}

function renderUsersPage() {
  if (!canManage()) return shell(`<div class="panel"><div class="panel-body"><div class="empty">شما به این بخش دسترسی ندارید.</div></div></div>`);
  shell(`<div class="page-head"><div><h1>کاربران</h1><p>مدیریت دانش‌آموزان، مدرس‌ها و سایر نقش‌ها</p></div>
    <div class="page-actions">${canAdmin() ? `<button class="btn" id="import-users">${icon('upload', 'small')}<span>ورود گروهی از فایل</span></button><button class="btn blue" id="new-user">${icon('plus', 'small')}<span>ساخت کاربر</span></button>` : ''}</div></div>
    <div class="panel"><div class="panel-head"><h2>فهرست کاربران</h2><input class="search-input" id="user-search" placeholder="جستجوی کاربر" /></div><div class="table-wrap"><table><thead><tr><th>نام کاربری</th><th>نام نمایشی</th><th>نقش</th><th>وضعیت</th><th>تاریخ ایجاد</th></tr></thead><tbody id="user-table">${state.users.map(userRow).join('') || '<tr><td colspan="5">کاربری وجود ندارد.</td></tr>'}</tbody></table></div></div>`);
  document.querySelector('#new-user')?.addEventListener('click', () => openModal('new-user'));
  document.querySelector('#import-users')?.addEventListener('click', () => openModal('import'));
  bindUserRoleSelects();
  document.querySelector('#user-search')?.addEventListener('input', (event) => {
    const q = event.target.value.trim().toLowerCase();
    const rows = state.users.filter((item) => `${item.username} ${item.display_name}`.toLowerCase().includes(q));
    document.querySelector('#user-table').innerHTML = rows.map(userRow).join('') || '<tr><td colspan="5">کاربری پیدا نشد.</td></tr>';
    bindUserRoleSelects();
  });
}

const PERM_LABELS = { member: 'کاربر عادی', manage: 'مدیریت کلاس', admin: 'مدیر مدرسه' };
function permKey(role) { return role.can_admin ? 'admin' : role.can_manage ? 'manage' : 'member'; }

function renderRolesPage() {
  if (!canAdmin()) return shell(`<div class="panel"><div class="panel-body"><div class="empty">شما به این بخش دسترسی ندارید.</div></div></div>`);
  shell(`<div class="page-head"><div><h1>نقش‌ها</h1><p>نقش‌ها را خودتان تعریف کنید؛ نقش جدید بسازید یا نقش‌های ساخته‌شده را حذف کنید.</p></div></div>
    <div class="panel"><div class="panel-head"><h2>افزودن نقش جدید</h2></div><div class="panel-body">
      <form id="role-form" class="role-form">
        <div class="field"><label>نام نقش</label><input name="label" required placeholder="مثلاً ناظم" /></div>
        <div class="field"><label>رنگ</label><input name="color" type="color" value="#23b9d7" /></div>
        <div class="field"><label>سطح دسترسی</label><select name="perm"><option value="member">کاربر عادی</option><option value="manage">مدیریت کلاس</option><option value="admin">مدیر مدرسه</option></select></div>
        <button class="btn blue" type="submit">${icon('plus', 'small')}<span>افزودن نقش</span></button>
      </form>
      <p class="hint">نقش‌های «پیش‌فرض» سامانه قابل حذف نیستند. کاربرانی که نقششان حذف شود به «کاربر عادی» منتقل می‌شوند.</p>
    </div></div>
    <div class="panel"><div class="panel-head"><h2>فهرست نقش‌ها</h2></div><div class="table-wrap"><table><thead><tr><th>نقش</th><th>شناسه</th><th>سطح دسترسی</th><th>تعداد کاربران</th><th>عملیات</th></tr></thead><tbody>
      ${state.roles.map((role) => {
        const count = state.users.filter((u) => u.role === role.key).length;
        const perm = permKey(role);
        return `<tr><td><span class="role-dot" style="background:${esc(role.color)};margin-left:6px"></span><span style="color:${esc(role.color)}">${esc(role.label)}</span>${role.system ? ' <span class="tag">پیش‌فرض</span>' : ''}</td><td style="direction:ltr;text-align:right">${esc(role.key)}</td><td><span class="perm-badge ${perm === 'member' ? '' : perm}">${PERM_LABELS[perm]}</span></td><td>${count}</td><td>${role.system ? '<span class="empty" style="padding:0">—</span>' : `<button class="btn red sm delete-role" data-key="${esc(role.key)}">${icon('trash', 'small')}<span>حذف</span></button>`}</td></tr>`;
      }).join('')}
    </tbody></table></div></div>`);
  document.querySelector('#role-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const perm = form.get('perm');
    try {
      await api('/api/roles', { method: 'POST', body: JSON.stringify({ label: form.get('label'), color: form.get('color'), canManage: perm !== 'member', canAdmin: perm === 'admin' }) });
      toast('نقش جدید ساخته شد');
      await loadAll();
      render();
    } catch (error) { toast(error.message); }
  });
  document.querySelectorAll('.delete-role').forEach((button) => button.addEventListener('click', async () => {
    if (!confirm('این نقش حذف شود؟ کاربران این نقش به «کاربر عادی» منتقل می‌شوند.')) return;
    try { await api(`/api/roles/${button.dataset.key}`, { method: 'DELETE' }); toast('نقش حذف شد'); } catch (error) { toast(error.message); }
    await loadAll();
    render();
  }));
}

function renderAttendancePage() {
  if (!canManage()) return shell(`<div class="panel"><div class="panel-body"><div class="empty">شما به این بخش دسترسی ندارید.</div></div></div>`);
  const attendance = state.attendance;
  shell(`<div class="page-head"><div><h1>حضور و غیاب</h1><p>گزارش ورود کاربران به نشست‌های کلاس</p></div><button class="btn" id="export-attendance">${icon('upload', 'small')}<span>خروجی گزارش</span></button></div>
    <div class="panel"><div class="table-wrap"><table><thead><tr><th>کلاس</th><th>کاربر</th><th>نقش</th><th>زمان ورود</th><th>وضعیت</th></tr></thead><tbody>${attendance.length ? attendance.map((item) => `<tr><td>${esc(item.class_title)}</td><td>${esc(item.display_name)}</td><td>${roleTag(item.role)}</td><td>${formatTime(item.joined_at, true)}</td><td><span class="status">${item.left_at ? 'خارج‌شده' : 'حاضر'}</span></td></tr>`).join('') : '<tr><td colspan="5">هنوز گزارشی ثبت نشده است.</td></tr>'}</tbody></table></div></div>`);
  document.querySelector('#export-attendance').addEventListener('click', () => {
    const csv = '﻿کلاس,کاربر,نقش,زمان ورود\n' + attendance.map((item) => `${item.class_title},${item.display_name},${roleByKey(item.role).label},${item.joined_at}`).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'classyar-attendance.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  });
}

function renderReportsPage() {
  if (!canManage()) return shell(`<div class="panel"><div class="panel-body"><div class="empty">شما به این بخش دسترسی ندارید.</div></div></div>`);
  shell(`<div class="page-head"><div><h1>گزارش‌ها</h1><p>نمایش خلاصهٔ فعالیت مدرسه و کلاس‌ها</p></div></div>
    <section class="cards"><div class="stat-card"><span>کل کلاس‌ها</span><strong>${state.classes.length}</strong></div><div class="stat-card"><span>کل کاربران</span><strong>${state.users.length}</strong></div><div class="stat-card"><span>مدرس و اپراتور</span><strong>${state.users.filter((u) => ['teacher', 'operator'].includes(u.role)).length}</strong></div><div class="stat-card"><span>ارائه‌دهنده</span><strong>${state.users.filter((u) => u.role === 'presenter').length}</strong></div></section>
    <div class="panel"><div class="panel-head"><h2>توزیع نقش‌ها</h2></div><div class="panel-body">${state.roles.map((role) => `<div class="member"><div class="member-main"><span class="role-dot" style="background:${esc(role.color)}"></span><span>${esc(role.label)}</span></div><strong>${state.users.filter((u) => u.role === role.key).length}</strong></div>`).join('')}</div></div>`);
}

function renderSettingsPage() {
  shell(`<div class="page-head"><div><h1>تنظیمات</h1><p>محل مدیریت تنظیمات مدرسه</p></div></div>
    <div class="panel"><div class="panel-body"><div class="empty">در نسخهٔ نهایی، تنظیمات مدرسه از پیشخوان وردپرس مدیریت می‌شود. این نسخهٔ مستقل تنظیمات را ذخیره نمی‌کند.</div></div></div>`);
}

/* ---------- room ---------- */

function memberMarkup(member) {
  const role = roleByKey(member.role);
  const mine = state.user && Number(member.id) === Number(state.user.id);
  const manageable = canManage() && !mine && !role.can_manage;
  return `<div class="user-row ${mine ? 'my-user' : ''}" data-member-id="${Number(member.id)}"><span class="role-icon" style="color:${role.color}">${icon('user', 'small')}</span><span class="user-nickname">${esc(member.display_name)}${mine ? ' (شما)' : ''}</span><span class="user-role" style="color:${role.color}">${esc(role.label)}</span>${memberMediaMarkup(member)}${manageable ? `<div class="user-actions"><button type="button" data-room-role="${role.key === 'presenter' ? 'user' : 'presenter'}" data-user-id="${Number(member.id)}">${role.key === 'presenter' ? 'بازگشت به کاربر' : 'ارائه‌دهنده'}</button><button type="button" data-room-permission="mic" data-user-id="${Number(member.id)}">مجوز میکروفون</button><button type="button" data-room-permission="camera" data-user-id="${Number(member.id)}">مجوز دوربین</button><button type="button" data-room-permission="screen" data-user-id="${Number(member.id)}">مجوز اشتراک صفحه</button><button type="button" data-room-kick="${Number(member.id)}">اخراج زمان‌دار</button></div>` : ''}</div>`;
}

function memberMediaMarkup(member) {
  const media = member.mediaState || {};
  const micTitle = media.speaking ? 'در حال صحبت' : 'میکروفون روشن';
  const indicators = `${media.micOn ? `<span class="media-indicator media-active ${media.speaking ? 'media-speaking' : ''}" title="${micTitle}" aria-label="${micTitle}">${icon('mic', 'small')}</span>` : ''}${media.cameraOn ? `<span class="media-indicator media-active" title="دوربین روشن" aria-label="دوربین روشن">${icon('cam', 'small')}</span>` : ''}${media.screenOn ? `<span class="media-indicator media-active" title="اشتراک صفحه روشن" aria-label="اشتراک صفحه روشن">${icon('screen', 'small')}</span>` : ''}`;
  return indicators ? `<span class="user-media-indicators">${indicators}</span>` : '';
}

function fileMarkup(file) {
  const bytes = Number(file.size) || 0;
  const size = bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} مگابایت` : `${Math.max(1, Math.round(bytes / 1024))} کیلوبایت`;
  const extension = String(file.name || '').split('.').pop().slice(0, 8).toUpperCase();
  const fileId = Number(file.id);
  return `<div class="file-row"><button class="file-open" type="button" data-preview-file="${fileId}" aria-label="پیش‌نمایش فایل ${esc(file.name)}"><span class="file-type-icon">${icon('file', 'small')}</span><span class="file-details"><span class="file-name">${esc(file.name)}</span><span class="file-meta">${esc(extension)} <span>·</span> ${size}</span></span></button><span class="file-actions">${canPresent() ? `<button class="file-present" type="button" data-share-file="${fileId}">نمایش برای کلاس</button>` : ''}<a class="file-download" href="${roomUrl(`/api/files/${fileId}`)}" download aria-label="دریافت فایل ${esc(file.name)}">دریافت</a></span></div>`;
}

async function openFilePreview(fileId) {
  const file = state.room?.files?.find((item) => Number(item.id) === Number(fileId));
  if (!file) return;
  const downloadUrl = roomUrl(`/api/files/${Number(file.id)}`);
  const backdrop = showModal(file.name, `<div class="file-preview" id="file-preview-content" role="status">در حال بازکردن فایل...</div><a class="file-preview-download" href="${downloadUrl}" download>دریافت فایل اصلی</a>`);
  backdrop.querySelector('.modal').classList.add('file-preview-modal');
  let objectUrl = '';
  const releasePreview = () => {
    if (!objectUrl) return;
    URL.revokeObjectURL(objectUrl);
    objectUrl = '';
  };
  backdrop.querySelector('#close-modal').addEventListener('click', releasePreview);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) releasePreview();
  });
  try {
    const response = await fetch(downloadUrl, { credentials: 'same-origin' });
    if (!response.ok) throw new Error('بازکردن فایل ممکن نشد');
    const blob = await response.blob();
    if (!backdrop.isConnected) return;
    const contentType = String(response.headers.get('content-type') || file.mime_type || '').split(';')[0].trim().toLowerCase();
    const preview = backdrop.querySelector('#file-preview-content');
    objectUrl = URL.createObjectURL(blob);
    if (/^image\/[a-z0-9.+-]+$/.test(contentType)) {
      preview.outerHTML = `<div class="file-preview"><img src="${objectUrl}" alt="پیش‌نمایش ${esc(file.name)}" /></div>`;
    } else if (contentType === 'application/pdf') {
      preview.outerHTML = `<iframe class="file-preview file-preview-document" src="${objectUrl}" title="پیش‌نمایش ${esc(file.name)}"></iframe>`;
    } else if (/^(audio|video)\/[a-z0-9.+-]+$/.test(contentType)) {
      const mediaTag = contentType.startsWith('audio/') ? 'audio' : 'video';
      preview.outerHTML = `<div class="file-preview file-preview-media"><${mediaTag} src="${objectUrl}" controls playsinline preload="metadata"></${mediaTag}></div>`;
    } else {
      preview.textContent = 'پیش‌نمایش این نوع فایل در مرورگر پشتیبانی نمی‌شود. فایل را دریافت کنید.';
      preview.setAttribute('role', 'status');
      releasePreview();
    }
  } catch (error) {
    if (backdrop.isConnected) backdrop.querySelector('#file-preview-content').textContent = error.message || 'بازکردن فایل ممکن نشد';
  }
}

let presentationLoadSequence = 0;
let presentationObjectUrl = '';

function releasePresentationUrl() {
  if (!presentationObjectUrl) return;
  URL.revokeObjectURL(presentationObjectUrl);
  presentationObjectUrl = '';
}

async function renderStagePresentation() {
  const stage = document.querySelector('#stage-presentation');
  const content = document.querySelector('#stage-presentation-content');
  const name = document.querySelector('#stage-presentation-name');
  if (!stage || !content || !name) return;
  const sequence = ++presentationLoadSequence;
  releasePresentationUrl();
  const file = state.room?.presentation;
  stage.hidden = !file;
  content.replaceChildren();
  name.textContent = file?.name || '';
  updateStage();
  if (!file) return;
  content.textContent = 'در حال بارگذاری محتوای کلاس...';
  try {
    const response = await fetch(roomUrl(`/api/files/${Number(file.id)}`), { credentials: 'same-origin' });
    if (!response.ok) throw new Error('بارگذاری محتوای کلاس ناموفق بود');
    const blob = await response.blob();
    if (sequence !== presentationLoadSequence || !stage.isConnected) return;
    const contentType = String(response.headers.get('content-type') || file.mime_type || '').split(';')[0].trim().toLowerCase();
    const objectUrl = URL.createObjectURL(blob);
    presentationObjectUrl = objectUrl;
    content.replaceChildren();
    if (/^image\/[a-z0-9.+-]+$/.test(contentType)) {
      const image = document.createElement('img');
      image.src = objectUrl;
      image.alt = `محتوای کلاس: ${file.name}`;
      content.append(image);
    } else if (contentType === 'application/pdf') {
      const frame = document.createElement('iframe');
      frame.className = 'stage-document';
      frame.title = `محتوای کلاس: ${file.name}`;
      frame.src = objectUrl;
      content.append(frame);
    } else if (/^(audio|video)\/[a-z0-9.+-]+$/.test(contentType)) {
      const media = document.createElement(contentType.startsWith('audio/') ? 'audio' : 'video');
      media.className = 'stage-media';
      media.src = objectUrl;
      media.controls = true;
      media.playsInline = true;
      media.preload = 'metadata';
      content.append(media);
    } else {
      const message = document.createElement('div');
      message.className = 'stage-file-unsupported';
      message.textContent = 'پیش‌نمایش این نوع فایل در مرورگر پشتیبانی نمی‌شود.';
      const link = document.createElement('a');
      link.href = roomUrl(`/api/files/${Number(file.id)}`);
      link.download = file.name;
      link.textContent = 'دریافت فایل';
      content.append(message, link);
    }
  } catch (error) {
    if (sequence === presentationLoadSequence && stage.isConnected) content.textContent = error.message || 'بارگذاری محتوای کلاس ناموفق بود';
  }
}

async function setClassPresentation(fileId) {
  if (!state.room) return;
  try {
    const result = await api(`/api/room/${state.room.room.id}/presentation`, { method: 'POST', body: JSON.stringify({ fileId }) });
    state.room.presentation = result.presentation;
    renderStagePresentation();
    toast(fileId ? 'فایل برای همهٔ کاربران کلاس نمایش داده شد' : 'نمایش فایل متوقف شد');
  } catch (error) { toast(error.message); }
}

function updateMemberMediaState(payload) {
  const member = state.room?.members.find((item) => Number(item.id) === Number(payload.userId));
  if (!member) return;
  member.mediaState = { micOn: payload.micOn === true, cameraOn: payload.cameraOn === true, screenOn: payload.screenOn === true, speaking: payload.micOn === true && payload.speaking === true };
  const row = document.querySelector(`.user-row[data-member-id="${Number(member.id)}"]`);
  const indicators = row?.querySelector('.user-media-indicators');
  const markup = memberMediaMarkup(member);
  if (indicators && markup) indicators.outerHTML = markup;
  else if (indicators) indicators.remove();
  else if (markup) row?.querySelector('.user-role')?.insertAdjacentHTML('afterend', markup);
}

async function syncLocalMediaState() {
  if (!state.room || !state.user) return;
  const live = (stream, kind) => Boolean(stream?.getTracks().some((track) => track.kind === kind && track.readyState === 'live' && track.enabled));
  const mediaState = {
    userId: Number(state.user.id),
    micOn: live(state.tools.get('mic-tool'), 'audio'),
    cameraOn: live(state.tools.get('camera-tool'), 'video'),
    screenOn: live(state.screenStream, 'video'),
    speaking: Boolean(state.voiceMonitor?.speaking && live(state.tools.get('mic-tool'), 'audio'))
  };
  updateMemberMediaState(mediaState);
  try {
    await api(`/api/room/${state.room.room.id}/media-state`, { method: 'POST', body: JSON.stringify(mediaState) });
  } catch (error) { toast(error.message); }
}

function updateRoomFiles() {
  const room = state.room;
  const block = document.querySelector('#files-block');
  const list = document.querySelector('#files-list');
  const count = document.querySelector('#files-count');
  if (!room || !block || !list) return;
  room.files ||= [];
  block.style.display = '';
  if (count) count.textContent = String(room.files.length);
  list.innerHTML = room.files.length ? room.files.map(fileMarkup).join('') : '<div class="files-empty">فایل آموزشی هنوز بارگذاری نشده است.</div>';
}

function addRoomFile(file) {
  state.room.files ||= [];
  if (state.room.files.some((item) => Number(item.id) === Number(file.id))) return false;
  state.room.files.unshift(file);
  updateRoomFiles();
  return true;
}

function messageMarkup(message) {
  const role = roleByKey(message.role);
  const mine = state.user && Number(message.user_id) === Number(state.user.id);
  const privateMessage = Number(message.private_to) > 0;
  return `<div class="chat-msg-wrapper"><div class="chat-msg ${mine ? 'my-chat-msg' : 'user-chat-msg'}"><div class="message-header"><span class="chat-user-icon" style="color:${role.color}">${icon('user', 'small')}</span><span class="username">${esc(message.display_name)}</span>${privateMessage ? '<span class="chat-private-label">خصوصی</span>' : ''}<span class="message-time">${formatTime(message.created_at)}</span></div><div class="text">${esc(message.text)}</div></div></div>`;
}

function visibleChatMessages() {
  const targetId = Number(state.chatTargetId);
  const myId = Number(state.user?.id);
  return (state.room?.messages || []).filter((message) => {
    const recipientId = Number(message.private_to) || null;
    if (!targetId) return !recipientId;
    return recipientId && ((Number(message.user_id) === myId && recipientId === targetId) || (Number(message.user_id) === targetId && recipientId === myId));
  });
}

function renderChatMessages(scrollToBottom = false) {
  const box = document.querySelector('#chat-messages');
  if (!box) return;
  box.innerHTML = visibleChatMessages().map(messageMarkup).join('');
  if (scrollToBottom) box.scrollTop = box.scrollHeight;
}

function renderRoom() {
  const room = state.room;
  app.innerHTML = `<div class="room-page" id="page_room">
    <header>
      <div class="room-name">
        <span class="brand-mark small"><img src="${brandLogoUrl}" alt="لوگوی کلاس‌یار" /></span>
        <span id="owner_name">${esc(room.room.owner_name || '')}</span>
        <span class="room-sep">|</span>
        <span id="room_name">${esc(room.room.title)}</span>
      </div>
      <div class="room-header-left">
        <span class="room-timer" id="room-timer" dir="ltr">00:00</span>
        ${state.returnUrl ? '' : `<button class="icon-btn" id="back-panel" title="بازگشت">${icon('grid')}</button>`}
        <button class="icon-btn danger" id="leave-room" title="خروج از اتاق">${icon('exit')}</button>
      </div>
    </header>
    <div class="room-nav">
      <span class="room-chip">${icon('users', 'small')}<span>${room.members.length} کاربر</span></span>
      <span class="room-chip">${icon('chat', 'small')}<span>گفتگوی زنده</span></span>
      <span class="room-chip status-live"><span>در حال برگزاری</span></span>
      <span class="room-chip">${roleTag(room.me.role)}</span>
      ${canManage() ? `<button class="panel-force-toggle" id="force-panels" type="button">${room.room.panels_forced_closed ? 'بازکردن پنل‌ها برای همه' : 'بستن پنل‌ها برای همه'}</button>` : ''}
    </div>
    <div id="workspace">
      <div class="mainbar">
        <div class="block media-block">
          <div class="block-content" id="stage">
            <div class="stage-message" id="stage-message">
              <div class="stage-logo"><img src="${brandLogoUrl}" alt="لوگوی کلاس‌یار" /></div>
              <strong>محیط ارائه محتوا</strong>
              <span>محتوایی که مدرس برای کلاس انتخاب می‌کند اینجا نمایش داده می‌شود.</span>
            </div>
            <div class="stage-presentation" id="stage-presentation" hidden>
              <div class="stage-presentation-header"><span id="stage-presentation-name"></span>${canPresent() ? '<button id="clear-presentation" type="button">توقف نمایش</button>' : ''}</div>
              <div class="stage-presentation-content" id="stage-presentation-content" aria-live="polite"></div>
            </div>
            <video class="stage-video" id="stage-video" autoplay playsinline></video>
            <div class="remote-videos" id="remote-videos"></div>
            <div class="audio-playback-notice" id="audio-playback-notice" role="status" aria-live="polite" hidden><span>مرورگر پخش صدای کلاس را متوقف کرده است.</span><button id="enable-remote-audio" type="button">فعال‌کردن صدای کلاس</button></div>
            <div class="board" id="board">
              <div class="board-tools">
                ${canPresent() ? `<div class="board-tool-group" role="toolbar" aria-label="ابزارهای تخته">
                  <button type="button" id="board-pen-tool" class="board-tool-active" data-board-tool="pen">قلم</button>
                  <button type="button" id="board-text-tool" data-board-tool="text">متن</button>
                  <label class="board-color-label" title="رنگ قلم"><input id="board-color" type="color" value="#243449" aria-label="رنگ قلم" /></label>
                </div>` : ''}
                <div class="board-action-group">${canPresent() ? '<button type="button" id="clear-board">پاک کردن</button>' : ''}<button type="button" id="close-board">بستن</button></div>
              </div>
              ${canPresent() ? `<form class="board-text-editor" id="board-text-editor" hidden>
                <textarea id="board-text-input" rows="2" maxlength="500" placeholder="متن روی تخته..." aria-label="متن روی تخته"></textarea>
                <div><button type="submit">افزودن متن</button><button type="button" id="board-text-cancel">لغو</button></div>
              </form>` : ''}
              <canvas id="board-canvas"></canvas>
            </div>
          </div>
        </div>
        <div class="toolbar-row">
          <div id="toolbar">
            <button class="btn-toggle" id="mic-tool" title="${canUseRoomPermission('mic') ? 'میکروفون' : 'نیازمند مجوز مدرس'}" ${canUseRoomPermission('mic') ? '' : 'disabled'}>${icon('mic', 'icon-on')}${icon('mic-off', 'icon-off')}</button>
            <div class="camera-control"><button class="btn-toggle" id="camera-tool" title="${canUseRoomPermission('camera') ? 'وبکم' : 'نیازمند مجوز مدرس'}" ${canUseRoomPermission('camera') ? '' : 'disabled'}>${icon('cam', 'icon-on')}${icon('cam-off', 'icon-off')}</button><label class="quality-control"><span>کیفیت</span><select id="camera-quality" aria-label="کیفیت ارسال دوربین" ${canUseRoomPermission('camera') ? '' : 'disabled'}><option value="144" ${state.videoQuality === '144' ? 'selected' : ''}>144p</option><option value="360" ${state.videoQuality === '360' ? 'selected' : ''}>360p</option><option value="480" ${state.videoQuality === '480' ? 'selected' : ''}>480p</option><option value="720" ${state.videoQuality === '720' ? 'selected' : ''}>720p</option><option value="1080" ${state.videoQuality === '1080' ? 'selected' : ''}>1080p</option></select></label></div>
            <button class="btn-toggle" id="screen-tool" title="${canUseRoomPermission('screen') ? 'اشتراک صفحه' : 'نیازمند مجوز مدرس'}" ${canUseRoomPermission('screen') ? '' : 'disabled'}>${icon('screen')}</button>
            <button class="btn-toggle" id="board-tool" title="تخته سفید">${icon('pen')}</button>
            ${canPresent() ? `<button id="file-tool" title="افزودن فایل">${icon('file')}</button>` : ''}
          </div>
          <div id="app_menu">
            <button id="attendance-tool" title="ثبت حضور">${icon('clock')}</button>
            ${canManage() ? `<button class="leave" id="end-room" title="پایان کلاس">${icon('exit', 'small')}<span>پایان کلاس</span></button>` : ''}
          </div>
        </div>
      </div>
      <div class="sidebar">
        <div class="block users ${state.usersOpen ? 'panel-open' : 'panel-closed'}">
          <div class="block-header"><button class="block-toggle" type="button" id="users-toggle" aria-expanded="${state.usersOpen}" ${room.room.panels_forced_closed ? 'disabled' : ''}>${icon('users', 'small')}<span>کاربران</span><span class="users-count">${room.members.length}</span><span class="toggle-mark" aria-hidden="true">${state.usersOpen ? '−' : '+'}</span></button></div>
          <div class="block-content" id="users-list" ${state.usersOpen ? '' : 'hidden'}>${room.members.map(memberMarkup).join('')}</div>
        </div>
        <div class="block files-block" id="files-block">
          <div class="block-header"><div class="block-title">${icon('file', 'small')}<span>فایل‌های آموزشی</span></div><span class="files-count" id="files-count">${room.files.length}</span></div>
          <div class="block-content" id="files-list">${room.files.length ? room.files.map(fileMarkup).join('') : '<div class="files-empty">فایل آموزشی هنوز بارگذاری نشده است.</div>'}</div>
        </div>
        <div class="block chat ${state.chatOpen ? 'panel-open' : 'panel-closed'}">
          <div class="block-header"><button class="block-toggle" type="button" id="chat-toggle" aria-expanded="${state.chatOpen}" ${room.room.panels_forced_closed ? 'disabled' : ''}>${icon('chat', 'small')}<span>گفتگو</span><span class="toggle-mark" aria-hidden="true">${state.chatOpen ? '−' : '+'}</span></button></div>
          <div class="chat-panel-content" ${state.chatOpen ? '' : 'hidden'}>
            <div class="chat-controls">${canManage() ? `<label class="chat-mode-label"><span>نوع گفتگو</span><select id="chat-mode" aria-label="نوع گفتگو"><option value="open" ${room.room.chat_mode !== 'public' && room.room.chat_mode !== 'off' ? 'selected' : ''}>عمومی و خصوصی</option><option value="public" ${room.room.chat_mode === 'public' ? 'selected' : ''}>فقط عمومی</option><option value="off" ${room.room.chat_mode === 'off' ? 'selected' : ''}>غیرفعال</option></select></label>` : ''}<label class="chat-recipient-label"><span class="sr-only">گیرندهٔ گفتگو</span><select id="chat-recipient" aria-label="گیرندهٔ گفتگو"><option value="">گفتگوی عمومی</option>${room.members.filter((member) => Number(member.id) !== Number(state.user.id)).map((member) => `<option value="${Number(member.id)}">خصوصی با ${esc(member.display_name)}</option>`).join('')}</select></label></div>
          <div class="message-box">
            <div class="message-box-content" id="chat-messages">${visibleChatMessages().map(messageMarkup).join('')}</div>
            <div class="commands-box"><div class="editor-wrapper"><div class="chat-editor" id="chat-input" contenteditable="true" data-placeholder="پیام خود را بنویسید..."></div><button id="chat-send" title="ارسال">${icon('send', 'small')}</button></div></div>
          </div></div>
        </div>
      </div>
    </div>
  </div>`;
  bindRoom();
  setupBoard();
  connectStream();
  renderStagePresentation();
  startRoomTimer();
  const chatBox = document.querySelector('#chat-messages');
  chatBox.scrollTop = chatBox.scrollHeight;
}

function bindRoom() {
  document.querySelector('#leave-room').addEventListener('click', closeRoom);
  document.querySelector('#back-panel')?.addEventListener('click', closeRoom);
  document.querySelector('#end-room')?.addEventListener('click', endRoom);
  document.querySelector('#users-list').addEventListener('click', handleMemberAction);
  document.querySelector('#files-list').addEventListener('click', (event) => {
    const shareButton = event.target.closest('[data-share-file]');
    if (shareButton) {
      setClassPresentation(Number(shareButton.dataset.shareFile));
      return;
    }
    const button = event.target.closest('[data-preview-file]');
    if (button) openFilePreview(Number(button.dataset.previewFile));
  });
  document.querySelector('#stage').addEventListener('click', (event) => {
    if (event.target.closest('#clear-presentation')) setClassPresentation(null);
  });
  document.querySelector('#users-toggle').addEventListener('click', () => setPanelOpen('users', !state.usersOpen));
  document.querySelector('#chat-toggle').addEventListener('click', () => setPanelOpen('chat', !state.chatOpen));
  document.querySelector('#force-panels')?.addEventListener('click', async () => {
    const forcedClosed = Number(state.room.room.panels_forced_closed) !== 1;
    try {
      const result = await api(`/api/room/${state.room.room.id}/panel-layout`, { method: 'POST', body: JSON.stringify({ forcedClosed }) });
      applyPanelLayout(result.forcedClosed);
    } catch (error) { toast(error.message); }
  });
  document.querySelector('#chat-send').addEventListener('click', sendChat);
  document.querySelector('#chat-mode')?.addEventListener('change', async (event) => {
    try {
      const result = await api(`/api/room/${state.room.room.id}/chat-mode`, { method: 'POST', body: JSON.stringify({ mode: event.currentTarget.value }) });
      applyChatMode(result.mode);
    } catch (error) { event.currentTarget.value = state.room.room.chat_mode || 'open'; toast(error.message); }
  });
  document.querySelector('#enable-remote-audio').addEventListener('click', unlockRemoteAudio);
  document.querySelector('#chat-recipient').addEventListener('change', (event) => {
    state.chatTargetId = event.currentTarget.value || null;
    document.querySelector('#chat-input').dataset.placeholder = state.chatTargetId ? 'پیام خصوصی را بنویسید...' : 'پیام خود را بنویسید...';
    renderChatMessages(true);
  });
  applyChatMode(state.room.room.chat_mode || 'open');
  const chatInput = document.querySelector('#chat-input');
  chatInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendChat(); }
  });
  chatInput.addEventListener('paste', (event) => {
    event.preventDefault();
    const text = event.clipboardData?.getData('text/plain') || '';
    document.execCommand('insertText', false, text);
  });
  document.querySelector('#mic-tool').addEventListener('click', () => toggleMedia('mic-tool', 'audio'));
  document.querySelector('#camera-tool').addEventListener('click', () => toggleMedia('camera-tool', 'video'));
  document.querySelector('#camera-quality').addEventListener('change', changeCameraQuality);
  document.querySelector('#screen-tool').addEventListener('click', toggleScreen);
  document.querySelector('#board-tool').addEventListener('click', () => {
    const board = document.querySelector('#board');
    const button = document.querySelector('#board-tool');
    const open = board.style.display === 'block';
    board.style.display = open ? 'none' : 'block';
    button.classList.toggle('btn-on', !open);
    if (!open) resizeCanvas();
  });
  document.querySelector('#file-tool')?.addEventListener('click', () => openModal('file'));
  document.querySelector('#attendance-tool').addEventListener('click', async () => {
    try { await api(`/api/room/${state.room.room.id}/attendance`, { method: 'POST', body: '{}' }); toast('حضور شما ثبت شد'); }
    catch (error) { toast(error.message); }
  });
}

async function refreshCurrentRoom() {
  if (!state.room) return;
  const room = await api(`/api/room/${state.room.room.id}`);
  room.attendance = state.room.attendance || [];
  state.room = room;
  render();
}

async function handleMemberAction(event) {
  const button = event.target.closest('button[data-user-id], button[data-room-kick]');
  if (!button) return;
  const classId = state.room.room.id;
  try {
    if (button.dataset.roomRole) {
      await api(`/api/room/${classId}/roles`, { method: 'POST', body: JSON.stringify({ userId: Number(button.dataset.userId), role: button.dataset.roomRole }) });
      toast(button.dataset.roomRole === 'presenter' ? 'دسترسی ارائه‌دهندگی موقت شد' : 'نقش کاربر به حالت اصلی برگشت');
      await refreshCurrentRoom();
    } else if (button.dataset.roomPermission) {
      await api(`/api/room/${classId}/permissions`, { method: 'POST', body: JSON.stringify({ userId: Number(button.dataset.userId), permission: button.dataset.roomPermission }) });
      toast('درخواست مجوز برای تأیید کاربر ارسال شد');
    } else if (button.dataset.roomKick) {
      const name = button.closest('.user-row')?.querySelector('.user-nickname')?.textContent || 'کاربر';
      openModal('kick', { userId: Number(button.dataset.roomKick), name });
    }
  } catch (error) { toast(error.message); }
}

async function endRoom() {
  if (!state.room || !confirm('کلاس برای همه پایان یابد؟')) return;
  state.endingRoom = true;
  try {
    await api(`/api/room/${state.room.room.id}/end`, { method: 'POST', body: '{}' });
    await closeRoom();
  } catch (error) { state.endingRoom = false; toast(error.message); }
}

async function sendChat() {
  const input = document.querySelector('#chat-input');
  if (!input) return;
  if (state.room?.room.chat_mode === 'off') return toast('گفتگو توسط مدرس غیرفعال شده است');
  if (state.room?.room.chat_mode === 'public' && state.chatTargetId) return toast('ارسال پیام خصوصی در این کلاس غیرفعال است');
  const text = input.innerText.replace(/​/g, '').trim();
  if (!text) return;
  try {
    await api(`/api/room/${state.room.room.id}/messages`, { method: 'POST', body: JSON.stringify({ text, privateTo: state.chatTargetId ? Number(state.chatTargetId) : null }) });
    input.innerHTML = '';
  } catch (error) { toast(error.message); }
}

function applyChatMode(mode) {
  if (!state.room) return;
  state.room.room.chat_mode = ['open', 'public', 'off'].includes(mode) ? mode : 'open';
  const recipient = document.querySelector('#chat-recipient');
  const recipientLabel = document.querySelector('.chat-recipient-label');
  const input = document.querySelector('#chat-input');
  const send = document.querySelector('#chat-send');
  const disabled = state.room.room.chat_mode === 'off';
  if (state.room.room.chat_mode !== 'open') state.chatTargetId = null;
  if (recipient) { recipient.value = ''; recipient.disabled = disabled || state.room.room.chat_mode === 'public'; }
  if (recipientLabel) recipientLabel.hidden = state.room.room.chat_mode !== 'open';
  if (input) { input.contentEditable = String(!disabled); input.dataset.placeholder = disabled ? 'گفتگو توسط مدرس غیرفعال شده است' : 'پیام خود را بنویسید...'; }
  if (send) send.disabled = disabled;
}

function setPanelOpen(panel, isOpen) {
  state[`${panel}Open`] = isOpen;
  const selector = panel === 'users' ? '#users-list' : '.chat-panel-content';
  const content = document.querySelector(selector);
  const toggle = document.querySelector(`#${panel}-toggle`);
  const mark = document.querySelector(`.${panel} .toggle-mark`);
  const block = document.querySelector(`.block.${panel}`);
  if (content) content.hidden = !isOpen;
  if (toggle) toggle.setAttribute('aria-expanded', String(isOpen));
  if (mark) mark.textContent = isOpen ? '−' : '+';
  block?.classList.toggle('panel-open', isOpen);
  block?.classList.toggle('panel-closed', !isOpen);
}

function applyPanelLayout(forcedClosed) {
  if (!state.room) return;
  const closed = Boolean(forcedClosed);
  state.room.room.panels_forced_closed = closed ? 1 : 0;
  setPanelOpen('users', !closed);
  setPanelOpen('chat', !closed);
  for (const id of ['users-toggle', 'chat-toggle']) {
    const toggle = document.querySelector(`#${id}`);
    if (toggle) toggle.disabled = closed;
  }
  const forceButton = document.querySelector('#force-panels');
  if (forceButton) forceButton.textContent = closed ? 'بازکردن پنل‌ها برای همه' : 'بستن پنل‌ها برای همه';
}

function ensurePeerConnection(peerId) {
  if (state.peers.has(peerId)) return state.peers.get(peerId);
  if (!window.RTCPeerConnection || !state.room) throw new Error('مرورگر از WebRTC پشتیبانی نمی‌کند');
  const connection = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 4 });
  const entry = { connection, makingOffer: false, ignoreOffer: false, polite: Number(state.user.id) > peerId, mediaElements: new Map(), pendingCandidates: [] };
  state.peers.set(peerId, entry);
  for (const stream of [...state.tools.values(), state.screenStream].filter(Boolean)) addLocalTracks(entry, stream);
  connection.onnegotiationneeded = async () => {
    try {
      entry.makingOffer = true;
      await connection.setLocalDescription();
      await sendSignal(peerId, { description: connection.localDescription });
    } catch (error) { toast(`ارتباط رسانه‌ای برقرار نشد: ${error.message}`); }
    finally { entry.makingOffer = false; }
  };
  connection.onicecandidate = (event) => {
    if (event.candidate) sendSignal(peerId, { candidate: event.candidate }).catch(() => {});
  };
  connection.ontrack = (event) => {
    const stream = event.streams[0] || new MediaStream([event.track]);
    const host = document.querySelector('#remote-videos');
    if (!host || entry.mediaElements.has(stream.id)) return;
    const hasVideo = stream.getVideoTracks().length > 0;
    const media = document.createElement(hasVideo ? 'video' : 'audio');
    media.className = hasVideo ? 'remote-video' : 'remote-audio';
    media.autoplay = true;
    if (hasVideo) media.playsInline = true;
    media.title = state.room.members.find((member) => Number(member.id) === peerId)?.display_name || 'کاربر کلاس';
    media.srcObject = stream;
    host.append(media);
    entry.mediaElements.set(stream.id, media);
    media.play().catch(() => showAudioPlaybackPrompt());
    const updateMediaVisibility = () => {
      const activeTracks = stream.getTracks().some((track) => track.readyState === 'live' && !track.muted);
      media.style.display = activeTracks ? '' : 'none';
    };
    for (const track of stream.getTracks()) {
      track.addEventListener('mute', updateMediaVisibility);
      track.addEventListener('unmute', updateMediaVisibility);
      track.addEventListener('ended', updateMediaVisibility);
    }
    stream.addEventListener('removetrack', () => {
      if (!stream.getTracks().length) {
        media.remove();
        entry.mediaElements.delete(stream.id);
      }
    });
  };
  connection.onconnectionstatechange = () => {
    if (connection.connectionState === 'closed') closePeerConnection(peerId);
    if (connection.connectionState === 'failed') {
      setTimeout(() => {
        if (connection.connectionState === 'failed') closePeerConnection(peerId);
      }, 10000);
    }
  };
  connection.oniceconnectionstatechange = () => {
    if (connection.iceConnectionState === 'failed' && !entry.iceRestarted) {
      entry.iceRestarted = true;
      connection.restartIce();
    }
  };
  return entry;
}

function addLocalTracks(entry, stream) {
  for (const track of stream.getTracks()) {
    if (!entry.connection.getSenders().some((sender) => sender.track?.id === track.id)) entry.connection.addTrack(track, stream);
  }
}

function removeLocalTracks(stream) {
  for (const entry of state.peers.values()) {
    for (const sender of entry.connection.getSenders()) {
      if (stream.getTracks().some((track) => sender.track?.id === track.id)) sender.replaceTrack(null).catch(() => {});
    }
  }
}

function closePeerConnection(peerId) {
  const entry = state.peers.get(peerId);
  if (!entry) return;
  entry.connection.close();
  for (const media of entry.mediaElements.values()) media.remove();
  state.peers.delete(peerId);
}

function showAudioPlaybackPrompt() {
  state.audioPlaybackBlocked = true;
  const notice = document.querySelector('#audio-playback-notice');
  if (notice) notice.hidden = false;
}

async function unlockRemoteAudio() {
  const mediaElements = [...document.querySelectorAll('#remote-videos audio, #remote-videos video')];
  const results = await Promise.allSettled(mediaElements.map((media) => media.play()));
  const blocked = results.some((result) => result.status === 'rejected');
  state.audioPlaybackBlocked = blocked;
  const notice = document.querySelector('#audio-playback-notice');
  if (notice) notice.hidden = !blocked;
  if (blocked) toast('صدای کلاس هنوز مسدود است؛ تنظیم صدای مرورگر و دستگاه را بررسی کنید.');
}

function stopVoiceActivityMonitor() {
  const monitor = state.voiceMonitor;
  if (!monitor) return;
  cancelAnimationFrame(monitor.frame);
  try { monitor.source.disconnect(); monitor.analyser.disconnect(); } catch {}
  monitor.context.close().catch(() => {});
  state.voiceMonitor = null;
}

function startVoiceActivityMonitor(stream) {
  stopVoiceActivityMonitor();
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  try {
    const context = new AudioContextClass();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    const source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const monitor = { context, analyser, source, samples, speaking: false, loudSince: 0, quietSince: 0, lastCheck: 0, frame: 0 };
    state.voiceMonitor = monitor;
    const inspect = (now) => {
      if (state.voiceMonitor !== monitor || !stream.getAudioTracks().some((track) => track.readyState === 'live' && track.enabled)) return;
      monitor.frame = requestAnimationFrame(inspect);
      if (now - monitor.lastCheck < 90) return;
      monitor.lastCheck = now;
      analyser.getFloatTimeDomainData(samples);
      let energy = 0;
      for (const sample of samples) energy += sample * sample;
      const level = Math.sqrt(energy / samples.length);
      if (level > 0.035) {
        monitor.quietSince = 0;
        monitor.loudSince ||= now;
        if (!monitor.speaking && now - monitor.loudSince >= 120) {
          monitor.speaking = true;
          syncLocalMediaState();
        }
      } else if (level < 0.018) {
        monitor.loudSince = 0;
        monitor.quietSince ||= now;
        if (monitor.speaking && now - monitor.quietSince >= 320) {
          monitor.speaking = false;
          syncLocalMediaState();
        }
      } else {
        monitor.loudSince = 0;
        monitor.quietSince = 0;
      }
    };
    monitor.frame = requestAnimationFrame(inspect);
    context.resume().catch(() => {});
  } catch {}
}

async function sendSignal(peerId, payload) {
  if (!state.room) return;
  await api(`/api/room/${state.room.room.id}/signals`, { method: 'POST', body: JSON.stringify({ toId: peerId, payload }) });
}

async function receiveSignal(peerId, payload) {
  const entry = ensurePeerConnection(peerId);
  const connection = entry.connection;
  if (payload.description) {
    const description = payload.description;
    const offerCollision = description.type === 'offer' && (entry.makingOffer || connection.signalingState !== 'stable');
    entry.ignoreOffer = !entry.polite && offerCollision;
    if (entry.ignoreOffer) return;
    if (offerCollision && entry.polite) await connection.setLocalDescription({ type: 'rollback' });
    await connection.setRemoteDescription(description);
    for (const candidate of entry.pendingCandidates.splice(0)) await connection.addIceCandidate(candidate);
    if (description.type === 'offer') {
      await connection.setLocalDescription();
      await sendSignal(peerId, { description: connection.localDescription });
    }
  } else if (payload.candidate && !entry.ignoreOffer) {
    if (!connection.remoteDescription) entry.pendingCandidates.push(payload.candidate);
    else {
      try { await connection.addIceCandidate(payload.candidate); } catch (error) { if (!entry.ignoreOffer) throw error; }
    }
  }
}

function connectStream() {
  if (state.eventSource) state.eventSource.close();
  state.eventSource = new EventSource(roomUrl(`/api/room/${state.room.room.id}/events`));
  state.eventSource.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    state.room.messages.push(message);
    const visible = visibleChatMessages().some((current) => Number(current.id) === Number(message.id));
    if (visible) renderChatMessages(true);
  });
  state.eventSource.addEventListener('file', (event) => {
    const file = JSON.parse(event.data);
    if (addRoomFile(file)) toast('فایل جدید به کلاس اضافه شد');
  });
  state.eventSource.addEventListener('presentation', (event) => {
    state.room.presentation = JSON.parse(event.data).file;
    renderStagePresentation();
  });
  state.eventSource.addEventListener('chat-mode', (event) => applyChatMode(JSON.parse(event.data).mode));
  state.eventSource.addEventListener('panel-layout', (event) => applyPanelLayout(JSON.parse(event.data).forcedClosed));
  state.eventSource.addEventListener('media-state', (event) => updateMemberMediaState(JSON.parse(event.data)));
  state.eventSource.addEventListener('attendance', (event) => {
    const item = JSON.parse(event.data);
    state.room.attendance ||= [];
    const index = state.room.attendance.findIndex((current) => current.id === item.id);
    if (index >= 0) state.room.attendance[index] = item;
    else state.room.attendance.push(item);
  });
  state.eventSource.addEventListener('whiteboard', (event) => {
    applyWhiteboardEvent(JSON.parse(event.data));
  });
  state.eventSource.addEventListener('presence', (event) => {
    const { userId } = JSON.parse(event.data);
    if (Number(userId) !== Number(state.user.id)) ensurePeerConnection(Number(userId));
  });
  state.eventSource.addEventListener('offline', (event) => {
    const userId = Number(JSON.parse(event.data).userId);
    closePeerConnection(userId);
    updateMemberMediaState({ userId, micOn: false, cameraOn: false, screenOn: false });
  });
  state.eventSource.addEventListener('signal', (event) => {
    const signal = JSON.parse(event.data);
    receiveSignal(Number(signal.fromId), signal.payload).catch((error) => toast(error.message));
  });
  state.eventSource.addEventListener('permission-request', async (event) => {
    const request = JSON.parse(event.data);
    const labels = { mic: 'میکروفون', camera: 'دوربین', screen: 'اشتراک صفحه' };
    const accepted = confirm(`${request.requestedBy} می‌خواهد مجوز ${labels[request.permission]} را برای شما فعال کند. موافقید؟`);
    try {
      await api(`/api/room/${state.room.room.id}/permissions/respond`, { method: 'POST', body: JSON.stringify({ permission: request.permission, accepted }) });
      if (accepted) toast(`مجوز ${labels[request.permission]} فعال شد`);
      await refreshCurrentRoom();
    } catch (error) { toast(error.message); }
  });
  state.eventSource.addEventListener('permission-result', (event) => {
    const result = JSON.parse(event.data);
    const label = { mic: 'میکروفون', camera: 'دوربین', screen: 'اشتراک صفحه' }[result.permission];
    toast(result.status === 'granted' ? `درخواست ${label} پذیرفته شد` : `درخواست ${label} رد شد`);
  });
  state.eventSource.addEventListener('permission', () => refreshCurrentRoom().catch((error) => toast(error.message)));
  state.eventSource.addEventListener('role', () => refreshCurrentRoom().catch((error) => toast(error.message)));
  state.eventSource.addEventListener('kick', async () => {
    toast('مدرس شما را برای مدت تعیین‌شده از کلاس خارج کرد');
    await closeRoom();
  });
  state.eventSource.addEventListener('ended', async () => {
    if (state.endingRoom) return;
    toast('کلاس توسط مدرس پایان یافت');
    await closeRoom();
  });
}

async function openRoom(id) {
  try {
    try {
      const iceConfig = await api('/api/ice-servers');
      if (Array.isArray(iceConfig.iceServers) && iceConfig.iceServers.length) iceServers = iceConfig.iceServers;
    } catch {}
    const room = await api(`/api/room/${id}`);
    const attendance = await api(`/api/room/${id}/attendance`, { method: 'POST', body: '{}' });
    room.attendance ||= [];
    if (!room.attendance.some((item) => item.id === attendance.id)) room.attendance.unshift(attendance);
    room.whiteboardEvents ||= [];
    state.room = room;
    const forcedClosed = Number(room.room.panels_forced_closed) === 1;
    state.usersOpen = !forcedClosed;
    state.chatOpen = !forcedClosed;
    state.roomStartedAt = Date.now();
    render();
  } catch (error) { toast(error.message); }
}

function stopRoomMedia() {
  stopVoiceActivityMonitor();
  for (const peerId of [...state.peers.keys()]) closePeerConnection(peerId);
  for (const stream of state.tools.values()) stream.getTracks().forEach((track) => track.stop());
  state.tools.clear();
  state.screenStream?.getTracks().forEach((track) => track.stop());
  state.screenStream = null;
  if (state.boardResizeHandler) window.removeEventListener('resize', state.boardResizeHandler);
  state.boardResizeHandler = null;
}

async function closeRoom() {
  const classId = state.room?.room.id;
  if (classId) {
    try { await api(`/api/room/${classId}/attendance`, { method: 'DELETE' }); } catch {}
  }
  if (state.eventSource) { state.eventSource.close(); state.eventSource = null; }
  if (state.timer) { clearInterval(state.timer); state.timer = null; }
  stopRoomMedia();
  state.room = null;
  state.canvasCtx = null;
  if (state.returnUrl) { window.location.assign(state.returnUrl); return; }
  try { if (state.user) await loadAll(); } catch {}
  render();
}

function startRoomTimer() {
  if (state.timer) clearInterval(state.timer);
  const tick = () => {
    const el = document.querySelector('#room-timer');
    if (!el) return;
    const seconds = Math.max(0, Math.floor((Date.now() - (state.roomStartedAt || Date.now())) / 1000));
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    el.textContent = `${h > 0 ? `${String(h).padStart(2, '0')}:` : ''}${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };
  tick();
  state.timer = setInterval(tick, 1000);
}

function updateStage() {
  const video = document.querySelector('#stage-video');
  const message = document.querySelector('#stage-message');
  if (!video || !message) return;
  if (state.room?.presentation) {
    video.style.display = 'none';
    message.style.display = 'none';
    return;
  }
  const camera = state.tools.get('camera-tool');
  const liveCam = camera?.getVideoTracks().some((track) => track.readyState === 'live');
  const liveScreen = state.screenStream?.getVideoTracks().some((track) => track.readyState === 'live');
  if (liveScreen) video.srcObject = state.screenStream;
  else if (liveCam) video.srcObject = camera;
  const show = Boolean(liveCam || liveScreen);
  video.style.display = show ? 'block' : 'none';
  message.style.display = show ? 'none' : '';
}

async function toggleMedia(buttonId, kind) {
  const button = document.querySelector(`#${buttonId}`);
  if (!button) return;
  if (button.classList.contains('btn-on')) {
    const stream = state.tools.get(buttonId);
    if (stream) {
      if (kind === 'audio') stopVoiceActivityMonitor();
      removeLocalTracks(stream);
      stream.getTracks().forEach((track) => track.stop());
    }
    state.tools.delete(buttonId);
    button.classList.remove('btn-on');
    updateStage();
    syncLocalMediaState();
    return;
  }
  try {
    let stream;
    if (kind === 'video') {
      const presets = [1080, 720, 480, 360, 144].filter((quality) => quality <= Number(state.videoQuality));
      let lastError;
      for (const quality of presets) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: cameraConstraints(quality), audio: false });
          break;
        } catch (error) {
          lastError = error;
          if (error.name !== 'OverconstrainedError' && error.name !== 'ConstraintNotSatisfiedError') throw error;
        }
      }
      if (!stream) throw lastError || new Error('دوربین در دسترس نیست');
    } else stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (kind === 'audio') {
      startVoiceActivityMonitor(stream);
      for (const track of stream.getAudioTracks()) track.addEventListener('ended', () => {
        if (state.tools.get(buttonId) !== stream) return;
        stopVoiceActivityMonitor();
        state.tools.delete(buttonId);
        button.classList.remove('btn-on');
        syncLocalMediaState();
      });
    }
    if (kind === 'video') {
      const actualQuality = qualityFromSettings(stream.getVideoTracks()[0].getSettings());
      const requestedQuality = Number(state.videoQuality);
      state.videoQuality = String(actualQuality);
      const selector = document.querySelector('#camera-quality');
      if (selector) selector.value = state.videoQuality;
      if (actualQuality < requestedQuality) toast(`کیفیت درخواستی پشتیبانی نشد؛ کیفیت دوربین به بهترین مقدار موجود، ${actualQuality}p، تنظیم شد.`, 5000);
    }
    state.tools.set(buttonId, stream);
    for (const entry of state.peers.values()) addLocalTracks(entry, stream);
    button.classList.add('btn-on');
    toast(kind === 'audio' ? 'میکروفون فعال شد' : 'وبکم فعال شد');
    updateStage();
    syncLocalMediaState();
  } catch { toast('دسترسی دستگاه در مرورگر داده نشد'); }
}

function cameraConstraints(quality) {
  const presets = {
    144: { width: 256, height: 144 },
    360: { width: 640, height: 360 },
    480: { width: 854, height: 480 },
    720: { width: 1280, height: 720 },
    1080: { width: 1920, height: 1080 }
  };
  const preset = presets[quality] || presets[720];
  return { width: { ideal: preset.width, max: preset.width }, height: { ideal: preset.height, max: preset.height }, frameRate: { ideal: 24, max: 30 } };
}

function qualityFromSettings(settings) {
  const height = Number(settings?.height) || 0;
  if (height >= 1000) return 1080;
  if (height >= 700) return 720;
  if (height >= 460) return 480;
  if (height >= 340) return 360;
  return 144;
}

async function changeCameraQuality(event) {
  const select = event.currentTarget;
  const previous = state.videoQuality;
  state.videoQuality = select.value;
  const track = state.tools.get('camera-tool')?.getVideoTracks()[0];
  if (!track) return;
  const requestedQuality = Number(state.videoQuality);
  const presets = [1080, 720, 480, 360, 144].filter((quality) => quality <= requestedQuality);
  let actualQuality = 0;
  for (const quality of presets) {
    try {
      await track.applyConstraints(cameraConstraints(quality));
      actualQuality = qualityFromSettings(track.getSettings());
      break;
    } catch {}
  }
  if (!actualQuality) {
    state.videoQuality = previous;
    select.value = previous;
    toast('تغییر کیفیت دوربین انجام نشد؛ تنظیم قبلی حفظ شد.', 5000);
    return;
  }
  state.videoQuality = String(actualQuality);
  select.value = state.videoQuality;
  if (actualQuality < requestedQuality) toast(`کیفیت درخواستی پشتیبانی نشد؛ کیفیت دوربین به بهترین مقدار موجود، ${actualQuality}p، تنظیم شد.`, 5000);
  else toast(`کیفیت ارسال دوربین روی ${actualQuality}p تنظیم شد`);
}

async function toggleScreen() {
  const button = document.querySelector('#screen-tool');
  if (!button) return;
  if (button.classList.contains('btn-on')) {
    if (state.screenStream) {
      removeLocalTracks(state.screenStream);
      state.screenStream.getTracks().forEach((track) => track.stop());
    }
    state.screenStream = null;
    button.classList.remove('btn-on');
    updateStage();
    syncLocalMediaState();
    return;
  }
  try {
    state.screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    for (const entry of state.peers.values()) addLocalTracks(entry, state.screenStream);
    button.classList.add('btn-on');
    updateStage();
    syncLocalMediaState();
    state.screenStream.getVideoTracks()[0].addEventListener('ended', () => {
      removeLocalTracks(state.screenStream);
      state.screenStream?.getTracks().forEach((track) => track.stop());
      state.screenStream = null;
      button.classList.remove('btn-on');
      updateStage();
      syncLocalMediaState();
    });
  } catch { toast('اشتراک صفحه لغو شد'); }
}

let drawing = false;
let activeStroke = [];

function setupBoard() {
  const canvas = document.querySelector('#board-canvas');
  if (!canvas) return;
  state.canvasCtx = canvas.getContext('2d');
  canvas.addEventListener('pointerdown', startDraw);
  canvas.addEventListener('pointermove', draw);
  canvas.addEventListener('pointerup', stopDraw);
  canvas.addEventListener('pointerleave', stopDraw);
  canvas.addEventListener('pointercancel', stopDraw);
  if (state.boardResizeHandler) window.removeEventListener('resize', state.boardResizeHandler);
  state.boardResizeHandler = resizeCanvas;
  window.addEventListener('resize', state.boardResizeHandler);
  document.querySelector('#clear-board')?.addEventListener('click', async () => {
    try {
      const saved = await api(`/api/room/${state.room.room.id}/whiteboard`, { method: 'POST', body: JSON.stringify({ type: 'clear', payload: {} }) });
      applyWhiteboardEvent(saved);
    } catch (error) { toast(error.message); }
  });
  document.querySelector('#close-board').addEventListener('click', () => {
    closeBoardTextEditor();
    document.querySelector('#board').style.display = 'none';
    document.querySelector('#board-tool')?.classList.remove('btn-on');
  });
  document.querySelectorAll('[data-board-tool]').forEach((button) => button.addEventListener('click', () => {
    state.boardTool = button.dataset.boardTool;
    document.querySelectorAll('[data-board-tool]').forEach((tool) => tool.classList.toggle('board-tool-active', tool === button));
  }));
  document.querySelector('#board-color')?.addEventListener('input', (event) => { state.boardColor = event.currentTarget.value; });
  document.querySelector('#board-text-cancel')?.addEventListener('click', closeBoardTextEditor);
  document.querySelector('#board-text-editor')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const editor = event.currentTarget;
    const input = document.querySelector('#board-text-input');
    const text = input.value.trim();
    if (!text) return input.focus();
    try {
      await saveWhiteboardEvent('text', { x: Number(editor.dataset.x), y: Number(editor.dataset.y), text, color: state.boardColor, fontSize: 26 });
      closeBoardTextEditor();
    } catch (error) { toast(error.message); }
  });
  document.querySelector('#board-text-input')?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeBoardTextEditor();
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      document.querySelector('#board-text-editor').requestSubmit();
    }
  });
  resizeCanvas();
}

function closeBoardTextEditor() {
  const editor = document.querySelector('#board-text-editor');
  if (!editor) return;
  editor.hidden = true;
  editor.reset();
}

function openBoardTextEditor(point) {
  const editor = document.querySelector('#board-text-editor');
  const board = document.querySelector('#board');
  const input = document.querySelector('#board-text-input');
  if (!editor || !board || !input) return;
  const rect = board.getBoundingClientRect();
  editor.dataset.x = String(Math.max(0, Math.min(1, point.nx)));
  editor.dataset.y = String(Math.max(0, Math.min(1, point.ny)));
  editor.style.left = `${Math.max(12, Math.min(point.x, rect.width - 250))}px`;
  editor.style.top = `${Math.max(54, Math.min(point.y, rect.height - 130))}px`;
  editor.hidden = false;
  input.value = '';
  input.focus();
}

async function saveWhiteboardEvent(type, payload) {
  const saved = await api(`/api/room/${state.room.room.id}/whiteboard`, { method: 'POST', body: JSON.stringify({ type, payload }) });
  applyWhiteboardEvent(saved);
  return saved;
}

function resizeCanvas() {
  const canvas = document.querySelector('#board-canvas');
  const ctx = state.canvasCtx;
  if (!canvas || !ctx) return;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, rect.width * devicePixelRatio);
  canvas.height = Math.max(1, rect.height * devicePixelRatio);
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#1d3047';
  ctx.lineWidth = 3;
  for (const item of state.room?.whiteboardEvents || []) drawBoardEvent(item);
}

function boardPoint(event) {
  const rect = event.currentTarget.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  return { x, y, nx: rect.width ? x / rect.width : 0, ny: rect.height ? y / rect.height : 0 };
}

function startDraw(event) {
  if (!state.canvasCtx || !canPresent()) return;
  const point = boardPoint(event);
  if (state.boardTool === 'text') {
    event.preventDefault();
    openBoardTextEditor(point);
    return;
  }
  drawing = true;
  activeStroke = [];
  event.currentTarget.setPointerCapture?.(event.pointerId);
  activeStroke.push({ x: point.nx, y: point.ny });
  state.canvasCtx.strokeStyle = state.boardColor;
  state.canvasCtx.lineWidth = 3;
  state.canvasCtx.beginPath();
  state.canvasCtx.moveTo(point.x, point.y);
}

function draw(event) {
  if (!drawing || !state.canvasCtx) return;
  const point = boardPoint(event);
  activeStroke.push({ x: point.nx, y: point.ny });
  state.canvasCtx.lineTo(point.x, point.y);
  state.canvasCtx.stroke();
}

function stopDraw(event) {
  if (!drawing) return;
  drawing = false;
  if (event?.currentTarget) {
    const point = boardPoint(event);
    activeStroke.push({ x: point.nx, y: point.ny });
  }
  const points = activeStroke;
  activeStroke = [];
  if (!points.length || !state.room) return;
  saveWhiteboardEvent('stroke', { points, color: state.boardColor, width: 3 })
    .catch((error) => toast(error.message));
}

function drawBoardEvent(item) {
  const canvas = document.querySelector('#board-canvas');
  const ctx = state.canvasCtx;
  if (!canvas || !ctx) return;
  const rect = canvas.getBoundingClientRect();
  if (item.type === 'clear') {
    ctx.clearRect(0, 0, rect.width, rect.height);
    return;
  }
  if (item.type === 'text') {
    const text = String(item.payload?.text || '');
    if (!text) return;
    const x = Math.max(0, Math.min(1, Number(item.payload.x) || 0)) * rect.width;
    const y = Math.max(0, Math.min(1, Number(item.payload.y) || 0)) * rect.height;
    const fontSize = Math.max(14, Math.min(48, Number(item.payload.fontSize) || 26));
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.font = `${fontSize}px Estedad-VF, Tahoma, sans-serif`;
    ctx.fillStyle = item.payload.color || '#243449';
    const maxWidth = Math.max(48, x - 20);
    const lines = wrapBoardText(ctx, text, maxWidth);
    lines.forEach((line, index) => ctx.fillText(line, x, y + index * fontSize * 1.45, maxWidth));
    ctx.restore();
    return;
  }
  if (item.type !== 'stroke') return;
  const points = item.payload?.points || [];
  if (!points.length) return;
  ctx.save();
  ctx.strokeStyle = item.payload.color || '#1d3047';
  ctx.lineWidth = Number(item.payload.width) || 3;
  ctx.beginPath();
  ctx.moveTo(points[0].x * rect.width, points[0].y * rect.height);
  for (const point of points.slice(1)) ctx.lineTo(point.x * rect.width, point.y * rect.height);
  if (points.length === 1) ctx.lineTo(points[0].x * rect.width + 0.1, points[0].y * rect.height + 0.1);
  ctx.stroke();
  ctx.restore();
}

function wrapBoardText(ctx, text, maxWidth) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = word;
      } else line = candidate;
    }
    lines.push(line);
  }
  return lines;
}

function applyWhiteboardEvent(item) {
  state.room.whiteboardEvents ||= [];
  if (item.id && state.room.whiteboardEvents.some((event) => event.id === item.id)) return;
  state.room.whiteboardEvents.push(item);
  drawBoardEvent(item);
}

/* ---------- modals & import ---------- */

function showModal(title, content) {
  document.querySelector('#modal-backdrop')?.remove();
  app.insertAdjacentHTML('beforeend', `<div class="modal-backdrop" id="modal-backdrop"><div class="modal"><div class="panel-head"><h2>${esc(title)}</h2><button class="btn ghost sm" id="close-modal">${icon('close', 'small')}</button></div><div class="panel-body">${content}</div></div></div>`);
  const backdrop = document.querySelector('#modal-backdrop');
  document.querySelector('#close-modal').addEventListener('click', () => backdrop.remove());
  backdrop.addEventListener('click', (event) => { if (event.target === backdrop) backdrop.remove(); });
  return backdrop;
}

async function uploadImport(file, classId) {
  const response = await fetch(roomUrl(`/api/import${classId ? `?classId=${encodeURIComponent(classId)}` : ''}`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) },
    body: await file.arrayBuffer()
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'ورود گروهی ناموفق بود');
  return data;
}

function openModal(type, options = {}) {
  if (type === 'kick') {
    const backdrop = showModal('اخراج زمان‌دار کاربر', `<form id="modal-form"><p>${esc(options.name || 'کاربر')}</p><div class="field"><label for="kick-duration">مدت</label><input id="kick-duration" name="duration" type="number" min="1" max="1440" value="5" required /></div><div class="field"><label for="kick-unit">واحد زمان</label><select id="kick-unit" name="unit"><option value="60">دقیقه</option><option value="1">ثانیه</option></select></div><button class="btn red" type="submit">اخراج از کلاس</button></form>`);
    backdrop.querySelector('#kick-unit').addEventListener('change', (event) => { backdrop.querySelector('#kick-duration').max = String(86400 / Number(event.currentTarget.value)); });
    backdrop.querySelector('#modal-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const durationSeconds = Number(form.get('duration')) * Number(form.get('unit'));
      try {
        await api(`/api/room/${state.room.room.id}/kick`, { method: 'POST', body: JSON.stringify({ userId: options.userId, durationSeconds }) });
        backdrop.remove();
        toast('کاربر برای مدت تعیین‌شده اخراج شد');
      } catch (error) { toast(error.message); }
    });
  }
  if (type === 'new-class') {
    const backdrop = showModal('ساخت کلاس جدید', `<form id="modal-form"><div class="field"><label>عنوان کلاس</label><input name="title" required placeholder="مثلاً کلاس ۸۰۱" /></div><button class="btn blue" type="submit">ساخت کلاس</button></form>`);
    backdrop.querySelector('#modal-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        await api('/api/classes', { method: 'POST', body: JSON.stringify({ title: new FormData(event.currentTarget).get('title') }) });
        backdrop.remove();
        await loadAll();
        render();
        toast('کلاس ساخته شد');
      } catch (error) { toast(error.message); }
    });
  }
  if (type === 'new-user') {
    const options = state.roles.filter((role) => role.key !== 'presenter').map((role) => `<option value="${esc(role.key)}" ${role.key === 'user' ? 'selected' : ''}>${esc(role.label)}</option>`).join('');
    const backdrop = showModal('ساخت کاربر جدید', `<form id="modal-form"><div class="field"><label>نام کاربری</label><input name="username" required /></div><div class="field"><label>نام نمایشی</label><input name="displayName" required /></div><div class="field"><label>گذرواژه</label><input name="password" required /></div><div class="field"><label>نقش</label><select name="role">${options}</select></div><button class="btn blue" type="submit">ساخت کاربر</button></form>`);
    backdrop.querySelector('#modal-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const payload = Object.fromEntries(new FormData(event.currentTarget));
      try {
        await api('/api/users', { method: 'POST', body: JSON.stringify(payload) });
        backdrop.remove();
        await loadAll();
        render();
        toast('کاربر ساخته شد');
      } catch (error) { toast(error.message); }
    });
  }
  if (type === 'file') {
    const backdrop = showModal('افزودن فایل آموزشی', `<form id="modal-form"><div class="field"><label>فایل آموزشی (حداکثر ۳۲ مگابایت)</label><input name="file" type="file" required /></div><button class="btn blue" type="submit">ثبت فایل</button></form>`);
    backdrop.querySelector('#modal-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const file = new FormData(event.currentTarget).get('file');
      try {
        if (!(file instanceof File) || !file.name) throw new Error('فایل را انتخاب کنید');
        if (file.size > 32 * 1024 * 1024) throw new Error('حداکثر اندازهٔ فایل ۳۲ مگابایت است');
        const item = await api(`/api/room/${state.room.room.id}/files`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name), 'X-File-Mime': file.type || 'application/octet-stream' },
          body: file
        });
        backdrop.remove();
        if (addRoomFile(item)) toast('فایل اضافه شد');
      } catch (error) { toast(error.message); }
    });
  }
  if (type === 'import') {
    const classOptions = state.classes.map((item) => `<option value="${item.id}">${esc(item.title)}</option>`).join('');
    const backdrop = showModal('ورود گروهی کاربران', `<form id="modal-form">
      <div class="field"><label>فایل کاربران (Excel با پسوند xlsx، یا CSV یا PDF)</label><input name="file" type="file" accept=".xlsx,.csv,.txt,.pdf" required /></div>
      <div class="field"><label>کلاس مقصد (اختیاری)</label><select name="classId"><option value="">از روی ستون «کلاس» در فایل</option>${classOptions}</select></div>
      <p class="hint">ستون‌های <b>usr</b> و <b>pas</b> (کد ملی) خوانده می‌شوند و نقش همهٔ کاربران جدید «کاربر عادی» است. اگر ستون «کلاس» در فایل باشد یا کلاس مقصد انتخاب شود، کاربر به همان کلاس اضافه می‌شود؛ کلاس‌های ناموجود ساخته می‌شوند.</p>
      <button class="btn blue" type="submit">${icon('upload', 'small')}<span>شروع ورود گروهی</span></button>
    </form>`);
    backdrop.querySelector('#modal-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const file = form.get('file');
      try {
        if (!(file instanceof File) || !file.name) throw new Error('فایل را انتخاب کنید');
        const result = await uploadImport(file, form.get('classId'));
        await loadAll();
        render();
        const errors = result.errors?.length
          ? `<ul>${result.errors.slice(0, 10).map((item) => `<li>خط ${item.line}: ${esc(item.message)}</li>`).join('')}</ul>${result.errors.length > 10 ? `<span>و ${result.errors.length - 10} خطای دیگر</span>` : ''}`
          : '';
        const createdClasses = result.classes?.length ? `<div>کلاس‌های ساخته‌شده: ${result.classes.map(esc).join('، ')}</div>` : '';
        const summary = showModal('نتیجهٔ ورود گروهی', `<div class="import-summary"><div class="ok">${result.created} کاربر جدید ساخته شد، ${result.updated} کاربر به‌روزرسانی شد و ${result.assigned} عضویت کلاسی ثبت شد.</div>${createdClasses}${errors}<button class="btn blue" id="import-done" type="button">باشه</button></div>`);
        summary.querySelector('#import-done').addEventListener('click', () => summary.remove());
      } catch (error) { toast(error.message); }
    });
  }
}

/* ---------- boot ---------- */

async function boot() {
  state.bootError = null;
  renderLoading();
  try {
    const config = await api('/api/config');
    state.demoAccounts = config.demoAccounts;
    state.wpOnly = config.wpOnly;
    state.wordpressUrl = config.wordpressUrl;
    const me = await api('/api/me');
    state.user = me.user;
    state.returnUrl = me.returnUrl;
    if (state.user) {
      await loadAll();
      const roomSlug = new URLSearchParams(location.search).get('room');
      const room = roomSlug && state.classes.find((item) => item.slug === roomSlug);
      if (room) await openRoom(Number(room.id));
      else if (state.returnUrl) { window.location.replace(state.returnUrl); return; }
    }
  } catch (error) { state.user = null; state.bootError = error.message || 'سرور پاسخ نمی‌دهد. اتصال را بررسی کنید.'; }
  render();
}
boot();
