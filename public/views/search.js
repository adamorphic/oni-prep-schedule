import { getDate } from '../data/sheets.js';
import { state, navigate, openDetail, setNavHandlers, currentRenderSeq } from '../app.js';
import { techColor, sortByStage, localDateStr } from '../utils.js';
import { sheetJobKey } from '../data/api.js';

function val(v)  { return v && v.trim() && v.trim().toLowerCase() !== 'n/a' ? v.trim() : ''; }
function disp(v) { return val(v) || '—'; }

function fmt(iso) {
  const [y, m, d] = iso.split('-');
  return new Date(+y, +m - 1, +d);
}

// ── DETAIL ───────────────────────────────────────────────────────────────────
function detailRow(label, value, empty) {
  return `<div class="detail-row">
    <span class="detail-label">${label}</span>
    <span class="detail-value${empty ? ' empty' : ''}">${value}</span>
  </div>`;
}

function buildDetail(j) {
  const fmtDate = iso => fmt(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const sameDay = j.prepStartDate === j.loadOutDate;
  const dateRange = sameDay
    ? fmtDate(j.prepStartDate)
    : `${fmtDate(j.prepStartDate)} → ${fmtDate(j.loadOutDate)}`;
  const order = val(j.order);
  return `
    <span class="detail-area">${disp(j.area)}</span>
    <div class="detail-production">${disp(j.production)}</div>
    <div class="detail-company">${disp(j.company)}</div>
    <div class="detail-divider"></div>
    ${detailRow('Tech',  disp(j.tech),  !val(j.tech))}
    ${detailRow('DP',    disp(j.dp),    !val(j.dp))}
    ${detailRow('AC',    disp(j.ac),    !val(j.ac))}
    <div class="detail-divider"></div>
    ${detailRow('Call',  val(j.time) || '—', !val(j.time))}
    ${detailRow('Dates', `<span class="detail-date-range">${dateRange}</span>`, false)}
    <div class="detail-divider"></div>
    <div class="detail-row">
      <span class="detail-label">Order</span>
      ${order
        ? `<button class="detail-order-btn" onclick="showBarcode('${order}')">${order}</button>`
        : `<span class="detail-value empty">N/A</span>`}
    </div>`;
}

// ── SEARCH LOGIC ─────────────────────────────────────────────────────────────
const FIELDS = ['area', 'production', 'company', 'dp', 'ac', 'tech', 'order'];

function matchesQuery(j, terms) {
  const haystack = FIELDS.map(f => (j[f] || '').toLowerCase()).join(' ');
  return terms.every(t => haystack.includes(t));
}

function highlight(text, terms) {
  if (!text || !terms.length) return text;
  const escaped = terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})`, 'gi');
  return text.replace(re, '<mark>$1</mark>');
}

// ── RENDER RESULTS ───────────────────────────────────────────────────────────
function renderResults(container, allJobs, query) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = terms.length
    ? allJobs.filter(({ job }) => matchesQuery(job, terms))
    : [];

  const resultsList = container.querySelector('#search-results');
  if (!resultsList) return;

  if (!terms.length) {
    resultsList.innerHTML = `<div class="search-hint">Start typing to search across all jobs</div>`;
    return;
  }

  if (!results.length) {
    resultsList.innerHTML = `<div class="search-hint">No results for "${query.trim()}"</div>`;
    return;
  }

  // Group by date
  const byDate = {};
  results.forEach(r => {
    if (!byDate[r.date]) byDate[r.date] = [];
    byDate[r.date].push(r);
  });

  const jobRefs = [];

  const html = Object.keys(byDate).sort().reverse().map(date => {
    const dt = fmt(date);
    const dateLabel = dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase();
    const isToday = date === localDateStr();

    const rows = sortByStage(byDate[date].map(r => r.job)).map(job => {
      const ref = jobRefs.length;
      jobRefs.push({ job, date });
      const color = techColor(val(job.tech));
      return `<div class="search-row" data-ref="${ref}" style="border-left-color:${color}">
        <span class="search-row-area">${highlight(disp(job.area), terms)}</span>
        <span class="search-row-production">${highlight(disp(job.production), terms)}</span>
        <span class="search-row-company">${highlight(val(job.company) || '', terms)}</span>
        <span class="search-row-meta">
          ${val(job.tech)  ? `<span>${highlight(job.tech, terms)}</span>` : ''}
          ${val(job.dp)    ? `<span>DP: ${highlight(job.dp, terms)}</span>` : ''}
          ${val(job.order) ? `<span>${highlight(job.order, terms)}</span>` : ''}
        </span>
      </div>`;
    }).join('');

    return `<div class="search-group">
      <div class="search-date-hdr${isToday ? ' today' : ''}" data-date="${date}">
        ${dateLabel}
        <span class="search-date-count">${byDate[date].length} job${byDate[date].length > 1 ? 's' : ''}</span>
      </div>
      <div class="search-rows">${rows}</div>
    </div>`;
  }).join('');

  resultsList.innerHTML = `<div class="search-count">${results.length} result${results.length !== 1 ? 's' : ''}</div>${html}`;

  // Bind clicks
  resultsList.querySelectorAll('.search-row').forEach(row => {
    row.addEventListener('click', () => {
      resultsList.querySelectorAll('.search-row').forEach(r => r.classList.remove('selected'));
      row.classList.add('selected');
      const { job, date } = jobRefs[+row.dataset.ref];
      openDetail(buildDetail(job), sheetJobKey(date, job));
    });
  });

  // Date header → day view
  resultsList.querySelectorAll('.search-date-hdr').forEach(hdr => {
    hdr.addEventListener('click', () => navigate('day', hdr.dataset.date));
  });
}

// ── RENDER ───────────────────────────────────────────────────────────────────
export async function render(container, seq) {
  document.getElementById('nav-date').textContent = 'SEARCH';

  // Disable nav arrows — not applicable in search
  setNavHandlers(() => {}, () => {});
  document.getElementById('nav-prev').disabled = true;
  document.getElementById('nav-next').disabled = true;

  container.innerHTML = `
    <div class="search-shell">
      <div class="search-bar-row">
        <input id="search-input" class="search-input" type="search"
               placeholder="Search by production, company, DP, AC, tech, order…"
               autocomplete="off" spellcheck="false"/>
        <span id="search-status" class="search-status"></span>
      </div>
      <div id="search-results" class="search-results">
        <div class="search-hint">Loading all jobs…</div>
      </div>
    </div>`;

  const input   = container.querySelector('#search-input');
  const status  = container.querySelector('#search-status');

  // Load all dates in parallel with progress indicator
  const allDates = state.allDates;
  let loaded = 0;

  const allJobs = [];
  await Promise.all(allDates.map(async date => {
    const jobs = await getDate(date);
    jobs.forEach(job => allJobs.push({ job, date }));
    loaded++;
    if (status) status.textContent = loaded < allDates.length
      ? `Loading… ${loaded}/${allDates.length}`
      : `${allJobs.length} jobs across ${allDates.length} days`;
  }));

  if (seq !== currentRenderSeq()) return;

  // Sort allJobs by date ascending
  allJobs.sort((a, b) => a.date.localeCompare(b.date));

  status.textContent = `${allJobs.length} jobs across ${allDates.length} days`;

  // Render initial empty state
  renderResults(container, allJobs, '');
  input.focus();

  // Debounced search
  let debounce;
  input.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => renderResults(container, allJobs, input.value), 150);
  });
}
