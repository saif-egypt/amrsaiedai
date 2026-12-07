const $ = s => document.querySelector(s);
const AR = n => Number(n).toLocaleString('ar-EG');
const DAY = 86400000;
const state = { data: null, stale: false, route: '/', q: '', filter: 'all', pv: 'cards', limit: 40 };

/* ---------- crypto ---------- */
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function inflate(u8) {
  if (!('DecompressionStream' in window)) throw new Error('متصفح قديم');
  const ds = new DecompressionStream('deflate-raw');
  const out = new Blob([u8]).stream().pipeThrough(ds);
  return new Response(out).text();
}
async function keyFrom(pw, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 200000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}
async function readPayload() {
  let res = null, offline = false;
  try {
    res = await fetch('./data.enc.json', { cache: 'no-store' });
    if (!res.ok) throw 0;
    if (res.headers.get('x-sw-cache') === '1' || navigator.onLine === false) offline = true;
  } catch (e) {
    offline = true;
    res = await caches.match('./data.enc.json');
    if (!res) throw new Error('مفيش نسخة محفوظة على الجهاز');
  }
  const buf = b64((await res.text()).trim());
  return { buf, offline };
}
async function unlock(pw) {
  const { buf, offline } = await readPayload();
  const salt = buf.slice(0, 16), iv = buf.slice(16, 28), ct = buf.slice(28);
  const key = await keyFrom(pw, salt);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
  const data = JSON.parse(await inflate(new Uint8Array(plain)));
  state.data = data; state.stale = offline;
  return data;
}

/* ---------- helpers ---------- */
const iso = x => new Date(x || 0);
const days = x => Math.floor((Date.now() - iso(x).getTime()) / DAY);
const cairoDay = x => iso(x).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const fdate = x => iso(x).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fday = x => iso(x).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'short', day: 'numeric' });
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const STATUS = { done: 'تم', progress: 'قيد التنفيذ', waiting: 'بانتظارك', blocked: 'متعثر', active: 'نشط', published: 'منشور', script: 'سيناريو', approved: 'معتمد', idea: 'فكرة', building: 'بناء' };
const stLabel = s => STATUS[s] || s || '—';
const pill = s => `<span class="pill p-${esc(s)}">${esc(stLabel(s))}</span>`;

const D = () => state.data;
const live = (list) => (list || []).filter(r => r.state !== 'hidden' && r.state !== 'archived');
const tasks = () => live(D().tasks);
const reqs = () => live(D().requests);
const rules = () => live(D().rules);
const vids = () => live(D().videos);
const projects = () => live(D().projects);
const openTasks = () => tasks().filter(t => t.status !== 'done');
const isRecurring = due => !!due && /كل|يومي|أسبوعي|شهري/.test(due);
const overdue = t => {
  if (!t.due || isRecurring(t.due)) return false;
  const d = new Date(t.due); return !isNaN(d) && d.getTime() < Date.now() - DAY;
};

/* ---------- smart scoring ---------- */
function scored() {
  const out = [];
  openTasks().forEach(t => {
    let s = 0; const why = [];
    if (overdue(t)) { s += 50; why.push('فات ميعاده'); }
    if (t.status === 'blocked') { s += 40; why.push('متعثر'); }
    if (t.status === 'waiting') { s += 30; why.push('مستني رد'); }
    if (!t.next) { s += 15; why.push('بلا خطوة جاية'); }
    const age = days(t.updated || t.date);
    if (age > 2) { s += Math.min(30, age * 3); why.push(`بلا تحديث ${AR(age)} يوم`); }
    out.push({ kind: 'مهمة', title: t.task, project: t.project, status: t.status, at: t.updated || t.date, s, why });
  });
  reqs().filter(r => r.status === 'waiting' || r.status === 'blocked').forEach(r => {
    let s = r.status === 'blocked' ? 40 : 30; const why = [r.status === 'blocked' ? 'متعثر' : 'مستني رد'];
    const age = days(r.updated || r.date);
    if (age > 0) { s += Math.min(30, age * 3); why.push(`مفتوح ${AR(age)} يوم`); }
    out.push({ kind: 'طلب', title: r.request, project: r.project, status: r.status, at: r.updated || r.date, s, why });
  });
  return out.sort((a, b) => b.s - a.s);
}

