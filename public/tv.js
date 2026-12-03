import { tvSnapshot } from './data/tv-api.js';

// ── RESILIENCE ────────────────────────────────────────────────────────────────
// This board runs unattended for weeks. Two failure modes matter: the page
// wedging (an uncaught error otherwise leaves "Loading schedule…" on the wall
// indefinitely), and the schedule going stale without saying so.
const STALE_MS  = 10 * 60 * 1000;  // no fresh data this long → footer note turns amber
const WEDGED_MS = 15 * 60 * 1000;  // no fetch even *completed* this long → reload
const RELOAD_HOUR = 3;             // nightly reload, 24h clock

let lastSuccessAt = Date.now();  // last time schedule data actually loaded
let lastAttemptAt = Date.now();  // last time a fetch cycle finished, pass or fail
let reloadScheduled = false;

// Reload only if the site answers right now. Reloading while the TV is off
// Wi-Fi would strand it on the browser's error page, with no JS left to retry.
async function reloadIfReachable(reason) {
  try {
    const res = await fetch(location.href, { cache: 'no-store' });
    if (!res.ok) return false;
  } catch(e) {
    return false;
  }
  console.warn('Board reloading:', reason);
  location.reload();
  return true;
}

function safeReload(reason) {
  if (reloadScheduled) return;
  try {
    // Survives the reload, so a page that breaks on load retries slowly
    // instead of spinning.
    const last = +sessionStorage.getItem('oni-tv-last-reload') || 0;
    if (Date.now() - last < 5 * 60 * 1000) return;
    sessionStorage.setItem('oni-tv-last-reload', String(Date.now()));
  } catch(e) {
    // No sessionStorage — fall back to one reload per page life.
  }
  reloadScheduled = true;
  // Offline: stay on the current page (it keeps retrying) and allow a later attempt.
  reloadIfReachable(reason).then(ok => { if (!ok) reloadScheduled = false; });
}

window.addEventListener('error', e => {
  console.error('Uncaught error on board:', e.error || e.message);
  setTimeout(() => safeReload('uncaught error'), 5000);
});
window.addEventListener('unhandledrejection', e => {
  console.error('Unhandled rejection on board:', e.reason);
  setTimeout(() => safeReload('unhandled rejection'), 5000);
});

