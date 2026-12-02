import { getComments, postComment, editComment, deleteComment } from './data/api.js';
import { getUser } from './identity.js';

let _pollTimer = null;

export function stopCommentPolling() {
  if (_pollTimer) { clearInterval(_pollTimer); _pollTimer = null; }
}

export async function mountCommentThread(container, jobKey) {
  stopCommentPolling();

  container.insertAdjacentHTML('beforeend', `
    <div class="comment-thread">
      <div class="comment-thread-hdr">Activity</div>
      <div class="comment-list" id="comment-list"></div>
      <div class="comment-compose">
        <textarea class="comment-input" id="comment-input"
                  placeholder="Add a comment… (Ctrl+Enter to send)"
                  rows="2"></textarea>
        <button class="comment-send" id="comment-send">Send</button>
      </div>
    </div>`);

  const list  = container.querySelector('#comment-list');
  const input = container.querySelector('#comment-input');
  const send  = container.querySelector('#comment-send');

  const user = getUser();

  async function load() {
    try {
      const comments = await getComments(jobKey);
      if (!comments.length) {
        list.innerHTML = '<div class="comment-empty">No activity yet</div>';
        return;
      }
      const wasAtBottom = list.scrollHeight - list.scrollTop <= list.clientHeight + 40;
      list.innerHTML = comments.map(c => renderComment(c, user)).join('');
      if (wasAtBottom) list.scrollTop = list.scrollHeight;
      wireCommentActions(list, load);
    } catch {
      // silently ignore poll failures
    }
  }

  await load();
  _pollTimer = setInterval(load, 15_000);

  async function submit() {
    const body = input.value.trim();
    if (!body) return;
    const author = getUser() || 'Anonymous';
    send.disabled = true;
    input.disabled = true;
    try {
      await postComment(jobKey, author, body);
      input.value = '';
      await load();
      list.scrollTop = list.scrollHeight;
    } catch (e) {
      alert('Failed to post comment: ' + e.message);
    } finally {
      send.disabled = false;
      input.disabled = false;
      input.focus();
    }
  }

  send.addEventListener('click', submit);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
  });
}

// ── RENDER ───────────────────────────────────────────────────────────────────
function renderComment(c, currentUser) {
  const dt = new Date(c.created_at);
  const dateStr = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const timeStr = dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const initials = c.author.trim().split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 2);
  const isOwn = c.author === currentUser;

  return `<div class="comment" data-id="${c.id}">
    <div class="comment-avatar">${initials}</div>
    <div class="comment-body">
      <div class="comment-meta">
        <span class="comment-author">${escHtml(c.author)}</span>
        <span class="comment-time">${dateStr} · ${timeStr}</span>
        ${isOwn ? `<span class="comment-actions">
          <button class="comment-edit-btn" data-id="${c.id}" data-body="${escAttr(c.body)}">Edit</button>
          <button class="comment-delete-btn" data-id="${c.id}">Delete</button>
        </span>` : ''}
      </div>
      <div class="comment-text" id="comment-text-${c.id}">${escHtml(c.body)}</div>
    </div>
  </div>`;
}

function wireCommentActions(list, reload) {
  list.querySelectorAll('.comment-edit-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const id   = btn.dataset.id;
      const body = btn.dataset.body;
      const textEl = list.querySelector(`#comment-text-${id}`);
      if (textEl.querySelector('textarea')) return; // already editing

      textEl.innerHTML = `
        <textarea class="comment-edit-input">${escHtml(body)}</textarea>
        <div class="comment-edit-actions">
          <button class="comment-save-btn">Save</button>
          <button class="comment-cancel-btn">Cancel</button>
        </div>`;

      const ta = textEl.querySelector('textarea');
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);

      textEl.querySelector('.comment-save-btn').addEventListener('click', async () => {
        const newBody = ta.value.trim();
        if (!newBody) return;
        await editComment(id, newBody);
        await reload();
      });
      textEl.querySelector('.comment-cancel-btn').addEventListener('click', reload);
    });
  });

  list.querySelectorAll('.comment-delete-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this comment?')) return;
      try {
        await deleteComment(btn.dataset.id);
        await reload();
      } catch (e) {
        alert('Failed to delete: ' + e.message);
      }
    });
  });
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
}

function escAttr(str) {
  return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}