/* ---------- pages ---------- */
function overview() {
  const t = tasks(), r = reqs();
  const waiting = r.filter(x => x.status === 'waiting').length;
  const blocked = r.filter(x => x.status === 'blocked').length + t.filter(x => x.status === 'blocked').length;
  const top = scored().slice(0, 3);
  return `
  <div class="grid">
    <div class="card kpi t-cyan"><b>${AR(projects().length)}</b><span>مشاريع</span></div>
    <div class="card kpi t-violet"><b>${AR(openTasks().length)}</b><span>مهام مفتوحة</span></div>
    <div class="card kpi t-warn"><b>${AR(waiting)}</b><span>مستني ردك</span></div>
    <div class="card kpi t-bad"><b>${AR(blocked)}</b><span>متعثر</span></div>
  </div>
  <h2 class="sec">محتاج قرارك دلوقتي</h2>
  ${top.length ? `<div class="card">${top.map(x => `
    <div class="row"><div class="grow"><b>${esc(x.title)}</b><small>${esc(x.project || 'عام')} · ${fdate(x.at)}</small>
      <div class="why">${x.why.map(w => `<i>${esc(w)}</i>`).join('')}</div></div>${pill(x.status)}</div>`).join('')}</div>`
      : `<div class="empty"><b>مفيش حاجة مستنية منك</b>كل الصفوف المفتوحة ماشية.</div>`}
  <h2 class="sec">آخر نشاط</h2>
  <div class="card">${reqs().slice().sort((a, b) => iso(b.date) - iso(a.date)).slice(0, 5).map(r => `
    <div class="row"><div class="grow"><b>${esc(String(r.request).slice(0, 90))}</b><small>${fdate(r.date)} · ${esc(r.project || 'عام')}</small></div>${pill(r.status)}</div>`).join('')}</div>`;
}

function smart() {
  const list = scored();
  if (!list.length) return `<div class="empty"><b>مفيش حاجة عالقة</b>مفيش مهام أو طلبات محتاجة ترتيب دلوقتي.</div>`;
  return `<h2 class="sec">مرتبة بالأولوية (${AR(list.length)})</h2>
  <div class="card">${list.slice(0, 40).map(x => `
    <div class="row"><div class="grow"><b>${esc(x.title)}</b><small>${esc(x.kind)} · ${esc(x.project || 'عام')} · ${fdate(x.at)}</small>
      <div class="why">${x.why.map(w => `<i>${esc(w)}</i>`).join('')}</div></div>
      <div style="text-align:center"><div style="font-size:12px;color:#8d9ab5">${AR(x.s)}</div>${pill(x.status)}</div></div>`).join('')}</div>`;
}

function forget() {
  const items = [];
  tasks().filter(t => t.status !== 'done' && days(t.updated || t.date) >= 3).forEach(t => items.push({ title: t.task, project: t.project, at: t.updated || t.date, note: `مهمة بلا تحديث ${AR(days(t.updated || t.date))} يوم` }));
  reqs().filter(r => r.status === 'waiting' && days(r.updated || r.date) >= 1).forEach(r => items.push({ title: r.request, project: r.project, at: r.updated || r.date, note: `طلب مستني من ${AR(days(r.updated || r.date))} يوم` }));
  live(D().ideas).filter(i => days(i.updated || i.date) >= 7).forEach(i => items.push({ title: i.title, project: i.project || 'أفكار', at: i.updated || i.date, note: 'فكرة بلا حركة' }));
  if (!items.length) return `<div class="empty"><b>مفيش حاجة منسية</b>كل الصفوف المفتوحة اتلمست في آخر 3 أيام.</div>`;
  items.sort((a, b) => iso(a.at) - iso(b.at));
  return `<h2 class="sec">ممكن تكون نسيتها (${AR(items.length)})</h2>
  <div class="card">${items.map(x => `<div class="row"><div class="grow"><b>${esc(x.title)}</b><small>${esc(x.project || 'عام')} · ${fdate(x.at)}</small><div class="why"><i>${esc(x.note)}</i></div></div></div>`).join('')}</div>`;
}

