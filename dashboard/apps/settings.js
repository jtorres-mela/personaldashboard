export function setupSettingsApp({ api }) {
  const bgUrlInput = document.getElementById('bgUrlInput');
  const addBgBtn = document.getElementById('addBgBtn');
  const bgList = document.getElementById('bgList');
  const bgRotateSelect = document.getElementById('bgRotateSelect');
  const bgStatus = document.getElementById('bgStatus');
  const azureOrgInput = document.getElementById('azureOrgInput');
  const azureProjectInput = document.getElementById('azureProjectInput');
  const azurePatInput = document.getElementById('azurePatInput');
  const azureSaveBtn = document.getElementById('azureSaveBtn');
  const azureClearBtn = document.getElementById('azureClearBtn');
  const azureTestBtn = document.getElementById('azureTestBtn');
  const azureConfigStatus = document.getElementById('azureConfigStatus');

  if (!bgUrlInput || !addBgBtn || !bgList || !bgRotateSelect || !bgStatus) return null;

  const setStatus = (el, message, isError = false) => {
    el.textContent = message;
    el.classList.toggle('settings-error', isError);
    if (message) {
      setTimeout(() => {
        if (el.textContent === message) el.textContent = '';
      }, 4000);
    }
  };

  // --- Backgrounds section ---

  const renderBackgrounds = (urls) => {
    bgList.innerHTML = '';
    if (!urls.length) {
      const empty = document.createElement('div');
      empty.className = 'task-empty';
      empty.textContent = 'No custom backgrounds. Built-in defaults are used.';
      bgList.appendChild(empty);
      return;
    }
    urls.forEach((bg) => {
      const item = document.createElement('div');
      item.className = 'bg-item';
      item.title = bg.url;

      const thumb = document.createElement('img');
      thumb.className = 'bg-thumb';
      thumb.src = bg.url;
      thumb.alt = '';
      thumb.loading = 'lazy';
      thumb.addEventListener('error', () => {
        thumb.classList.add('bg-thumb--broken');
        thumb.alt = 'unreachable';
      });

      const actions = document.createElement('div');
      actions.className = 'bg-item-actions';

      const previewBtn = document.createElement('button');
      previewBtn.className = 'bg-mini-btn';
      previewBtn.type = 'button';
      previewBtn.textContent = 'Preview';
      previewBtn.addEventListener('click', () => {
        document.body.style.backgroundImage = `url('${bg.url}')`;
      });

      const removeBtn = document.createElement('button');
      removeBtn.className = 'bg-mini-btn bg-mini-btn--danger';
      removeBtn.type = 'button';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', async () => {
        await api(`/api/backgrounds/${bg.id}`, { method: 'DELETE' });
        await loadBackgrounds();
      });

      actions.appendChild(previewBtn);
      actions.appendChild(removeBtn);
      item.appendChild(thumb);
      item.appendChild(actions);
      bgList.appendChild(item);
    });
  };

  const loadBackgrounds = async () => {
    const data = await api('/api/backgrounds');
    renderBackgrounds(data.urls || []);
    bgRotateSelect.value = String(data.rotate_sec || 0);
    if (bgRotateSelect.selectedIndex === -1) bgRotateSelect.value = '0';
  };

  const addBackground = async () => {
    const url = bgUrlInput.value.trim();
    if (!url) return;
    try {
      await api('/api/backgrounds', { method: 'POST', body: JSON.stringify({ url }) });
      bgUrlInput.value = '';
      await loadBackgrounds();
    } catch {
      setStatus(bgStatus, 'Invalid URL — must start with http:// or https://', true);
    }
  };

  addBgBtn.addEventListener('click', addBackground);
  bgUrlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addBackground();
  });

  bgRotateSelect.addEventListener('change', async () => {
    const rotate_sec = Number(bgRotateSelect.value) || 0;
    await api('/api/backgrounds/rotation', { method: 'PUT', body: JSON.stringify({ rotate_sec }) });
    setStatus(bgStatus, rotate_sec > 0 ? 'Rotation saved — applies on next page load.' : 'Rotation turned off.');
  });

  // --- Azure DevOps section ---

  const hasAzureUi = azureOrgInput && azureProjectInput && azurePatInput && azureSaveBtn && azureClearBtn && azureTestBtn && azureConfigStatus;

  const loadAzureConfig = async () => {
    const cfg = await api('/api/azure/config');
    azureOrgInput.value = cfg.org_url || '';
    azureProjectInput.value = cfg.project || '';
    azurePatInput.value = '';
    azurePatInput.placeholder = cfg.pat_set ? 'unchanged (already saved)' : 'Personal Access Token';
    azureConfigStatus.textContent = cfg.configured
      ? 'Connected: config and PAT are saved.'
      : cfg.pat_set || cfg.org_url
        ? 'Partially configured — fill in the missing fields.'
        : 'Not configured.';
  };

  if (hasAzureUi) {
    azureSaveBtn.addEventListener('click', async () => {
      const body = {
        org_url: azureOrgInput.value.trim(),
        project: azureProjectInput.value.trim(),
        pat: azurePatInput.value.trim()
      };
      try {
        await api('/api/azure/config', { method: 'PUT', body: JSON.stringify(body) });
        setStatus(azureConfigStatus, 'Saved.');
        await loadAzureConfig();
      } catch {
        setStatus(azureConfigStatus, 'Save failed — check the org URL.', true);
      }
    });

    azureClearBtn.addEventListener('click', async () => {
      await api('/api/azure/config', { method: 'DELETE' });
      await loadAzureConfig();
    });

    azureTestBtn.addEventListener('click', async () => {
      azureConfigStatus.textContent = 'Testing…';
      try {
        const result = await api('/api/azure/workitems');
        if (result.ok) {
          setStatus(azureConfigStatus, `Connection OK — ${result.items.length} work item(s) assigned to you.`);
        } else {
          setStatus(azureConfigStatus, result.message || result.error, true);
        }
      } catch {
        setStatus(azureConfigStatus, 'Test failed — is the server running?', true);
      }
    });

    loadAzureConfig();
  }

  loadBackgrounds();
  return null;
}
