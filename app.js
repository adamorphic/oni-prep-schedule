import { listDates, bustCache } from './data/sheets.js';
import { localDateStr } from './utils.js';
import { getUser, promptIdentity, updateNavIdentity } from './identity.js';
import { mountCommentThread, stopCommentPolling } from './comments.js';
import { mountAttachments } from './attachments.js';
import { initNotifications } from './notifications.js';

// ── STATE ────────────────────────────────────────────────────────────────────
export const state = {
  view: 'day',
  date: localDateStr(),
  allDates: [],
};

// ── NAVIGATION ───────────────────────────────────────────────────────────────
export function navigate(view, date) {
  if (view) state.view = view;
  if (date) state.date = date;
  const p = new URLSearchParams({ view: state.view, date: state.date });
  history.pushState({}, '', '?' + p);
  loadView();
  updateNav();
}

window.addEventListener('popstate', () => {
  const p = new URLSearchParams(location.search);
  state.view = p.get('view') || 'day';
  state.date = p.get('date') || localDateStr();
  loadView();
  updateNav();
});

// ── NAV HANDLER OVERRIDES (views can customize arrow behavior) ────────────────
let _navPrev = null;
let _navNext = null;

export function setNavHandlers(prev, next) {
  _navPrev = prev;
  _navNext = next;
  // Refresh disabled state based on view's context
  document.getElementById('nav-prev').disabled = false;
  document.getElementById('nav-next').disabled = false;
}

// ── VIEW LOADER ──────────────────────────────────────────────────────────────
let _renderSeq = 0;
export function currentRenderSeq() { return _renderSeq; }

async function loadView(opts = {}) {
  if (!opts.silent) closeDetail();
  _navPrev = null;
  _navNext = null;
  const seq = ++_renderSeq;
  const el = document.getElementById('view');
  if (!opts.silent) {
    el.innerHTML = '<div class="app-loading">Loading…</div>';
  }
  el.classList.toggle('silent-refresh', !!opts.silent);
  try {
    const mod = await import(`./views/${state.view}.js`);
    if (seq !== _renderSeq) return;
    if (opts.silent) {
      // Render into a detached element first; only touch the real DOM if content changed.
      const tmp = el.cloneNode(false);
      await mod.render(tmp, seq);
      if (seq !== _renderSeq) return;
      if (tmp.innerHTML === el.innerHTML) return; // nothing changed — no DOM update, no flicker
      await mod.render(el, seq); // data changed — re-render on real el to wire event listeners
    } else {
      await mod.render(el, seq);
    }
  } catch(e) {
    if (seq !== _renderSeq) return;
    if (!opts.silent) {
      console.error('View load error:', e);
      el.innerHTML = `<div class="app-loading">${e.message || e}</div>`;
    }
  } finally {
    el.classList.remove('silent-refresh');
  }
}

// ── NAV UPDATE ───────────────────────────────────────────────────────────────
export function updateNav() {
  // Active view button
  document.querySelectorAll('.nav-view-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.view === state.view)
  );

  // Date display
  const [y, m, d] = state.date.split('-');
  const dt = new Date(+y, +m - 1, +d);
  document.getElementById('nav-date').textContent =
    dt.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase();

  // Prev / Next arrows — handle dates not in allDates (e.g. today with no jobs)
  const idx = state.allDates.indexOf(state.date);
  const hasPrev = idx > 0 || (idx < 0 && state.allDates.some(d => d < state.date));
  const hasNext = (idx >= 0 && idx < state.allDates.length - 1) || (idx < 0 && state.allDates.some(d => d > state.date));
  document.getElementById('nav-prev').disabled = !hasPrev;
  document.getElementById('nav-next').disabled = !hasNext;

  // Hide Today button when the current period already contains today
  const todayStr = localDateStr();
  let atToday = false;
  if (state.view === 'requests' || state.view === 'search') {
    atToday = true; // no date navigation — always hide
  } else if (state.view === 'day') {
    atToday = state.date === todayStr;
  } else if (state.view === 'month') {
    atToday = state.date.slice(0, 7) === todayStr.slice(0, 7);
  } else {
    // week / stage: check if today falls within Mon–Fri of state.date's week
    const [y, m, d] = state.date.split('-');
    const dt = new Date(+y, +m - 1, +d);
    const mon = new Date(dt);
    mon.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
    const fri = new Date(mon);
    fri.setDate(mon.getDate() + 4);
    const [ty, tm, td] = todayStr.split('-');
    const t = new Date(+ty, +tm - 1, +td);
    atToday = t >= mon && t <= fri;
  }
  const todayBtn = document.getElementById('nav-today');
  todayBtn.style.display = atToday ? 'none' : '';
  if (!atToday) todayBtn.textContent = state.date < todayStr ? '↪' : '↩';
  document.getElementById('nav-date').classList.toggle('is-today', atToday);
}

