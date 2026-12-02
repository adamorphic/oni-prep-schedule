import { listRequests, createRequest, updateRequest, requestJobKey, uploadAttachment } from '../data/api.js';
import { state, openDetail, closeDetail, setNavHandlers, currentRenderSeq } from '../app.js';
import { getUser } from '../identity.js';

function val(v)  { return v && v.trim() && v.trim().toLowerCase() !== 'n/a' ? v.trim() : ''; }
function disp(v) { return val(v) || '—'; }

function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return new Date(+y, +m - 1, +d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function timeAgo(isoStr) {
  const diff = Date.now() - new Date(isoStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1)  return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24)  return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

// ── REQUEST CARD ─────────────────────────────────────────────────────────────
function buildCard(req) {
  const dateRange = req.dates_start
    ? (req.dates_start === req.dates_end
        ? fmtDate(req.dates_start)
        : `${fmtDate(req.dates_start)} → ${fmtDate(req.dates_end)}`)
    : null;

  return `<div class="req-card" data-id="${req.id}">
    <div class="req-card-top">
      <span class="req-card-production">${disp(req.description || req.production)}</span>
    </div>
    <div class="req-card-footer">
      <span>${req.submitted_by}</span>
      <span>${timeAgo(req.submitted_at)}</span>
    </div>
  </div>`;
}

// ── REQUEST DETAIL ───────────────────────────────────────────────────────────
function detailRow(label, value, empty) {
  return `<div class="detail-row">
    <span class="detail-label">${label}</span>
    <span class="detail-value${empty ? ' empty' : ''}">${value}</span>
  </div>`;
}

function buildRequestDetail(req) {
  const dateRange = req.dates_start
    ? (req.dates_start === req.dates_end
        ? fmtDate(req.dates_start)
        : `${fmtDate(req.dates_start)} → ${fmtDate(req.dates_end)}`)
    : null;

  return `
    <div class="detail-production">${disp(req.description || req.production)}</div>
    <div class="detail-divider"></div>
    ${detailRow('From', req.submitted_by, false)}
    ${detailRow('Sent', fmtDate(req.submitted_at.slice(0,10)), false)}
    ${val(req.notes) ? `<div class="detail-divider"></div>
      <div class="detail-row" style="flex-direction:column;gap:6px;align-items:flex-start">
        <span class="detail-label">Notes</span>
        <span class="detail-value" style="text-align:left;font-size:0.9rem;line-height:1.5">${req.notes}</span>
      </div>` : ''}
    <div class="detail-divider"></div>
    <button class="req-archive-btn" data-id="${req.id}">Archive</button>`;
}

// ── RENDER ───────────────────────────────────────────────────────────────────
export async function render(container, seq) {
  document.getElementById('nav-date').textContent = 'REQUESTS';
  setNavHandlers(() => {}, () => {});
  document.getElementById('nav-prev').disabled = true;
  document.getElementById('nav-next').disabled = true;

  container.innerHTML = `
    <div class="requests-shell">
      <div class="requests-toolbar">
        <button class="req-new-btn" id="req-new-btn">+ New Request</button>
      </div>
      <div id="requests-list" class="requests-list">
        <div class="app-loading">Loading…</div>
      </div>
    </div>

    <div id="req-modal" class="req-modal">
      <div class="req-modal-box">
        <div class="req-modal-hdr">
          <span>New Job Request</span>
          <button class="req-modal-close" id="req-modal-close">✕</button>
        </div>
        <form id="req-form" class="req-form" autocomplete="off">
          <div class="req-pdf-drop" id="req-pdf-drop">
            <label class="req-pdf-label">
              <span class="req-pdf-text" id="req-pdf-text">Upload order PDF</span>
              <input type="file" id="req-pdf-input" accept=".pdf" hidden/>
            </label>
          </div>
          <div class="req-form-row">
            <label>Description</label>
            <textarea name="description" rows="2" placeholder="Brief description of the job…"></textarea>
          </div>
          <div class="req-form-row">
            <label>Notes</label>
            <textarea name="notes" rows="2" placeholder="Anything the prep team should know…"></textarea>
          </div>
          <div class="req-form-footer">
            <button type="submit" id="req-submit-btn" class="req-submit-btn" disabled>Submit Request</button>
          </div>
        </form>
      </div>
    </div>`;

  await loadRequests(container);
  if (seq !== currentRenderSeq()) return;
  wireModal(container);
}

// ── MODAL ────────────────────────────────────────────────────────────────────
function wireModal(container) {
  const modal = container.querySelector('#req-modal');
  const form  = container.querySelector('#req-form');
  let selectedFile = null;

  function resetModal() {
    form.reset();
    selectedFile = null;
    submitBtn.disabled = true;
    const drop = container.querySelector('#req-pdf-drop');
    drop.classList.remove('done', 'error', 'loading');
    container.querySelector('#req-pdf-text').textContent = 'Upload order PDF';
  }

  container.querySelector('#req-new-btn').addEventListener('click', () => {
    resetModal();
    modal.classList.add('open');
  });

  container.querySelector('#req-modal-close').addEventListener('click', () => {
    modal.classList.remove('open');
  });

  modal.addEventListener('click', e => {
    if (e.target === modal) modal.classList.remove('open');
  });

  const pdfInput = form.querySelector('#req-pdf-input');
  const pdfDrop  = form.querySelector('#req-pdf-drop');
  const pdfText  = form.querySelector('#req-pdf-text');
  const submitBtn = form.querySelector('#req-submit-btn');

  const descInput = form.querySelector('[name="description"]');

  function checkReady() {
    submitBtn.disabled = !selectedFile || !descInput.value.trim();
  }

  pdfInput.addEventListener('change', () => {
    const file = pdfInput.files[0];
    if (!file) return;
    selectedFile = file;
    pdfDrop.classList.remove('error');
    pdfDrop.classList.add('done');
    pdfText.textContent = file.name;
    checkReady();
  });

  descInput.addEventListener('input', checkReady);

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!selectedFile || !descInput.value.trim()) return;
    const user = getUser() || 'Anonymous';
    const { description, notes } = Object.fromEntries(new FormData(form));
    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting…';
    try {
      const { id } = await createRequest({ production: selectedFile.name, description, notes, submitted_by: user });
      await uploadAttachment(requestJobKey(id), selectedFile, user);
      modal.classList.remove('open');
      await loadRequests(container);
    } catch (err) {
      alert('Failed to submit: ' + err.message);
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit Request';
    }
  });
}