function projectsPage() {
  const P = projects();
  const head = `<div class="tabs"><button data-pv="cards" class="${state.pv === 'cards' ? 'on' : ''}">كروت</button><button data-pv="kanban" class="${state.pv === 'kanban' ? 'on' : ''}">كانبان</button></div>`;
  if (!P.length) return head + `<div class="empty"><b>مفيش مشاريع</b>أضف مشروع من لوحة التحكم.</div>`;
  if (state.pv === 'kanban') {
    const cols = [['waiting', 'بانتظارك'], ['progress', 'قيد التنفيذ'], ['blocked', 'متعثر'], ['done', 'تم']];
    return head + `<div class="cols">${cols.map(([k, l]) => {
      const list = tasks().filter(t => (t.status || 'progress') === k);
      return `<div class="col"><h4><span>${l}</span><span>${AR(list.length)}</span></h4>
        ${list.length ? list.map(t => `<div class="card" style="padding:11px;margin-bottom:8px"><b style="font-size:13px">${esc(t.task)}</b><small class="muted" style="font-size:11px">${esc(t.project || '')}</small></div>`).join('') : `<div class="empty" style="padding:18px;font-size:12px">فاضي</div>`}</div>`;
    }).join('')}</div>`;
  }
  return head + `<div class="grid">${P.map(p => {
    const pt = tasks().filter(t => t.project === p.name);
    const open = pt.filter(t => t.status !== 'done').length;
    const done = pt.filter(t => t.status === 'done').length;
    const pct = pt.length ? Math.round(done / pt.length * 100) : 0;
    return `<div class="card"><b style="font-size:14px">${esc(p.name)}</b>
      <small class="muted" style="font-size:11.5px;display:block;min-height:32px">${esc(p.desc || '')}</small>
      <div style="display:flex;justify-content:space-between;font-size:11.5px;color:#8d9ab5;margin-top:6px"><span>${AR(open)} مفتوحة</span><span>${AR(done)} خلصت</span></div>
      <div class="bar"><i style="width:${pct}%"></i></div></div>`;
  }).join('')}</div>`;
}

function follow() {
  const items = [];
  reqs().filter(r => r.status === 'waiting').forEach(r => items.push({ title: r.request, project: r.project, owner: r.owner, at: r.updated || r.date, note: 'مستني رد' }));
  tasks().filter(t => t.status === 'waiting').forEach(t => items.push({ title: t.task, project: t.project, owner: '', at: t.updated || t.date, note: t.next || 'مستني خطوة' }));
  if (!items.length) return `<div class="empty"><b>مفيش متابعات مفتوحة</b>مفيش حاجة مستنية رد من حد.</div>`;
  items.sort((a, b) => iso(a.at) - iso(b.at));
  return `<h2 class="sec">مستني رد من حد (${AR(items.length)})</h2>
  <div class="card">${items.map(x => `<div class="row"><div class="grow"><b>${esc(x.title)}</b><small>${esc(x.project || 'عام')}${x.owner ? ' · ' + esc(x.owner) : ''} · ${fdate(x.at)}</small><div class="why"><i>${esc(x.note)}</i></div></div></div>`).join('')}</div>`;
}

