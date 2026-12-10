const $ = s => document.querySelector(s);
const AR = n => Number(n).toLocaleString('ar-EG');
const LAT = n => Number(n).toLocaleString('en-US');
const DAY = 86400000;
const state = { data: null, stale: false, route: '/', q: '', filter: 'all', pv: 'cards', limit: 40, list: 'tasks', sheet: null };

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
  buildIndex();
  return data;
}

/* ---------- helpers ---------- */
const iso = x => new Date(x || 0);
const days = x => Math.floor((Date.now() - iso(x).getTime()) / DAY);
const cairoDay = x => iso(x).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const fdate = x => iso(x).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const ftime = x => iso(x).toLocaleTimeString('ar-EG', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const fday = x => iso(x).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'short', day: 'numeric' });
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const STATUS = { done: 'تم', progress: 'قيد التنفيذ', waiting: 'بانتظارك', blocked: 'متعثر', active: 'نشط', off: 'موقوف', published: 'منشور', script: 'سيناريو', approved: 'معتمد', idea: 'فكرة', building: 'بناء', frozen: 'مجمّد', archived: 'مؤرشف', deleted: 'محذوف', locked: 'مقفول', paused: 'واقف' };
const stLabel = s => STATUS[s] || s || '—';
const pill = s => s ? `<span class="pill p-${esc(s)}">${esc(stLabel(s))}</span>` : '';

/* ---------- overlay: تغييرات الحالة + سجل الضغطات (محفوظة على الجهاز) ---------- */
const OV_KEY = 'sv-ov-v1', ACT_KEY = 'sv-act-v1';
const readLS = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } };
const writeLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
let OV = readLS(OV_KEY, {});
let ACT = readLS(ACT_KEY, []);
const saveOV = () => writeLS(OV_KEY, OV);
function logAct(id, title, kind, action) {
  ACT.unshift({ ts: new Date().toISOString(), id: id || '', title: String(title || '').slice(0, 140), kind: kind || '', action: action });
  ACT = ACT.slice(0, 900); writeLS(ACT_KEY, ACT);
}
const ov = id => OV[id] || {};
const stOf = it => (OV[it._id] && OV[it._id].status) || it.status;
const isHidden = it => { const s = ov(it._id).state; return s === 'archived' || s === 'deleted' || it.state === 'archived' || it.state === 'hidden'; };
const flag = it => { const s = ov(it._id).state; return s ? `<i class="tag tg-${esc(s)}">${esc(stLabel(s))}</i>` : ''; };

/* ---------- registry ---------- */
const KINDS = [['projects', 'project'], ['tasks', 'task'], ['requests', 'request'], ['rules', 'rule'], ['videos', 'video'], ['accounts', 'account'], ['ideas', 'idea']];
const IDX = new Map();
function buildIndex() {
  IDX.clear();
  KINDS.forEach(([k, kind]) => (D()[k] || []).forEach((it, i) => {
    if (!it._id) it._id = kind + '-' + i;
    IDX.set(it._id, { it, kind, k });
  }));
}
const titleOf = it => it.request || it.task || it.name || it.rule || it.title || it.handle || 'بند';
const subOf = (it, kind) => it.project || it.channel || it.platform || (kind === 'project' ? (it.desc || '') : '') || '';

/* ---------- data accessors ---------- */
const D = () => state.data;
const allOf = k => (D()[k] || []);
const liveOf = k => allOf(k).filter(r => !isHidden(r));
const tasks = () => liveOf('tasks');
const reqs = () => liveOf('requests');
const rules = () => liveOf('rules');
const vids = () => liveOf('videos');
const accounts = () => liveOf('accounts');
const projects = () => liveOf('projects');
const ideas = () => liveOf('ideas');
const openTasks = () => tasks().filter(t => stOf(t) !== 'done');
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
    if (stOf(t) === 'blocked') { s += 40; why.push('متعثر'); }
    if (stOf(t) === 'waiting') { s += 30; why.push('مستني رد'); }
    if (!t.next) { s += 15; why.push('بلا خطوة جاية'); }
    const age = days(t.updated || t.date);
    if (age > 2) { s += Math.min(30, age * 3); why.push(`بلا تحديث ${AR(age)} يوم`); }
    out.push({ id: t._id, kind: 'مهمة', title: t.task, project: t.project, status: stOf(t), at: t.updated || t.date, s, why });
  });
  reqs().filter(r => stOf(r) === 'waiting' || stOf(r) === 'blocked').forEach(r => {
    let s = stOf(r) === 'blocked' ? 40 : 30; const why = [stOf(r) === 'blocked' ? 'متعثر' : 'مستني رد'];
    const age = days(r.updated || r.date);
    if (age > 0) { s += Math.min(30, age * 3); why.push(`مفتوح ${AR(age)} يوم`); }
    out.push({ id: r._id, kind: 'طلب', title: r.request, project: r.project, status: stOf(r), at: r.updated || r.date, s, why });
  });
  return out.sort((a, b) => b.s - a.s);
}

/* ---------- row helper ---------- */
const rowItem = (it, kind, opts) => {
  opts = opts || {};
  const sub = subOf(it, kind);
  return `<div class="row tap" data-id="${esc(it._id)}">
    <div class="grow"><b>${esc(String(titleOf(it)).slice(0, 120))}</b>
      <small>${opts.meta || [esc(sub), fdate(it.updated || it.date || it.at)].filter(Boolean).join(' · ')}</small>
      ${opts.why ? `<div class="why">${opts.why.map(w => `<i>${esc(w)}</i>`).join('')}</div>` : ''}
    </div>${flag(it)}${pill(stOf(it))}<span class="chev">›</span></div>`;
};

/* ---------- pages ---------- */
function overview() {
  const t = tasks(), r = reqs();
  const waiting = r.filter(x => stOf(x) === 'waiting').length;
  const blocked = r.filter(x => stOf(x) === 'blocked').length + t.filter(x => stOf(x) === 'blocked').length;
  const top = scored().slice(0, 3);
  const hid = KINDS.reduce((n, [k]) => n + allOf(k).filter(isHidden).length, 0);
  return `
  <div class="grid">
    <div class="card kpi t-cyan tap" data-kpi="projects"><b>${LAT(projects().length)}</b><span>مشاريع</span><i class="hint">القايمة ›</i></div>
    <div class="card kpi t-violet tap" data-kpi="tasks"><b>${LAT(openTasks().length)}</b><span>مهام مفتوحة</span><i class="hint">القايمة ›</i></div>
    <div class="card kpi t-warn tap" data-kpi="waiting"><b>${LAT(waiting)}</b><span>مستني ردك</span><i class="hint">القايمة ›</i></div>
    <div class="card kpi t-bad tap" data-kpi="blocked"><b>${LAT(blocked)}</b><span>متعثر</span><i class="hint">القايمة ›</i></div>
  </div>
  <h2 class="sec">محتاج قرارك دلوقتي</h2>
  ${top.length ? `<div class="card">${top.map(x => `
    <div class="row tap" data-id="${esc(x.id)}"><div class="grow"><b>${esc(x.title)}</b><small>${esc(x.project || 'عام')} · ${fdate(x.at)}</small>
      <div class="why">${x.why.map(w => `<i>${esc(w)}</i>`).join('')}</div></div>${pill(x.status)}<span class="chev">›</span></div>`).join('')}</div>`
      : `<div class="empty"><b>مفيش حاجة مستنية منك</b>كل الصفوف المفتوحة ماشية.</div>`}
  <h2 class="sec">آخر نشاط</h2>
  <div class="card">${reqs().slice().sort((a, b) => iso(b.date) - iso(a.date)).slice(0, 5).map(r => `
    <div class="row tap" data-id="${esc(r._id)}"><div class="grow"><b>${esc(String(r.request).slice(0, 90))}</b><small>${fdate(r.date)} · ${esc(r.project || 'عام')}</small></div>${pill(stOf(r))}<span class="chev">›</span></div>`).join('')}</div>
  <div class="card tap" style="margin-top:10px" data-kpi="log"><b style="font-size:13.5px">السجل وكل ضغطاتك</b><small class="muted">كل ضغطة بتتسجل بالوقت — اضغط تشوف ›</small></div>
  ${hid ? `<div class="card tap" style="margin-top:10px" data-kpi="hidden"><b style="font-size:13.5px">المخفي والمؤرشف (${AR(hid)})</b><small class="muted">ترجّع أي بند من هنا ›</small></div>` : ''}`;
}

