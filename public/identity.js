const STORAGE_KEY = 'oni-identity';

export function getUser() {
  try { return localStorage.getItem(STORAGE_KEY) || null; }
  catch { return null; }
}

export function setUser(name) {
  try { localStorage.setItem(STORAGE_KEY, name.trim()); }
  catch {}
}

export function clearUser() {
  try { localStorage.removeItem(STORAGE_KEY); }
  catch {}
}

// Show the name picker modal. Returns a promise that resolves when a name is saved.
export function promptIdentity({ allowDismiss = false } = {}) {
  return new Promise(resolve => {
    const modal = document.getElementById('identity-modal');
    const input = document.getElementById('identity-input');
    const confirm = document.getElementById('identity-confirm');
    const change = document.getElementById('identity-change');

    const current = getUser();
    input.value = current || '';
    modal.classList.add('open');
    input.focus();

    function submit() {
      const name = input.value.trim();
      if (!name) { input.classList.add('shake'); setTimeout(() => input.classList.remove('shake'), 400); return; }
      setUser(name);
      modal.classList.remove('open');
      updateNavIdentity();
      resolve(name);
    }

    confirm.onclick = submit;
    input.onkeydown = e => { if (e.key === 'Enter') submit(); };

    if (allowDismiss) {
      modal.onclick = e => { if (e.target === modal) { modal.classList.remove('open'); resolve(null); } };
    }
  });
}

export function updateNavIdentity() {
  const name = getUser();
  const el = document.getElementById('nav-identity');
  if (el) el.textContent = name || '—';
}