// ── DETAIL PANEL ─────────────────────────────────────────────────────────────
export function openDetail(html, jobKey) {
  const inner = document.getElementById('detail-inner');
  document.getElementById('detail-content').innerHTML = html;
  // Remove any previous attachment/comment sections
  inner.querySelector('.attach-section')?.remove();
  inner.querySelector('.comment-thread')?.remove();
  document.getElementById('detail-panel').classList.add('open');
  document.getElementById('detail-overlay').classList.add('open');
  if (jobKey) {
    mountAttachments(inner, jobKey);
    mountCommentThread(inner, jobKey);
  }
}

export function closeDetail() { // already called internally, also exported for views
  stopCommentPolling();
  document.getElementById('detail-panel').classList.remove('open');
  document.getElementById('detail-overlay').classList.remove('open');
  document.querySelectorAll('.day-table tbody tr').forEach(r => r.classList.remove('selected'));
}

// ── BARCODE ──────────────────────────────────────────────────────────────────
window.showBarcode = function(order) {
  if (!order) return;
  document.getElementById('barcode-label').textContent = order;
  JsBarcode('#barcode', order, { format: 'CODE128', width: 3, height: 80, displayValue: false, margin: 0 });
  document.getElementById('barcode-modal').classList.add('open');
};
window.closeBarcodeModal = function() {
  document.getElementById('barcode-modal').classList.remove('open');
};
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    closeBarcodeModal();
    closeDetail();
  }
});

// ── CLOCK ────────────────────────────────────────────────────────────────────
function updateClock() {
  const now = new Date();
  let h = now.getHours();
  const m = String(now.getMinutes()).padStart(2, '0');
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  const el = document.getElementById('app-clock');
  if (el) el.textContent = `${h}:${m} ${ampm}`;
}
updateClock();
setInterval(updateClock, 1000);

// ── MIDNIGHT ROLLOVER ────────────────────────────────────────────────────────
function scheduleMidnight() {
  const now = new Date();
  const msUntilMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now;
  setTimeout(async () => {
    const newToday = localDateStr();
    if (state.date < newToday) {
      bustCache();
      state.date = newToday;
      state.allDates = await listDates();
      updateNav();
      loadView({ silent: true });
    }
    scheduleMidnight();
  }, msUntilMidnight);
}

// ── THEME ────────────────────────────────────────────────────────────────────
function applyTheme(dark) {
  document.body.classList.toggle('dark', dark);
  document.getElementById('app-theme-toggle').textContent = dark ? '☀' : '☽';
}

document.getElementById('app-theme-toggle').addEventListener('click', () => {
  const isDark = document.body.classList.toggle('dark');
  document.getElementById('app-theme-toggle').textContent = isDark ? '☀' : '☽';
  try { localStorage.setItem('oni-theme', isDark ? 'dark' : 'light'); } catch(e) {}
});

try {
  const saved = localStorage.getItem('oni-theme');
  applyTheme(saved !== 'light');
} catch(e) { applyTheme(true); }

// ── WIRE NAV BUTTONS ─────────────────────────────────────────────────────────
document.querySelectorAll('.nav-view-btn').forEach(btn => {
  btn.addEventListener('click', () => navigate(btn.dataset.view, null));
});

document.getElementById('nav-prev').addEventListener('click', () => {
  if (_navPrev) { _navPrev(); return; }
  const idx = state.allDates.indexOf(state.date);
  if (idx > 0) {
    navigate(null, state.allDates[idx - 1]);
  } else if (idx < 0) {
    const prev = [...state.allDates].filter(d => d < state.date).pop();
    if (prev) navigate(null, prev);
  }
});

document.getElementById('nav-next').addEventListener('click', () => {
  if (_navNext) { _navNext(); return; }
  const idx = state.allDates.indexOf(state.date);
  if (idx >= 0 && idx < state.allDates.length - 1) {
    navigate(null, state.allDates[idx + 1]);
  } else if (idx < 0) {
    const next = state.allDates.find(d => d > state.date);
    if (next) navigate(null, next);
  }
});

document.getElementById('detail-close').addEventListener('click', closeDetail);
document.getElementById('detail-overlay').addEventListener('click', closeDetail);

document.getElementById('nav-today').addEventListener('click', () => {
  navigate(null, localDateStr());
});

// ── INIT ─────────────────────────────────────────────────────────────────────
async function init() {
  const p = new URLSearchParams(location.search);
  state.view = p.get('view') || 'day';

  state.allDates = await listDates();
  const todayStr = localDateStr();
  if (p.get('date')) {
    state.date = p.get('date');
  } else {
    state.date = todayStr;
  }

  // Identity: prompt on first visit, otherwise just update the nav
  if (!getUser()) {
    await promptIdentity();
  } else {
    updateNavIdentity();
  }

  document.getElementById('nav-identity-btn').addEventListener('click', () => {
    promptIdentity({ allowDismiss: true });
  });

  updateNav();
  initNotifications();
  scheduleMidnight();
  await loadView();

  setInterval(async () => {
    bustCache();
    state.allDates = await listDates();
    updateNav();
    loadView({ silent: true });
  }, 60000);
}

init();