// ageMs: how long ago the server last confirmed this data against the Sheet.
// When Google is down the server hands out its saved copy with a growing age,
// so the warning reflects the data's real age, not just "the request worked".
function markFresh(ageMs) {
  lastSuccessAt = Date.now() - (ageMs || 0);
  document.getElementById('last-updated').textContent =
    'Updated ' + new Date(lastSuccessAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  setStale(Date.now() - lastSuccessAt > STALE_MS);
}

// Quiet warning: the footer's "Updated" note turns amber and says how old the data is.
function setStale(isStale) {
  const el = document.getElementById('last-updated');
  if (!el) return;
  el.classList.toggle('is-stale', isStale);
  if (!isStale) return;
  const mins = Math.floor((Date.now() - lastSuccessAt) / 60000);
  const at = new Date(lastSuccessAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  el.textContent = 'Last updated ' + at + ' · ' + mins + ' min ago';
}

// ── CLOCK ────────────────────────────────────────────────────────────────────
function updateClock() {
  const now = new Date();
  let h = now.getHours();
  const m = String(now.getMinutes()).padStart(2, '0');
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  document.getElementById('clock').textContent = `${h}:${m} ${ampm}`;
}
setInterval(updateClock, 1000);
updateClock();

// ── THEME ────────────────────────────────────────────────────────────────────
window.toggleTheme = function() {
  const isDark = document.body.classList.toggle('dark');
  document.getElementById('theme-toggle').textContent = isDark ? '☀' : '☽';
  try { localStorage.setItem('oni-theme', isDark ? 'dark' : 'light'); } catch(e) {}
};

try {
  const saved = localStorage.getItem('oni-theme');
  if (saved === 'light') {
    document.getElementById('theme-toggle').textContent = '☽';
  } else {
    document.body.classList.add('dark');
    document.getElementById('theme-toggle').textContent = '☀';
  }
} catch(e) {
  document.body.classList.add('dark');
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

document.addEventListener('keydown', e => { if (e.key === 'Escape') closeBarcodeModal(); });

document.getElementById('table-wrap').addEventListener('click', e => {
  const cell = e.target.closest('td.order');
  if (cell && cell.dataset.order) showBarcode(cell.dataset.order);
});

// ── AUTO-HIDE CURSOR ─────────────────────────────────────────────────────────
let cursorTimer;
function resetCursorTimer() {
  document.body.classList.remove('hide-cursor');
  clearTimeout(cursorTimer);
  cursorTimer = setTimeout(() => document.body.classList.add('hide-cursor'), 3000);
}
document.addEventListener('mousemove', resetCursorTimer);
resetCursorTimer();

// ── WEATHER ──────────────────────────────────────────────────────────────────
// The board's own server picks a working source (Santa Monica Airport, LAX, or a
// forecast) and remembers the last reading. If it can't answer, keep what's shown.
function fetchTemp() {
  fetch('/api/weather', { cache: 'no-store' })
    .then(r => r.ok ? r.json() : null)
    .then(data => {
      if (data && typeof data.tempF === 'number') document.getElementById('temp').textContent = data.tempF + '°F';
    })
    .catch(() => {});
}
fetchTemp();
setInterval(fetchTemp, 10 * 60 * 1000);

// ── PAGINATION ───────────────────────────────────────────────────────────────
let allJobs = [];
let pageIndex = 0;
let pageTimer = null;
let pageFadeTimer = null;   // pending fade-in render
let currentDaysAhead = 0;
let currentUpcomingDate = '';
let lastHash = '';
let jobCountBase = '';
let availableDates = [];
let selectedDate = null;   // null = auto mode (today / next within 7 days)
let displayedDate = null;  // date currently on screen
let fetchGen = 0;          // incremented on each navigation to cancel stale fetches

function localDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function updateNavUI() {
  // In auto mode use today as the nav reference, not displayedDate (which may be a future upcoming date)
  const cur = selectedDate || localDateStr(new Date());
  const idx = availableDates.indexOf(cur);
  const hasPrev = idx > 0 || (idx < 0 && availableDates.some(d => d < cur));
  const hasNext = (idx >= 0 && idx < availableDates.length - 1) || (idx < 0 && availableDates.some(d => d > cur));
  document.getElementById('nav-prev').disabled = !hasPrev;
  document.getElementById('nav-next').disabled = !hasNext;
  const todayEl = document.getElementById('nav-today');
  if (selectedDate) {
    todayEl.style.display = '';
    todayEl.textContent = selectedDate < localDateStr(new Date()) ? '↪' : '↩';
  } else {
    todayEl.style.display = 'none';
  }
}

function calcRowsPerPage() {
  const wrap = document.getElementById('table-wrap');
  const thead = wrap.querySelector('thead');
  const rows = [...wrap.querySelectorAll('tbody tr:not(.section-header)')];
  const headH = thead ? thead.offsetHeight : 60;
  let sectionH = 0;
  wrap.querySelectorAll('tr.section-header').forEach(r => { sectionH += r.offsetHeight; });
  const available = wrap.clientHeight - headH - sectionH;
  if (!rows.length) return Math.max(1, Math.floor(available / 90));
  // walk actual row heights so text-wrapping rows don't cause overflow
  let used = 0, count = 0;
  for (const row of rows) {
    if (used + row.offsetHeight > available) break;
    used += row.offsetHeight;
    count++;
  }
  return Math.max(1, count);
}

function areaClass(val) {
  if (!val) return '';
  const s = val.trim();
  if (/^rm\s*1/i.test(s)) return 'area-rm1';
  if (/^rm\s*2/i.test(s)) return 'area-rm2';
  const m = s.match(/^([A-F])$/i);
  if (m) return `area-${m[1].toLowerCase()}`;
  return '';
}

function areaRank(val) {
  if (!val || val.trim().toLowerCase() === 'n/a') return 999;
  const raw = val.trim().toUpperCase();
  const rm = raw.match(/^RM\s*(\d+)/);
  if (rm) return parseInt(rm[1]) - 1;
  const letter = raw.match(/^([A-F])/);
  if (letter) return 2 + letter[1].charCodeAt(0) - 65;
  return 100 + raw.charCodeAt(0);
}

function buildTable(jobs, pageIndex = 0) {
  function escAttr(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;'); }
  function cell(val, cls) {
    const empty = !val || val.trim().toLowerCase() === 'n/a' || val.trim() === '—';
    return `<td class="${[cls, empty ? 'muted' : ''].filter(Boolean).join(' ')}">${empty ? 'N/A' : val}</td>`;
  }

  const upcomingHeader = currentDaysAhead > 0 && pageIndex === 0 && selectedDate === null ? `
    <tr class="section-header"><td colspan="7">Today — No jobs scheduled</td></tr>
    <tr class="section-header upcoming"><td colspan="7">${currentUpcomingDate}</td></tr>` : '';

  const rows = jobs.map((j, i) => `
    <tr style="animation-delay:${i * 0.05}s">
      <td class="company">${j.company || 'N/A'}</td>
      ${cell(j.production, 'production')}
      ${cell(j.dp, '')}
      ${cell(j.ac, '')}
      ${cell(j.tech, 'tech')}
      <td class="order" data-order="${escAttr(j.order || '')}">${j.order || '—'}</td>
      <td class="area">${j.area || '—'}</td>
    </tr>`).join('');

  return `<table>
    <thead><tr>
      <th>Company</th><th>Production</th><th>DP</th><th>AC</th><th>Tech</th><th>Order</th><th>Area</th>
    </tr></thead>
    <tbody>${upcomingHeader}${rows}</tbody>
  </table>`;
}

function showPage(index, silent, rpp) {
  const wrap = document.getElementById('table-wrap');
  if (rpp === undefined) rpp = calcRowsPerPage();
  const page = allJobs.slice(index * rpp, index * rpp + rpp);

  // Cancel a fade still in flight, or its pending render will paint this
  // slice — captured from the old allJobs — over whatever replaced it.
  if (pageFadeTimer) { clearTimeout(pageFadeTimer); pageFadeTimer = null; }

  const render = () => {
    wrap.innerHTML = buildTable(page, index);
  };

  if (silent) {
    wrap.style.transition = 'none';
    wrap.style.opacity = '1';
    render();
  } else {
    wrap.style.transition = 'opacity 0.6s ease';
    wrap.style.opacity = '0';
    pageFadeTimer = setTimeout(() => {
      pageFadeTimer = null;
      render();
      wrap.style.opacity = '1';
    }, 600);
  }
}


function startPagination(silent) {
  if (pageTimer) clearInterval(pageTimer);
  allJobs = [...allJobs].sort((a, b) => areaRank(a.area) - areaRank(b.area));
  pageIndex = 0;
  // render all jobs silently so every row's actual height is in the DOM
  showPage(0, true, allJobs.length);
  const rpp = calcRowsPerPage();
  // re-render with the correct row count
  showPage(0, silent, rpp);
  const totalPages = Math.ceil(allJobs.length / rpp);
  const jobCountEl = document.getElementById('job-count');
  if (totalPages > 1) {
    jobCountEl.textContent = `${jobCountBase} · 1 / ${totalPages}`;
    const interval = Math.max(5000, rpp * 600);
    pageTimer = setInterval(() => {
      pageIndex = (pageIndex + 1) % totalPages;
      showPage(pageIndex, false, rpp);
      jobCountEl.textContent = `${jobCountBase} · ${pageIndex + 1} / ${totalPages}`;
    }, interval);
  } else {
    jobCountEl.textContent = jobCountBase;
  }
}

// ── DATA FETCH ───────────────────────────────────────────────────────────────
// The board remembers every day it has shown, and the last schedule across
// reloads, so going back to a day or reopening the page redraws instantly.
// It then checks the server and only redraws again if something changed.
const shownSnaps = {};                  // request key -> { snap }
const SAVED_KEY = 'oni-tv-last-snap';   // survives reloads (today's view only)

function snapKey(params) { return params.date ? 'date:' + params.date : 'today:' + params.today; }

// confirmedAt: when the server last checked this copy against the Sheet (this TV's clock).
function rememberSnap(key, snap, confirmedAt) {
  shownSnaps[key] = { snap: snap, confirmedAt: confirmedAt };
  if (key.indexOf('today:') === 0) {
    try { localStorage.setItem(SAVED_KEY, JSON.stringify({ key: key, snap: snap, confirmedAt: confirmedAt })); } catch(e) {}
  }
}

function recallSnap(key) {
  if (shownSnaps[key]) return shownSnaps[key];
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED_KEY) || 'null');
    if (saved && saved.key === key) return { snap: saved.snap, confirmedAt: saved.confirmedAt };
  } catch(e) {}
  return null;
}

// Draw one snapshot from the server (or a remembered one) on the board.
function renderSnap(snap, fromServer, todayDs) {
  const now = new Date();
  availableDates = snap.dates || [];

  const targetDate = snap.date || null;
  let rawDaysAhead = 0;

  if (selectedDate) {
    const [y, m, d] = selectedDate.split('-');
    const targetDt = new Date(+y, +m - 1, +d);
    const todayDt = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    rawDaysAhead = Math.round((targetDt - todayDt) / 86400000);
  } else {
    rawDaysAhead = snap.daysAhead || 0;
  }

  displayedDate = targetDate;
  updateNavUI();

  // Header always shows today in auto mode; shows the target date when manually navigating
  const headerDate = selectedDate ? targetDate : todayDs;
  const [hy, hm, hd] = (headerDate || todayDs).split('-');
  const displayDt = new Date(+hy, +hm - 1, +hd);
  document.getElementById('date-weekday').textContent =
    displayDt.toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase();
  document.getElementById('date-str').textContent =
    displayDt.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }).toUpperCase();

  const wrap = document.getElementById('table-wrap');

  // A remembered copy only redraws the screen; freshness is judged on server answers.
  if (fromServer) markFresh(snap.ageMs);

  if (!targetDate) {
    if (pageTimer) clearInterval(pageTimer);
    wrap.innerHTML = `<div class="empty-state"><p>No jobs scheduled this week</p></div>`;
    wrap.style.opacity = '1';
    document.getElementById('job-count').textContent = '';
    lastHash = '';
    return;
  }

  const jobs = snap.jobs || [];
  const hash = JSON.stringify(jobs) + targetDate;
  if (hash === lastHash) return;
  lastHash = hash;

  allJobs = jobs;
  // upcoming styling only in auto mode when date is in the future
  const isUpcoming = selectedDate === null && rawDaysAhead > 0;
  currentDaysAhead = isUpcoming ? rawDaysAhead : 0;

  if (!allJobs.length) {
    if (pageTimer) clearInterval(pageTimer);
    wrap.innerHTML = `<div class="empty-state"><p>No jobs scheduled</p></div>`;
    wrap.style.opacity = '1';
    document.getElementById('job-count').textContent = '';
    return;
  }

  if (isUpcoming) {
    const [y, m, d] = targetDate.split('-');
    currentUpcomingDate = new Date(+y, +m - 1, +d)
      .toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase();
    document.getElementById('date-weekday').style.color = '#b87000';
    document.getElementById('job-count').style.color = '#b87000';
    jobCountBase = allJobs.length + ' upcoming job' + (allJobs.length !== 1 ? 's' : '');
  } else {
    currentUpcomingDate = '';
    document.getElementById('date-weekday').style.color = '';
    document.getElementById('job-count').style.color = '';
    const suffix = !selectedDate && targetDate === todayDs ? ' today' : '';
    jobCountBase = allJobs.length + ' job' + (allJobs.length !== 1 ? 's' : '') + suffix;
  }
  document.getElementById('job-count').textContent = jobCountBase;

  startPagination(true);
}

