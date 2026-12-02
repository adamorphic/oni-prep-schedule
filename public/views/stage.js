import { getDate } from '../data/sheets.js';
import { state, navigate, openDetail, setNavHandlers, currentRenderSeq } from '../app.js';
import { techColor, stageRank, STAGE_ORDER, localDateStr } from '../utils.js';
import { sheetJobKey } from '../data/api.js';

// ── DATE HELPERS ─────────────────────────────────────────────────────────────
function weekDays(dateStr) {
  const [y, m, d] = dateStr.split('-');
  const dt = new Date(+y, +m - 1, +d);
  const mon = new Date(dt);
  mon.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
  return Array.from({ length: 5 }, (_, i) => {
    const dd = new Date(mon);
    dd.setDate(mon.getDate() + i);
    return localDateStr(dd);
  });
}

function shiftWeek(dateStr, n) {
  const [y, m, d] = dateStr.split('-');
  const dt = new Date(+y, +m - 1, +d);
  dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7) + n * 7);
  return localDateStr(dt);
}

function fmt(iso) {
  const [y, m, d] = iso.split('-');
  return new Date(+y, +m - 1, +d);
}

function isToday(dateStr) {
  return dateStr === localDateStr();
}

function val(v)  { return v && v.trim() && v.trim().toLowerCase() !== 'n/a' ? v.trim() : ''; }
function disp(v) { return val(v) || '—'; }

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

// ── RENDER ───────────────────────────────────────────────────────────────────
export async function render(container, seq) {
  const days = weekDays(state.date);
  const [mon, fri] = [days[0], days[4]].map(d => fmt(d));

  // Nav label
  const opts = { month: 'short', day: 'numeric' };
  document.getElementById('nav-date').textContent =
    mon.toLocaleDateString('en-US', opts).toUpperCase() + ' – ' +
    fri.toLocaleDateString('en-US', { ...opts, year: 'numeric' }).toUpperCase();

  setNavHandlers(
    () => navigate(null, shiftWeek(state.date, -1)),
    () => navigate(null, shiftWeek(state.date,  1))
  );

  // Fetch all days in parallel
  const daysWithData = days.filter(d => state.allDates.includes(d));
  const fetched = await Promise.all(daysWithData.map(d => getDate(d).then(jobs => [d, jobs])));
  if (seq !== currentRenderSeq()) return;
  const jobsByDay = Object.fromEntries(fetched);

  // Collect all unique areas across the week
  const areaSet = new Set();
  Object.values(jobsByDay).forEach(jobs =>
    jobs.forEach(j => { if (val(j.area)) areaSet.add(j.area.trim().toUpperCase()); })
  );

  // Sort areas using shared stage rank, unknowns fall to end alphabetically
  const areas = [...areaSet].sort((a, b) => {
    const ra = stageRank(a), rb = stageRank(b);
    if (ra !== rb) return ra - rb;
    return a.localeCompare(b);
  });

  if (areas.length === 0) {
    container.innerHTML = `<div class="stage-empty">No stages scheduled this week</div>`;
    return;
  }

  // Column header row
  const colHeaders = days.map(day => {
    const dt = fmt(day);
    const dayName = dt.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
    const dayNum  = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();
    const today   = isToday(day);
    const hasData = (jobsByDay[day] || []).length > 0;
    return `<div class="stage-col-hdr${today ? ' today' : ''}${!hasData ? ' no-data' : ''}">
      <span class="stage-hdr-day">${dayName}</span>
      <span class="stage-hdr-date${today ? ' today' : ''}">${dayNum}</span>
    </div>`;
  }).join('');

  // Build all cells, collect job references for click binding
  const jobRefs = []; // [{job, day}] indexed by data-ref

  const rowsHTML = areas.map(area => {
    const cells = days.map(day => {
      const jobs = (jobsByDay[day] || []).filter(j =>
        val(j.area) && j.area.trim().toUpperCase() === area
      );

      if (!jobs.length) {
        return `<div class="stage-cell empty"><span class="stage-cell-empty">—</span></div>`;
      }

      const cards = jobs.map(j => {
        const ref = jobRefs.length;
        jobRefs.push({ job: j, day });
        const color = techColor(val(j.tech));
        const multi = j.prepStartDate !== j.loadOutDate;
        const [yd, md, dd] = day.split('-');
        const dt2 = new Date(+yd, +md - 1, +dd);
        const start = fmt(j.prepStartDate);
        const end   = fmt(j.loadOutDate);
        const spanDay = Math.floor((dt2 - start) / 86400000) + 1;
        const spanLen = Math.floor((end - start) / 86400000) + 1;
        const spanTag = multi
          ? `<span class="stage-span-tag">Day ${spanDay}/${spanLen}</span>`
          : '';
        return `<div class="stage-job-card" data-ref="${ref}" style="border-left-color:${color}">
          <div class="stage-job-title">${disp(j.production)}</div>
          ${val(j.company) ? `<div class="stage-job-sub">${j.company}</div>` : ''}
          ${val(j.order)   ? `<div class="stage-job-order card-order-btn" onclick="event.stopPropagation();showBarcode('${j.order}')">${j.order}</div>` : ''}
          ${val(j.tech) ? `<div class="stage-job-tech">${j.tech}</div>` : ''}
          ${spanTag}
        </div>`;
      }).join('');

      return `<div class="stage-cell">${cards}</div>`;
    }).join('');

    return `<div class="stage-row">
      <div class="stage-row-label">${area}</div>
      ${cells}
    </div>`;
  }).join('');

  container.innerHTML = `
    <div class="stage-grid">
      <div class="stage-header">
        <div class="stage-corner"></div>
        ${colHeaders}
      </div>
      <div class="stage-body">${rowsHTML}</div>
    </div>`;

  // Click → detail panel
  container.querySelectorAll('.stage-job-card').forEach(card => {
    card.addEventListener('click', e => {
      e.stopPropagation();
      container.querySelectorAll('.stage-job-card').forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');
      const { job, day } = jobRefs[+card.dataset.ref];
      openDetail(buildDetail(job), sheetJobKey(day, job));
    });
  });
}
