import { fetchNotifications } from './data/api.js';
import { getUser } from './identity.js';

const LAST_READ_KEY = 'oni-notif-last-read';
const POLL_MS = 60_000;

let pollTimer = null;
let cached = [];   // last fetched notifications

function getLastRead() {
  try {
    return localStorage.getItem(LAST_READ_KEY)
      || new Date(Date.now() - 48 * 3600_000).toISOString();
  } catch { return new Date(Date.now() - 48 * 3600_000).toISOString(); }
}

function markRead() {
  try { localStorage.setItem(LAST_READ_KEY, new Date().toISOString()); } catch {}
}

function timeAgo(iso) {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60)    return 'just now';
  if (s < 3600)  return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function labelFor(n) {
  const who = n.actor;
  if (n.type === 'request')    return `<strong>${who}</strong> submitted a request — ${escHtml(n.body)}`;
  if (n.type === 'comment')    return `<strong>${who}</strong> commented — "${escHtml(n.body)}"`;
  if (n.type === 'attachment') return `<strong>${who}</strong> uploaded ${escHtml(n.body)}`;
  return '';
}

function escHtml(s) {
  return (s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function navigateTo(view, date) {
  const cur = new URLSearchParams(location.search);
  const p = new URLSearchParams({ view, date: date || cur.get('date') || '' });
  history.pushState({}, '', '?' + p);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function jobKeyDate(jobKey) {
  const m = (jobKey || '').match(/^sheet:(\d{4}-\d{2}-\d{2}):/);
  return m ? m[1] : null;
}

function updateBadge(count) {
  const badge = document.getElementById('notif-badge');
  if (!badge) return;
  badge.textContent = count > 9 ? '9+' : String(count);
  badge.style.display = count > 0 ? '' : 'none';
}

function renderPanel() {
  const panel = document.getElementById('notif-panel');
  if (!panel) return;
  const me = getUser();
  const items = cached.filter(n => n.actor !== me);

  if (!items.length) {
    panel.innerHTML = `
      <div class="notif-hdr">
        <span class="notif-hdr-title">Activity</span>
        <button class="notif-mark-btn">Mark read</button>
      </div>
      <div class="notif-empty">No new activity</div>`;
  } else {
    const rows = items.map(n => `
      <div class="notif-item" data-type="${n.type}" data-job-key="${escHtml(n.job_key)}" data-id="${n.id}">
        <span class="notif-dot notif-dot-${n.type}"></span>
        <div class="notif-content">
          <div class="notif-text">${labelFor(n)}</div>
          <div class="notif-time">${timeAgo(n.ts)}</div>
        </div>
      </div>`).join('');

    panel.innerHTML = `
      <div class="notif-hdr">
        <span class="notif-hdr-title">Activity</span>
        <button class="notif-mark-btn">Mark read</button>
      </div>
      <div class="notif-list">${rows}</div>`;
  }

  panel.querySelector('.notif-mark-btn').addEventListener('click', e => {
    e.stopPropagation();
    markRead();
    updateBadge(0);
    panel.classList.remove('open');
  });

  panel.querySelectorAll('.notif-item').forEach(item => {
    item.addEventListener('click', () => {
      panel.classList.remove('open');
      const { type, jobKey } = item.dataset;
      if (type === 'request') {
        navigateTo('requests', null);
      } else {
        const date = jobKeyDate(item.dataset.jobKey);
        if (date) navigateTo('day', date);
      }
    });
  });
}

async function poll() {
  const me = getUser();
  if (!me) return;
  try {
    cached = await fetchNotifications(getLastRead());
    const unread = cached.filter(n => n.actor !== me);
    updateBadge(unread.length);

    const panel = document.getElementById('notif-panel');
    if (panel?.classList.contains('open')) renderPanel();
  } catch (e) {
    console.warn('Notifications poll failed:', e);
  }
}

export function initNotifications() {
  const btn   = document.getElementById('notif-btn');
  const panel = document.getElementById('notif-panel');
  if (!btn || !panel) return;

  btn.addEventListener('click', e => {
    e.stopPropagation();
    const opening = !panel.classList.contains('open');
    panel.classList.toggle('open');
    if (opening) renderPanel();
  });

  document.addEventListener('click', e => {
    if (!panel.contains(e.target) && e.target !== btn) {
      panel.classList.remove('open');
    }
  });

  poll();
  pollTimer = setInterval(poll, POLL_MS);
}

export function stopNotifications() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}
