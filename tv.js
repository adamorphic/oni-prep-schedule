import { listDates, getDate } from './data/sheets.js';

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
function fetchTemp() {
  fetch('https://api.weather.gov/stations/KSMO/observations/latest', {
    headers: { 'User-Agent': 'ONI Schedule (ottonemenz.com)' }
  })
    .then(r => r.json())
    .then(data => {
      const c = data.properties.temperature.value;
      if (c !== null) document.getElementById('temp').textContent = Math.round(c * 9/5 + 32) + '°F';
    })
    .catch(() => {});
}
fetchTemp();
setInterval(fetchTemp, 10 * 60 * 1000);

// ── PAGINATION ───────────────────────────────────────────────────────────────
let allJobs = [];
let pageIndex = 0;
let pageTimer = null;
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
    setTimeout(() => { render(); wrap.style.opacity = '1'; }, 600);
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
async function fetchSchedule() {
  const gen = ++fetchGen;
  const now = new Date();
  const todayDs = localDateStr(now);

  try {
    // Skip listDates round-trip when navigating to a known date
    if (!availableDates.length || !selectedDate) {
      availableDates = await listDates();
      if (gen !== fetchGen) return;
    }

    let targetDate = null;
    let rawDaysAhead = 0;

    if (selectedDate) {
      targetDate = selectedDate;
      const [y, m, d] = targetDate.split('-');
      const targetDt = new Date(+y, +m - 1, +d);
      const todayDt = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      rawDaysAhead = Math.round((targetDt - todayDt) / 86400000);
    } else {
      for (let i = 0; i <= 7; i++) {
        const d = new Date(now);
        d.setDate(now.getDate() + i);
        const ds = localDateStr(d);
        if (availableDates.includes(ds)) { targetDate = ds; rawDaysAhead = i; break; }
      }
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
    document.getElementById('last-updated').textContent =
      'Updated ' + now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

    const wrap = document.getElementById('table-wrap');

    if (!targetDate) {
      if (pageTimer) clearInterval(pageTimer);
      wrap.innerHTML = `<div class="empty-state"><p>No jobs scheduled this week</p></div>`;
      document.getElementById('job-count').textContent = '';
      lastHash = '';
      return;
    }

    // Show loading state before the fetch (only when content will change)
    if (!lastHash) {
      wrap.innerHTML = '<div class="empty-state"><p>Loading…</p></div>';
      wrap.style.transition = 'opacity 0.2s';
      wrap.style.opacity = '1';
    }

    const jobs = await getDate(targetDate);
    if (gen !== fetchGen) return;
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

  } catch(err) {
    if (gen === fetchGen) document.getElementById('last-updated').textContent = 'Offline — retrying…';
  }
}

fetchSchedule();
setInterval(fetchSchedule, 60000);

// ── MIDNIGHT ROLLOVER ────────────────────────────────────────────────────────
function scheduleMidnight() {
  const now = new Date();
  const msUntilMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now;
  setTimeout(() => {
    // Only auto-advance in auto mode; if manually navigated, leave it alone
    if (selectedDate === null) {
      bustTodayCache();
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

// ── DATE NAVIGATION ──────────────────────────────────────────────────────────
function bustTodayCache() {
  try { localStorage.removeItem(`oni_date_${localDateStr(new Date())}`); } catch(e) {}
}

function navTo(date) {
  const todayDs = localDateStr(new Date());
  selectedDate = date === todayDs ? null : date;
  if (!selectedDate) bustTodayCache();
  lastHash = '';
  const wrap = document.getElementById('table-wrap');
  wrap.style.transition = 'opacity 0.15s';
  wrap.style.opacity = '0';
  fetchSchedule();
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

document.getElementById('nav-today').addEventListener('click', () => {
  selectedDate = null;
  bustTodayCache();
  lastHash = '';
  fetchSchedule();
});

document.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft'  && !document.getElementById('nav-prev').disabled) document.getElementById('nav-prev').click();
  if (e.key === 'ArrowRight' && !document.getElementById('nav-next').disabled) document.getElementById('nav-next').click();
});