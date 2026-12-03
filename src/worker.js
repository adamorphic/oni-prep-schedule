// Server side of the ONI board.
//
// Everything in public/ (the TV board, the app, fonts, logo) is served by
// Cloudflare directly. Only requests to /api/... reach this code.
//
// GET /api/tv?today=YYYY-MM-DD   what the TV should show right now: today, or the
//                                next scheduled day within a week
// GET /api/tv?date=YYYY-MM-DD    one specific day (when someone uses the arrows)
//   add &prefer=saved           answer instantly from the saved copy, refresh in the background
// GET /api/weather               outdoor temperature for the footer
//
// Why this exists: the TV used to call Google Apps Script directly. When Apps
// Script was slow, asleep or broken, the TV broke with it. Now this Worker pulls
// from the Sheet at most about once a minute, keeps the last good copy in
// Workers KV, and hands that copy out whenever Google doesn't answer in time.

const GAS_URL_DEFAULT =
  'https://script.google.com/macros/s/AKfycbx9kyTwlaH9bge_JaI_NEpG2oW87wxLWH4meXVJfk94mGTdFlYzUbRmvDKIpc4x-MDa/exec';

const FRESH_MS      = 50 * 1000;       // reuse a pull from the Sheet for this long
const WAIT_MS       = 12 * 1000;       // how long a refresh waits on Google before falling back to the saved copy.
                                       // Viewers never see this wait: the board keeps showing the current schedule.
                                       // (Opening the page or switching days skips it: prefer=saved answers instantly.)
const GAS_TIMEOUT   = 25 * 1000;       // give up on a single Apps Script call after this
// The saved copy in KV is only a backup for when Google is slow and Cloudflare has just
// started a fresh copy of this Worker. The free plan allows 1,000 KV writes a day, so:
const KV_MIN_GAP_MS = 10 * 60 * 1000;  // save a changed schedule at most this often (per key)
const KV_REFRESH_MS = 60 * 60 * 1000;  // re-save an unchanged one this often, so its timestamp isn't ancient
                                       // → about 24 writes a day per key while nothing changes, at most 144
const LOOKAHEAD     = 7;               // days the TV looks ahead when today is empty

// Per-isolate memory. Cloudflare may start fresh isolates at any time; KV covers that.
const mem = new Map();     // kvKey -> { value, at, json }
const kvKnown = new Map(); // kvKey -> { json, at } what this isolate last read from or wrote to KV,
                           // so deciding whether to save never costs an extra KV read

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

const inflight = new Map(); // kvKey -> refresh promise, so one isolate never asks Google twice at once