// quick: the page just opened or someone clicked to another day. Redraw from
// memory right away, ask the server for its saved copy, and catch up a moment
// later. The regular minute-by-minute refresh waits for fresh data instead.
async function fetchSchedule(quick) {
  const gen = ++fetchGen;
  const todayDs = localDateStr(new Date());
  // One request: the server picks today or the next scheduled day (auto mode),
  // or returns the specific day someone navigated to.
  const params = selectedDate ? { date: selectedDate } : { today: todayDs };
  const key = snapKey(params);

  if (quick === true) {
    const remembered = recallSnap(key);
    if (remembered) renderSnap(remembered.snap, false, todayDs);
  }

  try {
    if (quick === true) params.prefer = 'saved';
    const snap = await tvSnapshot(params);
    if (gen !== fetchGen) return;
    // Server's saved copy was more than a few seconds old: fetch the fresh version shortly.
    const followUp = quick === true && snap.ageMs > 5000;
    if (followUp) setTimeout(() => { if (gen === fetchGen) fetchSchedule(); }, 1500);
    // Never trade what's on screen for an older copy. (The server's backup copy can
    // trail the Sheet by a few minutes; that's fine as long as it never wins here.)
    const confirmedAt = Date.now() - (snap.ageMs || 0);
    const prev = recallSnap(key);
    if (prev && prev.confirmedAt && confirmedAt < prev.confirmedAt - 2000) return;
    rememberSnap(key, snap, confirmedAt);
    // A copy that's about to be replaced redraws the screen but isn't judged for freshness.
    renderSnap(snap, !followUp, todayDs);
  } catch(err) {
    if (gen === fetchGen) document.getElementById('last-updated').textContent = 'Offline — retrying…';
  } finally {
    // Notes that the cycle completed at all. The watchdog reads this to tell
    // "the network is down" from "the page has wedged".
    lastAttemptAt = Date.now();
  }
}

