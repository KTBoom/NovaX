(function (global) {
  function create({
    state,
    els,
    getTab,
    escapeHtmlSafe,
    showContextMenu,
    showConfirmModal,
    showToast,
    askInputModal,
    renderSessions,
    closeSessionModal
  }) {
    let pendingMasterCallback = null;
    let masterModalMode = 'unlock';
    let lastUserActivityTs = Date.now();

    const vaultState = {
      scope: 'all', // 'all' | 'favorites' | 'session_passwords' | 'group'
      group: '',
      query: '',
      selectedId: null,
      revealPass: false,
      editMode: false,
      explicitGroups: [],
      sidebarQuery: '',
      collapsedSidebarGroups: new Set()
    };

    let vaultClipTimer = null;
    let vaultClipCountdown = null;
    let vaultClipSecret = '';

    function renderCredentialDropdown(selectedId = '') {
      if (!els.fieldCredential) return;
      els.fieldCredential.innerHTML = '<option value=""></option>';
      const V = window.NovaXVaultUtils;
      for (const c of state.credentials) {
        if ((c.kind || 'credential') !== 'credential') continue;
        const opt = document.createElement('option');
        opt.value = c.id;
        const grp = V ? V.normalizeGroupPath(c.group, 'General') : (c.group || 'General');
        opt.textContent = grp && grp !== 'General' ? `[${grp}] ${c.name}` : `[${c.name}]`;
        if (c.id === selectedId) opt.selected = true;
        els.fieldCredential.appendChild(opt);
      }
    }

    function recordUserActivity() {
      lastUserActivityTs = Date.now();
    }

    function getLastUserActivityTs() {
      return lastUserActivityTs;
    }

    function isVaultLocked() {
      return Boolean(state.credStatus?.hasMasterPassword && !state.credStatus?.unlocked);
    }

    function hasPlainSecrets(obj) {
      if (!obj || typeof obj !== 'object') return false;
      if (obj.password || obj.passphrase) return true;
      if (obj.proxy && obj.proxy.password) return true;
      if (Array.isArray(obj.jumpHosts) && obj.jumpHosts.some((j) => j && (j.password || j.passphrase))) return true;
      return false;
    }

    function scrubClientSessionSecrets(obj) {
      if (!obj || typeof obj !== 'object') return;
      delete obj.password;
      delete obj.passphrase;
      if (obj.proxy && typeof obj.proxy === 'object') {
        delete obj.proxy.password;
      }
      if (Array.isArray(obj.jumpHosts)) {
        for (const jh of obj.jumpHosts) {
          if (jh && typeof jh === 'object') {
            delete jh.password;
            delete jh.passphrase;
          }
        }
      }
    }

    function updateMasterStatusText() {
      const el = document.getElementById('set-master-status');
      const unlockedWithMp = Boolean(state.credStatus?.hasMasterPassword && state.credStatus?.unlocked);
      document.getElementById('btn-lock-master-pw')?.classList.toggle('hidden', !unlockedWithMp);
      document.getElementById('btn-cred-lock-now')?.classList.toggle('hidden', !unlockedWithMp);
      const hasAnyVaultEntry = Array.isArray(state.credentials) && state.credentials.length > 0;
      const showMpWarn = !state.credStatus?.hasMasterPassword && hasAnyVaultEntry;
      document.getElementById('vault-mp-warn')?.classList.toggle('hidden', !showMpWarn);
      document.getElementById('sb-vault-mp-warn')?.classList.toggle('hidden', !showMpWarn);
      if (!el) return;
      if (state.credStatus?.hasMasterPassword) {
        el.textContent = state.credStatus.unlocked
          ? 'Master Password: Enabled (all session & vault passwords encrypted with your Master Password, unlocked).'
          : 'Master Password: Enabled (all session & vault passwords encrypted with your Master Password, LOCKED).';
      } else {
        el.textContent = 'Master Password: Not set (passwords encrypted with portable AES-256-GCM; set Master Password for maximum security).';
      }
    }

    async function applyLockedVaultState(payload = null) {
      state.credStatus = { hasMasterPassword: true, unlocked: false };
      state.credentials = [];
      state.copiedSessionSettings = null;
      state.credShowPasswords = false;

      if (Array.isArray(payload?.sessions)) state.sessions = payload.sessions;
      else state.sessions = await window.mobaApi.sessions.list();

      if (payload?.presets) state.presets = payload.presets;
      else state.presets = await window.mobaApi.presets.get();

      if (Array.isArray(payload?.tunnels)) state.tunnels = payload.tunnels;
      else state.tunnels = await window.mobaApi.tunnels.list();

      for (const tab of state.tabs) {
        if (!tab.sessionConfig) continue;
        const saved = tab.sessionConfig.id ? state.sessions.find((s) => s.id === tab.sessionConfig.id) : null;
        if (hasPlainSecrets(tab.sessionConfig) || saved?.hasLockedSecret) {
          if (tab.sessionConfig.id || saved?.hasLockedSecret) {
            tab.needsUnlockForReconnect = true;
          }
          scrubClientSessionSecrets(tab.sessionConfig);
        }
      }

      document.getElementById('credentials-modal')?.classList.add('hidden');
      if (els.modal && !els.modal.classList.contains('hidden')) {
        closeSessionModal();
      }
      renderSessions();
      renderSidebarVault();
      updateMasterStatusText();
      if (els.statusText) {
        els.statusText.textContent = 'Master Password vault locked (active terminal tabs remain connected).';
      }
    }

    async function lockMasterVaultNow() {
      if (!state.credStatus?.hasMasterPassword || !state.credStatus?.unlocked) return;
      const res = await window.mobaApi.credentials.lock();
      if (res?.ok && res.hasMasterPassword && !res.unlocked) {
        await applyLockedVaultState(res);
      }
    }

    function openMasterPassModal(mode = 'unlock', onSuccess = null) {
      masterModalMode = mode;
      pendingMasterCallback = onSuccess;
      const titleEl = document.getElementById('master-pass-title');
      const descEl = document.getElementById('master-pass-desc');
      const curRow = document.getElementById('master-current-row');
      const curInput = document.getElementById('master-current-input');
      const newLabel = document.getElementById('master-new-label');
      const newInput = document.getElementById('master-new-input');
      const confRow = document.getElementById('master-confirm-row');
      const confInput = document.getElementById('master-confirm-input');
      const errEl = document.getElementById('master-pass-error');
      const remBtn = document.getElementById('btn-master-remove');

      if (curInput) curInput.value = '';
      if (newInput) newInput.value = '';
      if (confInput) confInput.value = '';
      if (errEl) errEl.textContent = '';

      const hasMp = Boolean(state.credStatus?.hasMasterPassword);
      if (mode === 'unlock') {
        if (titleEl) titleEl.textContent = 'Unlock Credentials';
        if (descEl) descEl.textContent = 'Enter your Master Password to decrypt saved passwords and credentials.';
        curRow?.classList.add('hidden');
        if (newLabel) newLabel.textContent = 'Master Password';
        confRow?.classList.add('hidden');
        remBtn?.classList.add('hidden');
      } else {
        if (titleEl) titleEl.textContent = hasMp ? 'Change / Remove Master Password' : 'Set Master Password';
        if (descEl) descEl.textContent = hasMp
          ? 'Credentials are encrypted with AES-256-GCM. Enter current password to change or remove it.'
          : 'Set a Master Password to encrypt saved passwords & credentials with AES-256-GCM.';
        curRow?.classList.toggle('hidden', !hasMp);
        if (newLabel) newLabel.textContent = hasMp ? 'New Master Password' : 'Master Password';
        confRow?.classList.remove('hidden');
        remBtn?.classList.toggle('hidden', !hasMp);
      }
      els.masterPassModal?.classList.remove('hidden');
      (mode === 'configure' && hasMp ? curInput : newInput)?.focus();
    }

    function closeMasterPassModal() {
      els.masterPassModal?.classList.add('hidden');
      pendingMasterCallback = null;
    }

    function clearVaultClipTimers() {
      if (vaultClipTimer) { clearTimeout(vaultClipTimer); vaultClipTimer = null; }
      if (vaultClipCountdown) { clearInterval(vaultClipCountdown); vaultClipCountdown = null; }
    }

    function updateVaultClipPill(text) {
      const pill = document.getElementById('vault-clip-pill');
      if (!pill) return;
      if (!text) {
        pill.textContent = '';
        pill.classList.add('hidden');
      } else {
        pill.textContent = text;
        pill.classList.remove('hidden');
      }
    }

    async function writeTextToClipboard(text, opts = {}) {
      const val = String(text ?? '');
      if (window.mobaApi?.app?.clipboardWrite) {
        const res = await window.mobaApi.app.clipboardWrite(val, opts);
        if (res?.ok) return true;
      }
      try {
        await navigator.clipboard.writeText(val);
        return true;
      } catch {
        return false;
      }
    }

    function flashActionButton(btn, successText = '✓ Copied', durationMs = 1300) {
      if (!btn) return;
      if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
      clearTimeout(btn._flashTimer);
      btn.classList.add('is-copied');
      btn.textContent = successText;
      btn._flashTimer = setTimeout(() => {
        btn.classList.remove('is-copied');
        if (btn.dataset.origHtml) btn.innerHTML = btn.dataset.origHtml;
      }, durationMs);
    }

    async function copySecretWithAutoClear(secret, label = 'Password', seconds = 60, triggerBtn = null) {
      if (!secret) return false;
      const ok = await writeTextToClipboard(secret, { isSecret: true });
      if (!ok) {
        if (els.statusText) els.statusText.textContent = 'Failed to copy to clipboard.';
        return false;
      }
      if (triggerBtn) flashActionButton(triggerBtn, '✓ Copied');
      clearVaultClipTimers();
      vaultClipSecret = secret;
      let remaining = seconds;
      const renderMsg = () => {
        const msg = `Copied ${label} • clearing clipboard in ${remaining}s`;
        updateVaultClipPill(msg);
        if (els.statusText) els.statusText.textContent = msg;
      };
      renderMsg();

      vaultClipCountdown = setInterval(() => {
        remaining -= 1;
        if (remaining > 0) {
          renderMsg();
        } else {
          clearVaultClipTimers();
        }
      }, 1000);

      vaultClipTimer = setTimeout(async () => {
        clearVaultClipTimers();
        if (window.mobaApi?.app?.clipboardClearIfMatch) {
          await window.mobaApi.app.clipboardClearIfMatch(vaultClipSecret);
        } else {
          try {
            const currentClip = await navigator.clipboard.readText();
            if (currentClip === vaultClipSecret) {
              await navigator.clipboard.writeText('');
            }
          } catch {}
        }
        vaultClipSecret = '';
        updateVaultClipPill('');
        if (els.statusText) els.statusText.textContent = 'Clipboard cleared.';
      }, seconds * 1000);
      return true;
    }

    function getLastTerminalLine(term) {
      try {
        const buf = term?.buffer?.active;
        if (!buf) return '';
        const cursorRow = buf.baseY + buf.cursorY;
        for (let y = cursorRow; y >= Math.max(0, cursorRow - 3); y--) {
          const line = buf.getLine(y)?.translateToString(true)?.trim();
          if (line) return line;
        }
      } catch {}
      return '';
    }

    function typeEntryToActiveTerminal(entry, appendEnter = true, triggerBtn = null) {
      if (!entry) return false;
      const active = getTab(state.activeTabId);
      if (!active || active.isSftpOnly) {
        showToast('No active terminal tab is open. Open an SSH, Telnet, or Local terminal tab first.', 'warn');
        return false;
      }

      const user = String(entry.username || '').trim();
      const pass = String(entry.password || '');

      if (active.pendingPrompt && typeof active.submitVaultCredentials === 'function') {
        const handled = active.submitVaultCredentials(user, pass);
        if (handled) {
          if (triggerBtn) flashActionButton(triggerBtn, '✓ Login');
          if (!els.credentialsModal?.classList.contains('hidden')) closeCredentialsModal();
          active.term?.focus();
          if (els.statusText) els.statusText.textContent = `Auto-filled credentials into "${active.title}".`;
          return true;
        }
      }

      const lastLine = getLastTerminalLine(active.term);
      const isUserPrompt = /(?:login(?:\s+as)?|username|user)\s*:\s*$/i.test(lastLine);

      if (isUserPrompt && user) {
        window.mobaApi.term.write(active.id, `${user}\r`);
        if (pass) {
          active.pendingAutoPassword = {
            password: pass,
            appendEnter: Boolean(appendEnter),
            expiresAt: Date.now() + 8000,
            tail: ''
          };
        }
        if (triggerBtn) flashActionButton(triggerBtn, '✓ Login');
        if (!els.credentialsModal?.classList.contains('hidden')) closeCredentialsModal();
        active.term?.focus();
        if (els.statusText) {
          els.statusText.textContent = pass
            ? `Sent username to "${active.title}" — waiting for Password prompt...`
            : `Sent username to "${active.title}".`;
        }
        return true;
      }

      if (!pass) {
        if (user) {
          window.mobaApi.term.write(active.id, appendEnter ? `${user}\r` : user);
          if (triggerBtn) flashActionButton(triggerBtn, '✓ Sent');
          if (!els.credentialsModal?.classList.contains('hidden')) closeCredentialsModal();
          active.term?.focus();
          return true;
        }
        return false;
      }

      window.mobaApi.term.write(active.id, appendEnter ? `${pass}\r` : pass);
      if (triggerBtn) flashActionButton(triggerBtn, '✓ Sent');
      if (!els.credentialsModal?.classList.contains('hidden')) {
        closeCredentialsModal();
      }
      active.term?.focus();
      if (els.statusText) {
        els.statusText.textContent = `Typed password directly into "${active.title}" (bypassed clipboard).`;
      }
      return true;
    }

    async function openCredentialsModal(kind = 'credential') {
      state.credStatus = await window.mobaApi.credentials.status();
      if (!state.credStatus.hasMasterPassword) {
        openMasterPassModal('configure', () => openCredentialsModal(kind));
        return;
      }
      if (!state.credStatus.unlocked) {
        openMasterPassModal('unlock', () => openCredentialsModal(kind));
        return;
      }
      state.credActiveKind = kind;
      state.credentials = await window.mobaApi.credentials.list();
      vaultState.scope = kind === 'password' ? 'session_passwords' : 'all';
      vaultState.group = '';
      vaultState.query = '';
      vaultState.revealPass = false;
      vaultState.editMode = false;

      const searchEl = document.getElementById('vault-search');
      if (searchEl) searchEl.value = '';
      const modeSel = document.getElementById('vault-save-pw-mode');
      if (modeSel) modeSel.value = state.settings?.savePasswordsMode || 'ask';
      const chkPass = document.getElementById('chk-save-passphrases');
      if (chkPass) chkPass.checked = Boolean(state.settings?.savePassphrases);

      updateMasterStatusText();
      renderVaultUi();
      els.credentialsModal?.classList.remove('hidden');
      setTimeout(() => searchEl?.focus(), 20);
    }

    function closeCredentialsModal() {
      vaultState.revealPass = false;
      vaultState.editMode = false;
      els.credentialsModal?.classList.add('hidden');
      renderCredentialDropdown(els.fieldCredential?.value || '');
    }

    function renderCredentialsTable() {
      renderVaultUi();
    }

    function renderVaultUi() {
      const V = window.NovaXVaultUtils;
      if (!V) return;
      const allEntries = Array.isArray(state.credentials) ? state.credentials : [];
      const allCreds = allEntries.filter((c) => (c.kind || 'credential') === 'credential');
      const allFavs = allCreds.filter((c) => Boolean(c.favorite));
      const allSessPws = allEntries.filter((c) => c.kind === 'password');

      const cntAll = document.getElementById('vault-cnt-all');
      const cntFav = document.getElementById('vault-cnt-fav');
      const cntSess = document.getElementById('vault-cnt-sess');
      if (cntAll) cntAll.textContent = String(allCreds.length);
      if (cntFav) cntFav.textContent = String(allFavs.length);
      if (cntSess) cntSess.textContent = String(allSessPws.length);

      document.querySelectorAll('.vault-smart-list .vault-group-item').forEach((btn) => {
        btn.classList.toggle('active', vaultState.scope === btn.dataset.vaultScope);
      });

      const groups = V.collectVaultGroups(allEntries, vaultState.explicitGroups);
      const treeEl = document.getElementById('vault-groups-tree');
      const datalistEl = document.getElementById('vault-group-datalist');
      if (datalistEl) {
        datalistEl.innerHTML = groups.map((g) => `<option value="${escapeHtmlSafe(g.path)}"></option>`).join('');
      }
      if (treeEl) {
        treeEl.innerHTML = '';
        for (const g of groups) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `vault-group-item ${vaultState.scope === 'group' && vaultState.group === g.path ? 'active' : ''}`;
          btn.style.paddingLeft = `${8 + (g.depth * 14)}px`;
          btn.innerHTML = `
            <span class="vg-ico">&#128194;</span>
            <span class="vg-name" title="${escapeHtmlSafe(g.path)}">${escapeHtmlSafe(g.label)}</span>
            <span class="vg-cnt">${g.count}</span>
          `;
          btn.addEventListener('click', () => {
            vaultState.scope = 'group';
            vaultState.group = g.path;
            vaultState.editMode = false;
            renderVaultUi();
          });
          btn.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            showContextMenu(e.clientX, e.clientY, [
              {
                label: 'New entry in this group',
                onClick: () => openVaultEditForm(null, g.path)
              },
              {
                label: 'Rename group...',
                onClick: async () => {
                  const nextName = await askInputModal({
                    title: 'Rename Vault Group',
                    label: `Rename "${g.path}" to:`,
                    defaultValue: g.path
                  });
                  if (!nextName || !nextName.trim()) return;
                  const cleanNext = V.normalizeGroupPath(nextName, 'General');
                  vaultState.explicitGroups = vaultState.explicitGroups.map((eg) => (eg === g.path ? cleanNext : eg));
                  state.credentials = await window.mobaApi.credentials.renameGroup(g.path, cleanNext);
                  if (vaultState.scope === 'group' && vaultState.group === g.path) vaultState.group = cleanNext;
                  renderVaultUi();
                  renderCredentialDropdown(els.fieldCredential?.value || '');
                }
              },
              {
                label: 'Delete group (move entries to General)',
                onClick: async () => {
                  vaultState.explicitGroups = vaultState.explicitGroups.filter((eg) => eg !== g.path && !eg.startsWith(`${g.path}/`));
                  state.credentials = await window.mobaApi.credentials.deleteGroup(g.path, false);
                  if (vaultState.scope === 'group' && vaultState.group === g.path) {
                    vaultState.scope = 'all';
                    vaultState.group = '';
                  }
                  renderVaultUi();
                  renderCredentialDropdown(els.fieldCredential?.value || '');
                }
              }
            ]);
          });
          treeEl.appendChild(btn);
        }
      }

      const visible = V.filterVaultEntries(allEntries, {
        scope: vaultState.scope,
        group: vaultState.group,
        query: vaultState.query
      });

      const listTitleEl = document.getElementById('vault-list-title');
      const titleBase = vaultState.scope === 'favorites'
        ? 'Favorites'
        : vaultState.scope === 'session_passwords'
          ? 'Session Passwords'
          : vaultState.scope === 'group'
            ? vaultState.group
            : 'All Entries';
      if (listTitleEl) listTitleEl.textContent = `${titleBase} (${visible.length})`;

      const delAllBtn = document.getElementById('btn-cred-del-all');
      if (delAllBtn) delAllBtn.classList.toggle('hidden', vaultState.scope !== 'session_passwords' || visible.length === 0);

      if (vaultState.selectedId && !visible.some((e) => e.id === vaultState.selectedId)) {
        vaultState.selectedId = visible[0]?.id || null;
        vaultState.revealPass = false;
      } else if (!vaultState.selectedId && visible.length > 0 && !vaultState.editMode) {
        vaultState.selectedId = visible[0].id;
      }
      state.selectedCredId = vaultState.selectedId;

      const listEl = document.getElementById('vault-entry-list');
      if (listEl) {
        listEl.innerHTML = '';
        if (visible.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'vault-detail-empty';
          empty.style.padding = '28px 10px';
          empty.innerHTML = '<div class="vault-empty-sub">No matching entries</div>';
          listEl.appendChild(empty);
        } else {
          for (const entry of visible) {
            const card = document.createElement('div');
            card.className = `vault-entry-card ${entry.id === vaultState.selectedId ? 'selected' : ''}`;
            const isPw = entry.kind === 'password';
            const subText = isPw
              ? `${(entry.protocol || 'ssh').toUpperCase()} • ${entry.username || ''}@${entry.servername || ''}`
              : [entry.username, entry.group || 'General'].filter(Boolean).join(' • ');
            card.innerHTML = `
              <div class="vault-entry-main">
                <div class="vault-entry-title">${entry.favorite ? '<span style="color:#facc15;margin-right:4px">&#9733;</span>' : ''}${escapeHtmlSafe(entry.name || entry.servername || 'Untitled')}</div>
                <div class="vault-entry-sub">${escapeHtmlSafe(subText)}</div>
              </div>
              ${entry.password ? '<button type="button" class="mini-btn vault-entry-quickcopy" title="Copy password (60s auto-clear)">Copy</button>' : ''}
            `;
            card.addEventListener('click', () => {
              vaultState.selectedId = entry.id;
              vaultState.revealPass = false;
              vaultState.editMode = false;
              renderVaultUi();
            });
            card.addEventListener('dblclick', () => {
              if (!isPw) openVaultEditForm(entry);
            });
            card.querySelector('.vault-entry-quickcopy')?.addEventListener('click', (e) => {
              e.stopPropagation();
              copySecretWithAutoClear(entry.password, entry.name || 'Password');
            });
            listEl.appendChild(card);
          }
        }
      }

      renderVaultDetailPane(visible.find((e) => e.id === vaultState.selectedId) || null);
      updateMasterStatusText();
      renderSidebarVault();
    }

    function renderSidebarVault() {
      const lockedEl = document.getElementById('sb-vault-locked');
      const listEl = document.getElementById('sb-vault-list');
      const V = window.NovaXVaultUtils;
      if (!lockedEl || !listEl || !V) return;

      const lockTitle = lockedEl.querySelector('.sb-vault-lock-title');
      const lockSub = lockedEl.querySelector('.sb-vault-lock-sub');
      const lockBtn = document.getElementById('btn-sb-vault-unlock');

      if (!state.credStatus?.hasMasterPassword) {
        if (lockTitle) lockTitle.textContent = 'Set Master Password';
        if (lockSub) lockSub.textContent = 'Protect your Password Vault with a Master Password (AES-256-GCM) before viewing or saving passwords.';
        if (lockBtn) lockBtn.textContent = 'Set Master Password';
        lockedEl.classList.remove('hidden');
        listEl.classList.add('hidden');
        listEl.innerHTML = '';
        return;
      }

      if (isVaultLocked()) {
        if (lockTitle) lockTitle.textContent = 'Password Vault Locked';
        if (lockSub) lockSub.textContent = 'Unlock with your Master Password to view and copy saved credentials.';
        if (lockBtn) lockBtn.textContent = 'Unlock Vault';
        lockedEl.classList.remove('hidden');
        listEl.classList.add('hidden');
        listEl.innerHTML = '';
        return;
      }

      lockedEl.classList.add('hidden');
      listEl.classList.remove('hidden');

      const allEntries = Array.isArray(state.credentials) ? state.credentials : [];
      const q = vaultState.sidebarQuery || '';
      const creds = V.filterVaultEntries(allEntries, { scope: 'all', query: q });

      listEl.innerHTML = '';
      if (creds.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'sb-vault-locked';
        empty.innerHTML = `
          <div class="sb-vault-lock-sub">${q ? 'No matching vault entries.' : 'Your Password Vault is empty.'}</div>
          ${!q ? '<button type="button" class="moba-btn primary btn-sb-empty-add">+ Add First Entry</button>' : ''}
        `;
        empty.querySelector('.btn-sb-empty-add')?.addEventListener('click', async () => {
          await openCredentialsModal('credential');
          openVaultEditForm(null);
        });
        listEl.appendChild(empty);
        return;
      }

      const sections = [];
      const favs = creds.filter((c) => Boolean(c.favorite));
      if (favs.length > 0 && !q) {
        sections.push({ key: '__fav__', label: '★ Favorites', entries: favs });
      }

      const byGroup = new Map();
      for (const c of creds) {
        const g = V.normalizeGroupPath(c.group, 'General');
        if (!byGroup.has(g)) byGroup.set(g, []);
        byGroup.get(g).push(c);
      }
      for (const gName of [...byGroup.keys()].sort((a, b) => a.localeCompare(b))) {
        sections.push({ key: `grp:${gName}`, label: `📂 ${gName}`, entries: byGroup.get(gName) });
      }

      for (const sec of sections) {
        const isCollapsed = !q && vaultState.collapsedSidebarGroups.has(sec.key);
        const wrap = document.createElement('div');
        wrap.className = 'sb-vault-group';

        const hdr = document.createElement('button');
        hdr.type = 'button';
        hdr.className = 'sb-vault-group-hdr';
        hdr.innerHTML = `<span>${isCollapsed ? '▸' : '▾'}</span><span>${escapeHtmlSafe(sec.label)}</span><span class="sb-vault-group-cnt">${sec.entries.length}</span>`;
        hdr.addEventListener('click', () => {
          if (vaultState.collapsedSidebarGroups.has(sec.key)) vaultState.collapsedSidebarGroups.delete(sec.key);
          else vaultState.collapsedSidebarGroups.add(sec.key);
          renderSidebarVault();
        });
        wrap.appendChild(hdr);

        if (!isCollapsed) {
          for (const entry of sec.entries) {
            const isPw = entry.kind === 'password';
            const card = document.createElement('div');
            card.className = 'sb-vault-card';
            card.title = 'Double-click to copy password (60s auto-clear)';
            const titleText = entry.name || entry.servername || 'Untitled';
            const userText = isPw
              ? `${(entry.protocol || 'ssh').toUpperCase()} • ${entry.username || ''}@${entry.servername || ''}`
              : (entry.username || '(no username)');
            card.innerHTML = `
              <div class="sb-vault-card-top">
                <span class="sb-vault-card-title">${entry.favorite ? '<span style="color:#facc15;margin-right:3px">&#9733;</span>' : ''}${escapeHtmlSafe(titleText)}</span>
              </div>
              <div class="sb-vault-card-user">${escapeHtmlSafe(userText)}</div>
              <div class="sb-vault-card-actions">
                ${entry.username ? `<button type="button" class="sb-vault-act-btn user btn-sb-copy-user" title="Copy username">
                  <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="5.2" r="2.4"/><path d="M3.2 13.4c.7-2.2 2.5-3.4 4.8-3.4s4.1 1.2 4.8 3.4"/></svg>
                  <span>User</span>
                </button>` : ''}
                ${entry.password ? `<button type="button" class="sb-vault-act-btn pw btn-sb-copy-pw" title="Copy password (auto-clears in 60s)">
                  <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="8" r="2.7"/><path d="M8.2 8H14M11.5 8v2.2M13.5 8v1.6"/></svg>
                  <span>Password</span>
                </button>` : ''}
                ${entry.password || entry.username ? `<button type="button" class="sb-vault-act-btn type btn-sb-type-pw" title="Auto-login (User + Password + Enter) or type password into active terminal">
                  <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5L6.5 8l-4 3.5M8.5 11.5h5"/></svg>
                  <span>Type</span>
                </button>` : ''}
              </div>
            `;
            card.addEventListener('dblclick', () => {
              if (entry.password) copySecretWithAutoClear(entry.password, titleText, 60, card.querySelector('.btn-sb-copy-pw'));
            });
            card.querySelector('.btn-sb-copy-pw')?.addEventListener('click', (e) => {
              e.stopPropagation();
              copySecretWithAutoClear(entry.password, titleText, 60, e.currentTarget);
            });
            card.querySelector('.btn-sb-copy-user')?.addEventListener('click', async (e) => {
              e.stopPropagation();
              const btn = e.currentTarget;
              const ok = await writeTextToClipboard(entry.username);
              if (ok) {
                flashActionButton(btn, '✓ Copied');
                if (els.statusText) els.statusText.textContent = `Copied username for "${titleText}".`;
              }
            });
            card.querySelector('.btn-sb-type-pw')?.addEventListener('click', (e) => {
              e.stopPropagation();
              typeEntryToActiveTerminal(entry, true, e.currentTarget);
            });
            card.addEventListener('contextmenu', (e) => {
              e.preventDefault();
              const menuItems = [];
              if (entry.password) {
                menuItems.push({
                  label: 'Copy password (60s auto-clear)',
                  onClick: () => copySecretWithAutoClear(entry.password, titleText)
                });
              }
              if (entry.password || entry.username) {
                menuItems.push({
                  label: 'Auto-login / Type into active terminal',
                  onClick: () => typeEntryToActiveTerminal(entry, true)
                });
              }
              if (entry.username) {
                menuItems.push({
                  label: 'Copy username',
                  onClick: () => {
                    navigator.clipboard.writeText(entry.username).catch(() => {});
                    if (els.statusText) els.statusText.textContent = `Copied username for "${titleText}".`;
                  }
                });
              }
              if (!isPw && entry.url) {
                menuItems.push({
                  label: 'Open URL in browser',
                  onClick: () => window.mobaApi.app.openExternal(entry.url)
                });
              }
              menuItems.push({ sep: true });
              if (!isPw) {
                menuItems.push({
                  label: 'Edit in Password Vault...',
                  onClick: async () => {
                    await openCredentialsModal('credential');
                    vaultState.selectedId = entry.id;
                    openVaultEditForm(entry);
                  }
                });
              }
              menuItems.push({
                label: 'Delete entry',
                onClick: async () => {
                  const ok = await showConfirmModal({
                    title: 'Delete Vault Entry',
                    message: `Delete "${titleText}" from the Vault?`,
                    confirmText: 'Delete',
                    danger: true
                  });
                  if (!ok) return;
                  state.credentials = await window.mobaApi.credentials.delete(entry.id);
                  renderSidebarVault();
                  renderCredentialDropdown(els.fieldCredential?.value || '');
                }
              });
              showContextMenu(e.clientX, e.clientY, menuItems);
            });
            wrap.appendChild(card);
          }
        }
        listEl.appendChild(wrap);
      }
    }

    function renderVaultDetailPane(entry) {
      const emptyEl = document.getElementById('vault-detail-empty');
      const viewEl = document.getElementById('vault-detail-view');
      const formEl = document.getElementById('vault-edit-form');

      if (vaultState.editMode) {
        emptyEl?.classList.add('hidden');
        viewEl?.classList.add('hidden');
        formEl?.classList.remove('hidden');
        return;
      }

      formEl?.classList.add('hidden');
      if (!entry) {
        emptyEl?.classList.remove('hidden');
        viewEl?.classList.add('hidden');
        return;
      }

      emptyEl?.classList.add('hidden');
      viewEl?.classList.remove('hidden');

      const isPw = entry.kind === 'password';
      const starBtn = document.getElementById('btn-vault-fav-toggle');
      if (starBtn) {
        starBtn.classList.toggle('hidden', isPw);
        starBtn.classList.toggle('active', Boolean(entry.favorite));
      }
      document.getElementById('btn-cred-edit')?.classList.toggle('hidden', isPw);

      const titleEl = document.getElementById('vault-view-title');
      const grpEl = document.getElementById('vault-view-group');
      const userEl = document.getElementById('vault-view-user');
      const passEl = document.getElementById('vault-view-pass');
      const urlRow = document.getElementById('vault-view-url-row');
      const urlLink = document.getElementById('vault-view-url');
      const notesRow = document.getElementById('vault-view-notes-row');
      const notesEl = document.getElementById('vault-view-notes');
      const metaEl = document.getElementById('vault-view-meta');

      if (titleEl) titleEl.textContent = entry.name || entry.servername || 'Untitled';
      if (grpEl) grpEl.textContent = isPw ? `Session Password (${(entry.protocol || 'ssh').toUpperCase()})` : (entry.group || 'General');
      if (userEl) userEl.textContent = entry.username || '(none)';
      if (passEl) {
        passEl.textContent = entry.password
          ? (vaultState.revealPass ? entry.password : '••••••••••••••••')
          : '(empty)';
      }

      const hasUrl = Boolean(!isPw && entry.url);
      urlRow?.classList.toggle('hidden', !hasUrl);
      if (urlLink && hasUrl) {
        urlLink.textContent = entry.url;
        urlLink.href = entry.url;
      }

      const hasNotes = Boolean(!isPw && entry.notes && entry.notes.trim());
      notesRow?.classList.toggle('hidden', !hasNotes);
      if (notesEl && hasNotes) {
        notesEl.textContent = entry.notes;
      }

      if (metaEl) {
        const dt = entry.updatedAt ? new Date(entry.updatedAt).toLocaleString() : '';
        metaEl.textContent = dt ? `Last updated: ${dt}` : '';
      }
    }

    function openVaultEditForm(existing = null, defaultGroup = '') {
      vaultState.editMode = true;
      const formTitle = document.getElementById('vault-form-title');
      if (formTitle) formTitle.textContent = existing ? 'Edit Vault Entry' : 'New Vault Entry';

      document.getElementById('vault-edit-id').value = existing?.id || '';
      document.getElementById('vault-edit-name').value = existing?.name || '';
      const initialGroup = existing?.group || defaultGroup || (vaultState.scope === 'group' ? vaultState.group : 'General');
      document.getElementById('vault-edit-group').value = initialGroup;
      document.getElementById('vault-edit-user').value = existing?.username || '';
      const passInput = document.getElementById('vault-edit-pass');
      if (passInput) {
        passInput.value = existing?.password || '';
        passInput.type = 'password';
      }
      document.getElementById('vault-edit-url').value = existing?.url || '';
      document.getElementById('vault-edit-notes').value = existing?.notes || '';
      document.getElementById('vault-edit-fav').checked = Boolean(existing?.favorite);
      document.getElementById('vault-pwgen-drawer')?.classList.add('hidden');

      renderVaultDetailPane(existing);
      setTimeout(() => document.getElementById('vault-edit-name')?.focus(), 20);
    }

    function askSavePasswordDialog(protocol, username, servername) {
      return new Promise((resolve) => {
        const modal = document.getElementById('ask-save-pw-modal');
        const msg = document.getElementById('ask-pw-message');
        const btnYes = document.getElementById('btn-ask-pw-yes');
        const btnNo = document.getElementById('btn-ask-pw-no');
        const btnNever = document.getElementById('btn-ask-pw-never');
        const btnClose = document.getElementById('btn-ask-pw-close');
        if (!modal) return resolve('no');

        msg.textContent = `Do you want to save the password for ${username}@${servername} (${protocol})?`;
        modal.classList.remove('hidden');

        const cleanup = (choice) => {
          modal.classList.add('hidden');
          btnYes.removeEventListener('click', onYes);
          btnNo.removeEventListener('click', onNo);
          btnNever.removeEventListener('click', onNever);
          btnClose.removeEventListener('click', onNo);
          resolve(choice);
        };
        const onYes = () => cleanup('yes');
        const onNo = () => cleanup('no');
        const onNever = () => cleanup('never');

        btnYes.addEventListener('click', onYes);
        btnNo.addEventListener('click', onNo);
        btnNever.addEventListener('click', onNever);
        btnClose.addEventListener('click', onNo);
      });
    }

    async function maybeSaveSessionPassword(cfg) {
      if (!cfg || !cfg.password || cfg.credentialId || !cfg.host) return;
      const mode = state.settings?.savePasswordsMode || 'ask';
      if (mode === 'never') return;
      if (state.credStatus?.hasMasterPassword && !state.credStatus?.unlocked) return;

      const proto = cfg.type || 'ssh';
      const user = cfg.username || 'root';
      const host = cfg.host;
      const existing = (state.credentials || []).find((c) =>
        c.kind === 'password'
        && (c.protocol || 'ssh') === proto
        && c.username === user
        && c.servername === host
      );
      if (existing && existing.password === cfg.password) return;

      if (mode === 'ask') {
        const choice = await askSavePasswordDialog(proto, user, host);
        if (choice === 'never') {
          state.settings = await window.mobaApi.settings.save({ ...state.settings, savePasswordsMode: 'never' });
          return;
        }
        if (choice !== 'yes') return;
      }

      state.credentials = await window.mobaApi.credentials.save({
        id: existing?.id || `pw-${Date.now()}`,
        kind: 'password',
        protocol: proto,
        name: `${user}@${host}`,
        username: user,
        servername: host,
        password: cfg.password
      });
    }

    function showCredInlineForm(existing = null) {
      openVaultEditForm(existing);
    }

    function initVaultEvents() {
      document.getElementById('btn-manage-credentials')?.addEventListener('click', () => openCredentialsModal('credential'));
      document.getElementById('btn-set-master-pw')?.addEventListener('click', () => openMasterPassModal('configure'));
      document.getElementById('btn-master-password-open')?.addEventListener('click', () => openMasterPassModal('configure'));
      document.getElementById('btn-lock-master-pw')?.addEventListener('click', () => lockMasterVaultNow());
      document.getElementById('btn-cred-lock-now')?.addEventListener('click', () => lockMasterVaultNow());

      document.getElementById('btn-master-pass-close')?.addEventListener('click', closeMasterPassModal);
      document.getElementById('btn-master-cancel')?.addEventListener('click', closeMasterPassModal);
      document.getElementById('btn-master-remove')?.addEventListener('click', async () => {
        const cur = document.getElementById('master-current-input')?.value || '';
        const res = await window.mobaApi.credentials.removeMasterPassword(cur);
        if (!res.ok) {
          document.getElementById('master-pass-error').textContent = res.error || 'Failed to remove Master Password.';
          return;
        }
        state.credStatus = await window.mobaApi.credentials.status();
        state.credentials = await window.mobaApi.credentials.list();
        document.getElementById('credentials-modal')?.classList.add('hidden');
        updateMasterStatusText();
        renderSidebarVault();
        closeMasterPassModal();
      });
      document.getElementById('master-pass-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = document.getElementById('master-pass-error');
        const cur = document.getElementById('master-current-input')?.value || '';
        const pw = document.getElementById('master-new-input')?.value || '';
        const conf = document.getElementById('master-confirm-input')?.value || '';
        if (masterModalMode === 'unlock') {
          const res = await window.mobaApi.credentials.unlock(pw);
          if (!res.ok) {
            errEl.textContent = res.error || 'Incorrect Master Password.';
            return;
          }
          state.credStatus = await window.mobaApi.credentials.status();
          state.credentials = res.credentials || [];
          if (Array.isArray(res.sessions)) state.sessions = res.sessions;
          else state.sessions = await window.mobaApi.sessions.list();
          if (res.presets) state.presets = res.presets;
          if (Array.isArray(res.tunnels)) state.tunnels = res.tunnels;
          recordUserActivity();
          renderSessions();
          renderSidebarVault();
          updateMasterStatusText();
          const cb = pendingMasterCallback;
          closeMasterPassModal();
          if (cb) cb();
          return;
        }
        if (pw !== conf) {
          errEl.textContent = 'Passwords do not match.';
          return;
        }
        const res = await window.mobaApi.credentials.setMasterPassword({ currentPassword: cur, newPassword: pw });
        if (!res.ok) {
          errEl.textContent = res.error || 'Failed to set Master Password.';
          return;
        }
        state.credStatus = await window.mobaApi.credentials.status();
        state.credentials = await window.mobaApi.credentials.list();
        recordUserActivity();
        updateMasterStatusText();
        renderSidebarVault();
        const cb = pendingMasterCallback;
        closeMasterPassModal();
        if (cb) cb();
      });

      els.fieldCredential?.addEventListener('change', () => {
        const chosen = state.credentials.find((c) => c.id === els.fieldCredential.value);
        if (chosen) {
          els.fieldUsername.value = chosen.username || '';
          els.fieldPassword.value = '';
          els.fieldPassword.disabled = true;
          els.fieldPassword.placeholder = `Using Vault credential: ${chosen.name}`;
        } else {
          els.fieldPassword.disabled = false;
          els.fieldPassword.placeholder = 'Optional (saved in Vault)';
        }
      });

      document.getElementById('sb-vault-filter')?.addEventListener('input', (e) => {
        vaultState.sidebarQuery = e.target.value || '';
        renderSidebarVault();
      });
      document.getElementById('btn-sb-vault-new')?.addEventListener('click', async () => {
        if (!state.credStatus?.hasMasterPassword) {
          openMasterPassModal('configure', async () => {
            await openCredentialsModal('credential');
            openVaultEditForm(null);
          });
          return;
        }
        if (isVaultLocked()) {
          openMasterPassModal('unlock', async () => {
            await openCredentialsModal('credential');
            openVaultEditForm(null);
          });
          return;
        }
        await openCredentialsModal('credential');
        openVaultEditForm(null);
      });
      document.getElementById('btn-sb-vault-open-full')?.addEventListener('click', () => {
        openCredentialsModal('credential');
      });
      document.getElementById('btn-sb-vault-unlock')?.addEventListener('click', () => {
        if (!state.credStatus?.hasMasterPassword) {
          openMasterPassModal('configure', () => renderSidebarVault());
          return;
        }
        openMasterPassModal('unlock', () => renderSidebarVault());
      });
      document.getElementById('btn-sb-vault-set-mp')?.addEventListener('click', () => {
        openMasterPassModal('configure');
      });
      document.getElementById('btn-vault-warn-set-mp')?.addEventListener('click', () => {
        openMasterPassModal('configure');
      });

      document.getElementById('btn-cred-close')?.addEventListener('click', closeCredentialsModal);
      document.getElementById('btn-cred-ok')?.addEventListener('click', closeCredentialsModal);
      document.getElementById('vault-save-pw-mode')?.addEventListener('change', async (e) => {
        state.settings = await window.mobaApi.settings.save({ ...state.settings, savePasswordsMode: e.target.value });
      });
      document.getElementById('chk-save-passphrases')?.addEventListener('change', async (e) => {
        state.settings = await window.mobaApi.settings.save({ ...state.settings, savePassphrases: e.target.checked });
      });
      document.getElementById('vault-search')?.addEventListener('input', (e) => {
        vaultState.query = e.target.value || '';
        renderVaultUi();
      });
      document.querySelectorAll('.vault-smart-list .vault-group-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          vaultState.scope = btn.dataset.vaultScope || 'all';
          vaultState.group = '';
          vaultState.editMode = false;
          renderVaultUi();
        });
      });
      document.getElementById('btn-vault-new-group')?.addEventListener('click', async () => {
        const V = window.NovaXVaultUtils;
        const name = await askInputModal({
          title: 'New Vault Group',
          label: 'Group path (use "/" for nested folders, e.g. Network/Core):',
          defaultValue: ''
        });
        if (!name || !name.trim()) return;
        const clean = V ? V.normalizeGroupPath(name, 'General') : name.trim();
        if (!vaultState.explicitGroups.includes(clean)) vaultState.explicitGroups.push(clean);
        vaultState.scope = 'group';
        vaultState.group = clean;
        vaultState.editMode = false;
        renderVaultUi();
      });
      document.getElementById('btn-cred-new')?.addEventListener('click', () => openVaultEditForm(null));
      document.getElementById('btn-cred-edit')?.addEventListener('click', () => {
        const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
        if (selected && (selected.kind || 'credential') === 'credential') openVaultEditForm(selected);
      });
      document.getElementById('btn-vault-edit-cancel')?.addEventListener('click', () => {
        vaultState.editMode = false;
        renderVaultUi();
      });
      document.getElementById('btn-vault-edit-eye')?.addEventListener('click', () => {
        const inp = document.getElementById('vault-edit-pass');
        if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
      });
      document.getElementById('btn-vault-pwgen-toggle')?.addEventListener('click', () => {
        document.getElementById('vault-pwgen-drawer')?.classList.toggle('hidden');
      });
      document.getElementById('vault-pwgen-len')?.addEventListener('input', (e) => {
        const lbl = document.getElementById('vault-pwgen-len-val');
        if (lbl) lbl.textContent = e.target.value;
      });
      document.getElementById('btn-vault-pwgen-run')?.addEventListener('click', () => {
        const V = window.NovaXVaultUtils;
        if (!V) return;
        const pw = V.generateSecurePassword({
          length: Number(document.getElementById('vault-pwgen-len')?.value) || 20,
          upper: Boolean(document.getElementById('pwgen-upper')?.checked),
          lower: Boolean(document.getElementById('pwgen-lower')?.checked),
          digits: Boolean(document.getElementById('pwgen-digits')?.checked),
          symbols: Boolean(document.getElementById('pwgen-symbols')?.checked),
          excludeAmbiguous: Boolean(document.getElementById('pwgen-noambig')?.checked)
        });
        const inp = document.getElementById('vault-edit-pass');
        if (inp) {
          inp.value = pw;
          inp.type = 'text';
        }
      });
      document.getElementById('vault-edit-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const V = window.NovaXVaultUtils;
        const grp = V
          ? V.normalizeGroupPath(document.getElementById('vault-edit-group')?.value, 'General')
          : (document.getElementById('vault-edit-group')?.value || 'General').trim() || 'General';
        const item = {
          id: document.getElementById('vault-edit-id')?.value || `cred-${Date.now()}`,
          kind: 'credential',
          name: (document.getElementById('vault-edit-name')?.value || '').trim() || 'Untitled',
          group: grp,
          username: (document.getElementById('vault-edit-user')?.value || '').trim(),
          password: document.getElementById('vault-edit-pass')?.value || '',
          url: (document.getElementById('vault-edit-url')?.value || '').trim(),
          notes: document.getElementById('vault-edit-notes')?.value || '',
          favorite: Boolean(document.getElementById('vault-edit-fav')?.checked),
          updatedAt: Date.now()
        };
        const saveItem = async () => {
          state.credentials = await window.mobaApi.credentials.save(item);
          vaultState.selectedId = item.id;
          vaultState.editMode = false;
          if (vaultState.scope === 'session_passwords') vaultState.scope = 'all';
          renderVaultUi();
          renderCredentialDropdown(els.fieldCredential?.value || '');
        };
        if (isVaultLocked()) {
          openMasterPassModal('unlock', () => { saveItem(); });
          return;
        }
        await saveItem();
      });
      document.getElementById('btn-vault-fav-toggle')?.addEventListener('click', async () => {
        const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
        if (!selected || selected.kind === 'password') return;
        state.credentials = await window.mobaApi.credentials.save({
          ...selected,
          favorite: !selected.favorite,
          updatedAt: Date.now()
        });
        renderVaultUi();
      });
      document.getElementById('btn-vault-copy-user')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
        if (selected?.username) {
          const ok = await writeTextToClipboard(selected.username);
          if (ok) {
            flashActionButton(btn, '✓ Copied');
            if (els.statusText) els.statusText.textContent = `Copied username for "${selected.name || selected.servername}".`;
          }
        }
      });
      document.getElementById('btn-vault-reveal-pass')?.addEventListener('click', () => {
        vaultState.revealPass = !vaultState.revealPass;
        renderVaultUi();
      });
      document.getElementById('btn-vault-copy-pass')?.addEventListener('click', (e) => {
        const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
        if (selected?.password) copySecretWithAutoClear(selected.password, selected.name || 'Password', 60, e.currentTarget);
      });
      document.getElementById('btn-vault-type-term')?.addEventListener('click', (e) => {
        const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
        if (!selected) return;
        const addEnter = Boolean(document.getElementById('chk-vault-type-enter')?.checked);
        typeEntryToActiveTerminal(selected, addEnter, e.currentTarget);
      });
      document.getElementById('vault-view-url')?.addEventListener('click', (e) => {
        e.preventDefault();
        const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
        if (selected?.url) window.mobaApi.app.openExternal(selected.url);
      });
      document.getElementById('btn-vault-copy-url')?.addEventListener('click', () => {
        const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
        if (selected?.url) {
          navigator.clipboard.writeText(selected.url).catch(() => {});
          if (els.statusText) els.statusText.textContent = 'Copied URL to clipboard.';
        }
      });
      document.getElementById('btn-cred-del-selected')?.addEventListener('click', async () => {
        if (!vaultState.selectedId) return;
        const selected = state.credentials.find((c) => c.id === vaultState.selectedId);
        const ok = await showConfirmModal({
          title: 'Delete Vault Entry',
          message: `Delete "${selected?.name || selected?.servername || 'this entry'}" from the Vault?`,
          confirmText: 'Delete',
          danger: true
        });
        if (!ok) return;
        state.credentials = await window.mobaApi.credentials.delete(vaultState.selectedId);
        vaultState.selectedId = null;
        vaultState.editMode = false;
        renderVaultUi();
        renderCredentialDropdown(els.fieldCredential?.value || '');
      });
      document.getElementById('btn-cred-del-all')?.addEventListener('click', async () => {
        const ok = await showConfirmModal({
          title: 'Clear Saved Passwords',
          message: 'Clear all auto-saved Session Passwords?',
          confirmText: 'Clear All',
          danger: true
        });
        if (!ok) return;
        state.credentials = await window.mobaApi.credentials.deleteAll('password');
        vaultState.selectedId = null;
        renderVaultUi();
      });
      document.getElementById('btn-cred-export')?.addEventListener('click', async () => {
        const doExport = async () => {
          const res = await window.mobaApi.credentials.exportFile();
          if (res?.ok && els.statusText) {
            els.statusText.textContent = `Exported ${res.count} vault entries to ${res.filePath}.`;
          } else if (res?.locked) {
            openMasterPassModal('unlock', () => { doExport(); });
          } else if (res?.error) {
            showToast(res.error, 'error', 5500);
          }
        };
        if (isVaultLocked()) {
          openMasterPassModal('unlock', () => { doExport(); });
          return;
        }
        await doExport();
      });
      document.getElementById('btn-cred-import')?.addEventListener('click', async () => {
        const doImport = async () => {
          const res = await window.mobaApi.credentials.importFile();
          if (res?.ok && Array.isArray(res.credentials)) {
            state.credentials = res.credentials;
            renderVaultUi();
            renderCredentialDropdown(els.fieldCredential?.value || '');
            if (els.statusText) els.statusText.textContent = `Imported ${res.importedCount} entries into Password Vault.`;
          } else if (res?.error) {
            showToast(res.error, 'error', 5500);
          }
        };
        if (isVaultLocked()) {
          openMasterPassModal('unlock', () => { doImport(); });
          return;
        }
        await doImport();
      });
    }

    return {
      initVaultEvents,
      renderCredentialDropdown,
      recordUserActivity,
      getLastUserActivityTs,
      isVaultLocked,
      hasPlainSecrets,
      scrubClientSessionSecrets,
      updateMasterStatusText,
      applyLockedVaultState,
      lockMasterVaultNow,
      openMasterPassModal,
      closeMasterPassModal,
      clearVaultClipTimers,
      updateVaultClipPill,
      writeTextToClipboard,
      flashActionButton,
      copySecretWithAutoClear,
      getLastTerminalLine,
      typeEntryToActiveTerminal,
      openCredentialsModal,
      closeCredentialsModal,
      renderCredentialsTable,
      renderVaultUi,
      renderSidebarVault,
      renderVaultDetailPane,
      openVaultEditForm,
      askSavePasswordDialog,
      maybeSaveSessionPassword,
      showCredInlineForm
    };
  }

  global.NovaXVaultUi = { create };
})(window);