function smart() {
  const list = scored();
  if (!list.length) return `<div class="empty"><b>مفيش حاجة عالقة</b>مفيش مهام أو طلبات محتاجة ترتيب دلوقتي.</div>`;
  return `<h2 class="sec">مرتبة بالأولوية (${AR(list.length)})</h2>
  <div class="card">${list.slice(0, 40).map(x => `
    <div class="row tap" data-id="${esc(x.id)}"><div class="grow"><b>${esc(x.title)}</b><small>${esc(x.kind)} · ${esc(x.project || 'عام')} · ${fdate(x.at)}</small>
      <div class="why">${x.why.map(w => `<i>${esc(w)}</i>`).join('')}</div></div>
      <div style="text-align:center"><div class="score">${AR(x.s)}</div>${pill(x.status)}</div><span class="chev">›</span></div>`).join('')}</div>`;
}

function forget() {
  const items = [];
  tasks().filter(t => stOf(t) !== 'done' && days(t.updated || t.date) >= 3).forEach(t => items.push({ id: t._id, title: t.task, project: t.project, at: t.updated || t.date, note: `مهمة بلا تحديث ${AR(days(t.updated || t.date))} يوم` }));
  reqs().filter(r => stOf(r) === 'waiting' && days(r.updated || r.date) >= 1).forEach(r => items.push({ id: r._id, title: r.request, project: r.project, at: r.updated || r.date, note: `طلب مستني من ${AR(days(r.updated || r.date))} يوم` }));
  ideas().filter(i => days(i.updated || i.date) >= 7).forEach(i => items.push({ id: i._id, title: i.title, project: i.project || 'أفكار', at: i.updated || i.date, note: 'فكرة بلا حركة' }));
  if (!items.length) return `<div class="empty"><b>مفيش حاجة منسية</b>كل الصفوف المفتوحة اتلمست في آخر 3 أيام.</div>`;
  items.sort((a, b) => iso(a.at) - iso(b.at));
  return `<h2 class="sec">ممكن تكون نسيتها (${AR(items.length)})</h2>
  <div class="card">${items.map(x => `<div class="row tap" data-id="${esc(x.id)}"><div class="grow"><b>${esc(x.title)}</b><small>${esc(x.project || 'عام')} · ${fdate(x.at)}</small><div class="why"><i>${esc(x.note)}</i></div></div><span class="chev">›</span></div>`).join('')}</div>`;
}

function projectsPage() {
  const P = projects();
  const head = `<div class="tabs"><button data-pv="cards" class="${state.pv === 'cards' ? 'on' : ''}">كروت</button><button data-pv="kanban" class="${state.pv === 'kanban' ? 'on' : ''}">كانبان</button></div>`;
  if (!P.length) return head + `<div class="empty"><b>مفيش مشاريع</b>أضف مشروع من لوحة التحكم.</div>`;
  if (state.pv === 'kanban') {
    const cols = [['waiting', 'بانتظارك'], ['progress', 'قيد التنفيذ'], ['blocked', 'متعثر'], ['done', 'تم']];
    return head + `<div class="cols">${cols.map(([k, l]) => {
      const list = tasks().filter(t => (stOf(t) || 'progress') === k);
      return `<div class="col"><h4><span>${l}</span><span>${AR(list.length)}</span></h4>
        ${list.length ? list.map(t => `<div class="card tap" style="padding:11px;margin-bottom:8px" data-id="${esc(t._id)}"><b style="font-size:13px">${esc(t.task)}</b><small class="muted" style="font-size:11px">${esc(t.project || '')}</small></div>`).join('') : `<div class="empty" style="padding:18px;font-size:12px">فاضي</div>`}</div>`;
    }).join('')}</div>`;
  }
  return head + `<div class="grid">${P.map(p => {
    const pt = tasks().filter(t => t.project === p.name);
    const open = pt.filter(t => stOf(t) !== 'done').length;
    const done = pt.filter(t => stOf(t) === 'done').length;
    const pct = pt.length ? Math.round(done / pt.length * 100) : 0;
    return `<div class="card tap" data-id="${esc(p._id)}"><b style="font-size:14px">${esc(p.name)}</b>${flag(p)}
      <small class="muted" style="font-size:11.5px;display:block;min-height:32px">${esc(p.desc || '')}</small>
      <div class="prow"><span>${AR(open)} مفتوحة</span><span>${AR(done)} خلصت</span></div>
      <div class="bar"><i style="width:${pct}%"></i></div></div>`;
  }).join('')}</div>`;
}

function follow() {
  const items = [];
  reqs().filter(r => stOf(r) === 'waiting').forEach(r => items.push({ id: r._id, title: r.request, project: r.project, owner: r.owner, at: r.updated || r.date, note: 'مستني رد' }));
  tasks().filter(t => stOf(t) === 'waiting').forEach(t => items.push({ id: t._id, title: t.task, project: t.project, owner: '', at: t.updated || t.date, note: t.next || 'مستني خطوة' }));
  if (!items.length) return `<div class="empty"><b>مفيش متابعات مفتوحة</b>مفيش حاجة مستنية رد من حد.</div>`;
  items.sort((a, b) => iso(a.at) - iso(b.at));
  return `<h2 class="sec">مستني رد من حد (${AR(items.length)})</h2>
  <div class="card">${items.map(x => `<div class="row tap" data-id="${esc(x.id)}"><div class="grow"><b>${esc(x.title)}</b><small>${esc(x.project || 'عام')}${x.owner ? ' · ' + esc(x.owner) : ''} · ${fdate(x.at)}</small><div class="why"><i>${esc(x.note)}</i></div></div><span class="chev">›</span></div>`).join('')}</div>`;
}

function ideasPage() {
  const list = liveOf("ideas");
  if (!list.length) return `<div class="empty"><b>مفيش أفكار مسجلة</b>الأفكار اللي هتتسجل من لوحة التحكم هتظهر هنا.</div>`;
  return `<div class="card">${list.map(i => `<div class="row tap" data-id="${esc(i._id)}"><div class="grow"><b>${esc(i.title)}</b><small>${esc(i.project || 'عام')} · ${fdate(i.date || i.updated)}</small>${i.note ? `<small class="muted ell">${esc(i.note)}</small>` : ''}</div>${flag(i)}${pill(stOf(i) || 'idea')}<span class="chev">›</span></div>`).join('')}</div>`;
}

