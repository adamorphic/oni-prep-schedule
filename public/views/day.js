import { getDate } from '../data/sheets.js';
import { state, openDetail, currentRenderSeq } from '../app.js';
import { sortByStage, localDateStr } from '../utils.js';
import { sheetJobKey } from '../data/api.js';

function val(v)  { return v && v.trim() && v.trim().toLowerCase() !== 'n/a' ? v.trim() : ''; }
function disp(v) { return val(v) || 'N/A'; }

function detailRow(label, value, empty) {
  return `<div class="detail-row">
    <span class="detail-label">${label}</span>
    <span class="detail-value${empty ? ' empty' : ''}">${value}</span>
  </div>`;
}

function buildDetail(j) {
  const startDate = j.prepStartDate ? formatDate(j.prepStartDate) : '—';
  const endDate   = j.loadOutDate   ? formatDate(j.loadOutDate)   : '—';
  const sameDay   = j.prepStartDate === j.loadOutDate;
  const dateRange = sameDay ? startDate : `${startDate} → ${endDate}`;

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

function formatDate(iso) {
  const [y, m, d] = iso.split('-');
  return new Date(+y, +m - 1, +d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

const THEAD = `<thead><tr>
        <th>Order</th><th>Production</th><th>Company</th>
        <th>DP</th><th>AC</th><th>Tech</th><th>Call</th><th>Area</th>
      </tr></thead>`;

function buildRows(jobs) {
  return jobs.map((j, i) => {
    const empty = v => !val(v) ? ' muted' : '';
    return `<tr data-idx="${i}" style="animation-delay:${i * 0.04}s">
      <td class="order${empty(j.order)}">${disp(j.order)}</td>
      <td class="${empty(j.production)}">${disp(j.production)}</td>
      <td class="${empty(j.company)}">${disp(j.company)}</td>
      <td class="${empty(j.dp)}">${disp(j.dp)}</td>
      <td class="${empty(j.ac)}">${disp(j.ac)}</td>
      <td class="${empty(j.tech)}">${disp(j.tech)}</td>
      <td class="time${empty(j.time)}">${val(j.time) || '—'}</td>
      <td class="area">${disp(j.area)}</td>
    </tr>`;
  }).join('');
}

function wireRows(container, jobs, dateKey) {
  container.querySelectorAll('tbody tr:not(.day-section-header)').forEach((tr, i) => {
    tr.addEventListener('click', () => {
      container.querySelectorAll('tbody tr').forEach(r => r.classList.remove('selected'));
      tr.classList.add('selected');
      openDetail(buildDetail(jobs[i]), sheetJobKey(dateKey, jobs[i]));
    });
  });
}

export async function render(container, seq) {
  const jobs = await getDate(state.date);
  if (seq !== currentRenderSeq()) return;
  const sorted = sortByStage(jobs);

  const isToday = state.date === localDateStr();

  if (!sorted.length) {
    if (isToday) {
      const nextDate = state.allDates.find(d => d > state.date);
      if (nextDate) {
        const upcomingJobs = await getDate(nextDate);
        if (seq !== currentRenderSeq()) return;
        const upcomingSorted = sortByStage(upcomingJobs);
        if (upcomingSorted.length) {
          const [y, m, d] = nextDate.split('-');
          const upcomingLabel = new Date(+y, +m - 1, +d)
            .toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase();
          container.innerHTML = `
            <div class="day-today-badge">TODAY</div>
            <table class="day-table">
              ${THEAD}
              <tbody>
                <tr class="day-section-header"><td colspan="8">Today — No jobs scheduled</td></tr>
                <tr class="day-section-header day-section-upcoming"><td colspan="8">${upcomingLabel}</td></tr>
                ${buildRows(upcomingSorted)}
              </tbody>
            </table>`;
          wireRows(container, upcomingSorted, nextDate);
          return;
        }
      }
    }
    container.innerHTML = `${isToday ? '<div class="day-today-badge">TODAY</div>' : ''}<div class="day-empty">No jobs scheduled</div>`;
    return;
  }

  container.innerHTML = `
    ${isToday ? '<div class="day-today-badge">TODAY</div>' : ''}
    <table class="day-table">
      ${THEAD}
      <tbody>${buildRows(sorted)}</tbody>
    </table>`;

  wireRows(container, sorted, state.date);
}