// Returns { value, at, stale, source }. `at` is when this data was last confirmed
// against the Sheet. `stale` means Google didn't answer and this is a saved copy.
//
// preferSaved: answer from the saved copy right away (if there is one) and
// refresh in the background. Used when a page first opens or someone clicks to
// another day, so the screen fills instantly instead of waiting on Google.
async function cached(env, ctx, key, pull, { waitMs = WAIT_MS, preferSaved = false, persist = true } = {}) {
  const freshMs = Number(env.TEST_FRESH_MS) || FRESH_MS;   // tests shorten this; production never sets it

  let hit = mem.get(key);
  if (!hit && persist && !kvKnown.has(key)) {
    const saved = await kvGet(env, key);
    kvKnown.set(key, saved ? { json: JSON.stringify(saved.value), at: saved.at } : { json: null, at: 0 });
    if (saved) {
      hit = { value: saved.value, at: saved.at, json: JSON.stringify(saved.value), source: 'kv' };
      mem.set(key, hit);
    }
  }
  if (hit && Date.now() - hit.at < freshMs) {
    return { value: hit.value, at: hit.at, stale: false, source: hit.source || 'memory' };
  }

  let refresh = inflight.get(key);
  if (!refresh) {
    refresh = (async () => {
      const value = await pull();
      const at = Date.now();
      const json = JSON.stringify(value);
      mem.set(key, { value, at, json, source: 'memory' });
      // Save to KV when the schedule changed (at most every 10 min) or once an hour.
      // A failed save (say, the daily limit is used up) is fine: the board keeps
      // working from memory and Google, and tries again after the same gap.
      if (env.SCHEDULE_KV && persist) {
        const due = k => {
          const since = k ? at - k.at : Infinity;
          return ((!k || k.json !== json) && since >= KV_MIN_GAP_MS) || since >= KV_REFRESH_MS;
        };
        if (due(kvKnown.get(key))) {
          // Cloudflare may run several copies of this Worker. Before writing, look
          // once at what's saved, in case another copy already saved this (reads
          // are plentiful: 100,000 a day).
          const saved = await kvGet(env, key);
          if (saved) kvKnown.set(key, { json: JSON.stringify(saved.value), at: saved.at });
          if (due(kvKnown.get(key))) {
            kvKnown.set(key, { json, at });
            try { await env.SCHEDULE_KV.put(key, JSON.stringify({ at, value })); } catch { /* see above */ }
          }
        }
      }
      return { value, at, stale: false, source: 'google' };
    })();
    inflight.set(key, refresh);
    refresh.then(() => inflight.delete(key), () => inflight.delete(key));
    // Let the refresh finish in the background so the next request benefits.
    ctx.waitUntil(refresh.catch(() => {}));
  }

  if (hit && preferSaved) {
    return { value: hit.value, at: hit.at, stale: false, source: hit.source || 'memory' };
  }

  try {
    return await Promise.race([refresh, timeout(waitMs)]);
  } catch (err) {
    if (hit) return { value: hit.value, at: hit.at, stale: true, source: hit.source || 'memory' };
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

  // prefer=saved: the page just opened or someone clicked to another day.
  const preferSaved = url.searchParams.get('prefer') === 'saved';
  const dates = await cached(env, ctx, 'dates', pullDates(env), { preferSaved });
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
  let source = dates.source;
  if (target && byKey.has(target)) {
    // If Google already failed to answer for the date list, don't make the TV
    // wait a second time: use the saved copy of the day straight away.
    const day = await cached(env, ctx, `day:${target}`, pullDay(env, byKey.get(target)),
                             { waitMs: dates.stale ? 0 : WAIT_MS, preferSaved });
    jobs = day.value;
    at = Math.min(at, day.at);
    stale = stale || day.stale;
    source = day.source;
  }

  return json({
    dates: dates.value.map(d => d.key),
    date: target,
    daysAhead,
    jobs,
    stale,                       // true: Google didn't answer, this is the saved copy
    ageMs: Date.now() - at,      // how long ago this was last confirmed against the Sheet
    source,                      // where this answer came from: google, memory or kv (for troubleshooting)
  });
}

// ── WEATHER ─────────────────────────────────────────────────────────────────
// Outdoor temperature for the footer. Fetched here instead of on the TV, so the
// TV never calls outside services and the weather service sees a proper app name.
// Santa Monica Airport first, then LAX, then the Open-Meteo forecast for the shop.
const STATIONS = ['KSMO', 'KLAX'];
const SHOP = { lat: 33.9875, lon: -118.3891 };   // 5700 Buckingham Pkwy, Culver City
const MAX_OBS_AGE = 3 * 60 * 60 * 1000;          // ignore station readings older than 3 hours

function pullWeather(env) {
  return async () => {
    const nws = env.NWS_BASE || 'https://api.weather.gov';   // tests override; production never sets it
    const headers = { 'User-Agent': 'ONI Prep Schedule (ottonemenz.com)', Accept: 'application/geo+json' };
    for (const station of STATIONS) {
      try {
        const res = await fetch(`${nws}/stations/${station}/observations?limit=6`,
                                { headers, signal: AbortSignal.timeout(8000) });
        if (!res.ok) continue;
        const json = await res.json();
        // Newest reading that actually has a temperature (short special reports often don't)
        for (const f of json.features || []) {
          const p = f.properties || {};
          const c = p.temperature && p.temperature.value;
          if (typeof c === 'number' && Date.now() - Date.parse(p.timestamp) < MAX_OBS_AGE) {
            return { tempF: Math.round(c * 9 / 5 + 32), source: station, observedAt: p.timestamp };
          }
        }
      } catch { /* try the next source */ }
    }
    const om = env.OPEN_METEO_URL || 'https://api.open-meteo.com/v1/forecast';
    const url = `${om}?latitude=${SHOP.lat}&longitude=${SHOP.lon}&current=temperature_2m&temperature_unit=fahrenheit`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error('No weather source answered');
    const json = await res.json();
    const t = json.current && json.current.temperature_2m;
    if (typeof t !== 'number') throw new Error('No weather source answered');
    return { tempF: Math.round(t), source: 'open-meteo', observedAt: json.current.time };
  };
}

async function handleWeather(env, ctx) {
  // Answer instantly from the last reading and refresh in the background.
  // Not saved to KV: weather isn't worth spending the daily write allowance on.
  const w = await cached(env, ctx, 'weather', pullWeather(env), { preferSaved: true, persist: false });
  return json({ ...w.value, stale: w.stale, ageMs: Date.now() - w.at });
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
      if (pathname === '/api/weather') return await handleWeather(env, ctx);
      if (pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404);
    } catch (err) {
      console.error('API error:', err && err.stack || err);
      return json({ error: 'Schedule unavailable: ' + (err && err.message || err) }, 503);
    }
    return env.ASSETS.fetch(request);
  },
};
