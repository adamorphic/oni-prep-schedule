import { getAttachments, uploadAttachment, attachmentFileUrl } from './data/api.js';
import { getUser } from './identity.js';

export async function mountAttachments(container, jobKey) {
  container.insertAdjacentHTML('beforeend', `
    <div class="attach-section">
      <div class="attach-hdr">
        <span class="attach-hdr-label">Files</span>
        <label class="attach-upload-btn" title="Attach a file">
          + Attach
          <input type="file" class="attach-file-input"
                 accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx,.csv,.txt" hidden/>
        </label>
      </div>
      <div class="attach-list"></div>
    </div>`);

  const section   = container.querySelector('.attach-section');
  const list      = section.querySelector('.attach-list');
  const fileInput = section.querySelector('.attach-file-input');
  const uploadBtn = section.querySelector('.attach-upload-btn');

  await loadAttachments(list, jobKey);

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { alert('File too large (max 20 MB)'); return; }

    uploadBtn.textContent = 'Uploading…';
    uploadBtn.classList.add('uploading');

    try {
      await uploadAttachment(jobKey, file, getUser() || 'Anonymous');
      await loadAttachments(list, jobKey);
    } catch (e) {
      alert('Upload failed: ' + e.message);
    } finally {
      uploadBtn.textContent = '+ Attach';
      uploadBtn.classList.remove('uploading');
      fileInput.value = '';
    }
  });
}

async function loadAttachments(list, jobKey) {
  try {
    const items = await getAttachments(jobKey);

    if (!items.length) {
      list.innerHTML = '<div class="attach-empty">No files yet</div>';
      return;
    }

    list.innerHTML = items.map(a => {
      const size = formatSize(a.size);
      const date = new Date(a.uploaded_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const ext  = a.filename.split('.').pop().toUpperCase().slice(0, 4);
      return `<a class="attach-item" href="${attachmentFileUrl(a.id)}" target="_blank" rel="noopener">
        <span class="attach-ext">${ext}</span>
        <span class="attach-info">
          <span class="attach-name">${escHtml(a.filename)}</span>
          <span class="attach-meta">${size} · ${escHtml(a.uploaded_by)} · ${date}</span>
        </span>
      </a>`;
    }).join('');
  } catch {
    list.innerHTML = '<div class="attach-empty">Could not load files</div>';
  }
}

function formatSize(bytes) {
  if (!bytes) return '—';
  if (bytes < 1024)        return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function escHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