function logPage() {
  const q = state.q.trim(), f = state.filter;
  let list = reqs().slice().sort((a, b) => iso(b.date) - iso(a.date));
  if (f !== 'all') list = list.filter(r => stOf(r) === f);
  if (q) list = list.filter(r => (r.request + ' ' + (r.project || '') + ' ' + (r.notes || '')).includes(q));
  const shown = list.slice(0, state.limit);
  const taps = ACT.slice(0, 25);
  return `${taps.length ? `<h2 class="sec">آخر ضغطاتك (${AR(ACT.length)})</h2>
  <div class="card">${taps.map(a => `<div class="row tap" data-act="${esc(a.id)}"><div class="grow"><b>${esc(a.action)}</b><small>${esc(a.title)} · ${ftime(a.ts)}</small></div><span class="chev">›</span></div>`).join('')}</div>` : ''}
  <h2 class="sec">سجل الطلبات</h2>
  <input class="search" id="q" placeholder="دوّر في السجل…" value="${esc(state.q)}">
  <div class="chips">${[['all', 'الكل'], ['waiting', 'مستني'], ['progress', 'قيد التنفيذ'], ['blocked', 'متعثر'], ['done', 'تم']].map(([k, l]) => `<button class="chip ${f === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
  <h2 class="sec">${AR(list.length)} صف</h2>
  <div class="card">${shown.map(r => `<div class="row tap" data-id="${esc(r._id)}"><div class="grow"><b>${esc(String(r.request).slice(0, 120))}</b>
    <small>${fdate(r.date)} · ${esc(r.project || 'عام')}${r.owner ? ' · ' + esc(r.owner) : ''}</small>
    ${r.notes ? `<small class="muted ell">${esc(String(r.notes).slice(0, 110))}</small>` : ''}</div>${flag(r)}${pill(stOf(r))}<span class="chev">›</span></div>`).join('')}</div>
  ${list.length > shown.length ? `<button class="btn" id="more">المزيد (${AR(list.length - shown.length)})</button>` : ''}`;
}

function weekData() {
  const today = new Date();
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today.getTime() - i * DAY);
    const k = cairoDay(d);
    const added = reqs().filter(r => cairoDay(r.date) === k).length;
    const closed = reqs().filter(r => stOf(r) === 'done' && cairoDay(r.updated || r.date) === k).length;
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
    <div class="card kpi t-cyan tap" data-kpi="log"><b>${LAT(w.added)}</b><span>اتضاف في 7 أيام</span><i class="hint">السجل ›</i></div>
    <div class="card kpi t-ok tap" data-kpi="log"><b>${LAT(w.closed)}</b><span>اتقفل في 7 أيام</span><i class="hint">السجل ›</i></div>
  </div>
  <h2 class="sec">يوم بيوم</h2>
  <div class="card">${w.days.map(d => `<div class="row tap" data-kpi="log"><div class="grow"><b>${fday(d.d)}</b>
    <div class="bar" style="margin-top:6px"><i style="width:${Math.round(d.added / max * 100)}%"></i></div>
    <div class="bar" style="margin-top:3px"><i style="width:${Math.round(d.closed / max * 100)}%;background:linear-gradient(90deg,#22e3a0,#22d3ee)"></i></div>
    </div><div class="wcol"><div>+${AR(d.added)}</div><div>✓${AR(d.closed)}</div></div><span class="chev">›</span></div>`).join('')}</div>
  <h2 class="sec">أعلى المشاريع حركة</h2>
  <div class="card">${w.top.length ? w.top.map(([p, n]) => `<div class="row tap" data-proj="${esc(p)}"><div class="grow"><b>${esc(p)}</b><div class="bar"><i style="width:${Math.round(n / w.top[0][1] * 100)}%"></i></div></div><div class="wcol">${AR(n)}</div><span class="chev">›</span></div>`).join('') : `<div class="empty">مفيش حركة في الأسبوع</div>`}</div>
  <div class="card tap" style="margin-top:10px" data-proj="${esc(w.moved)}"><span class="muted tiny">المشروع اللي اتحرك أكتر: </span><b>${esc(w.moved)}</b> <span class="chev">›</span></div>
  <button class="btn" id="card-btn">نزّل كارت الأسبوع 1080×1350</button>`;
}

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
  logAct('', 'كارت الأسبوع', 'week', 'نزّل كارت الأسبوع');
}

/* ---------- drill-down lists (كل رقم في النظرة العامة بيفتح قايمته) ---------- */
const LIST_DEFS = {
  projects: { title: 'المشاريع', k: 'projects', filter: () => projects() },
  tasks: { title: 'المهام المفتوحة', k: 'tasks', filter: () => openTasks() },
  waiting: { title: 'مستني ردك', k: 'requests', filter: () => reqs().filter(r => stOf(r) === 'waiting') },
  blocked: { title: 'متعثر', k: 'requests', filter: () => reqs().filter(r => stOf(r) === 'blocked').concat(tasks().filter(t => stOf(t) === 'blocked')) },
  rules: { title: 'القواعد', k: 'rules', filter: () => rules() },
  videos: { title: 'الفيديوهات', k: 'videos', filter: () => vids() },
  accounts: { title: 'الحسابات', k: 'accounts', filter: () => accounts() },
  done: { title: 'اللي خلص', k: 'requests', filter: () => reqs().filter(r => stOf(r) === 'done').concat(tasks().filter(t => stOf(t) === 'done')) },
  hidden: { title: 'المخفي والمؤرشف', k: 'requests', filter: () => KINDS.reduce((a, [k]) => a.concat(allOf(k).filter(isHidden)), []) }
};

function listPage() {
  const def = LIST_DEFS[state.list] || LIST_DEFS.tasks;
  const items = def.filter();
  const kindOfItem = it => { const e = IDX.get(it._id); return e ? e.kind : 'request'; };
  return `<h2 class="sec">${esc(def.title)} (${AR(items.length)})</h2>
  ${items.length ? `<div class="card">${items.map(it => rowItem(it, kindOfItem(it))).join('')}</div>`
      : `<div class="empty"><b>مفيش حاجة هنا</b>القايمة فاضية دلوقتي.</div>`}`;
}

/* ---------- detail sheet + actions ---------- */
function fieldsOf(it, kind) {
  const F = [];
  const add = (l, v) => { if (v !== undefined && v !== null && String(v).trim() !== '') F.push([l, String(v)]); };
  if (kind === 'task') { add('المشروع', it.project); add('الحالة', stLabel(stOf(it))); add('الميعاد', it.due); add('الخطوة الجاية', it.next); add('آخر تحديث', it.updated || it.date); }
  else if (kind === 'request') { add('المشروع', it.project); add('الحالة', stLabel(stOf(it))); add('المسؤول', it.owner); add('التاريخ', it.date); add('آخر تحديث', it.updated); add('ملاحظات', it.notes); }
  else if (kind === 'project') {
    const pt = tasks().filter(t => t.project === it.name);
    add('الوصف', it.desc); add('مهام مفتوحة', AR(pt.filter(t => stOf(t) !== 'done').length)); add('مهام خلصت', AR(pt.filter(t => stOf(t) === 'done').length));
  }
  else if (kind === 'rule') { add('المشروع', it.project); add('الحالة', stLabel(stOf(it))); add('المصدر', it.source); add('التاريخ', it.date); }
  else if (kind === 'video') { add('القناة', it.channel); add('الكود', it.vid); add('الحالة', stLabel(stOf(it))); add('الحقوق', it.rights); add('ملاحظات', it.notes); }
  else if (kind === 'account') { add('المنصة', it.platform); add('الحالة', stLabel(stOf(it))); add('ملاحظات', it.notes); }
  else if (kind === 'idea') { add('المشروع', it.project); add('ملاحظات', it.note || it.notes); }
  const ch = ov(it._id);
  if (ch.state || ch.status) add('تغييرك', `${stLabel(ch.state || ch.status)} · ${fdate(ch.at)}`);
  return F;
}

const ACTIONS = {
  task: [['progress', 'ابدأ', 'go'], ['paused', 'وقف', 'pause'], ['done', 'خلص', 'ok'], ['frozen', 'جمّد', 'frz'], ['archived', 'أرشف', 'arc'], ['deleted', 'احذف', 'del'], ['locked', 'اقفل', 'lck']],
  request: [['progress', 'ابدأ', 'go'], ['paused', 'وقف', 'pause'], ['done', 'خلص', 'ok'], ['frozen', 'جمّد', 'frz'], ['archived', 'أرشف', 'arc'], ['deleted', 'احذف', 'del'], ['locked', 'اقفل', 'lck']],
  project: [['frozen', 'جمّد', 'frz'], ['archived', 'أرشف', 'arc'], ['deleted', 'احذف', 'del'], ['locked', 'اقفل', 'lck']],
  rule: [['active', 'فعّل', 'go'], ['off', 'وقّف', 'pause'], ['archived', 'أرشف', 'arc'], ['deleted', 'احذف', 'del']],
  video: [['archived', 'أرشف', 'arc'], ['deleted', 'احذف', 'del']],
  account: [['archived', 'أرشف', 'arc'], ['deleted', 'احذف', 'del']],
  idea: [['archived', 'أرشف', 'arc'], ['deleted', 'احذف', 'del']]
};
const STATE_WORDS = { progress: 'قيد التنفيذ', paused: 'واقف', done: 'تم', frozen: 'مجمّد', archived: 'مؤرشف', deleted: 'محذوف', locked: 'مقفول', active: 'مفعّل', off: 'موقوف' };

