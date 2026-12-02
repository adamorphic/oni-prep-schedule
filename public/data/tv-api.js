// The TV board's one data call. The board's own server (src/worker.js) talks to
// Google and keeps a saved copy, so the TV never waits on Apps Script directly.
//
// tvSnapshot({ today: 'YYYY-MM-DD' })  what to show now (today or the next scheduled day)
// tvSnapshot({ date:  'YYYY-MM-DD' })  one specific day
//
// Resolves to { dates, date, daysAhead, jobs, stale, ageMs }.
export async function tvSnapshot(params) {
  const url = new URL('/api/tv', location.origin);
  Object.keys(params).forEach(k => url.searchParams.set(k, params[k]));
  const opts = { cache: 'no-store' };
  if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) opts.signal = AbortSignal.timeout(30000);
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error('Schedule API ' + res.status);
  return res.json();
}
