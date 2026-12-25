(function (global) {
  function create({
    state,
    els,
    escapeHtmlSafe,
    showConfirmModal,
    renderSessions
  }) {
    let cachedSshKeys = [];

    function switchSshKeysTab(tabName = 'keys') {
      document.querySelectorAll('.ssh-keys-tab').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.skTab === tabName);
      });
      document.querySelectorAll('.sk-pane').forEach((pane) => {
        pane.classList.toggle('active', pane.id === `sk-pane-${tabName}`);
      });
    }

    function setSshKeyStatusBox(id, kind, text) {
      const el = document.getElementById(id);
      if (!el) return;
      if (!text) {
        el.className = 'sk-status-box hidden';
        el.textContent = '';
        return;
      }
      el.className = `sk-status-box ${kind || ''}`.trim();
      el.textContent = text;
    }

    async function refreshSshKeysList() {
      const res = await window.mobaApi.sshKeys.list();
      cachedSshKeys = Array.isArray(res?.keys) ? res.keys : [];
      const dirEl = document.getElementById('sk-dir-path');
      if (dirEl && res?.sshDir) dirEl.textContent = res.sshDir;
      renderSshKeysList();
      populateDeployKeySelect();
    }

    function renderSshKeysList() {
      const listEl = document.getElementById('sk-list');
      if (!listEl) return;
      listEl.innerHTML = '';

      if (!cachedSshKeys.length) {
        listEl.innerHTML = '<div class="sk-empty">No SSH keys found in this directory.<br>Click <strong>+ Generate Key</strong> to create a new Ed25519 or RSA key pair.</div>';
        return;
      }

      for (const k of cachedSshKeys) {
        const card = document.createElement('div');
        card.className = 'sk-card';
        card.innerHTML = `
          <div class="sk-card-info">
            <div class="sk-card-title">
              <span>${escapeHtmlSafe(k.name)}</span>
              <span class="sk-type-badge">${escapeHtmlSafe(k.keyType)}</span>
              ${k.hasPrivate ? '<span class="sk-priv-badge">Private Key</span>' : ''}
            </div>
            <div class="sk-card-meta">${escapeHtmlSafe(k.fingerprint || k.pubFileName)}${k.comment ? ` • ${escapeHtmlSafe(k.comment)}` : ''}</div>
          </div>
          <div class="sk-card-actions">
            <button type="button" class="mini-btn sk-btn-copy" title="Copy public key to clipboard">Copy .pub</button>
            <button type="button" class="mini-btn primary sk-btn-deploy" title="Deploy public key to server (ssh-copy-id)">Deploy</button>
            <button type="button" class="mini-btn sk-btn-del" title="Delete key pair">&#128465;</button>
          </div>
        `;
        card.querySelector('.sk-btn-copy')?.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(k.publicKey || '');
            els.statusText.textContent = `Copied ${k.pubFileName} to clipboard.`;
          } catch {
            els.statusText.textContent = 'Clipboard copy failed.';
          }
        });
        card.querySelector('.sk-btn-deploy')?.addEventListener('click', () => {
          openDeployTabWithKey(k);
        });
        card.querySelector('.sk-btn-del')?.addEventListener('click', async () => {
          const ok = await showConfirmModal({
            title: 'Delete SSH Key',
            message: `Delete SSH key "${k.name}" (${k.pubFileName}${k.hasPrivate ? ' and private key' : ''})?`,
            confirmText: 'Delete',
            danger: true
          });
          if (!ok) return;
          const delRes = await window.mobaApi.sshKeys.delete(k.name);
          if (delRes?.ok) {
            cachedSshKeys = delRes.keys || [];
            renderSshKeysList();
            populateDeployKeySelect();
          }
        });
        listEl.appendChild(card);
      }
    }

    function populateDeployKeySelect(preferredName = '') {
      const sel = document.getElementById('sk-deploy-key-select');
      if (!sel) return;
      sel.innerHTML = '';
      if (!cachedSshKeys.length) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = '-- Paste custom public key below --';
        sel.appendChild(opt);
        return;
      }
      for (const k of cachedSshKeys) {
        const opt = document.createElement('option');
        opt.value = k.name;
        opt.textContent = `${k.pubFileName} (${k.keyType}${k.comment ? ` - ${k.comment}` : ''})`;
        sel.appendChild(opt);
      }
      const customOpt = document.createElement('option');
      customOpt.value = '__custom__';
      customOpt.textContent = '-- Paste custom public key --';
      sel.appendChild(customOpt);

      const chosen = preferredName && cachedSshKeys.some((k) => k.name === preferredName)
        ? preferredName
        : cachedSshKeys[0].name;
      sel.value = chosen;
      onDeployKeySelectChange();
    }

    function onDeployKeySelectChange() {
      const sel = document.getElementById('sk-deploy-key-select');
      const pubArea = document.getElementById('sk-deploy-pubkey');
      if (!sel || !pubArea) return;
      const match = cachedSshKeys.find((k) => k.name === sel.value);
      if (match) {
        pubArea.value = match.publicKey || '';
      } else if (sel.value === '__custom__') {
        pubArea.value = '';
        pubArea.focus();
      }
    }

    function populateDeploySessionSelect() {
      const sel = document.getElementById('sk-deploy-session');
      if (!sel) return;
      sel.innerHTML = '<option value="">-- Custom SSH Target --</option>';
      const sshSessions = state.sessions.filter((s) => !s.type || String(s.type).toLowerCase() === 'ssh');
      for (const s of sshSessions) {
        const opt = document.createElement('option');
        opt.value = s.id;
        const prefix = s.folder ? `[${s.folder}] ` : '';
        opt.textContent = `${prefix}${s.name} (${s.username || 'root'}@${s.host}:${s.port || 22})`;
        sel.appendChild(opt);
      }
      onDeploySessionSelectChange();
    }

    function onDeploySessionSelectChange() {
      const sel = document.getElementById('sk-deploy-session');
      const hostEl = document.getElementById('sk-deploy-host');
      const portEl = document.getElementById('sk-deploy-port');
      const userEl = document.getElementById('sk-deploy-user');
      const bindWrap = document.getElementById('sk-bind-session-wrap');
      if (!sel) return;
      const s = state.sessions.find((item) => item.id === sel.value);
      if (s) {
        if (hostEl) hostEl.value = s.host || '';
        if (portEl) portEl.value = s.port || 22;
        if (userEl) userEl.value = s.username || 'root';
        bindWrap?.classList.remove('hidden');
      } else {
        bindWrap?.classList.add('hidden');
      }
    }

    function openDeployTabWithKey(keyObj) {
      setSshKeyStatusBox('sk-deploy-status', '', '');
      populateDeploySessionSelect();
      populateDeployKeySelect(keyObj?.name || '');
      switchSshKeysTab('deploy');
    }

    async function openSshKeysModal(initialTab = 'keys') {
      setSshKeyStatusBox('sk-gen-status', '', '');
      setSshKeyStatusBox('sk-deploy-status', '', '');
      await refreshSshKeysList();
      populateDeploySessionSelect();
      switchSshKeysTab(initialTab);
      document.getElementById('ssh-keys-modal')?.classList.remove('hidden');
    }

    function closeSshKeysModal() {
      document.getElementById('ssh-keys-modal')?.classList.add('hidden');
    }

    async function generateSshKeyFromModal() {
      setSshKeyStatusBox('sk-gen-status', '', '');
      const payload = {
        algorithm: document.getElementById('sk-gen-algo')?.value || 'ed25519',
        name: document.getElementById('sk-gen-name')?.value.trim() || 'id_ed25519',
        comment: document.getElementById('sk-gen-comment')?.value.trim() || '',
        passphrase: document.getElementById('sk-gen-passphrase')?.value || '',
        overwrite: Boolean(document.getElementById('sk-gen-overwrite')?.checked)
      };
      const res = await window.mobaApi.sshKeys.generate(payload);
      if (!res?.ok) {
        setSshKeyStatusBox('sk-gen-status', 'err', res?.error || 'Failed to generate SSH key.');
        return;
      }
      cachedSshKeys = res.keys || [];
      renderSshKeysList();
      populateDeployKeySelect(res.key?.name || '');
      const passEl = document.getElementById('sk-gen-passphrase');
      if (passEl) passEl.value = '';
      setSshKeyStatusBox(
        'sk-gen-status',
        'ok',
        `Generated ${res.key?.pubFileName || payload.name} (${res.key?.fingerprint || 'OK'}). You can now deploy it in the "Deploy (ssh-copy-id)" tab.`
      );
    }

    async function deploySshKeyFromModal() {
      const btn = document.getElementById('btn-sk-deploy-submit');
      const keyName = document.getElementById('sk-deploy-key-select')?.value || '';
      const selectedKey = cachedSshKeys.find((k) => k.name === keyName);
      const sessionId = document.getElementById('sk-deploy-session')?.value || '';
      const payload = {
        publicKey: document.getElementById('sk-deploy-pubkey')?.value.trim() || '',
        sessionId,
        host: document.getElementById('sk-deploy-host')?.value.trim() || '',
        port: Number(document.getElementById('sk-deploy-port')?.value) || 22,
        username: document.getElementById('sk-deploy-user')?.value.trim() || 'root',
        password: document.getElementById('sk-deploy-password')?.value || '',
        bindToSession: Boolean(sessionId && document.getElementById('sk-deploy-bind')?.checked && selectedKey?.privatePath),
        privateKeyToBind: selectedKey?.privatePath || ''
      };

      if (btn) btn.disabled = true;
      setSshKeyStatusBox('sk-deploy-status', '', 'Connecting and deploying public key to ~/.ssh/authorized_keys...');
      try {
        const res = await window.mobaApi.sshKeys.deploy(payload);
        if (!res?.ok) {
          setSshKeyStatusBox('sk-deploy-status', 'err', res?.error || 'Failed to deploy public key.');
          return;
        }
        if (Array.isArray(res.updatedSessions)) {
          state.sessions = res.updatedSessions;
          renderSessions();
        }
        const msg = res.status === 'exists'
          ? `Public key is already present in ~/.ssh/authorized_keys on ${res.target}.`
          : `Successfully deployed public key to ~/.ssh/authorized_keys on ${res.target}!`;
        const boundNote = payload.bindToSession ? ' (Saved session updated to use this private key.)' : '';
        setSshKeyStatusBox('sk-deploy-status', 'ok', `${msg}${boundNote}`);
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    function initSshKeysEvents() {
      document.getElementById('ssh-keys-modal')?.addEventListener('click', (e) => {
        if (e.target?.id === 'ssh-keys-modal') closeSshKeysModal();
      });
      document.getElementById('btn-ssh-keys-close')?.addEventListener('click', closeSshKeysModal);
      document.querySelectorAll('.ssh-keys-tab').forEach((btn) => {
        btn.addEventListener('click', () => switchSshKeysTab(btn.dataset.skTab));
      });
      document.getElementById('btn-sk-refresh')?.addEventListener('click', refreshSshKeysList);
      document.getElementById('btn-sk-goto-gen')?.addEventListener('click', () => switchSshKeysTab('generate'));
      document.getElementById('sk-gen-algo')?.addEventListener('change', (e) => {
        const nameInput = document.getElementById('sk-gen-name');
        if (!nameInput) return;
        const map = {
          ed25519: 'id_ed25519',
          'rsa-4096': 'id_rsa',
          'rsa-2048': 'id_rsa',
          'ecdsa-256': 'id_ecdsa'
        };
        const v = nameInput.value.trim();
        if (!v || Object.values(map).includes(v)) {
          nameInput.value = map[e.target.value] || 'id_ed25519';
        }
      });
      document.getElementById('btn-sk-gen-eye')?.addEventListener('click', () => {
        const inp = document.getElementById('sk-gen-passphrase');
        if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
      });
      document.getElementById('btn-sk-deploy-eye')?.addEventListener('click', () => {
        const inp = document.getElementById('sk-deploy-password');
        if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
      });
      document.getElementById('sk-gen-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        await generateSshKeyFromModal();
      });
      document.getElementById('sk-deploy-key-select')?.addEventListener('change', onDeployKeySelectChange);
      document.getElementById('sk-deploy-session')?.addEventListener('change', onDeploySessionSelectChange);
      document.getElementById('sk-deploy-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        await deploySshKeyFromModal();
      });
    }

    return {
      initSshKeysEvents,
      switchSshKeysTab,
      setSshKeyStatusBox,
      refreshSshKeysList,
      renderSshKeysList,
      populateDeployKeySelect,
      onDeployKeySelectChange,
      populateDeploySessionSelect,
      onDeploySessionSelectChange,
      openDeployTabWithKey,
      openSshKeysModal,
      closeSshKeysModal,
      generateSshKeyFromModal,
      deploySshKeyFromModal
    };
  }

  global.NovaXSshKeysUi = { create };
})(window);