// ── LIST ─────────────────────────────────────────────────────────────────────
async function loadRequests(container, showArchived = false) {
  const list = container.querySelector('#requests-list');
  if (!list) return;

  try {
    const user = getUser();
    const all = await listRequests();
    const mine = all.filter(r => r.submitted_by === user);
    const active   = mine.filter(r => r.status !== 'archived');
    const archived = mine.filter(r => r.status === 'archived');
    const requests = showArchived ? archived : active;

    const toggleHtml = archived.length
      ? `<div class="req-archive-toggle" id="req-archive-toggle">
           ${showArchived
             ? `← Back to requests`
             : `Show archived (${archived.length})`}
         </div>`
      : '';

    if (!requests.length) {
      list.innerHTML = `<div class="day-empty">${showArchived ? 'No archived requests' : 'No requests yet'}</div>${toggleHtml}`;
    } else {
      list.innerHTML = `<div class="req-group-items">${requests.map(buildCard).join('')}</div>${toggleHtml}`;
    }

    list.querySelectorAll('.req-card').forEach(card => {
      card.addEventListener('click', () => {
        list.querySelectorAll('.req-card').forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');
        const req = requests.find(r => r.id === card.dataset.id);
        openDetail(buildRequestDetail(req), requestJobKey(req.id));

        document.getElementById('detail-content').querySelector('.req-archive-btn')
          ?.addEventListener('click', async () => {
            await updateRequest(req.id, { status: 'archived' });
            closeDetail();
            await loadRequests(container, showArchived);
          });
      });
    });

    list.querySelector('#req-archive-toggle')
      ?.addEventListener('click', () => loadRequests(container, !showArchived));

  } catch (err) {
    list.innerHTML = `<div class="app-loading">Error: ${err.message}</div>`;
  }
}