function openSheet(id, silent) {
  const e = IDX.get(id);
  if (!e) { toast('البند مش موجود'); return; }
  state.sheet = id;
  const { it, kind } = e;
  const F = fieldsOf(it, kind);
  const acts = (ACTIONS[kind] || []);
  const isStat = (kind === 'task' || kind === 'request' || kind === 'rule');
  const steps = (it.steps || []).map(s => `<div class="step st-${esc(s.s)}"><i></i>${esc(s.t)}</div>`).join('');
  const links = (it.links || []).map(l => `<a class="lnk" href="${esc(l)}" target="_blank" rel="noopener">${esc(l)}</a>`).join('');
  const projTasks = kind === 'project' ? tasks().filter(t => t.project === it.name) : [];
  $('#sheet-host').innerHTML = `<div class="sheet-wrap" data-close="1"><div class="sheet" role="dialog" aria-modal="true">
    <div class="grab"></div>
    <div class="sheet-head"><h3>${esc(titleOf(it))}</h3><button class="x" data-close="1" aria-label="قفل">✕</button></div>
    <div class="sheet-meta">${esc(kind === 'task' ? 'مهمة' : kind === 'request' ? 'طلب' : kind === 'project' ? 'مشروع' : kind === 'rule' ? 'قاعدة' : kind === 'video' ? 'فيديو' : kind === 'account' ? 'حساب' : 'فكرة')}${subOf(it, kind) ? ' · ' + esc(subOf(it, kind)) : ''} ${flag(it)}${pill(stOf(it))}</div>
    ${steps ? `<div class="steps">${steps}</div>` : ''}
    <div class="fields">${F.map(([l, v]) => `<div class="f"><span>${esc(l)}</span><b>${esc(String(v).slice(0, 400))}</b></div>`).join('')}</div>
    ${links ? `<div class="links">${links}</div>` : ''}
    ${projTasks.length ? `<h4 class="sub">مهام المشروع (${AR(projTasks.length)})</h4><div class="card">${projTasks.map(t => rowItem(t, 'task')).join('')}</div>` : ''}
    <h4 class="sub">نفّذ</h4>
    <div class="acts">${acts.map(([k, label, cls]) => `<button class="ab ${cls} ${(isStat && stOf(it) === k) || ov(it._id).state === k ? 'on' : ''}" data-act-id="${esc(it._id)}" data-act="${esc(k)}">${label}</button>`).join('')}
      ${ov(it._id).state || ov(it._id).status ? `<button class="ab undo" data-act-id="${esc(it._id)}" data-act="reset">رجّع زي الأول</button>` : ''}
    </div>
    <p class="tiny muted" style="margin:10px 2px 0"><b style="color:#ffd166">التغيير محفوظ على جهازك — مش مربوط بالنظام.</b><br>كل ضغطة بتتسجل في السجل بالوقت، والتغيير بيظهر في التطبيق على الجهاز ده بس.</p>
  </div></div>`;
  if (!silent) logAct(it._id, titleOf(it), kind, "فتح تفاصيل: " + String(titleOf(it)).slice(0, 60));
  render(); // refresh page under the sheet
}
function closeSheet() { state.sheet = null; $('#sheet-host').innerHTML = ''; }

function applyChange(id, key, label) {
  const e = IDX.get(id); if (!e) return;
  const it = e.it, kind = e.kind;
  const prev = JSON.parse(JSON.stringify(ov(id)));
  if (key === 'reset') OV[id] = {};
  else if (kind === 'task' || kind === 'request' || kind === 'rule') {
    if (key === 'archived' || key === 'deleted' || key === 'frozen' || key === 'locked') OV[id] = Object.assign({}, ov(id), { state: key, at: new Date().toISOString() });
    else OV[id] = Object.assign({}, ov(id), { state: null, status: key, at: new Date().toISOString() });
  } else OV[id] = Object.assign({}, ov(id), { state: key, at: new Date().toISOString() });
  saveOV();
  logAct(id, titleOf(it), kind, `${label} — ${String(titleOf(it)).slice(0, 70)}`);
  render();
  if (state.sheet === id) { if (key === 'archived' || key === 'deleted') closeSheet(); else openSheetSilent(id); }
  toast(`${label} · ${STATE_WORDS[key] || ''}`, 3200, () => { OV[id] = prev; saveOV(); logAct(id, titleOf(it), kind, 'تراجع عن: ' + label); render(); });
}
function openSheetSilent(id) { const s = state.sheet; openSheet(id, true); state.sheet = s; }

/* ================= مركز القيادة (مدمج من الداشبورد القديم) ================= */
const CC = () => D().cc || {};
const ccMeta = () => CC().meta || {};
const ccVids = () => CC().videos || [];
const ccStages = () => (CC().board || {}).stages || [];
const ccBy = () => (CC().board || {}).by || {};
const ccCh = id => (CC().channels || {})[id] || {};
const ccChList = () => (CC().overview || {}).channels || [];
const ccName = id => (ccChList().find(c => c.id === id) || {}).name || id;
const CC_TABS = [['ov', 'القناتان'], ['board', 'الطابور'], ['cal', 'التقويم'], ['money', 'الأرباح'], ['pol', 'السياسات'], ['agents', 'الوكلاء'], ['vids', 'الفيديوهات'], ['log', 'السجل'], ['rep', 'التقرير']];
const ccn = v => AR(Number(v) || 0);
Object.assign(state, { ccTab: state.ccTab || 'ov', ccQ: state.ccQ || '', ccChId: state.ccChId || 'legends', ccFilter: state.ccFilter || 'all', ccLimit: state.ccLimit || 40 });
const ccRow = (title, sub, right, attrs) => `<div class="row tap" ${attrs || ''}><div class="grow"><b>${esc(String(title || '').slice(0, 110))}</b>${sub ? `<small>${sub}</small>` : ''}</div>${right || ''}<span class="chev">›</span></div>`;

function ccTabsBar() {
  return `<div class="chips" style="margin-bottom:10px">${CC_TABS.map(([k, l]) => `<button class="chip ${state.ccTab === k ? 'on' : ''}" data-cctab="${k}">${l}</button>`).join('')}</div>`;
}
function ccPage() {
  const t = state.ccTab;
  const body = t === 'ov' ? ccOv() : t === 'board' ? ccBoard() : t === 'cal' ? ccCal() : t === 'money' ? ccMoney() : t === 'pol' ? ccPol() : t === 'agents' ? ccAgents() : t === 'vids' ? ccVidsPage() : t === 'log' ? ccLog() : ccRep();
  const m = ccMeta();
  return `<div class="card" style="margin-bottom:10px"><b style="font-size:13.5px">مركز القيادة الكامل</b>
    <small class="muted" style="font-size:11.5px;display:block">مدمج من داشبورد القيادة القديم · بيانات مسحوبة ${fdate(m.pulled_at)} · ${ccn(m.rows_total)} صف في سجل التشغيل</small>
    <small class="muted" style="font-size:11px;display:block;margin-top:4px">ده عرض كامل لبيانات مركز القيادة على جهازك — التعديلات بتتسجل هنا كمان.</small></div>
  ${ccTabsBar()}${body}`;
}