fetchSchedule(true);
setInterval(fetchSchedule, 60000);

// ── WATCHDOG ──────────────────────────────────────────────────────────────────
setInterval(() => {
  setStale(Date.now() - lastSuccessAt > STALE_MS);
  // Only reload when fetches have stopped completing at all. If they are
  // completing and failing, the network is down — reloading would drop the
  // board onto the browser's offline page with no JS left to retry.
  const sinceAttempt = Date.now() - lastAttemptAt;
  if (sinceAttempt > WEDGED_MS) safeReload(`no fetch completed in ${Math.round(sinceAttempt / 60000)} min`);
}, 60000);

// Cheap insurance against slow leaks and month-old browser state.
function scheduleNightlyReload() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), RELOAD_HOUR, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  setTimeout(async function attempt() {
    // If the network is down at reload time, try again in 10 minutes.
    if (!(await reloadIfReachable('nightly refresh'))) setTimeout(attempt, 10 * 60 * 1000);
  }, next - now);
}
scheduleNightlyReload();

// ── MIDNIGHT ROLLOVER ────────────────────────────────────────────────────────
function scheduleMidnight() {
  const now = new Date();
  const msUntilMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now;
  setTimeout(() => {
    // Only auto-advance in auto mode; if manually navigated, leave it alone
    if (selectedDate === null) {
      lastHash = '';
      fetchSchedule();
    }
    scheduleMidnight();
  }, msUntilMidnight);
}
scheduleMidnight();

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (allJobs.length) startPagination(true); }, 150);
});

