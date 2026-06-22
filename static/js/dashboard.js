let currentType = 'expiry';
const TITLES = {
  expiry:   '📦 Expiry Date Reminder',
  bill:     '💳 Bill Payment Reminder',
  medicine: '💊 Medicine Schedule',
  event:    '🎉 Event Reminder'
};

document.addEventListener('DOMContentLoaded', () => {
  askNotifPermission();
  loadReminders();
  setMinDate();
  pollDueTomorrow();
  setInterval(pollDueTomorrow, 30000);
});

/* ── Notifications ── */
function askNotifPermission() {
  if (!('Notification' in window)) return;
  if (Notification.permission === 'default')
    Notification.requestPermission().then(p => {
      if (p === 'denied') showToast('Enable notifications in browser settings.', 'warn');
    });
}
function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  new Notification('🔔 ' + title, { body });
}
async function pollDueTomorrow() {
  try {
    const r = await fetch('/due_tomorrow');
    const d = await r.json();
    if (d.success && d.reminders.length) {
      d.reminders.forEach(r => notify(r.title, `Due tomorrow! ${r.description || ''}`));
      updateStats(d.reminders.length);
    }
  } catch (_) {}
}
function updateStats(count) {
  const row = document.getElementById('stats-row');
  if (!row) return;
  row.innerHTML = count
    ? `<div class="stat-chip warn"><i class="fa fa-triangle-exclamation"></i> ${count} due tomorrow</div>`
    : '';
}

/* ── Sidebar toggle ── */
function toggleSidebar() {
  const sb = document.getElementById('sidebar');
  const mw = document.getElementById('main-wrap');
  sb.classList.toggle('collapsed');
  mw.classList.toggle('expanded');
}

/* ── Dashboard switch ── */
function loadDash(btn) {
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  currentType = btn.dataset.type;
  document.getElementById('section-title').textContent = TITLES[currentType];
  loadReminders();
}

/* ── Search ── */
function searchReminders() {
  clearTimeout(window._st);
  window._st = setTimeout(loadReminders, 300);
}

/* ── Load reminders ── */
async function loadReminders() {
  const grid   = document.getElementById('reminders-grid');
  const search = document.getElementById('search-input')?.value.trim() || '';
  grid.innerHTML = '<div class="loader"><i class="fa fa-spinner fa-spin"></i></div>';
  try {
    const r = await fetch(`/get_reminders?type=${currentType}&search=${encodeURIComponent(search)}`);
    const d = await r.json();
    if (!d.success) throw new Error();
    if (!d.reminders.length) {
      grid.innerHTML = '<div class="empty-msg"><i class="fa fa-bell-slash"></i>No reminders yet. Click "+ Add Reminder".</div>';
      return;
    }
    const tomorrow = getTomorrow();
    grid.innerHTML = d.reminders.map(r => card(r, tomorrow)).join('');
  } catch (_) {
    grid.innerHTML = '<div class="empty-msg" style="color:#ef4444">Failed to load. Check connection.</div>';
  }
}

function getTomorrow() {
  const d = new Date(); d.setDate(d.getDate() + 1);
  return d.toISOString().split('T')[0];
}