function ideas() {
  const list = live(D().ideas || []);
  if (!list.length) return `<div class="empty"><b>مفيش أفكار مسجلة</b>الأفكار اللي هتتسجل من لوحة التحكم هتظهر هنا.</div>`;
  return `<div class="card">${list.map(i => `<div class="row"><div class="grow"><b>${esc(i.title)}</b><small>${esc(i.project || 'عام')} · ${fdate(i.date || i.updated)}</small>${i.note ? `<small class="muted">${esc(i.note)}</small>` : ''}</div>${pill(i.status || 'idea')}</div>`).join('')}</div>`;
}

function logPage() {
  const q = state.q.trim(), f = state.filter;
  let list = reqs().slice().sort((a, b) => iso(b.date) - iso(a.date));
  if (f !== 'all') list = list.filter(r => r.status === f);
  if (q) list = list.filter(r => (r.request + ' ' + (r.project || '') + ' ' + (r.notes || '')).includes(q));
  const shown = list.slice(0, state.limit);
  return `<input class="search" id="q" placeholder="دوّر في السجل…" value="${esc(state.q)}">
  <div class="chips">${[['all', 'الكل'], ['waiting', 'مستني'], ['progress', 'قيد التنفيذ'], ['blocked', 'متعثر'], ['done', 'تم']].map(([k, l]) => `<button class="chip ${f === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
  <h2 class="sec">${AR(list.length)} صف</h2>
  <div class="card">${shown.map(r => `<div class="row"><div class="grow"><b>${esc(String(r.request).slice(0, 120))}</b>
    <small>${fdate(r.date)} · ${esc(r.project || 'عام')}${r.owner ? ' · ' + esc(r.owner) : ''}</small>
    ${r.notes ? `<small class="muted" style="display:block">${esc(String(r.notes).slice(0, 110))}</small>` : ''}</div>${pill(r.status)}</div>`).join('')}</div>
  ${list.length > shown.length ? `<button class="btn" id="more">المزيد (${AR(list.length - shown.length)})</button>` : ''}`;
}

function weekData() {
  const today = new Date();
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today.getTime() - i * DAY);
    const k = cairoDay(d);
    const added = reqs().filter(r => cairoDay(r.date) === k).length;
    const closed = reqs().filter(r => r.status === 'done' && cairoDay(r.updated || r.date) === k).length;
    out.push({ k, d, added, closed });
  }
  const start = today.getTime() - 7 * DAY;
  const inWin = reqs().filter(r => iso(r.date).getTime() >= start);
  const byProj = {};
  inWin.forEach(r => { const p = r.project || 'عام'; byProj[p] = (byProj[p] || 0) + 1; });
  const top = Object.entries(byProj).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const moved = top[0] ? top[0][0] : '—';
  return { days: out, added: out.reduce((s, x) => s + x.added, 0), closed: out.reduce((s, x) => s + x.closed, 0), top, moved };
}

function week() {
  const w = weekData(), max = Math.max(1, ...w.days.map(d => Math.max(d.added, d.closed)));
  return `<div class="grid">
    <div class="card kpi t-cyan"><b>${AR(w.added)}</b><span>اتضاف في 7 أيام</span></div>
    <div class="card kpi t-ok"><b>${AR(w.closed)}</b><span>اتقفل في 7 أيام</span></div>
  </div>
  <h2 class="sec">يوم بيوم</h2>
  <div class="card">${w.days.map(d => `<div class="row"><div class="grow"><b>${fday(d.d)}</b>
    <div class="bar" style="margin-top:6px"><i style="width:${Math.round(d.added / max * 100)}%"></i></div>
    <div class="bar" style="margin-top:3px"><i style="width:${Math.round(d.closed / max * 100)}%;background:linear-gradient(90deg,#22e3a0,#22d3ee)"></i></div>
    </div><div style="text-align:left;font-size:11.5px;color:#8d9ab5"><div>+${AR(d.added)}</div><div>✓${AR(d.closed)}</div></div></div>`).join('')}</div>
  <h2 class="sec">أعلى المشاريع حركة</h2>
  <div class="card">${w.top.length ? w.top.map(([p, n]) => `<div class="row"><div class="grow"><b>${esc(p)}</b><div class="bar"><i style="width:${Math.round(n / w.top[0][1] * 100)}%"></i></div></div><div style="font-size:12px">${AR(n)}</div></div>`).join('') : `<div class="empty">مفيش حركة في الأسبوع</div>`}</div>
  <div class="card" style="margin-top:10px"><span class="muted tiny">المشروع اللي اتحرك أكتر: </span><b>${esc(w.moved)}</b></div>
  <button class="btn" id="card-btn">نزّل كارت الأسبوع 1080×1350</button>`;
}

/* ---------- week card ---------- */
function drawCard() {
  const w = weekData();
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1350;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1080, 1350);
  g.addColorStop(0, '#0a1222'); g.addColorStop(.55, '#0d1024'); g.addColorStop(1, '#150c26');
  x.fillStyle = g; x.fillRect(0, 0, 1080, 1350);
  const blob = (cx, cy, r, col) => { const rg = x.createRadialGradient(cx, cy, 0, cx, cy, r); rg.addColorStop(0, col); rg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = rg; x.fillRect(cx - r, cy - r, r * 2, r * 2); };
  blob(900, 120, 420, 'rgba(139,92,246,.35)'); blob(140, 1180, 400, 'rgba(34,211,238,.22)');
  x.direction = 'rtl'; x.textAlign = 'right'; x.fillStyle = '#e8edf8';
  x.font = '700 62px system-ui,Tahoma,sans-serif'; x.fillText('أسبوعي', 980, 150);
  x.font = '400 30px system-ui,Tahoma,sans-serif'; x.fillStyle = '#8d9ab5';
  x.fillText('آخر 7 أيام · ' + fdate(new Date().toISOString()), 980, 205);
  const stat = (y, n, label, col) => {
    x.textAlign = 'right'; x.fillStyle = col; x.font = '800 130px system-ui,Tahoma,sans-serif'; x.fillText(AR(n), 980, y);
    x.fillStyle = '#cfd8ea'; x.font = '500 34px system-ui,Tahoma,sans-serif'; x.fillText(label, 980, y + 52);
  };
  stat(380, w.added, 'مهام وطلبات اتضافت', '#22d3ee');
  stat(580, w.closed, 'اتقفلت', '#22e3a0');
  x.textAlign = 'right'; x.fillStyle = '#cfd8ea'; x.font = '600 36px system-ui,Tahoma,sans-serif';
  x.fillText('أعلى المشاريع', 980, 760);
  let y = 830;
  w.top.forEach(([p, n], i) => {
    x.fillStyle = '#8d9ab5'; x.font = '400 30px system-ui,Tahoma,sans-serif'; x.fillText(String(n), 980, y + 8);
    x.fillStyle = '#e8edf8'; x.font = '500 32px system-ui,Tahoma,sans-serif'; x.fillText(p.slice(0, 26), 930, y + 8);
    const wd = Math.round(n / Math.max(1, w.top[0][1]) * 620);
    x.fillStyle = 'rgba(255,255,255,.08)'; x.fillRect(980 - 680, y + 22, 620, 12);
    x.fillStyle = i === 0 ? '#22d3ee' : '#8b5cf6'; x.fillRect(980 - 680 + (620 - wd), y + 22, wd, 12);
    y += 92;
  });
  x.fillStyle = '#cfd8ea'; x.font = '500 32px system-ui,Tahoma,sans-serif';
  x.fillText('أكتر مشروع اتحرك: ' + w.moved.slice(0, 30), 980, y + 40);
  x.fillStyle = '#8d9ab5'; x.font = '400 24px system-ui,Tahoma,sans-serif';
  x.fillText('الأرقام محسوبة من سجل النشاط نفسه — مفيش رقم مكتوب بالإيد', 980, 1290);
  const a = document.createElement('a');
  a.download = 'week-' + cairoDay(new Date()) + '.png';
  a.href = c.toDataURL('image/png'); a.click();
}

/* ---------- router ---------- */
const NAV = [['/', '◎', 'نظرة'], ['/smart', '✦', 'المهام'], ['/forget', '☁', 'أنساها'], ['/projects', '▦', 'مشاريع'], ['/follow', '⏳', 'متابعات'], ['/ideas', '✧', 'أفكار'], ['/log', '☰', 'السجل'], ['/week', '▤', 'الأسبوع']];
function renderNav() {
  $('#nav').innerHTML = NAV.map(([k, i, t]) => `<a href="#${k}" class="${state.route === k ? 'on' : ''}"><i>${i}</i>${t}</a>`).join('');
}
function render() {
  const r = state.route;
  const map = { '/': overview, '/smart': smart, '/forget': forget, '/projects': projectsPage, '/follow': follow, '/ideas': ideas, '/log': logPage, '/week': week };
  $('#view').innerHTML = (map[r] || overview)();
  renderNav();
  const synced = $('#synced');
  synced.textContent = 'آخر تحديث ' + fdate(D().generated);
  const s = $('#stale');
  if (state.stale) { s.hidden = false; s.textContent = 'بيانات قديمة من ' + fdate(D().generated); } else s.hidden = true;
}
function go() {
  const h = location.hash.replace('#', '') || '/';
  state.route = NAV.some(n => n[0] === h) ? h : '/';
  render();
}
window.addEventListener('hashchange', go);
document.addEventListener('click', e => {
  const t = e.target.closest('[data-pv],[data-f],#more,#card-btn');
  if (!t) return;
  if (t.dataset.pv) { state.pv = t.dataset.pv; render(); }
  else if (t.dataset.f) { state.filter = t.dataset.f; state.limit = 40; render(); }
  else if (t.id === 'more') { state.limit += 60; render(); }
  else if (t.id === 'card-btn') drawCard();
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { state.q = e.target.value; const pos = e.target.selectionStart; render(); const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos); }
});

/* ---------- boot ---------- */
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => t.hidden = true, ms); }
function celebrate(n) {
  if (!n) return;
  const c = $('#celebrate'); $('#celebrate-txt').textContent = `خلصت ${AR(n)} ${n === 1 ? 'صف' : 'صفوف'} جديد`;
  c.hidden = false; setTimeout(() => c.hidden = true, 1900);
}
function checkNewDone() {
  try {
    const doneIds = reqs().filter(r => r.status === 'done').map(r => r._id + ':' + (r.updated || r.date));
    const seen = new Set(JSON.parse(localStorage.getItem('seen-done') || '[]'));
    const fresh = doneIds.filter(i => !seen.has(i)).length;
    localStorage.setItem('seen-done', JSON.stringify(doneIds.slice(-400)));
    if (seen.size) celebrate(fresh);
  } catch (e) { }
}
$('#gate-form').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('#gate-btn'), err = $('#gate-err'), pw = $('#pw').value;
  btn.disabled = true; btn.textContent = 'بفتح…'; err.textContent = '';
  try {
    await unlock(pw);
    $('#gate').hidden = true; $('#app').hidden = false;
    go(); checkNewDone();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('./sw.js').catch(() => { });
    navigator.serviceWorker && navigator.serviceWorker.addEventListener('message', ev => { if (ev.data && ev.data.type === 'stale') { state.stale = true; const s = $('#stale'); s.hidden = false; s.textContent = 'بيانات قديمة من ' + fdate(D().generated); } });
  } catch (e) {
    err.textContent = /مفيش نسخة|مفيش نت|Failed to fetch/i.test(e.message || '') ? 'مفيش نت ومفيش نسخة محفوظة على الجهاز.' : 'كلمة السر غلط.';
  } finally { btn.disabled = false; btn.textContent = 'افتح'; }
});
if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', ev => { if (ev.data && ev.data.type === 'stale' && D()) { state.stale = true; render(); } });
