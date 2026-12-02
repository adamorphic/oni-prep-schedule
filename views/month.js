import { getDate } from '../data/sheets.js';
import { state, navigate, setNavHandlers, currentRenderSeq } from '../app.js';
import { techColor, sortByStage, localDateStr } from '../utils.js';

// ── HELPERS ──────────────────────────────────────────────────────────────────
function monthWeeks(dateStr) {
  const [y, m] = dateStr.split('-');
  const firstDay = new Date(+y, +m - 1, 1);
  const lastDay  = new Date(+y, +m, 0);
  const curMon   = new Date(firstDay);
  curMon.setDate(firstDay.getDate() - ((firstDay.getDay() + 6) % 7));
  const weeks = [];
  while (curMon <= lastDay) {
    const week = Array.from({ length: 5 }, (_, i) => {
      const d = new Date(curMon);
      d.setDate(curMon.getDate() + i);
      return localDateStr(d);
    });
    weeks.push(week);
    curMon.setDate(curMon.getDate() + 7);
  }
  return weeks;
}

function shiftMonth(dateStr, n) {
  const [y, m] = dateStr.split('-');
  return new Date(+y, +m - 1 + n, 1).toISOString().slice(0, 10);
}

function val(v) { return v && v.trim() && v.trim().toLowerCase() !== 'n/a' ? v.trim() : ''; }

// ── RENDER ───────────────────────────────────────────────────────────────────
export async function render(container, seq) {
  const [y, m] = state.date.split('-');
  const monthPrefix = `${y}-${m.padStart(2, '0')}`;

  // Nav label
  document.getElementById('nav-date').textContent =
    new Date(+y, +m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase();

  // Nav arrows jump by month
  setNavHandlers(
    () => navigate(null, shiftMonth(state.date, -1)),
    () => navigate(null, shiftMonth(state.date,  1))
  );

  const weeks  = monthWeeks(state.date);
  const allDays = weeks.flat();
  const today  = localDateStr();

  // Load all days with data in parallel
  const daysWithData = allDays.filter(d => state.allDates.includes(d));
  const fetched = await Promise.all(daysWithData.map(d => getDate(d).then(jobs => [d, jobs])));
  if (seq !== currentRenderSeq()) return;
  const jobsByDay = Object.fromEntries(fetched);

  // Header
  const header = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
    .map(d => `<div class="month-col-hdr">${d}</div>`).join('');

  // Rows
  const rows = weeks.map(week => {
    const cells = week.map(day => {
      const inMonth = day.startsWith(monthPrefix);
      const isToday = day === today;
      const jobs    = sortByStage(jobsByDay[day] || []);
      const dayNum  = +day.split('-')[2];

      const chips = jobs.slice(0, 6).map(j =>
        `<div class="month-chip" style="border-left-color:${techColor(j.tech)}">
          ${val(j.area) ? `<span class="month-chip-area">${j.area}</span>` : ''}
          <span class="month-chip-title">${val(j.production) || val(j.company) || '—'}</span>
        </div>`
      ).join('');

      const more = jobs.length > 6
        ? `<div class="month-more">+${jobs.length - 3} more</div>` : '';

      return `<div class="month-cell${!inMonth ? ' out' : ''}${isToday ? ' today' : ''}${jobs.length ? ' has-data' : ''}" data-date="${day}">
        <span class="month-day-num${isToday ? ' today' : ''}">${dayNum}</span>
        <div class="month-chips">${chips}${more}</div>
      </div>`;
    }).join('');
    return `<div class="month-row">${cells}</div>`;
  }).join('');

  container.innerHTML = `
    <div class="month-grid">
      <div class="month-hdr-row">${header}</div>
      <div class="month-body">${rows}</div>
    </div>`;

  // Click → day view
  container.querySelectorAll('.month-cell.has-data').forEach(cell => {
    cell.addEventListener('click', () => navigate('day', cell.dataset.date));
  });
}