function ccOv() {
  const m = ccMeta(), o = CC().overview || {}, tt = o.totals || {}, s = o.studio || {}, st = s.totals || {};
  const dayPct = Math.round((m.plan_day || 0) / (m.plan_days || 90) * 100);
  return `
  <div class="card" style="margin-bottom:10px"><div class="prow"><span>خطة 90 يوم — يوم ${ccn(m.plan_day)} من ${ccn(m.plan_days)}</span><span>${ccn(tt.plan_pct)}%</span></div>
    <div class="bar"><i style="width:${Math.min(100, dayPct)}%"></i></div>
    <small class="muted" style="font-size:11px">الهدف: ${ccn((m.plan_target || {}).long)} فيلم طويل · ${ccn((m.plan_target || {}).short)} شورت</small></div>
  <div class="grid">
    <div class="card kpi t-cyan tap" data-ccvfilter="published"><b>${LAT(tt.published||0)}</b><span>فيديو منشور</span><i class="hint">القايمة ›</i></div>
    <div class="card kpi t-violet tap" data-ccvfilter="all"><b>${LAT(tt.videos_api||0)}</b><span>في الكتالوج</span><i class="hint">القايمة ›</i></div>
    <div class="card kpi t-warn tap" data-cctab="board"><b>${LAT(tt.in_production||0)}</b><span>قيد الإنتاج</span><i class="hint">الطابور ›</i></div>
    <div class="card kpi t-bad tap" data-ccvfilter="private"><b>${LAT(tt.published_private||0)}</b><span>نسخ Private</span><i class="hint">القايمة ›</i></div>
  </div>
  <h2 class="sec">القناتان</h2>
  <div class="grid">${ccChList().map(c => {
    const mo = c.monetization || {};
    return `<div class="card tap" data-ccch="${esc(c.id)}"><b style="font-size:14px">${esc(c.name)}</b>
      <div class="prow"><span>${ccn(mo.subscribers)} مشترك</span><span>${ccn(mo.hours)} ساعة</span></div>
      <div class="bar"><i style="width:${Math.min(100, mo.pct_subs || 0)}%"></i></div>
      <small class="muted" style="font-size:11px">${mo.eligible ? 'مؤهل لـ YPP' : 'محتاج ' + ccn(mo.need_subs) + ' مشترك و ' + ccn(mo.need_hours) + ' ساعة'}</small></div>`;
  }).join('')}</div>
  <h2 class="sec">استوديو يوتيوب (عدّاد الظهور)</h2>
  <div class="card">
    ${[['الكل', st.all], ['عام', st.public], ['خاص', st.private], ['مسودات', st.drafts]].map(([l, v]) => `<div class="row tap" data-ccstudio="1"><div class="grow"><b>${l}</b></div><div class="wcol">${ccn(v)}</div><span class="chev">›</span></div>`).join('')}
    <small class="muted" style="font-size:11px;display:block;margin-top:6px">المصدر: ${esc(s.source || '')} · ${fdate(s.as_of)}</small>
  </div>
  <h2 class="sec">آخر مزامنة</h2>
  <div class="card">${(o.last_sync || []).map(x => ccRow(ccName(x.channel_id) + ' · ' + (x.source || ''), `${esc(String(x.msg || '').slice(0, 90))} · ${fdate(x.ts)}`, `<span class="pill ${x.status === 'ok' ? 'p-done' : 'p-blocked'}">${x.status === 'ok' ? 'تمام' : 'خطأ'}</span>`, 'data-ccsync="1"')).join('') || '<div class="empty">—</div>'}</div>`;
}

function ccChannelPage() {
  const id = state.ccChId, c = ccCh(id), m = c.metrics || {}, mo = c.monetization || {}, ch = c.channel || {};
  const bar = (label, pct, note) => `<div class="prow"><span>${label}</span><span>${ccn(pct)}%</span></div><div class="bar"><i style="width:${Math.min(100, pct || 0)}%"></i></div><small class="muted" style="font-size:11px;display:block;margin-bottom:8px">${note}</small>`;
  return `<button class="btn" data-cctab="ov" style="margin-bottom:10px">‹ رجوع للقناتين</button>
  <div class="card"><b style="font-size:15px">${esc(ch.name || ccName(id))}</b>
    <small class="muted" style="font-size:11.5px;display:block">${esc(ch.goal || '')}</small>
    <small class="muted" style="font-size:11px;display:block">${esc(ch.note || '')}</small>
    <div class="prow"><span>مشتركين</span><b>${ccn(m.subscribers)}</b></div>
    <div class="prow"><span>مشاهدات</span><b>${ccn(m.views)}</b></div>
    <div class="prow"><span>ساعات مشاهدة</span><b>${ccn(m.watch_hours)}</b></div>
    <div class="prow"><span>مشاهدات شورتس ٩٠ يوم</span><b>${ccn(m.shorts_views_90d)}</b></div>
    <div class="prow"><span>الاحتفاظ</span><b>${ccn(m.retention)}%</b></div>
    <div class="prow"><span>متوسط المدة</span><b>${ccn(m.avg_view_duration)}ث</b></div>
    <div class="prow"><span>فيديوهات القناة</span><b>${ccn(m.videos_total)}</b></div>
    <div class="prow"><span>مشتركين جدد ٣٠ يوم</span><b>${ccn(m.new_subscribers_30d)}</b></div>
    <small class="muted" style="font-size:11px;display:block;margin-top:6px">آخر مزامنة ${fdate(m.synced_at)}</small>
  </div>
  <h2 class="sec">طريق YPP</h2>
  <div class="card">
    ${bar('مشتركين', mo.pct_subs, `محتاج ${ccn(mo.need_subs)} كمان`)}
    ${bar('ساعات مشاهدة', mo.pct_hours, `محتاج ${ccn(mo.need_hours)} ساعة`)}
    ${bar('مشاهدات شورتس', mo.pct_shorts, `محتاج ${ccn(mo.need_shorts)} مشاهدة`)}
    <small class="muted" style="font-size:11px">${mo.eligible ? 'القناة مؤهلة' : 'لسه مش مؤهلة'}${mo.revenue != null ? ' · أرباح ' + mo.revenue : ''}</small>
  </div>
  <h2 class="sec">أقوى ٦ فيديوهات</h2>
  <div class="card">${(c.top || []).map(v => ccRow(v.title, `${fdate(v.publish_at)} · ${ccn(v.views)} مشاهدة`, pill(v.status), `data-ccvid="${v.id}"`)).join('') || '<div class="empty">—</div>'}</div>
  <h2 class="sec">أضعف ٦ فيديوهات</h2>
  <div class="card">${(c.weak || []).map(v => ccRow(v.title, `${fdate(v.publish_at)} · ${ccn(v.views)} مشاهدة`, pill(v.status), `data-ccvid="${v.id}"`)).join('') || '<div class="empty">—</div>'}</div>
  <h2 class="sec">فحص السياسات</h2>
  <div class="card">${(c.policies || []).map(p => ccRow('فحص فيديو #' + p.video_id, `اتفحص: ${ccn(p.checked)} · عدّى: ${ccn(p.passed)}`, '', `data-ccvid="${p.video_id}"`)).join('') || '<div class="empty">مفيش فحوصات مسجلة</div>'}</div>`;
}