function card(r, tomorrow) {
  const due  = r.date === tomorrow;
  const time = r.time ? ` at ${r.time}` : '';
  const t    = r.title.replace(/'/g, "\\'");
  const desc = (r.description || '').replace(/'/g, "\\'");
  let file = '';
  if (r.file_path) {
    file = ['jpg','jpeg','png'].includes(r.file_type)
      ? `<div class="card-file"><img src="/uploads/${r.file_path}" alt=""/></div>`
      : `<div class="card-file"><a href="/uploads/${r.file_path}" target="_blank"><i class="fa fa-file-lines"></i> View file</a></div>`;
  }
  return `
  <div class="reminder-card ${due ? 'due-tomorrow' : ''}" id="card-${r._id}">
    <div class="card-header">
      <span class="card-title">${esc(r.title)}</span>
      <div class="card-actions">
        <button class="btn-icon" onclick="openEdit('${r._id}','${t}','${desc}','${r.date}','${r.time||''}')"><i class="fa fa-pen"></i></button>
        <button class="btn-icon del" onclick="delReminder('${r._id}')"><i class="fa fa-trash"></i></button>
      </div>
    </div>
    ${r.description ? `<p class="card-desc">${esc(r.description)}</p>` : ''}
    <div class="card-footer">
      <span class="card-date"><i class="fa fa-calendar"></i> ${r.date}${time}</span>
      ${due ? '<span class="card-badge"><i class="fa fa-bell"></i> Due Tomorrow</span>' : ''}
    </div>
    ${file}
  </div>`;
}

function esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* ── Form ── */
function openForm() {
  document.getElementById('reminder-form').reset();
  document.getElementById('file-preview').innerHTML = '';
  document.getElementById('file-label').textContent = 'Click to upload or drag & drop';
  setMinDate();
  document.getElementById('form-modal').classList.remove('hidden');
}
function closeForm()    { document.getElementById('form-modal').classList.add('hidden'); }
function closeConfirm() { document.getElementById('confirm-modal').classList.add('hidden'); }
function closeEdit()    { document.getElementById('edit-modal').classList.add('hidden'); }

function setMinDate() {
  const today = new Date().toISOString().split('T')[0];
  ['f-date','e-date'].forEach(id => { const el = document.getElementById(id); if(el) el.min = today; });
}

/* File preview */
function previewFile(input) {
  const prev  = document.getElementById('file-preview');
  const label = document.getElementById('file-label');
  if (!input.files.length) return;
  const file = input.files[0];
  const ext  = file.name.split('.').pop().toLowerCase();
  if (!['jpg','jpeg','png','txt'].includes(ext)) {
    showToast('Only jpg, png, txt files allowed.', 'error');
    input.value = '';
    return;
  }
  label.textContent = file.name;
  if (['jpg','jpeg','png'].includes(ext)) {
    const reader = new FileReader();
    reader.onload = e => { prev.innerHTML = `<img src="${e.target.result}" style="width:100%;border-radius:10px;max-height:110px;object-fit:cover;margin-top:8px"/>`; };
    reader.readAsDataURL(file);
  } else {
    prev.innerHTML = `<p style="font-size:.8rem;color:var(--muted);margin-top:6px"><i class="fa fa-file-lines"></i> ${file.name}</p>`;
  }
}

/* Confirm */
function confirmSubmit() {
  const title = document.getElementById('f-title').value.trim();
  const date  = document.getElementById('f-date').value;
  if (!title) { showToast('Please enter a title.', 'error'); return; }
  if (!date)  { showToast('Please select a date.', 'error'); return; }
  document.getElementById('confirm-text').textContent = `"${title}" on ${date}. You'll be notified 1 day before.`;
  closeForm();
  document.getElementById('confirm-modal').classList.remove('hidden');
}

async function submitReminder() {
  closeConfirm();
  const fd = new FormData(document.getElementById('reminder-form'));
  fd.append('dashboard_type', currentType);
  try {
    const r = await fetch('/add', { method:'POST', body:fd });
    const d = await r.json();
    if (!d.success) { showToast(d.error, 'error'); return; }
    showToast('Reminder saved! You\'ll be notified 1 day before.', 'success');
    loadReminders();
  } catch (_) { showToast('Network error. Please retry.', 'error'); }
}

/* Delete */
async function delReminder(id) {
  if (!confirm('Delete this reminder?')) return;
  try {
    const r = await fetch(`/delete/${id}`, { method:'DELETE' });
    const d = await r.json();
    if (d.success) {
      document.getElementById(`card-${id}`)?.remove();
      showToast('Deleted.', 'success');
      if (!document.querySelectorAll('.reminder-card').length)
        document.getElementById('reminders-grid').innerHTML =
          '<div class="empty-msg"><i class="fa fa-bell-slash"></i>No reminders yet.</div>';
    }
  } catch (_) { showToast('Network error.', 'error'); }
}

/* Edit */
function openEdit(id, title, desc, date, time) {
  document.getElementById('e-id').value    = id;
  document.getElementById('e-title').value = title;
  document.getElementById('e-desc').value  = desc;
  document.getElementById('e-date').value  = date;
  document.getElementById('e-time').value  = time;
  setMinDate();
  document.getElementById('edit-modal').classList.remove('hidden');
}
async function saveEdit() {
  const id    = document.getElementById('e-id').value;
  const title = document.getElementById('e-title').value.trim();
  const date  = document.getElementById('e-date').value;
  if (!title) { showToast('Title required.', 'error'); return; }
  if (!date)  { showToast('Date required.',  'error'); return; }
  try {
    const r = await fetch(`/edit/${id}`, {
      method:'PUT', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ title, description: document.getElementById('e-desc').value,
                             date, time: document.getElementById('e-time').value })
    });
    const d = await r.json();
    if (!d.success) { showToast(d.error, 'error'); return; }
    closeEdit();
    showToast('Updated!', 'success');
    loadReminders();
  } catch (_) { showToast('Network error.', 'error'); }
}

/* Toast */
let _tt;
function showToast(msg, type = 'info') {
  const t = document.getElementById('toast');
  const icons = { success:'fa-circle-check', error:'fa-circle-xmark', warn:'fa-triangle-exclamation', info:'fa-circle-info' };
  t.innerHTML = `<i class="fa ${icons[type]||icons.info}"></i> ${msg}`;
  t.className = `toast ${type}`;
  clearTimeout(_tt);
  _tt = setTimeout(() => t.classList.add('hidden'), 3500);
}
