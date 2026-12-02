// Replace with your deployed Worker URL after running `wrangler deploy`
export const API_URL = 'https://oni-schedule-api.adam-50b.workers.dev';

async function apiFetch(path, options = {}) {
  const res = await fetch(`${API_URL}${path}`, options);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `API error ${res.status}`);
  }
  return res.json();
}

// ── JOB KEY ──────────────────────────────────────────────────────────────────
// Stable identifier for a sheet job, used to link comments and attachments.
export function sheetJobKey(date, job) {
  const order = job.order && job.order.trim() && job.order.trim().toLowerCase() !== 'n/a'
    ? job.order.trim()
    : null;
  if (order) return `sheet:${date}:${order}`;
  const area = (job.area || '').trim().toLowerCase().replace(/\s+/g, '-');
  const prod = (job.production || '').trim().toLowerCase().replace(/\s+/g, '-');
  return `sheet:${date}:${area}:${prod}`;
}

export function requestJobKey(id) {
  return `request:${id}`;
}

// ── REQUESTS ─────────────────────────────────────────────────────────────────
export function listRequests() {
  return apiFetch('/api/requests');
}

export function getRequest(id) {
  return apiFetch(`/api/requests/${id}`);
}

export function createRequest(data) {
  return apiFetch('/api/requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export function updateRequest(id, data) {
  return apiFetch(`/api/requests/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

// ── COMMENTS ─────────────────────────────────────────────────────────────────
export function getComments(jobKey) {
  return apiFetch(`/api/comments/${encodeURIComponent(jobKey)}`);
}

export function postComment(jobKey, author, body) {
  return apiFetch('/api/comments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ job_key: jobKey, author, body }),
  });
}

export function editComment(id, body) {
  return apiFetch(`/api/comments/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  });
}

export function deleteComment(id) {
  return apiFetch(`/api/comments/${id}`, { method: 'DELETE' });
}

// ── ATTACHMENTS ──────────────────────────────────────────────────────────────
export function getAttachments(jobKey) {
  return apiFetch(`/api/attachments/${encodeURIComponent(jobKey)}`);
}

export function uploadAttachment(jobKey, file, uploadedBy) {
  const form = new FormData();
  form.append('file', file);
  form.append('job_key', jobKey);
  form.append('uploaded_by', uploadedBy);
  return apiFetch('/api/attachments', { method: 'POST', body: form });
}

export function attachmentFileUrl(id) {
  return `${API_URL}/api/attachments/${id}/file`;
}

// ── NOTIFICATIONS ─────────────────────────────────────────────────────────────
export function fetchNotifications(since) {
  const url = since ? `/api/notifications?since=${encodeURIComponent(since)}` : '/api/notifications';
  return apiFetch(url);
}