function ccBoard() {
  const stages = ccStages(), by = ccBy(), pr = (CC().control || {}).production || {};
  const cnt = {};
  (pr.stages || []).forEach(s => cnt[s.no] = s.c);
  return `<div class="grid">
    <div class="card kpi t-cyan tap" data-ccvfilter="published"><b>${LAT(pr.published_public||0)}</b><span>منشور عام</span></div>
    <div class="card kpi t-violet tap" data-ccvfilter="production"><b>${LAT(pr.in_production||0)}</b><span>قيد الإنتاج</span></div>
  </div>
  <h2 class="sec">الطابور — ١٤ مرحلة</h2>
  <div class="card">${stages.map(s => {
    const n = (by[String(s.no)] || []).length;
    return `<div class="row tap" data-ccstage="${s.no}"><div class="grow"><b>${ccn(s.no)}. ${esc(s.name)}</b><small>${esc(s.owner)}</small></div>
      <span class="pill ${n ? 'p-progress' : 'p-paused'}">${ccn(n)}</span><span class="chev">›</span></div>`;
  }).join('')}</div>
  <h2 class="sec">دورات التشغيل</h2>
  <div class="card">
    <div class="prow"><span>الجدولة</span><b>${esc((CC().control || {}).schedule ? CC().control.schedule.cron : '—')}</b></div>
    <div class="prow"><span>الدورة الجاية</span><b>${fdate(((CC().control || {}).schedule || {}).next_cron_utc)}</b></div>
    <div class="prow"><span>دورات مسجلة</span><b>${ccn(((CC().control || {}).schedule || {}).cron_runs_recorded)}</b></div>
    ${(((CC().control || {}).schedule || {}).recent_runs || []).map(r => ccRow(r.job + ' · ' + r.source, `${fdate(r.ts)} · ${esc(r.msg)}`, `<span class="pill ${r.status === 'done' ? 'p-done' : 'p-blocked'}">${r.status === 'done' ? 'تمام' : esc(r.status)}</span>`, 'data-ccrun="1"')).join('')}
  </div>`;
}

function ccCal() {
  const cal = CC().calendar || {}, entries = cal.entries || [];
  const byDay = {};
  entries.forEach(e => { (byDay[e.day] = byDay[e.day] || []).push(e); });
  const days = Object.keys(byDay).sort();
  return `<div class="grid">
    <div class="card kpi t-cyan tap" data-cctab="board"><b>${LAT(cal.days||0)}</b><span>يوم في الخطة</span></div>
    <div class="card kpi t-violet tap" data-cctab="board"><b>${LAT(entries.length)}</b><span>سِتّ منشورة مجدولة</span></div>
  </div>
  <h2 class="sec">التقويم — ${ccn(entries.length)} مدخل</h2>
  <div class="card">${days.map(d => {
    const list = byDay[d];
    const chs = [...new Set(list.map(e => ccName(e.channel_id)))].join(' · ');
    return `<div class="row tap" data-ccday="${esc(d)}"><div class="grow"><b>${esc(d)}</b><small>${esc(chs)} · ${ccn(list.length)} مدخل</small></div><span class="chev">›</span></div>`;
  }).join('') || '<div class="empty">مفيش مدخلات</div>'}</div>`;
}

function ccMoney() {
  const decs = (CC().decisions || []).filter(d => d.scope === 'monetization');
  return `<h2 class="sec">الأرباح وشروط YPP</h2>
  <div class="card">${ccChList().map(c => {
    const mo = c.monetization || {};
    return `<div class="row tap" data-ccch="${esc(c.id)}"><div class="grow"><b>${esc(c.name)}</b>
      <small>${ccn(mo.subscribers)} مشترك · ${ccn(mo.hours)} ساعة · ${ccn(mo.shorts_views)} مشاهدة شورتس</small>
      <div class="bar" style="margin-top:6px"><i style="width:${Math.min(100, mo.pct_subs || 0)}%"></i></div>
      <div class="bar" style="margin-top:3px"><i style="width:${Math.min(100, mo.pct_hours || 0)}%;background:linear-gradient(90deg,#22e3a0,#22d3ee)"></i></div>
      </div><span class="pill ${mo.eligible ? 'p-done' : 'p-waiting'}">${mo.eligible ? 'مؤهل' : 'لسه'}</span><span class="chev">›</span></div>`;
  }).join('')}</div>
  <h2 class="sec">قرارات مرتبطة</h2>
  <div class="card">${decs.map(d => ccRow('قرار #' + d.id + ' · ' + d.scope, `${esc(String(d.text).slice(0, 160))} · ${fdate(d.ts)}`, '', `data-ccdec="${d.id}"`)).join('') || '<div class="empty">مفيش</div>'}</div>`;
}

function ccPol() {
  return `<h2 class="sec">فحص السياسات</h2>
  <div class="card">${ccChList().map(c => {
    const ch = ccCh(c.id), pol = ch.policies || [];
    const checked = pol.reduce((n, p) => n + (p.checked || 0), 0);
    const passed = pol.reduce((n, p) => n + (p.passed || 0), 0);
    return `<div class="row tap" data-ccch="${esc(c.id)}"><div class="grow"><b>${esc(c.name)}</b>
      <small>${ccn(pol.length)} فحص · اتفحص ${ccn(checked)} · عدّى ${ccn(passed)}</small></div>
      <span class="pill ${checked && passed === checked ? 'p-done' : 'p-waiting'}">${checked && passed === checked ? 'سليم' : 'مراجعة'}</span><span class="chev">›</span></div>`;
  }).join('')}</div>
  <h2 class="sec">نسخ Private (خطر مخالفة)</h2>
  <div class="card">${ccVids().filter(v => v.pr === 'private').slice(0, 12).map(v => ccRow(v.t, `${ccName(v.ch)} · ${ccn(v.views)} مشاهدة`, '<span class="pill p-frozen">خاص</span>', `data-ccvid="${v.id}"`)).join('') || '<div class="empty">مفيش نسخ خاصة</div>'}</div>
  <h2 class="sec">قرارات السياسات</h2>
  <div class="card">${(CC().decisions || []).map(d => ccRow('#' + d.id + ' · ' + esc(d.actor), esc(String(d.text).slice(0, 150)), '', `data-ccdec="${d.id}"`)).join('')}</div>`;
}

function ccAgents() {
  const agents = CC().agents || [], tasks = ((CC().control || {}).tasks || []).concat(((CC().control || {}).recent_done || []));
  return `<h2 class="sec">الوكلاء (${ccn(agents.length)})</h2>
  <div class="card">${agents.map(a => {
    const mine = tasks.filter(t => t.agent_id === a.id);
    const open = mine.filter(t => t.status !== 'done').length;
    return `<div class="row tap" data-ccagent="${esc(a.id)}"><div class="grow"><b>${esc(a.name)}</b><small>${esc(String(a.role || '').slice(0, 80))}</small></div>
      <span class="pill ${open ? 'p-progress' : 'p-paused'}">${ccn(mine.length)} مهمة</span><span class="chev">›</span></div>`;
  }).join('')}</div>
  <h2 class="sec">مهام الوكلاء المفتوحة</h2>
  <div class="card">${((CC().control || {}).tasks || []).map(t => ccRow(t.title, `الحالة: ${esc(t.status)} · ${fdate(t.updated_at)}${t.evidence ? ' · ' + esc(String(t.evidence).slice(0, 70)) : ''}`, '', `data-cctask="${t.id}"`)).join('') || '<div class="empty">مفيش مهام</div>'}</div>
  <h2 class="sec">خلصت قريبًا</h2>
  <div class="card">${((CC().control || {}).recent_done || []).map(t => ccRow(t.title, `${fdate(t.updated_at)}${t.evidence ? ' · ' + esc(String(t.evidence).slice(0, 70)) : ''}`, '<span class="pill p-done">تم</span>', `data-cctask="${t.id}"`)).join('') || '<div class="empty">—</div>'}</div>`;
}

