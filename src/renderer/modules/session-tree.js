(function (global) {
  function create({
    state,
    els,
    escapeHtmlSafe,
    renderSessionIconHtml,
    renderFolderIconHtml,
    showContextMenu,
    showConfirmModal,
    askInputModal,
    openSessionModal,
    openIconPickerModal,
    createTerminalTab,
    resolveDefaultSshLogin,
    isVaultLocked,
    openMasterPassModal
  }) {
    const BULK_FIELDS = [
      { key: 'icon', label: 'Session icon', type: 'icon', def: '', note: 'Change icon for all target sessions' },
      { key: 'username', label: 'Username', type: 'text', def: '', placeholder: '(leave blank to clear)', note: 'SSH / Telnet / SFTP' },
      { key: 'compression', label: 'Compression', type: 'bool', def: false, note: 'SSH / Telnet / SFTP' },
      { key: 'sshKeepalive', label: 'SSH keepalive', type: 'bool', def: true, note: 'SSH / Telnet / SFTP' },
      { key: 'followFolder', label: 'Follow terminal folder', type: 'bool', def: true, note: 'SSH / Telnet / SFTP' },
      { key: 'browserType', label: 'SFTP sidebar mode', type: 'select', def: 'none', options: [['sftp', 'SFTP'], ['none', 'Off']], note: 'SSH only' },
      { key: 'colorScheme', label: 'Terminal colors', type: 'select', def: 'Current global color theme', options: [['Current global color theme', 'Current global color theme']], note: 'Clears per-session custom colors' },
      { key: 'scrollback', label: 'Scrollback lines', type: 'number', def: 5000, min: 100, max: 200000 },
      { key: 'fontSize', label: 'Font size', type: 'number', def: 14, min: 6, max: 48 },
      { key: 'cursorBlink', label: 'Cursor blink', type: 'bool', def: false }
    ];
    let bulkPreviewTimer = null;
    let bulkContextTarget = { sessionIds: null, folder: '' };
    let expandedFoldersSaveTimer = null;

    function persistExpandedFolders() {
      clearTimeout(expandedFoldersSaveTimer);
      expandedFoldersSaveTimer = setTimeout(async () => {
        try {
          const list = [...state.expandedFolders];
          const same = Array.isArray(state.settings?.expandedFolders)
            && state.settings.expandedFolders.length === list.length
            && state.settings.expandedFolders.every((f) => state.expandedFolders.has(f));
          if (same) return;
          state.settings = await window.mobaApi.settings.save({ ...state.settings, expandedFolders: list });
        } catch {}
      }, 250);
    }

    async function handleExportSessions() {
      const res = await window.mobaApi.sessions.exportFile();
      if (res?.ok) {
        els.statusText.textContent = `Exported ${res.count} sessions to ${res.filePath}`;
      }
    }

    async function handleImportSessions() {
      if (isVaultLocked()) {
        openMasterPassModal('unlock', () => handleImportSessions());
        return;
      }
      const res = await window.mobaApi.sessions.importFile();
      if (res?.ok && res.sessions) {
        state.sessions = res.sessions;
        renderSessions();
        els.statusText.textContent = `Imported ${res.importedCount} sessions successfully`;
      }
    }

    async function duplicateSession(session) {
      const copy = {
        ...session,
        id: `sess-${Date.now()}`,
        name: `${session.name} (Copy)`
      };
      state.sessions = await window.mobaApi.sessions.save(copy);
      renderSessions();
    }

    function updateFolderModalIconPreview() {
      const iconInput = document.getElementById('folder-modal-icon');
      const preview = document.getElementById('folder-icon-preview');
      if (preview && iconInput) {
        preview.innerHTML = renderFolderIconHtml(iconInput.value, false);
      }
    }

    function normalizeFolderPathClient(raw) {
      return String(raw || '')
        .replace(/\\/g, '/')
        .split('/')
        .map((seg) => seg.trim())
        .filter(Boolean)
        .join('/');
    }

    function openFolderModal(oldName = '', parentFolder = '') {
      const modal = document.getElementById('folder-modal');
      const titleEl = document.getElementById('folder-modal-title');
      const oldInput = document.getElementById('folder-modal-oldname');
      const parentInput = document.getElementById('folder-modal-parent');
      const parentHint = document.getElementById('folder-modal-parent-hint');
      const nameInput = document.getElementById('folder-modal-name');
      const iconInput = document.getElementById('folder-modal-icon');
      if (!modal) return;

      const cleanOld = normalizeFolderPathClient(oldName);
      const derivedParent = cleanOld
        ? (cleanOld.includes('/') ? cleanOld.slice(0, cleanOld.lastIndexOf('/')) : '')
        : normalizeFolderPathClient(parentFolder);
      const leafName = cleanOld
        ? (cleanOld.includes('/') ? cleanOld.slice(cleanOld.lastIndexOf('/') + 1) : cleanOld)
        : '';

      if (titleEl) {
        titleEl.textContent = cleanOld
          ? 'Edit folder'
          : (derivedParent ? 'New subfolder' : 'New folder');
      }
      if (oldInput) oldInput.value = cleanOld;
      if (parentInput) parentInput.value = derivedParent;
      if (parentHint) {
        parentHint.textContent = derivedParent ? `Inside folder: ${derivedParent}` : '';
        parentHint.classList.toggle('hidden', !derivedParent);
      }
      if (nameInput) nameInput.value = leafName;
      if (iconInput) iconInput.value = cleanOld ? (state.folderIcons?.[cleanOld] || 'folder') : 'folder';
      updateFolderModalIconPreview();
      modal.classList.remove('hidden');
      nameInput?.focus();
      nameInput?.select();
    }

    function closeFolderModal() {
      document.getElementById('folder-modal')?.classList.add('hidden');
    }

    function createNewFolderFlow(parentFolder = '') {
      openFolderModal('', parentFolder);
    }

    function renameFolderFlow(oldName) {
      openFolderModal(oldName);
    }

    async function deleteFolderFlow(folderName, deleteSessions = false) {
      const msg = deleteSessions
        ? `Delete folder "${folderName}" and all sessions inside it?`
        : `Delete folder "${folderName}"?`;
      const ok = await showConfirmModal({
        title: 'Delete Folder',
        message: msg,
        confirmText: 'Delete',
        danger: true
      });
      if (!ok) return;
      const res = await window.mobaApi.folders.delete(folderName, deleteSessions);
      state.sessions = res.sessions;
      state.folders = res.folders;
      if (res.folderIcons) state.folderIcons = res.folderIcons;
      renderSessions();
    }

    async function moveSessionToFolderFlow(session, targetFolder) {
      const folder = targetFolder || await askInputModal({
        title: 'Move Session to Folder',
        label: `Destination folder for "${session.name}"`,
        defaultValue: session.folder || 'General'
      });
      if (!folder) return;
      const res = await window.mobaApi.sessions.moveToFolder(session.id, folder);
      state.sessions = res.sessions;
      state.folders = res.folders;
      state.expandedFolders.add(folder);
      persistExpandedFolders();
      renderSessions();
    }

    function renderSessions() {
      const sidebarQuery = els.sessionFilter.value.trim().toLowerCase();
      const homeQuery = (els.homeSessionSearch?.value || '').trim().toLowerCase();

      const filteredTree = state.sessions.filter((s) =>
        `${s.name} ${s.folder || ''} ${s.host || ''}`.toLowerCase().includes(sidebarQuery)
      );

      const rootFoldersMap = new Map();
      const rootItems = [];

      const ensureFolderNode = (rawPath) => {
        const clean = normalizeFolderPathClient(rawPath);
        if (!clean) return null;
        const parts = clean.split('/');
        let curMap = rootFoldersMap;
        let acc = '';
        let node = null;
        for (const part of parts) {
          acc = acc ? `${acc}/${part}` : part;
          if (!curMap.has(part)) {
            curMap.set(part, {
              fullPath: acc,
              leafName: part,
              subfolders: new Map(),
              sessions: []
            });
          }
          node = curMap.get(part);
          curMap = node.subfolders;
        }
        return node;
      };

      if (!sidebarQuery) {
        for (const f of state.folders) {
          if (f) ensureFolderNode(f);
        }
      }
      for (const s of filteredTree) {
        const folder = normalizeFolderPathClient(s.folder || '');
        if (!folder) {
          rootItems.push(s);
        } else {
          const fNode = ensureFolderNode(folder);
          if (fNode) fNode.sessions.push(s);
        }
      }

      const naturalCmp = (a, b) =>
        String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' });

      const sortFolderMapRecursively = (folderMap) => {
        const sortedEntries = [...folderMap.entries()].sort((a, b) => naturalCmp(a[1].leafName, b[1].leafName));
        folderMap.clear();
        for (const [k, node] of sortedEntries) {
          node.sessions.sort((a, b) => naturalCmp(a.name, b.name));
          sortFolderMapRecursively(node.subfolders);
          folderMap.set(k, node);
        }
      };
      sortFolderMapRecursively(rootFoldersMap);
      rootItems.sort((a, b) => naturalCmp(a.name, b.name));

      const existingIdSet = new Set(state.sessions.map((s) => s.id));
      for (const id of [...state.selectedSessionIds]) {
        if (!existingIdSet.has(id)) state.selectedSessionIds.delete(id);
      }
      if (state.selectedSessionId && !existingIdSet.has(state.selectedSessionId)) {
        state.selectedSessionId = [...state.selectedSessionIds][0] || null;
      }
      if (state.selectedSessionIds.size === 0 && !state.selectedSessionId && state.sessions.length > 0 && state._didInitSelection !== true) {
        const defaultSel = state.sessions[0];
        state.selectedSessionId = defaultSel.id;
        state.selectedSessionIds = new Set([defaultSel.id]);
        state._didInitSelection = true;
      }

      const visibleSessionIds = [];
      const collectVisibleFromNode = (node) => {
        if (!state.expandedFolders.has(node.fullPath)) return;
        for (const childNode of node.subfolders.values()) {
          collectVisibleFromNode(childNode);
        }
        for (const s of node.sessions) {
          visibleSessionIds.push(s.id);
        }
      };
      for (const topNode of rootFoldersMap.values()) {
        collectVisibleFromNode(topNode);
      }
      for (const s of rootItems) {
        visibleSessionIds.push(s.id);
      }

      const escapeHtml = (str) => String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

      const buildSessionItemEl = (s) => {
        const isSelected = state.selectedSessionIds.has(s.id);
        const isConnected = state.tabs.some((t) =>
          t.status === 'connected' && (
            (s.id && t.sessionConfig?.id === s.id)
            || (s.host && t.sessionConfig?.host === s.host && (t.sessionConfig?.username || '') === (s.username || '') && (t.protocol || 'ssh') === (s.type || 'ssh'))
          )
        );
        const itemEl = document.createElement('div');
        itemEl.className = `session-item ${isSelected ? 'selected' : ''}`;
        itemEl.draggable = true;
        if (s.comments && s.comments.trim()) {
          itemEl.dataset.novaxHint = `<b>${escapeHtml(s.name)}</b><br>${escapeHtml(s.comments.trim()).replace(/\r?\n/g, '<br>')}`;
        }
        const badgeHtml = renderSessionIconHtml(s);
        itemEl.innerHTML = `
          <div class="session-meta">
            ${badgeHtml}
            <span class="session-name"></span>
            ${isConnected ? '<span class="session-active-dot" title="Active session"></span>' : ''}
          </div>
        `;
        itemEl.querySelector('.session-name').textContent = s.name;

        itemEl.addEventListener('dragstart', (e) => {
          if (!state.selectedSessionIds.has(s.id)) {
            state.selectedSessionIds = new Set([s.id]);
            state.selectedSessionId = s.id;
          }
          const dragIds = [...state.selectedSessionIds];
          e.dataTransfer?.setData('application/x-moba-sessions', JSON.stringify(dragIds));
          e.dataTransfer?.setData('text/plain', s.id);
          e.dataTransfer.effectAllowed = 'move';
        });

        itemEl.addEventListener('click', (e) => {
          if (e.shiftKey && state.selectedSessionId) {
            const anchorIdx = visibleSessionIds.indexOf(state.selectedSessionId);
            const targetIdx = visibleSessionIds.indexOf(s.id);
            if (anchorIdx >= 0 && targetIdx >= 0) {
              const [lo, hi] = anchorIdx < targetIdx ? [anchorIdx, targetIdx] : [targetIdx, anchorIdx];
              const rangeIds = visibleSessionIds.slice(lo, hi + 1);
              if (e.ctrlKey || e.metaKey) {
                for (const rid of rangeIds) state.selectedSessionIds.add(rid);
              } else {
                state.selectedSessionIds = new Set(rangeIds);
              }
            } else {
              state.selectedSessionIds = new Set([s.id]);
              state.selectedSessionId = s.id;
            }
          } else if (e.ctrlKey || e.metaKey) {
            if (state.selectedSessionIds.has(s.id)) {
              state.selectedSessionIds.delete(s.id);
              if (state.selectedSessionId === s.id) {
                state.selectedSessionId = [...state.selectedSessionIds].pop() || null;
              }
            } else {
              state.selectedSessionIds.add(s.id);
              state.selectedSessionId = s.id;
            }
          } else {
            state.selectedSessionIds = new Set([s.id]);
            state.selectedSessionId = s.id;
          }
          renderSessions();
        });
        itemEl.addEventListener('dblclick', () => createTerminalTab(s));

        itemEl.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!state.selectedSessionIds.has(s.id)) {
            state.selectedSessionIds = new Set([s.id]);
            state.selectedSessionId = s.id;
            renderSessions();
          }

          const selectedList = state.sessions.filter((x) => state.selectedSessionIds.has(x.id));
          const targets = selectedList.length > 0 ? selectedList : [s];
          const count = targets.length;
          const isMulti = count > 1;

          const pasteItem = {
            icon: '<span style="color:#cbd5e1">&#128203;</span>',
            label: state.copiedSessionName
              ? `Paste settings from "${state.copiedSessionName}" session`
              : 'Paste session settings',
            disabled: !state.copiedSessionSettings,
            onClick: async () => {
              if (!state.copiedSessionSettings) return;
              const template = JSON.parse(JSON.stringify(state.copiedSessionSettings));
              const updatedBatch = targets.map((sess) => ({
                ...sess,
                ...template,
                id: sess.id,
                name: sess.name,
                folder: sess.folder,
                host: sess.host,
                icon: sess.icon,
                comments: sess.comments
              }));
              state.sessions = await window.mobaApi.sessions.saveMany(updatedBatch);
              renderSessions();
              els.statusText.textContent = isMulti
                ? `Pasted session settings into ${updatedBatch.length} selected sessions.`
                : `Pasted session settings into "${s.name}".`;
            }
          };

          if (isMulti) {
            showContextMenu(e.clientX, e.clientY, [
              {
                icon: '<span style="color:#facc15">&#9733;</span>',
                label: `Execute these ${count} sessions`,
                onClick: () => {
                  targets.forEach((sess, idx) => createTerminalTab(sess, idx < targets.length - 1));
                }
              },
              {
                icon: '<span style="color:#4ade80">&#9881;</span>',
                label: `Bulk edit these ${count} sessions...`,
                onClick: () => openBulkEditModal({ sessionIds: targets.map((x) => x.id) })
              },
              { sep: true },
              {
                icon: '<span style="color:#f87171">&#128465;</span>',
                label: 'Delete sessions',
                onClick: async () => {
                  const ok = await showConfirmModal({
                    title: 'Delete Sessions',
                    message: `Delete ${targets.length} selected session(s)?`,
                    confirmText: 'Delete',
                    danger: true
                  });
                  if (!ok) return;
                  state.sessions = await window.mobaApi.sessions.deleteMany(targets.map((x) => x.id));
                  state.selectedSessionIds.clear();
                  renderSessions();
                }
              },
              { sep: true },
              pasteItem
            ]);
            return;
          }

          showContextMenu(e.clientX, e.clientY, [
            {
              icon: '<span style="color:#facc15">&#9733;</span>',
              label: 'Execute',
              onClick: () => createTerminalTab(s)
            },
            {
              icon: '<span style="color:#cbd5e1">&#128100;</span>',
              label: 'Connect as...',
              onClick: async () => {
                const user = await askInputModal({
                  title: 'Connect as...',
                  label: `Username for ${s.host || s.name}:`,
                  defaultValue: s.username || 'root'
                });
                if (!user) return;
                createTerminalTab({ ...s, username: user.trim() });
              }
            },
            {
              icon: '<span style="color:#f59e0b">&#128193;</span>',
              label: 'SFTP session',
              onClick: () => createTerminalTab({ ...s, type: 'sftp', browserType: 'sftp', name: `${s.name} (SFTP)` })
            },
            {
              icon: '<span style="color:#38bdf8">&#128225;</span>',
              label: 'Ping host',
              onClick: () => {
                const target = s.host || '127.0.0.1';
                createTerminalTab({
                  type: 'local',
                  name: `Ping ${target}`,
                  shell: 'cmd.exe',
                  startupCmd: `ping ${target}`
                });
              }
            },
            { sep: true },
            {
              icon: '<span style="color:#93c5fd">&#9998;</span>',
              label: 'Rename session',
              onClick: async () => {
                const newName = await askInputModal({
                  title: 'Rename session',
                  label: 'New session name:',
                  defaultValue: s.name
                });
                if (!newName || !newName.trim()) return;
                state.sessions = await window.mobaApi.sessions.save({ ...s, name: newName.trim() });
                renderSessions();
              }
            },
            {
              icon: '<span style="color:#60a5fa">&#9881;</span>',
              label: 'Edit session',
              onClick: () => openSessionModal(s)
            },
            {
              icon: '<span style="color:#f87171">&#128465;</span>',
              label: 'Delete session',
              onClick: async () => {
                const ok = await showConfirmModal({
                  title: 'Delete Session',
                  message: `Delete session "${s.name || s.host || 'Untitled'}"?`,
                  confirmText: 'Delete',
                  danger: true
                });
                if (!ok) return;
                state.sessions = await window.mobaApi.sessions.delete(s.id);
                state.selectedSessionIds.delete(s.id);
                renderSessions();
              }
            },
            {
              icon: '<span style="color:#fbbf24">&#128273;</span>',
              label: 'Duplicate session',
              onClick: () => duplicateSession(s)
            },
            { sep: true },
            {
              icon: '<span style="color:#60a5fa">&#128203;</span>',
              label: 'Copy session settings',
              onClick: async () => {
                const { id, name, folder, host, icon, comments, ...settingsOnly } = s;
                state.copiedSessionSettings = JSON.parse(JSON.stringify(settingsOnly));
                state.copiedSessionName = s.name;
                try {
                  await navigator.clipboard.writeText(JSON.stringify(settingsOnly, null, 2));
                } catch {}
                els.statusText.textContent = `Copied "${s.name}" settings.`;
              }
            },
            pasteItem
          ]);
        });

        return itemEl;
      };

      const collectSubtreeSessions = (node, out = []) => {
        for (const sub of node.subfolders.values()) {
          collectSubtreeSessions(sub, out);
        }
        for (const s of node.sessions) {
          out.push(s);
        }
        return out;
      };

      const buildFolderGroupEl = (node) => {
        const folder = node.fullPath;
        const allItems = collectSubtreeSessions(node, []);
        const isCollapsed = !state.expandedFolders.has(folder);
        const groupEl = document.createElement('div');
        groupEl.className = `folder-group ${isCollapsed ? 'collapsed' : ''}`;
        const chevronSvg = isCollapsed
          ? '<svg viewBox="0 0 12 12" width="11" height="11"><path d="M4 2.2L8.2 6 4 9.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
          : '<svg viewBox="0 0 12 12" width="11" height="11"><path d="M2.2 4.2L6 8.2 9.8 4.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        groupEl.innerHTML = `
          <div class="folder-header" draggable="true">
            <span class="folder-chevron">${chevronSvg}</span>
            <span class="folder-icon">${renderFolderIconHtml(folder, true, isCollapsed)}</span>
            <span class="folder-name"></span>
          </div>
          <div class="folder-children"></div>
        `;
        const headerEl = groupEl.querySelector('.folder-header');
        headerEl.querySelector('.folder-name').textContent = node.leafName;

        headerEl.addEventListener('dragstart', (e) => {
          e.stopPropagation();
          e.dataTransfer?.setData('application/x-moba-folder', folder);
          e.dataTransfer.effectAllowed = 'move';
        });

        headerEl.addEventListener('click', () => {
          if (state.expandedFolders.has(folder)) state.expandedFolders.delete(folder);
          else state.expandedFolders.add(folder);
          persistExpandedFolders();
          renderSessions();
        });

        headerEl.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const pasteLabel = state.copiedSessionName
            ? `Paste settings from "${state.copiedSessionName}" session`
            : 'Paste session settings';

          showContextMenu(e.clientX, e.clientY, [
            {
              icon: '<span style="color:#38bdf8">&#128421;</span>',
              label: 'New session',
              onClick: () => openSessionModal({ folder }, 'ssh')
            },
            {
              icon: '<span style="color:#93c5fd">&#128193;</span>',
              label: 'New folder',
              onClick: () => createNewFolderFlow(folder)
            },
            {
              icon: '<span style="color:#60a5fa">&#9881;</span>',
              label: 'Edit folder',
              onClick: () => renameFolderFlow(folder)
            },
            {
              icon: '<span style="color:#f87171">&#128465;</span>',
              label: 'Delete folder',
              onClick: () => deleteFolderFlow(folder, true)
            },
            { sep: true },
            {
              icon: '<span style="color:#facc15">&#128194;</span>',
              label: 'Import sessions into this folder',
              onClick: async () => {
                if (isVaultLocked()) {
                  openMasterPassModal('unlock', async () => {
                    const res = await window.mobaApi.sessions.importFile({ targetFolder: folder });
                    if (res?.ok) {
                      state.sessions = res.sessions;
                      if (res.folders) state.folders = res.folders;
                      renderSessions();
                    }
                  });
                  return;
                }
                const res = await window.mobaApi.sessions.importFile({ targetFolder: folder });
                if (res?.ok) {
                  state.sessions = res.sessions;
                  if (res.folders) state.folders = res.folders;
                  state.expandedFolders.add(folder);
                  persistExpandedFolders();
                  renderSessions();
                  els.statusText.textContent = `Imported ${res.importedCount} session(s) into "${folder}".`;
                }
              }
            },
            {
              icon: '<span style="color:#fb923c">&#128190;</span>',
              label: 'Export sessions from this folder',
              disabled: allItems.length === 0,
              onClick: async () => {
                const res = await window.mobaApi.sessions.exportFile({ folder });
                if (res?.ok) {
                  els.statusText.textContent = `Exported ${res.count} session(s) from "${folder}" to ${res.filePath}`;
                }
              }
            },
            { sep: true },
            {
              icon: '<span style="color:#818cf8">&#10145;</span>',
              label: 'Execute all sessions from this folder',
              disabled: allItems.length === 0,
              onClick: () => {
                allItems.forEach((sess, idx) => {
                  createTerminalTab(sess, idx < allItems.length - 1);
                });
              }
            },
            {
              icon: '<span style="color:#4ade80">&#9881;</span>',
              label: 'Bulk edit sessions in this folder...',
              disabled: allItems.length === 0,
              onClick: () => openBulkEditModal({ folder })
            },
            { sep: true },
            {
              icon: '<span style="color:#cbd5e1">&#128203;</span>',
              label: pasteLabel,
              disabled: !state.copiedSessionSettings || allItems.length === 0,
              onClick: async () => {
                if (!state.copiedSessionSettings || allItems.length === 0) return;
                const template = JSON.parse(JSON.stringify(state.copiedSessionSettings));
                const updatedBatch = allItems.map((sess) => ({
                  ...sess,
                  ...template,
                  id: sess.id,
                  name: sess.name,
                  folder: sess.folder,
                  host: sess.host,
                  icon: sess.icon,
                  comments: sess.comments
                }));
                state.sessions = await window.mobaApi.sessions.saveMany(updatedBatch);
                renderSessions();
                els.statusText.textContent = `Pasted settings from "${state.copiedSessionName || 'copied session'}" into ${updatedBatch.length} session(s) in "${folder}".`;
              }
            }
          ]);
        });

        groupEl.addEventListener('dragover', (e) => {
          e.preventDefault();
          e.stopPropagation();
          groupEl.classList.add('drop-target');
        });
        groupEl.addEventListener('dragleave', (e) => {
          e.stopPropagation();
          if (!groupEl.contains(e.relatedTarget)) {
            groupEl.classList.remove('drop-target');
          }
        });
        groupEl.addEventListener('drop', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          groupEl.classList.remove('drop-target');

          const draggedFolder = e.dataTransfer?.getData('application/x-moba-folder');
          if (draggedFolder) {
            if (draggedFolder === folder || folder.startsWith(`${draggedFolder}/`)) return;
            const leaf = draggedFolder.includes('/')
              ? draggedFolder.slice(draggedFolder.lastIndexOf('/') + 1)
              : draggedFolder;
            const destPath = `${folder}/${leaf}`;
            if (destPath === draggedFolder) return;
            const res = await window.mobaApi.folders.rename(draggedFolder, destPath);
            if (res) {
              state.sessions = res.sessions;
              state.folders = res.folders;
              if (res.folderIcons) state.folderIcons = res.folderIcons;
              state.expandedFolders.add(folder);
              persistExpandedFolders();
              renderSessions();
            }
            return;
          }

          let ids = [];
          const multiRaw = e.dataTransfer?.getData('application/x-moba-sessions');
          if (multiRaw) {
            try { ids = JSON.parse(multiRaw); } catch {}
          }
          if (!ids.length) {
            const singleId = e.dataTransfer?.getData('text/plain');
            if (singleId) ids = [singleId];
          }
          if (!ids.length) return;
          const res = await window.mobaApi.sessions.moveManyToFolder(ids, folder);
          state.sessions = res.sessions;
          state.folders = res.folders;
          state.expandedFolders.add(folder);
          persistExpandedFolders();
          renderSessions();
        });

        const childrenEl = groupEl.querySelector('.folder-children');
        for (const subNode of node.subfolders.values()) {
          childrenEl.appendChild(buildFolderGroupEl(subNode));
        }
        for (const s of node.sessions) {
          childrenEl.appendChild(buildSessionItemEl(s));
        }
        if (node.subfolders.size === 0 && node.sessions.length === 0) {
          const emptyHint = document.createElement('div');
          emptyHint.className = 'folder-empty-hint';
          emptyHint.textContent = '(empty — drag session here)';
          childrenEl.appendChild(emptyHint);
        }
        return groupEl;
      };

      els.sessionTree.innerHTML = '';
      for (const topNode of rootFoldersMap.values()) {
        els.sessionTree.appendChild(buildFolderGroupEl(topNode));
      }

      for (const s of rootItems) {
        els.sessionTree.appendChild(buildSessionItemEl(s));
      }

      const filteredHome = state.sessions.filter((s) =>
        `${s.name} ${s.folder || ''} ${s.host || ''}`.toLowerCase().includes(homeQuery)
      );

      els.welcomeSessionList.innerHTML = '';
      const emptyHintEl = document.getElementById('welcome-empty-hint');
      if (emptyHintEl) {
        emptyHintEl.classList.toggle('hidden', filteredHome.length > 0);
      }
      for (const s of filteredHome.slice(0, 9)) {
        const chip = document.createElement('button');
        chip.className = `welcome-session-chip ${s.id === state.selectedSessionId ? 'selected' : ''}`;
        const badgeHtml = renderSessionIconHtml(s);
        chip.innerHTML = `${badgeHtml}<span class="chip-title"></span>`;
        chip.querySelector('.chip-title').textContent = s.name;
        chip.addEventListener('click', () => createTerminalTab(s));
        chip.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          showContextMenu(e.clientX, e.clientY, [
            {
              icon: '<span style="color:#facc15">&#9733;</span>',
              label: 'Connect session',
              onClick: () => createTerminalTab(s)
            },
            {
              icon: '<span style="color:#60a5fa">&#9881;</span>',
              label: 'Edit session...',
              onClick: () => openSessionModal(s)
            },
            {
              icon: '<span style="color:#fbbf24">&#128273;</span>',
              label: 'Duplicate session',
              onClick: () => duplicateSession(s)
            }
          ]);
        });
        els.welcomeSessionList.appendChild(chip);
      }
    }

    function getBulkScopeOpts(dryRun = false) {
      const scope = document.getElementById('bulk-scope')?.value || 'all';
      const opts = { scope, dryRun };
      if (scope === '__selection__' && Array.isArray(bulkContextTarget.sessionIds)) {
        opts.sessionIds = bulkContextTarget.sessionIds;
      } else if (scope === '__folder__' && bulkContextTarget.folder) {
        opts.folder = bulkContextTarget.folder;
      }
      return opts;
    }

    function collectBulkPatch() {
      const patch = {};
      for (const f of BULK_FIELDS) {
        if (!document.getElementById(`bulk-chk-${f.key}`)?.checked) continue;
        if (f.type === 'icon') {
          patch[f.key] = document.getElementById('bulk-val-icon')?.dataset.iconVal || '';
          continue;
        }
        const ctl = document.getElementById(`bulk-val-${f.key}`);
        if (!ctl) continue;
        if (f.type === 'bool') patch[f.key] = ctl.value === 'on';
        else if (f.type === 'number') patch[f.key] = Number(ctl.value);
        else patch[f.key] = ctl.value;
      }
      return patch;
    }

    function openBulkEditModal(target = {}) {
      const box = document.getElementById('bulk-fields');
      const scopeSel = document.getElementById('bulk-scope');
      if (!box || !scopeSel) return;

      bulkContextTarget = {
        sessionIds: Array.isArray(target?.sessionIds) && target.sessionIds.length ? target.sessionIds : null,
        folder: typeof target?.folder === 'string' ? target.folder.trim() : ''
      };

      scopeSel.querySelectorAll('option[data-dynamic="1"]').forEach((o) => o.remove());
      if (bulkContextTarget.sessionIds) {
        const opt = document.createElement('option');
        opt.value = '__selection__';
        opt.dataset.dynamic = '1';
        opt.textContent = `Selected sessions (${bulkContextTarget.sessionIds.length})`;
        scopeSel.prepend(opt);
        scopeSel.value = '__selection__';
      } else if (bulkContextTarget.folder) {
        const opt = document.createElement('option');
        opt.value = '__folder__';
        opt.dataset.dynamic = '1';
        opt.textContent = `Folder: "${bulkContextTarget.folder}" (including subfolders)`;
        scopeSel.prepend(opt);
        scopeSel.value = '__folder__';
      } else {
        scopeSel.value = 'all';
      }

      box.innerHTML = '';
      for (const f of BULK_FIELDS) {
        const row = document.createElement('div');
        row.className = 'cfg-row bulk-row';
        let ctl;
        if (f.type === 'icon') {
          ctl = `<div class="bulk-ctl bulk-icon-ctl"><button type="button" id="bulk-val-icon" class="moba-btn bulk-icon-btn" data-icon-val="" disabled><span class="bulk-icon-prev">${renderSessionIconHtml({ type: 'ssh', icon: '' })}</span><span>Choose icon...</span></button></div>`;
        } else if (f.type === 'text') {
          ctl = `<input id="bulk-val-${f.key}" class="bulk-ctl" type="text" value="${escapeHtmlSafe(f.def)}" placeholder="${escapeHtmlSafe(f.placeholder || '')}" disabled />`;
        } else if (f.type === 'number') {
          ctl = `<input id="bulk-val-${f.key}" class="bulk-ctl" type="number" min="${f.min}" max="${f.max}" value="${f.def}" disabled />`;
        } else {
          const opts = f.type === 'bool'
            ? [['on', 'On'], ['off', 'Off']]
            : f.options;
          const sel = f.type === 'bool' ? (f.def ? 'on' : 'off') : f.def;
          ctl = `<select id="bulk-val-${f.key}" class="bulk-ctl" disabled>${opts.map(([v, l]) => `<option value="${escapeHtmlSafe(v)}"${v === sel ? ' selected' : ''}>${escapeHtmlSafe(l)}</option>`).join('')}</select>`;
        }
        row.innerHTML = `
          <label class="cfg-sw"><input type="checkbox" id="bulk-chk-${f.key}" /><span class="cfg-sw-track"></span></label>
          <div class="cfg-t"><span>${escapeHtmlSafe(f.label)}</span>${f.note ? `<small>${escapeHtmlSafe(f.note)}</small>` : ''}</div>
          ${ctl}`;
        const chk = row.querySelector('input[type=checkbox]');
        row.querySelector('.cfg-t').addEventListener('click', () => chk.click());
        const val = row.querySelector(`#bulk-val-${f.key}`);
        chk.addEventListener('change', () => {
          if (val) val.disabled = !chk.checked;
          refreshBulkPreview();
        });
        if (f.type === 'icon') {
          val?.addEventListener('click', () => {
            const cur = val.dataset.iconVal || '';
            openIconPickerModal(cur, (picked) => {
              val.dataset.iconVal = picked || '';
              const prev = val.querySelector('.bulk-icon-prev');
              if (prev) prev.innerHTML = renderSessionIconHtml({ type: 'ssh', icon: picked || '' });
              refreshBulkPreview();
            }, false);
          });
        } else {
          val?.addEventListener('input', refreshBulkPreview);
          val?.addEventListener('change', refreshBulkPreview);
        }
        box.appendChild(row);
      }
      refreshBulkPreview();
      document.getElementById('bulk-edit-modal')?.classList.remove('hidden');
    }

    function closeBulkEditModal() {
      document.getElementById('bulk-edit-modal')?.classList.add('hidden');
    }

    function refreshBulkPreview() {
      clearTimeout(bulkPreviewTimer);
      bulkPreviewTimer = setTimeout(async () => {
        const summary = document.getElementById('bulk-summary');
        const applyBtn = document.getElementById('btn-bulk-apply');
        const patch = collectBulkPatch();
        if (!Object.keys(patch).length) {
          summary.className = 'sk-status-box';
          summary.textContent = 'Select at least one setting.';
          applyBtn.disabled = true;
          return;
        }
        const res = await window.mobaApi.sessions.bulkEdit(patch, getBulkScopeOpts(true));
        if (!res?.ok) return;
        summary.className = `sk-status-box ${res.changed ? 'ok' : ''}`;
        summary.textContent = `${res.changed} of ${res.matched} matching session${res.matched === 1 ? '' : 's'} will be changed (${res.total} saved in total).`;
        applyBtn.disabled = res.changed === 0;
      }, 120);
    }

    async function applyBulkEdit() {
      const patch = collectBulkPatch();
      if (!Object.keys(patch).length) return;
      const preview = await window.mobaApi.sessions.bulkEdit(patch, getBulkScopeOpts(true));
      if (!preview?.changed) return;
      const ok = await showConfirmModal({
        title: 'Apply Bulk Edit',
        message: `Change ${Object.keys(patch).length} setting(s) on ${preview.changed} session(s)?`,
        confirmText: 'Apply Changes',
        danger: false
      });
      if (!ok) return;
      const res = await window.mobaApi.sessions.bulkEdit(patch, getBulkScopeOpts(false));
      if (res?.ok) {
        if (res.sessions) state.sessions = res.sessions;
        renderSessions();
        closeBulkEditModal();
        els.statusText.textContent = `Bulk edit: updated ${res.changed} of ${res.matched} sessions.`;
      }
    }

    function parseQuickSshTarget(rawVal) {
      const cleaned = String(rawVal || '').trim().replace(/^ssh\s+/i, '').trim();
      if (!cleaned || /\s/.test(cleaned)) return null;

      let user = '';
      let hostPort = cleaned;
      if (cleaned.includes('@')) {
        const atIdx = cleaned.lastIndexOf('@');
        user = cleaned.slice(0, atIdx).trim();
        hostPort = cleaned.slice(atIdx + 1).trim();
      }
      if (!hostPort) return null;

      let host = hostPort;
      let port = 22;
      const portMatch = hostPort.match(/^(.+):(\d{1,5})$/);
      if (portMatch && !hostPort.includes('::')) {
        host = portMatch[1].trim();
        const parsedPort = Number(portMatch[2]);
        if (parsedPort >= 1 && parsedPort <= 65535) port = parsedPort;
      }

      const isIpv4 = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host);
      const isHostname = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)+$/.test(host)
        || host.toLowerCase() === 'localhost';
      if (!isIpv4 && !isHostname && !cleaned.includes('@')) return null;

      return { host, port, username: user };
    }

    function handleQuickConnectEnter(rawVal) {
      const val = String(rawVal || '').trim();
      if (!val) return false;

      if (val.includes('@')) {
        const target = parseQuickSshTarget(val);
        if (target) {
          createTerminalTab({
            type: 'ssh',
            name: target.username ? `${target.username}@${target.host}` : target.host,
            host: target.host,
            port: target.port,
            username: target.username
          });
          return true;
        }
      }

      const lower = val.toLowerCase();
      const exactMatch = state.sessions.find((s) =>
        (s.name || '').toLowerCase() === lower || (s.host || '').toLowerCase() === lower
      );
      if (exactMatch) {
        createTerminalTab(exactMatch);
        return true;
      }

      const target = parseQuickSshTarget(val);
      if (target) {
        const defLogin = resolveDefaultSshLogin();
        createTerminalTab({
          type: 'ssh',
          name: defLogin ? `${defLogin}@${target.host}` : target.host,
          host: target.host,
          port: target.port,
          username: defLogin
        });
        return true;
      }

      const partialMatch = state.sessions.find((s) =>
        `${s.name} ${s.host || ''}`.toLowerCase().includes(lower)
      );
      if (partialMatch) {
        createTerminalTab(partialMatch);
        return true;
      }
      return false;
    }

    function initSessionTreeEvents() {
      const showRootSessionsMenu = (clientX, clientY) => {
        const pasteLabel = state.copiedSessionName
          ? `Paste settings from "${state.copiedSessionName}" session`
          : 'Paste session settings';
        showContextMenu(clientX, clientY, [
          {
            icon: '<span style="color:#38bdf8">&#128421;</span>',
            label: 'New session',
            onClick: () => openSessionModal({ folder: '' }, 'ssh')
          },
          {
            icon: '<span style="color:#93c5fd">&#128193;</span>',
            label: 'New folder',
            onClick: createNewFolderFlow
          },
          { sep: true },
          {
            icon: '<span style="color:#facc15">&#128194;</span>',
            label: 'Import sessions (.json / .xml)...',
            onClick: handleImportSessions
          },
          {
            icon: '<span style="color:#f87171">&#128190;</span>',
            label: 'Export all sessions (.json)...',
            onClick: handleExportSessions
          },
          {
            icon: '<span style="color:#4ade80">&#9881;</span>',
            label: 'Bulk edit sessions...',
            onClick: openBulkEditModal
          },
          { sep: true },
          {
            icon: '<span style="color:#cbd5e1">&#128203;</span>',
            label: pasteLabel,
            disabled: !state.copiedSessionSettings,
            onClick: async () => {
              if (!state.copiedSessionSettings) return;
              const rootTargets = state.sessions.filter((s) => !(s.folder || '').trim());
              if (!rootTargets.length) return;
              const template = JSON.parse(JSON.stringify(state.copiedSessionSettings));
              const updatedBatch = rootTargets.map((sess) => ({
                ...sess,
                ...template,
                id: sess.id,
                name: sess.name,
                folder: sess.folder,
                host: sess.host,
                icon: sess.icon,
                comments: sess.comments
              }));
              state.sessions = await window.mobaApi.sessions.saveMany(updatedBatch);
              renderSessions();
            }
          }
        ]);
      };

      const handleDropToRoot = async (e) => {
        e.preventDefault();
        const draggedFolder = e.dataTransfer?.getData('application/x-moba-folder');
        if (draggedFolder) {
          if (!draggedFolder.includes('/')) return;
          const leaf = draggedFolder.slice(draggedFolder.lastIndexOf('/') + 1);
          const res = await window.mobaApi.folders.rename(draggedFolder, leaf);
          if (res) {
            state.sessions = res.sessions;
            state.folders = res.folders;
            if (res.folderIcons) state.folderIcons = res.folderIcons;
            renderSessions();
          }
          return;
        }
        let ids = [];
        try {
          const multiRaw = e.dataTransfer?.getData('application/x-moba-sessions');
          if (multiRaw) ids = JSON.parse(multiRaw);
        } catch {}
        if (!ids.length) {
          const singleId = e.dataTransfer?.getData('text/plain');
          if (singleId) ids = [singleId];
        }
        if (!ids.length) return;
        const res = await window.mobaApi.sessions.moveManyToFolder(ids, '');
        state.sessions = res.sessions;
        state.folders = res.folders;
        renderSessions();
      };

      const rootHeaderEl = document.getElementById('user-sessions-root');
      rootHeaderEl?.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        showRootSessionsMenu(e.clientX, e.clientY);
      });
      rootHeaderEl?.addEventListener('dragover', (e) => {
        e.preventDefault();
        rootHeaderEl.classList.add('drag-over');
      });
      rootHeaderEl?.addEventListener('dragleave', () => {
        rootHeaderEl.classList.remove('drag-over');
      });
      rootHeaderEl?.addEventListener('drop', async (e) => {
        rootHeaderEl.classList.remove('drag-over');
        await handleDropToRoot(e);
      });

      els.sessionTree?.addEventListener('click', (e) => {
        if (e.target !== els.sessionTree) return;
        state.selectedSessionIds.clear();
        state.selectedSessionId = null;
        renderSessions();
      });
      els.sessionTree?.addEventListener('dragover', (e) => {
        if (e.target.closest('.folder-group')) return;
        e.preventDefault();
        els.sessionTree.classList.add('drag-over-root');
      });
      els.sessionTree?.addEventListener('dragleave', (e) => {
        if (e.target === els.sessionTree) {
          els.sessionTree.classList.remove('drag-over-root');
        }
      });
      els.sessionTree?.addEventListener('drop', async (e) => {
        els.sessionTree.classList.remove('drag-over-root');
        if (e.target.closest('.folder-group')) return;
        await handleDropToRoot(e);
      });
      els.sessionTree?.addEventListener('contextmenu', (e) => {
        if (e.target !== els.sessionTree) return;
        e.preventDefault();
        showRootSessionsMenu(e.clientX, e.clientY);
      });

      els.sessionFilter?.addEventListener('input', renderSessions);
      els.sessionFilter?.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        handleQuickConnectEnter(els.sessionFilter.value);
      });
      els.homeSessionSearch?.addEventListener('input', renderSessions);
      els.homeSessionSearch?.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        handleQuickConnectEnter(els.homeSessionSearch.value);
      });

      document.getElementById('btn-pick-folder-icon')?.addEventListener('click', () => {
        const iconInput = document.getElementById('folder-modal-icon');
        openIconPickerModal(iconInput?.value || 'folder', (chosen) => {
          if (iconInput) iconInput.value = chosen;
          updateFolderModalIconPreview();
        }, true);
      });
      document.getElementById('btn-folder-modal-close')?.addEventListener('click', closeFolderModal);
      document.getElementById('btn-folder-modal-cancel')?.addEventListener('click', closeFolderModal);
      document.getElementById('folder-modal-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const oldName = normalizeFolderPathClient(document.getElementById('folder-modal-oldname')?.value || '');
        const parent = normalizeFolderPathClient(document.getElementById('folder-modal-parent')?.value || '');
        const rawLeaf = normalizeFolderPathClient(document.getElementById('folder-modal-name')?.value || '');
        const icon = document.getElementById('folder-modal-icon')?.value || '';
        if (!rawLeaf) return;
        const fullName = parent ? `${parent}/${rawLeaf}` : rawLeaf;
        const res = await window.mobaApi.folders.save({ oldName, name: fullName, icon });
        if (res) {
          state.sessions = res.sessions;
          state.folders = res.folders;
          state.folderIcons = res.folderIcons || {};
          if (oldName && oldName !== fullName) {
            if (state.expandedFolders.has(oldName)) {
              state.expandedFolders.delete(oldName);
              state.expandedFolders.add(fullName);
            }
          } else if (!oldName) {
            if (parent) state.expandedFolders.add(parent);
            state.expandedFolders.add(fullName);
          }
          persistExpandedFolders();
          renderSessions();
        }
        closeFolderModal();
      });

      document.getElementById('btn-bulk-close')?.addEventListener('click', closeBulkEditModal);
      document.getElementById('btn-bulk-cancel')?.addEventListener('click', closeBulkEditModal);
      document.getElementById('bulk-edit-modal')?.addEventListener('click', (e) => {
        if (e.target?.id === 'bulk-edit-modal') closeBulkEditModal();
      });
      document.getElementById('bulk-scope')?.addEventListener('change', refreshBulkPreview);
      document.getElementById('btn-bulk-apply')?.addEventListener('click', applyBulkEdit);
    }

    return {
      initSessionTreeEvents,
      handleExportSessions,
      handleImportSessions,
      duplicateSession,
      updateFolderModalIconPreview,
      normalizeFolderPathClient,
      openFolderModal,
      closeFolderModal,
      createNewFolderFlow,
      renameFolderFlow,
      deleteFolderFlow,
      moveSessionToFolderFlow,
      renderSessions,
      getBulkScopeOpts,
      collectBulkPatch,
      openBulkEditModal,
      closeBulkEditModal,
      refreshBulkPreview,
      applyBulkEdit,
      persistExpandedFolders,
      parseQuickSshTarget,
      handleQuickConnectEnter
    };
  }

  global.NovaXSessionTree = { create };
})(window);
