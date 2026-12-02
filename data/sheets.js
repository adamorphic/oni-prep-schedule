const GAS_URL = 'https://script.google.com/macros/s/AKfycbx9kyTwlaH9bge_JaI_NEpG2oW87wxLWH4meXVJfk94mGTdFlYzUbRmvDKIpc4x-MDa/exec';

// Just under the TV's 60-second refresh, so each refresh gets fresh Sheet data.
// (The app view clears this cache every minute anyway.)
const CACHE_TTL = 55 * 1000;

// Normalize any date string to "YYYY-MM-DD"
// Handles: "2026-2-3", "2026-02-03", "4/15/2026", "4/15/2026"
function normalizeDate(str) {
  if (!str || str === '') return '';
  if (str.includes('/')) {
    // M/D/YYYY format from getDisplayValues
    const [m, d, y] = str.split('/');
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  const [y, m, d] = str.split('-');
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function cacheKey(key) { return `oni_${key}`; }

function cacheGet(key) {
  try {
    const raw = localStorage.getItem(cacheKey(key));
    if (!raw) return null;
    const { ts, data } = JSON.parse(raw);
    if (Date.now() - ts > CACHE_TTL) return null;
    return data;
  } catch { return null; }
}

function cacheSet(key, data) {
  try {
    localStorage.setItem(cacheKey(key), JSON.stringify({ ts: Date.now(), data }));
  } catch {}
}

// Fetch from GAS with optional query params
async function gas(params = {}) {
  const url = new URL(GAS_URL);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GAS error ${res.status}`);
  return res.json();
}

// Returns sorted array of normalized date strings e.g. ["2026-01-20", ...]
export async function listDates() {
  const cached = cacheGet('listDates');
  if (cached) return cached;

  const json = await gas({ action: 'listDates' });
  const dates = (json.dates || []).map(normalizeDate).sort();

  cacheSet('listDates', dates);
  return dates;
}

// Returns jobs array for a given normalized date string
export async function getDate(date) {
  const cached = cacheGet(`date_${date}`);
  if (cached) return cached;

  // GAS sheet names are not zero-padded — convert back before requesting
  const sheetName = date.replace(/-0(\d)/g, '-$1');
  const json = await gas({ action: 'getDate', date: sheetName });
  const jobs = (json.jobs || []).map(j => ({
    ...j,
    prepStartDate: normalizeDate(j.prepStartDate),
    loadOutDate:   normalizeDate(j.loadOutDate)
  }));

  cacheSet(`date_${date}`, jobs);
  return jobs;
}

// Returns all dates in a given month as "YYYY-MM"
export async function getDatesInMonth(yearMonth) {
  const all = await listDates();
  return all.filter(d => d.startsWith(yearMonth));
}

// Clears all cached sheet data from localStorage
export function bustCache() {
  try {
    Object.keys(localStorage).filter(k => k.startsWith('oni_')).forEach(k => localStorage.removeItem(k));
  } catch {}
}

// Returns all dates in a given ISO week (Mon–Sun) containing the given date
export async function getDatesInWeek(date) {
  const all = await listDates();
  const d = new Date(date);
  const day = d.getDay(); // 0=Sun
  const mon = new Date(d);
  mon.setDate(d.getDate() - ((day + 6) % 7)); // Monday

  const week = [];
  for (let i = 0; i < 7; i++) {
    const dd = new Date(mon);
    dd.setDate(mon.getDate() + i);
    week.push(`${dd.getFullYear()}-${String(dd.getMonth()+1).padStart(2,'0')}-${String(dd.getDate()).padStart(2,'0')}`);
  }

  return week.filter(d => all.includes(d));
}