// Row heights depend on the font. If it finishes loading after the first
// render, re-measure so pages don't overflow or leave gaps.
if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => { if (allJobs.length) startPagination(true); });
}

// ── DATE NAVIGATION ──────────────────────────────────────────────────────────

// A stray keypress must not strand the lobby board on some other date.
const IDLE_RETURN_MS = 5 * 60 * 1000;
let idleTimer = null;

function returnToToday() {
  clearTimeout(idleTimer);
  idleTimer = null;
  selectedDate = null;
  lastHash = '';
  fetchSchedule(true);
}

function noteInteraction() {
  clearTimeout(idleTimer);
  idleTimer = selectedDate === null ? null : setTimeout(returnToToday, IDLE_RETURN_MS);
}

function navTo(date) {
  const todayDs = localDateStr(new Date());
  selectedDate = date === todayDs ? null : date;
  lastHash = '';
  const wrap = document.getElementById('table-wrap');
  wrap.style.transition = 'opacity 0.15s';
  wrap.style.opacity = '0';
  fetchSchedule(true);
  noteInteraction();
}

document.getElementById('nav-prev').addEventListener('click', () => {
  const cur = selectedDate || localDateStr(new Date());
  const idx = availableDates.indexOf(cur);
  if (idx > 0) {
    navTo(availableDates[idx - 1]);
  } else if (idx < 0) {
    const prev = [...availableDates].filter(d => d < cur).pop();
    if (prev) navTo(prev);
  }
});

document.getElementById('nav-next').addEventListener('click', () => {
  const cur = selectedDate || localDateStr(new Date());
  const idx = availableDates.indexOf(cur);
  if (idx >= 0 && idx < availableDates.length - 1) {
    navTo(availableDates[idx + 1]);
  } else if (idx < 0) {
    const next = availableDates.find(d => d > cur);
    if (next) navTo(next);
  }
});

document.getElementById('nav-today').addEventListener('click', returnToToday);

document.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft'  && !document.getElementById('nav-prev').disabled) document.getElementById('nav-prev').click();
  if (e.key === 'ArrowRight' && !document.getElementById('nav-next').disabled) document.getElementById('nav-next').click();
});