function ccVidsPage() {
  const q = (state.ccQ || '').trim(), f = state.ccFilter || 'all';
  let list = ccVids().slice();
  if (f === 'published') list = list.filter(v => v.st === 'published');
  else if (f === 'private') list = list.filter(v => v.pr === 'private');
  else if (f === 'production') list = list.filter(v => v.st !== 'published');
  else if (f === 'short') list = list.filter(v => v.k === 'short');
  else if (f === 'long') list = list.filter(v => v.k !== 'short');
  if (q) list = list.filter(v => (v.t + ' ' + ccName(v.ch)).includes(q));
  list.sort((a, b) => iso(b.pub || b.upd) - iso(a.pub || a.upd));
  const shown = list.slice(0, state.ccLimit);
  const F = [['all', 'الكل'], ['published', 'منشور'], ['private', 'خاص'], ['production', 'مش منشور'], ['short', 'شورت'], ['long', 'طويل']];
  return `<input class="search" id="ccq" placeholder="دوّر في ${ccn(ccVids().length)} فيديو…" value="${esc(state.ccQ)}">
  <div class="chips">${F.map(([k, l]) => `<button class="chip ${f === k ? 'on' : ''}" data-ccvf="${k}">${l}</button>`).join('')}</div>
  <h2 class="sec">${ccn(list.length)} فيديو</h2>
  <div class="card">${shown.map(v => ccRow(v.t, `${ccName(v.ch)} · ${v.k === 'short' ? 'شورت' : 'طويل'} · ${fdate(v.pub || v.upd)} · ${ccn(v.views)} مشاهدة`, pill(v.st), `data-ccvid="${v.id}"`)).join('') || '<div class="empty">مفيش نتايج</div>'}</div>
  ${list.length > shown.length ? `<button class="btn" id="ccmore">المزيد (${ccn(list.length - shown.length)})</button>` : ''}`;
}

function ccLog() {
  const aud = CC().audit || [], act = ((CC().control || {}).activity || []);
  return `<h2 class="sec">سجل الأوامر (${ccn(aud.length)})</h2>
  <div class="card">${aud.slice(0, 60).map(a => ccRow(a.action + ' · ' + esc(a.actor || ''), `${esc(String(a.target || '').slice(0, 60))} · ${fdate(a.ts)}`, '', `data-ccaud="${a.id}"`)).join('') || '<div class="empty">—</div>'}</div>
  <h2 class="sec">آخر نشاط في المركز</h2>
  <div class="card">${act.slice(0, 30).map(a => ccRow(a.action + ' · ' + esc(a.actor || ''), `${esc(String(a.detail || a.target || '').slice(0, 70))} · ${fdate(a.ts)}`, '', `data-ccaud="${a.id}"`)).join('') || '<div class="empty">—</div>'}</div>`;
}

function ccRep() {
  const txt = CC().report || 'مفيش تقرير محفوظ';
  return `<h2 class="sec">التقرير اليومي</h2>
  <div class="card"><pre style="white-space:pre-wrap;font-size:12px;line-height:1.7;margin:0;font-family:inherit">${esc(txt)}</pre></div>
  <button class="btn" id="cccopy">انسخ التقرير</button>`;
}

/* ---------- شيت مركز القيادة ---------- */
function ccSheet(title, fields, extra) {
  $('#sheet-host').innerHTML = `<div class="sheet-wrap" data-close="1"><div class="sheet" role="dialog" aria-modal="true">
    <div class="grab"></div>
    <div class="sheet-head"><h3>${esc(String(title).slice(0, 120))}</h3><button class="x" data-close="1" aria-label="قفل">✕</button></div>
    <div class="fields">${fields.filter(f => f[1] != null && String(f[1]).trim() !== '').map(([l, v]) => `<div class="f"><span>${esc(l)}</span><b>${esc(String(v).slice(0, 400))}</b></div>`).join('')}</div>
    ${extra || ''}
    <p class="tiny muted" style="margin:10px 2px 0">ده عرض لبيانات مركز القيادة المدمجة — مش بيعدّل النظام.</p>
  </div></div>`;
  render();
}

function openCcVideo(id) {
  const v = ccVids().find(x => String(x.id) === String(id));
  if (!v) return toast('الفيديو مش موجود');
  const link = v.url ? `<div class="links"><a class="lnk" href="${esc(v.url)}" target="_blank" rel="noopener">افتح على يوتيوب ›</a></div>` : '';
  ccSheet(v.t, [['القناة', ccName(v.ch)], ['النوع', v.k === 'short' ? 'شورت' : 'فيلم طويل'], ['الحالة', stLabel(v.st)], ['الخصوصية', v.pr === 'public' ? 'عام' : 'خاص'], ['المرحلة', v.stage], ['المشاهدات', ccn(v.views)], ['تاريخ النشر', v.pub ? fdate(v.pub) : '—'], ['المسؤول', v.owner], ['ملاحظات', v.note], ['كود يوتيوب', v.yt]], link);
  logAct('cc-vid-' + v.id, v.t, 'cc-video', 'فتح فيديو: ' + String(v.t).slice(0, 60));
}

function openCcStage(no) {
  const s = ccStages().find(x => String(x.no) === String(no));
  const items = ccBy()[String(no)] || [];
  const list = items.length ? `<h4 class="sub">البند في المرحلة (${ccn(items.length)})</h4><div class="card">${items.map(i => ccRow(i.title, `${ccName(i.channel_id)} · ${fdate(i.updated_at)}`, pill(i.status), `data-ccvid="${i.id}"`)).join('')}</div>` : `<div class="empty">مفيش حاجة في المرحلة دي</div>`;
  ccSheet(s ? s.no + '. ' + s.name : 'مرحلة', [['المسؤول', s && s.owner], ['عدد البنود', items.length]], list);
  logAct('cc-stage-' + no, s ? s.name : no, 'cc-stage', 'فتح مرحلة: ' + (s ? s.name : no));
}

function openCcDay(d) {
  const list = ((CC().calendar || {}).entries || []).filter(e => e.day === d);
  ccSheet(d, [['عدد المدخلات', list.length]], `<h4 class="sub">المدخلات</h4><div class="card">${list.map(e => ccRow(e.title, `${ccName(e.channel_id)} · ${e.slot} · ${esc(e.status || '')} · ${esc(e.owner || '')}`, e.video_id ? pill('published') : '', e.video_id ? `data-ccvid="${e.video_id}"` : '')).join('')}</div>`);
  logAct('cc-day-' + d, d, 'cc-day', 'فتح يوم: ' + d);
}

function openCcAgent(id) {
  const a = (CC().agents || []).find(x => x.id === id) || {};
  const tasks = (((CC().control || {}).tasks || []).concat(((CC().control || {}).recent_done || []))).filter(t => t.agent_id === id);
  ccSheet(a.name || id, [['الدور', a.role], ['الحالة', a.reported_status], ['ملاحظة', a.reported_note], ['متوسط التقييم', a.avg]], `<h4 class="sub">معايير التقييم</h4><div class="card">${(a.criteria || []).map(c => ccRow(c.name, c.score != null ? 'درجة ' + c.score : 'لسه مش متقيّم', '')).join('')}</div>${tasks.length ? `<h4 class="sub">مهامه (${ccn(tasks.length)})</h4><div class="card">${tasks.map(t => ccRow(t.title, `${esc(t.status)} · ${fdate(t.updated_at)}`, '')).join('')}</div>` : ''}`);
  logAct('cc-agent-' + id, a.name || id, 'cc-agent', 'فتح وكيل: ' + (a.name || id));
}

function openCcAudit(id) {
  const a = ((CC().audit || []).concat(((CC().control || {}).activity || []))).find(x => String(x.id) === String(id)) || {};
  ccSheet(a.action || 'سجل', [['الفاعل', a.actor], ['الإجراء', a.action], ['الهدف', a.target], ['التفاصيل', a.detail], ['الوقت', fdate(a.ts)]]);
  logAct('cc-aud-' + id, a.action, 'cc-audit', 'فتح سجل: ' + a.action);
}

function openCcTask(id) {
  const all = ((CC().control || {}).tasks || []).concat(((CC().control || {}).recent_done || []));
  const t = all.find(x => String(x.id) === String(id)) || {};
  ccSheet(t.title || 'مهمة', [['الحالة', t.status], ['الأولوية', t.priority], ['الوكيل', t.agent_id], ['الميعاد', t.due_at ? fdate(t.due_at) : '—'], ['الدليل', t.evidence], ['آخر تحديث', fdate(t.updated_at)]]);
  logAct('cc-task-' + id, t.title, 'cc-task', 'فتح مهمة وكيل: ' + String(t.title || '').slice(0, 60));
}

