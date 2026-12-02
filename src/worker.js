// Server side of the ONI board.
//
// Everything in public/ (the TV board, the app, fonts, logo) is served by
// Cloudflare directly. Only requests to /api/... reach this code.
//
// GET /api/tv?today=YYYY-MM-DD   what the TV should show right now: today, or the
//                                next scheduled day within a week
// GET /api/tv?date=YYYY-MM-DD    one specific day (when someone uses the arrows)
//
// Why this exists: the TV used to call Google Apps Script directly. When Apps
// Script was slow, asleep or broken, the TV broke with it. Now this Worker pulls
// from the Sheet at most about once a minute, keeps the last good copy in
// Workers KV, and hands that copy out whenever Google doesn't answer in time.

const GAS_URL_DEFAULT =
  'https://script.google.com/macros/s/AKfycbx9kyTwlaH9bge_JaI_NEpG2oW87wxLWH4meXVJfk94mGTdFlYzUbRmvDKIpc4x-MDa/exec';

const FRESH_MS      = 50 * 1000;       // reuse a pull from the Sheet for this long
const WAIT_MS       = 4 * 1000;        // how long a TV waits on Google before getting the saved copy
const GAS_TIMEOUT   = 25 * 1000;       // give up on a single Apps Script call after this
const KV_REFRESH_MS = 15 * 60 * 1000;  // re-save an unchanged copy this often, so its "checked at" stays honest
const LOOKAHEAD     = 7;               // days the TV looks ahead when today is empty

// Per-isolate memory. Cloudflare may start fresh isolates at any time; KV covers that.
const mem = new Map(); // kvKey -> { value, at, json }

// "2026-12-2", "2026-12-02 " -> "2026-12-02"; anything else -> null
function normDate(name) {
  const m = String(name).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

function laToday() {
  // Fallback only; the TV normally sends its own date.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
}

async function gas(env, params) {
  const url = new URL(env.GAS_URL || GAS_URL_DEFAULT);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { signal: AbortSignal.timeout(GAS_TIMEOUT) });
  if (!res.ok) throw new Error(`Apps Script returned ${res.status}`);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    // A broken deployment answers with an HTML error page instead of JSON.
    throw new Error('Apps Script did not return JSON');
  }
}

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), ms));
}

async function kvGet(env, key) {
  if (!env.SCHEDULE_KV) return null;
  try { return await env.SCHEDULE_KV.get(key, 'json'); } catch { return null; }
}

// Returns { value, at, stale }. `at` is when this data was last confirmed
// against the Sheet. `stale` means Google didn't answer and this is a saved copy.
async function cached(env, ctx, key, pull, waitMs = WAIT_MS) {
  const freshMs = Number(env.TEST_FRESH_MS) || FRESH_MS;   // tests shorten this; production never sets it
  const hit = mem.get(key);
  if (hit && Date.now() - hit.at < freshMs) return { value: hit.value, at: hit.at, stale: false };

  const refresh = (async () => {
    const value = await pull();
    const at = Date.now();
    const json = JSON.stringify(value);
    mem.set(key, { value, at, json });
    // Save to KV only when the data changed, or every 15 min to refresh its
    // timestamp. Keeps well inside the free plan's 1,000 writes a day.
    if (env.SCHEDULE_KV) {
      const saved = await kvGet(env, key);
      const changed = !saved || JSON.stringify(saved.value) !== json;
      if (changed || at - saved.at > KV_REFRESH_MS) {
        await env.SCHEDULE_KV.put(key, JSON.stringify({ at, value })).catch(() => {});
      }
    }
    return { value, at, stale: false };
  })();
  // Let a slow refresh finish in the background so the next request benefits.
  ctx.waitUntil(refresh.catch(() => {}));

  try {
    return await Promise.race([refresh, timeout(waitMs)]);
  } catch (err) {
    if (hit) return { value: hit.value, at: hit.at, stale: true };
    const saved = await kvGet(env, key);
    if (saved) {
      mem.set(key, { value: saved.value, at: saved.at, json: JSON.stringify(saved.value) });
      return { value: saved.value, at: saved.at, stale: true };
    }
    // Nothing saved yet: wait for Google after all (first run, or after a long outage).
    return await refresh;
  }
}

// [{ key: "2026-12-02", tab: "2026-12-2" }, ...] sorted, one entry per date.
// Keeps the exact tab name, so tabs typed with or without zeros both work.
function pullDates(env) {
  return async () => {
    const json = await gas(env, { action: 'listDates' });
    const seen = new Map();
    for (const tab of json.dates || []) {
      const key = normDate(tab);
      if (key && !seen.has(key)) seen.set(key, String(tab));
    }
    return [...seen.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, tab]) => ({ key, tab }));
  };
}

function pullDay(env, tab) {
  return async () => (await gas(env, { action: 'getDate', date: tab })).jobs || [];
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

async function handleTV(request, env, ctx) {
  const url = new URL(request.url);
  const date = url.searchParams.get('date');
  const today = url.searchParams.get('today') || laToday();
  if ((date && !ISO.test(date)) || !ISO.test(today)) {
    return json({ error: 'Dates must look like 2026-12-02' }, 400);
  }

  const dates = await cached(env, ctx, 'dates', pullDates(env));
  const byKey = new Map(dates.value.map(d => [d.key, d.tab]));

  let target = null;
  let daysAhead = 0;
  if (date) {
    target = date;
  } else {
    for (let i = 0; i <= LOOKAHEAD; i++) {
      const k = addDays(today, i);
      if (byKey.has(k)) { target = k; daysAhead = i; break; }
    }
  }

  let jobs = [];
  let at = dates.at;
  let stale = dates.stale;
  if (target && byKey.has(target)) {
    // If Google already failed to answer for the date list, don't make the TV
    // wait a second time: use the saved copy of the day straight away.
    const day = await cached(env, ctx, `day:${target}`, pullDay(env, byKey.get(target)), dates.stale ? 0 : WAIT_MS);
    jobs = day.value;
    at = Math.min(at, day.at);
    stale = stale || day.stale;
  }

  return json({
    dates: dates.value.map(d => d.key),
    date: target,
    daysAhead,
    jobs,
    stale,                       // true: Google didn't answer, this is the saved copy
    ageMs: Date.now() - at,      // how long ago this was last confirmed against the Sheet
  });
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    try {
      if (pathname === '/api/tv') return await handleTV(request, env, ctx);
      if (pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404);
    } catch (err) {
      console.error('API error:', err && err.stack || err);
      return json({ error: 'Schedule unavailable: ' + (err && err.message || err) }, 503);
    }
    return env.ASSETS.fetch(request);
  },
};