/* ---------- router ---------- */
const NAV = [['/', '◎', 'نظرة'], ['/cc', '⚙', 'القيادة'], ['/smart', '✦', 'المهام'], ['/forget', '☁', 'أنساها'], ['/projects', '▦', 'مشاريع'], ['/follow', '⏳', 'متابعات'], ['/ideas', '✧', 'أفكار'], ['/log', '☰', 'السجل'], ['/week', '▤', 'الأسبوع']];
function renderNav() {
  $('#nav').innerHTML = NAV.map(([k, i, t]) => `<a href="#${k}" class="${state.route === k ? 'on' : ''}"><i>${i}</i>${t}</a>`).join('');
}
function render() {
  const r = state.route;
  const map = { '/': overview, '/cc': ccPage, '/cc/ch': ccChannelPage, '/smart': smart, '/forget': forget, '/projects': projectsPage, '/follow': follow, '/ideas': ideasPage, '/log': logPage, '/week': week, '/list': listPage };
  $('#view').innerHTML = (map[r] || overview)();
  renderNav();
  const synced = $('#synced');
  synced.textContent = 'آخر تحديث ' + fdate(D().generated);
  const s = $('#stale');
  if (state.stale) { s.hidden = false; s.textContent = 'بيانات قديمة من ' + fdate(D().generated); } else s.hidden = true;
}
function go() {
  const h = location.hash.replace('#', '') || '/';
  state.route = NAV.some(n => n[0] === h) || h === '/list' || h === '/cc/ch' ? h : '/';
  render();
}
window.addEventListener('hashchange', go);

function goList(key) { state.list = key; location.hash = '#/list'; if (state.route === '/list') render(); }
function openProjectByName(name) {
  const p = allOf('projects').find(x => x.name === name);
  if (p) openSheet(p._id); else { state.q = name; location.hash = '#/log'; }
}

document.addEventListener('click', e => {
  const act = e.target.closest('[data-act-id]');
  if (act) { applyChange(act.dataset.actId, act.dataset.act, act.textContent.trim()); return; }
  if (e.target.closest('[data-close]')) { closeSheet(); return; }
  const ccv = e.target.closest("[data-ccvid]"); if (ccv) { openCcVideo(ccv.dataset.ccvid); return; }
  const ccs = e.target.closest("[data-ccstage]"); if (ccs) { openCcStage(ccs.dataset.ccstage); return; }
  const ccd = e.target.closest("[data-ccday]"); if (ccd) { openCcDay(ccd.dataset.ccday); return; }
  const cca = e.target.closest("[data-ccagent]"); if (cca) { openCcAgent(cca.dataset.ccagent); return; }
  const ccu = e.target.closest("[data-ccaud]"); if (ccu) { openCcAudit(ccu.dataset.ccaud); return; }
  const cct = e.target.closest("[data-cctask]"); if (cct) { openCcTask(cct.dataset.cctask); return; }
  const ccc = e.target.closest("[data-ccch]"); if (ccc) { state.ccChId = ccc.dataset.ccch; state.ccTab = "ch"; location.hash = "#/cc/ch"; logAct("cc-ch-" + state.ccChId, ccName(state.ccChId), "cc-channel", "فتح قناة: " + ccName(state.ccChId)); return; }
  const cctab = e.target.closest("[data-cctab]"); if (cctab) { state.ccTab = cctab.dataset.cctab; if (state.route !== "/cc") location.hash = "#/cc"; else render(); logAct("cc-tab", state.ccTab, "cc-tab", "فتح تبويب مركز القيادة: " + state.ccTab); return; }
  const ccvf = e.target.closest("[data-ccvfilter]"); if (ccvf) { state.ccFilter = ccvf.dataset.ccvfilter; state.ccTab = "vids"; state.ccLimit = 40; if (state.route !== "/cc") location.hash = "#/cc"; else render(); return; }
  const ccvfl = e.target.closest("[data-ccvf]"); if (ccvfl) { state.ccFilter = ccvfl.dataset.ccvf; state.ccLimit = 40; render(); return; }
  if (e.target.id === "ccmore") { state.ccLimit += 60; render(); return; }
  if (e.target.id === "cccopy") { navigator.clipboard.writeText(CC().report || "").then(() => toast("اتنسخ"), () => toast("مش قادر أنسخ")); logAct("cc-rep", "التقرير اليومي", "cc-report", "نسخ التقرير"); return; }
  const t = e.target.closest('[data-id],[data-kpi],[data-proj],[data-act],[data-pv],[data-f],#more,#card-btn');
  if (!t) return;
  if (t.dataset.id) { openSheet(t.dataset.id); return; }
  if (t.dataset.act) { openSheet(t.dataset.act); return; }
  if (t.dataset.proj) { openProjectByName(t.dataset.proj); return; }
  if (t.dataset.kpi) {
    const k = t.dataset.kpi;
    if (k === 'log') { location.hash = '#/log'; return; }
    goList(k); return;
  }
  if (t.dataset.pv) { state.pv = t.dataset.pv; render(); }
  else if (t.dataset.f) { state.filter = t.dataset.f; state.limit = 40; render(); }
  else if (t.id === 'more') { state.limit += 60; render(); }
  else if (t.id === 'card-btn') drawCard();
});
document.addEventListener('input', e => {
  if (e.target.id === 'ccq') { state.ccQ = e.target.value; const p2 = e.target.selectionStart; render(); const q2 = $('#ccq'); if (q2) { q2.focus(); q2.setSelectionRange(p2, p2); } }
  if (e.target.id === 'q') { state.q = e.target.value; const pos = e.target.selectionStart; render(); const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos); }
});

/* ---------- toast + celebrate ---------- */
function toast(msg, ms = 2600, undo) {
  const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span>${undo ? ' <button class="tundo" id="tundo">تراجع</button>' : ''}`;
  t.hidden = false; clearTimeout(toast._t);
  if (undo) { const b = $('#tundo'); b.onclick = () => { undo(); t.hidden = true; toast('رجّعت زي الأول'); }; }
  toast._t = setTimeout(() => t.hidden = true, ms);
}
function celebrate(n) {
  if (!n) return;
  const c = $('#celebrate'); $('#celebrate-txt').textContent = `خلصت ${AR(n)} ${n === 1 ? 'صف' : 'صفوف'} جديد`;
  c.hidden = false; setTimeout(() => c.hidden = true, 1900);
}
function checkNewDone() {
  try {
    const doneIds = reqs().filter(r => stOf(r) === 'done').map(r => r._id + ':' + (r.updated || r.date));
    const seen = new Set(JSON.parse(localStorage.getItem('seen-done') || '[]'));
    const fresh = doneIds.filter(i => !seen.has(i)).length;
    localStorage.setItem('seen-done', JSON.stringify(doneIds.slice(-400)));
    if (seen.size) celebrate(fresh);
  } catch (e) { }
}

/* ---------- boot ---------- */
$('#gate-form').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('#gate-btn'), err = $('#gate-err'), pw = $('#pw').value;
  btn.disabled = true; btn.textContent = 'بفتح…'; err.textContent = '';
  try {
    await unlock(pw);
    $('#gate').hidden = true; $('#app').hidden = false;
    go(); checkNewDone();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('./sw.js').catch(() => { });
  } catch (e) {
    err.textContent = /مفيش نسخة|مفيش نت|Failed to fetch/i.test(e.message || '') ? 'مفيش نت ومفيش نسخة محفوظة على الجهاز.' : 'كلمة السر غلط.';
  } finally { btn.disabled = false; btn.textContent = 'افتح'; }
});
if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', ev => { if (ev.data && ev.data.type === 'stale' && D()) { state.stale = true; render(); } });
