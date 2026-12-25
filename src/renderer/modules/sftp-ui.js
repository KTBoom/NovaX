(function (global) {
  function create({
    state,
    els,
    HOME_TAB_ID,
    getTab,
    escapeHtmlSafe,
    showContextMenu,
    askInputModal
  }) {
    let sftpProgressHideTimer = null;

    function formatSize(bytes) {
      if (bytes < 1024) return `${bytes} B`;
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }

    function permsStringToOctal(perms) {
      const s = String(perms || '').trim();
      if (s.length < 10) return '644';
      const bit = (ch, expected) => (ch === expected ? 1 : 0);
      const triplet = (r, w, x) => (bit(r, 'r') * 4) + (bit(w, 'w') * 2) + ((x === 'x' || x === 's' || x === 't') ? 1 : 0);
      const u = triplet(s[1], s[2], s[3]);
      const g = triplet(s[4], s[5], s[6]);
      const o = triplet(s[7], s[8], s[9]);
      return `${u}${g}${o}`;
    }

    function formatMtime(ms) {
      if (!ms) return '—';
      const d = new Date(ms);
      if (Number.isNaN(d.getTime())) return '—';
      const p = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }

    function showFullSftpPane(tab) {
      if (!tab?.sftpFullEl) return;
      const xtermEl = tab.hostEl.querySelector('.xterm');
      if (xtermEl) xtermEl.classList.add('hidden');
      tab.sftpFullEl.classList.remove('hidden');
    }

    function hideFullSftpPane(tab) {
      if (!tab?.sftpFullEl) return;
      tab.sftpFullEl.classList.add('hidden');
      const xtermEl = tab.hostEl.querySelector('.xterm');
      if (xtermEl) xtermEl.classList.remove('hidden');
    }

    function joinTargetPath(basePath, childName) {
      if (basePath.includes('\\') || /^[A-Za-z]:/.test(basePath)) {
        return basePath.endsWith('\\') ? `${basePath}${childName}` : `${basePath}\\${childName}`;
      }
      return basePath === '/' ? `/${childName}` : `${basePath}/${childName}`;
    }

    function getParentPath(currentPath) {
      if (!currentPath) return '/';
      if (currentPath.includes('\\') || /^[A-Za-z]:/.test(currentPath)) {
        const clean = currentPath.replace(/\\+$/, '');
        const parts = clean.split('\\');
        if (parts.length <= 1) return `${parts[0]}\\`;
        parts.pop();
        return parts.length === 1 ? `${parts[0]}\\` : parts.join('\\');
      }
      const parent = currentPath.split('/').slice(0, -1).join('/');
      return parent || '/';
    }

    function mountFullSftpPane(tab) {
      const root = document.createElement('div');
      root.className = 'sftp-full-pane hidden';
      root.innerHTML = `
        <div class="sftp-full-toolbar">
          <div class="sftp-full-nav">
            <button type="button" class="sftp-icon-btn sf-up" title="Parent Directory">&#11014;</button>
            <button type="button" class="sftp-icon-btn sf-refresh" title="Refresh">&#10227;</button>
            <button type="button" class="sftp-icon-btn sf-home" title="Home Directory">&#127968;</button>
            <div class="sftp-toolbar-sep"></div>
            <button type="button" class="sftp-icon-btn sf-upload" title="Upload File(s)">&#128228; Upload</button>
            <button type="button" class="sftp-icon-btn sf-mkdir" title="Create New Folder">&#128193;+ Folder</button>
            <button type="button" class="sftp-icon-btn sf-newfile" title="Create &amp; Edit New File">&#128196;+ File</button>
          </div>
          <div class="sftp-full-pathwrap">
            <span class="sftp-full-badge">SFTP</span>
            <input type="text" class="sf-path-input" value="/" title="Remote path (press Enter to navigate)" />
          </div>
          <div class="sftp-full-right">
            <input type="text" class="sf-filter-input" placeholder="Filter files..." />
            <button type="button" class="sftp-icon-btn sf-reconnect" title="Reconnect SFTP">&#8635;</button>
          </div>
        </div>
        <div class="sftp-full-progress hidden">
          <div class="sftp-progress-meta">
            <span class="sftp-progress-label sf-prog-lbl">Transferring...</span>
            <span class="sftp-progress-pct sf-prog-pct">0%</span>
          </div>
          <div class="sftp-progress-track">
            <div class="sftp-progress-fill sf-prog-fill"></div>
          </div>
        </div>
        <div class="sftp-full-header">
          <span class="sf-col-name">Name</span>
          <span class="sf-col-size">Size</span>
          <span class="sf-col-perms">Permissions</span>
          <span class="sf-col-mtime">Modified</span>
          <span class="sf-col-actions">Actions</span>
        </div>
        <div class="sftp-full-dropzone">
          <div class="sftp-full-list"></div>
          <div class="sftp-drop-overlay sf-drop-overlay hidden">
            <span>&#128228; Drop files here to upload to current remote folder</span>
          </div>
        </div>
        <div class="sftp-full-footer">
          <span class="sf-status">Connecting...</span>
          <span class="sf-host-meta"></span>
        </div>
      `;

      const pathInput = root.querySelector('.sf-path-input');
      const filterInput = root.querySelector('.sf-filter-input');
      const listEl = root.querySelector('.sftp-full-list');
      const statusEl = root.querySelector('.sf-status');
      const hostMetaEl = root.querySelector('.sf-host-meta');
      const dropzoneEl = root.querySelector('.sftp-full-dropzone');
      const dropOverlayEl = root.querySelector('.sf-drop-overlay');
      const progWrap = root.querySelector('.sftp-full-progress');
      const progLbl = root.querySelector('.sf-prog-lbl');
      const progPct = root.querySelector('.sf-prog-pct');
      const progFill = root.querySelector('.sf-prog-fill');

      hostMetaEl.textContent = `${tab.sessionConfig?.username || 'root'}@${tab.sessionConfig?.host || ''}:${tab.sessionConfig?.port || 22}`;
      tab.sftpFullEntries = [];

      let progHideTimer = null;
      tab.updateFullSftpProgress = ({ direction, fileName, pct, done }) => {
        if (progHideTimer) {
          clearTimeout(progHideTimer);
          progHideTimer = null;
        }
        const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
        progWrap.classList.remove('hidden');
        progLbl.textContent = `${direction === 'upload' ? '↑' : '↓'} ${fileName || 'Transferring...'}`;
        progPct.textContent = `${safePct}%`;
        progFill.style.width = `${safePct}%`;
        progFill.classList.toggle('done', Boolean(done));
        if (done) {
          progHideTimer = setTimeout(() => {
            progWrap.classList.add('hidden');
            progFill.style.width = '0%';
            progFill.classList.remove('done');
          }, 1800);
        }
      };

      const renderRows = () => {
        const q = (filterInput.value || '').trim().toLowerCase();
        const entries = (tab.sftpFullEntries || []).filter((item) => item.name.toLowerCase().includes(q));
        statusEl.textContent = `${entries.length} item${entries.length === 1 ? '' : 's'} — ${tab.sftpPath || '/'}`;
        listEl.innerHTML = '';

        if (!entries.length) {
          const empty = document.createElement('div');
          empty.className = 'sftp-full-empty';
          empty.textContent = q ? 'No matching files in this folder.' : 'This folder is empty. Drag & drop files here to upload.';
          listEl.appendChild(empty);
          return;
        }

        for (const item of entries) {
          const row = document.createElement('div');
          row.className = 'sftp-full-row';
          const fullPath = joinTargetPath(tab.sftpPath || '/', item.name);
          const icon = item.isDir ? '&#128193;' : '&#128196;';
          row.innerHTML = `
            <span class="sf-col-name ${item.isDir ? 'dir' : ''}"></span>
            <span class="sf-col-size">${item.isDir ? 'DIR' : formatSize(item.size)}</span>
            <span class="sf-col-perms">${escapeHtmlSafe(item.perms || '—')}</span>
            <span class="sf-col-mtime">${formatMtime(item.mtime)}</span>
            <span class="sf-col-actions">
              ${!item.isDir ? '<button type="button" class="icon-action sf-btn-edit" title="Edit file">Edit</button>' : ''}
              <button type="button" class="icon-action sf-btn-dl" title="${item.isDir ? 'Download folder' : 'Download file'}">DL</button>
              <button type="button" class="icon-action sf-btn-chmod" title="Change permissions (chmod)">chmod</button>
              <button type="button" class="icon-action sf-btn-ren" title="Rename">Ren</button>
              <button type="button" class="icon-action sf-btn-rm" title="Delete">x</button>
            </span>
          `;
          const nameCell = row.querySelector('.sf-col-name');
          nameCell.innerHTML = `${icon} `;
          nameCell.appendChild(document.createTextNode(item.name));

          const doRename = async () => {
            const nextName = await askInputModal({
              title: `Rename ${item.isDir ? 'folder' : 'file'}`,
              label: 'New name:',
              defaultValue: item.name
            });
            if (!nextName || nextName === item.name) return;
            try {
              await window.mobaApi.sftp.rename(tab.id, fullPath, joinTargetPath(tab.sftpPath || '/', nextName));
              tab.refreshFullSftp(tab.sftpPath);
            } catch (err) {
              statusEl.textContent = `Rename failed: ${err.message}`;
            }
          };

          const doChmod = async () => {
            const curOctal = permsStringToOctal(item.perms) || (item.isDir ? '755' : '644');
            const nextMode = await askInputModal({
              title: `Change permissions — ${item.name}`,
              label: `Octal mode (current: ${item.perms || curOctal}):`,
              defaultValue: curOctal,
              placeholder: 'e.g. 755 or 644'
            });
            if (!nextMode) return;
            try {
              const res = await window.mobaApi.sftp.chmod(tab.id, fullPath, nextMode.trim());
              if (res?.ok) {
                await tab.refreshFullSftp(tab.sftpPath);
                statusEl.textContent = `chmod ${res.mode} applied to ${item.name}`;
              }
            } catch (err) {
              statusEl.textContent = `chmod failed: ${err.message}`;
            }
          };

          const doDownload = async () => {
            try {
              if (item.isDir) {
                const res = await window.mobaApi.sftp.downloadFolder(tab.id, fullPath, item.name);
                if (res?.ok) statusEl.textContent = `Downloaded ${item.name}/ (${res.fileCount} files)`;
              } else {
                await window.mobaApi.sftp.download(tab.id, fullPath, item.name);
              }
            } catch (err) {
              statusEl.textContent = `Download failed: ${err.message}`;
            }
          };

          const doDelete = async () => {
            try {
              await window.mobaApi.sftp.delete(tab.id, fullPath, item.isDir);
              tab.refreshFullSftp(tab.sftpPath);
            } catch (err) {
              statusEl.textContent = `Delete failed: ${err.message}`;
            }
          };

          row.addEventListener('dblclick', () => {
            if (item.isDir) tab.refreshFullSftp(fullPath);
            else openFileInEditor(fullPath);
          });
          row.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const items = [];
            if (item.isDir) {
              items.push({ icon: '<span style="color:#facc15">&#128193;</span>', label: 'Open folder', onClick: () => tab.refreshFullSftp(fullPath) });
              items.push({ icon: '<span style="color:#4ade80">&#128229;</span>', label: 'Download folder...', onClick: doDownload });
            } else {
              items.push({ icon: '<span style="color:#60a5fa">&#128221;</span>', label: 'Edit file', onClick: () => openFileInEditor(fullPath) });
              items.push({ icon: '<span style="color:#4ade80">&#128229;</span>', label: 'Download file...', onClick: doDownload });
            }
            items.push({ sep: true });
            items.push({ icon: '<span style="color:#fbbf24">&#128274;</span>', label: 'Change permissions (chmod)...', onClick: doChmod });
            items.push({ icon: '<span style="color:#93c5fd">&#9998;</span>', label: 'Rename...', onClick: doRename });
            items.push({ icon: '<span style="color:#f87171">&#128465;</span>', label: 'Delete', onClick: doDelete });
            showContextMenu(e.clientX, e.clientY, items);
          });

          row.querySelector('.sf-btn-edit')?.addEventListener('click', (e) => { e.stopPropagation(); openFileInEditor(fullPath); });
          row.querySelector('.sf-btn-dl')?.addEventListener('click', (e) => { e.stopPropagation(); doDownload(); });
          row.querySelector('.sf-btn-chmod')?.addEventListener('click', (e) => { e.stopPropagation(); doChmod(); });
          row.querySelector('.sf-btn-ren')?.addEventListener('click', (e) => { e.stopPropagation(); doRename(); });
          row.querySelector('.sf-btn-rm')?.addEventListener('click', (e) => { e.stopPropagation(); doDelete(); });
          listEl.appendChild(row);
        }
      };

      tab.refreshFullSftp = async (targetPath) => {
        statusEl.textContent = 'Loading directory...';
        try {
          const res = await window.mobaApi.sftp.list(tab.id, targetPath || tab.sftpPath || '.');
          tab.sftpPath = res.path;
          tab.sftpFullEntries = res.entries || [];
          pathInput.value = res.path;
          renderRows();
        } catch (err) {
          statusEl.textContent = `Error: ${err.message}`;
        }
      };

      root.querySelector('.sf-up').addEventListener('click', () => tab.refreshFullSftp(getParentPath(tab.sftpPath)));
      root.querySelector('.sf-refresh').addEventListener('click', () => tab.refreshFullSftp(pathInput.value));
      root.querySelector('.sf-home').addEventListener('click', () => tab.refreshFullSftp('.'));
      root.querySelector('.sf-reconnect').addEventListener('click', () => tab.reconnect?.());
      root.querySelector('.sf-upload').addEventListener('click', async () => {
        try {
          const res = await window.mobaApi.sftp.upload(tab.id, tab.sftpPath || '/');
          if (res?.ok) tab.refreshFullSftp(tab.sftpPath);
        } catch (err) {
          statusEl.textContent = `Upload failed: ${err.message}`;
        }
      });
      root.querySelector('.sf-mkdir').addEventListener('click', async () => {
        const name = await askInputModal({ title: 'Create New Folder', label: 'Folder name:', defaultValue: 'new_folder' });
        if (!name) return;
        try {
          await window.mobaApi.sftp.mkdir(tab.id, joinTargetPath(tab.sftpPath || '/', name));
          tab.refreshFullSftp(tab.sftpPath);
        } catch (err) {
          statusEl.textContent = `Create folder failed: ${err.message}`;
        }
      });
      root.querySelector('.sf-newfile').addEventListener('click', async () => {
        const name = await askInputModal({ title: 'Create New File', label: 'File name:', defaultValue: 'notes.txt' });
        if (!name) return;
        openFileInEditor(joinTargetPath(tab.sftpPath || '/', name), true);
      });

      pathInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') tab.refreshFullSftp(pathInput.value);
      });
      filterInput.addEventListener('input', renderRows);

      dropzoneEl.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropOverlayEl.classList.remove('hidden');
      });
      dropzoneEl.addEventListener('dragleave', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropOverlayEl.classList.add('hidden');
      });
      dropzoneEl.addEventListener('drop', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropOverlayEl.classList.add('hidden');
        const files = [...(e.dataTransfer?.files || [])].map((f) => f.path).filter(Boolean);
        if (files.length > 0) {
          statusEl.textContent = `Uploading ${files.length} file(s)...`;
          try {
            await window.mobaApi.sftp.uploadPaths(tab.id, tab.sftpPath || '/', files);
            tab.refreshFullSftp(tab.sftpPath);
          } catch (err) {
            statusEl.textContent = `Upload failed: ${err.message}`;
          }
        }
      });

      tab.sftpFullEl = root;
      tab.hostEl.appendChild(root);
    }

    function renderSftpEntries() {
      const filter = (els.sftpFilterInput?.value || '').trim().toLowerCase();
      const active = getTab(state.activeTabId);
      if (!active) return;

      const filtered = state.sftpEntries.filter((item) =>
        item.name.toLowerCase().includes(filter)
      );

      els.sftpStatus.textContent = `${filtered.length} items (${state.sftpMode === 'sftp' ? 'SSH SFTP' : 'Local Disk'})`;
      els.sftpList.innerHTML = '';

      for (const item of filtered) {
        const row = document.createElement('div');
        row.className = 'sftp-row';
        if (item.perms) row.title = `${item.name} (${item.perms})`;
        const icon = item.isDir ? '&#128193;' : '&#128196;';
        row.innerHTML = `
          <span class="sftp-name ${item.isDir ? 'dir' : ''}"></span>
          <span class="sftp-size">${item.isDir ? 'DIR' : formatSize(item.size)}</span>
          ${!item.isDir ? '<button class="icon-action btn-edit-file" title="Edit file">Edit</button>' : ''}
          <button class="icon-action btn-ren" title="Rename">Ren</button>
          <button class="icon-action btn-dl" title="${item.isDir ? 'Open Folder' : 'Download / Save As'}">${item.isDir ? '&gt;' : 'DL'}</button>
          <button class="icon-action btn-rm" title="Delete">x</button>
        `;
        row.querySelector('.sftp-name').innerHTML = `${icon} `;
        row.querySelector('.sftp-name').appendChild(document.createTextNode(item.name));

        const fullPath = joinTargetPath(state.sftpPath, item.name);

        const handleRenameItem = async () => {
          const nextName = await askInputModal({
            title: `Rename ${item.isDir ? 'folder' : 'file'}`,
            label: 'New name:',
            defaultValue: item.name
          });
          if (!nextName || nextName === item.name) return;
          try {
            const destPath = joinTargetPath(state.sftpPath, nextName);
            await window.mobaApi.sftp.rename(active.id, fullPath, destPath);
            refreshSftpPanel(state.sftpPath);
          } catch (err) {
            els.sftpStatus.textContent = `Rename failed: ${err.message}`;
          }
        };

        row.addEventListener('dblclick', () => {
          if (item.isDir) refreshSftpPanel(fullPath);
          else openFileInEditor(fullPath);
        });

        row.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const menuItems = [];
          if (item.isDir) {
            menuItems.push({
              icon: '<span style="color:#facc15">&#128193;</span>',
              label: 'Open folder',
              onClick: () => refreshSftpPanel(fullPath)
            });
            menuItems.push({
              icon: '<span style="color:#4ade80">&#128229;</span>',
              label: 'Download folder...',
              onClick: async () => {
                try {
                  const res = await window.mobaApi.sftp.downloadFolder(active.id, fullPath, item.name);
                  if (res?.ok) {
                    els.sftpStatus.textContent = `Downloaded ${item.name}/ (${res.fileCount} file${res.fileCount === 1 ? '' : 's'})`;
                  }
                } catch (err) {
                  els.sftpStatus.textContent = `Folder download failed: ${err.message}`;
                }
              }
            });
          } else {
            menuItems.push({
              icon: '<span style="color:#60a5fa">&#128221;</span>',
              label: 'Edit file',
              onClick: () => openFileInEditor(fullPath)
            });
            menuItems.push({
              icon: '<span style="color:#4ade80">&#128229;</span>',
              label: 'Download file...',
              onClick: async () => {
                try {
                  await window.mobaApi.sftp.download(active.id, fullPath, item.name);
                } catch (err) {
                  els.sftpStatus.textContent = `Download failed: ${err.message}`;
                }
              }
            });
          }
          menuItems.push({ sep: true });
          if (state.sftpMode === 'sftp') {
            menuItems.push({
              icon: '<span style="color:#fbbf24">&#128274;</span>',
              label: 'Change permissions (chmod)...',
              onClick: async () => {
                const curOctal = permsStringToOctal(item.perms) || (item.isDir ? '755' : '644');
                const nextMode = await askInputModal({
                  title: `Change permissions — ${item.name}`,
                  label: `Octal mode (current: ${item.perms || curOctal}):`,
                  defaultValue: curOctal,
                  placeholder: 'e.g. 755 or 644'
                });
                if (!nextMode) return;
                try {
                  const res = await window.mobaApi.sftp.chmod(active.id, fullPath, nextMode.trim());
                  if (res?.ok) {
                    await refreshSftpPanel(state.sftpPath);
                    els.sftpStatus.textContent = `chmod ${res.mode} applied to ${item.name}`;
                  }
                } catch (err) {
                  els.sftpStatus.textContent = `chmod failed: ${err.message}`;
                }
              }
            });
          }
          menuItems.push({
            icon: '<span style="color:#93c5fd">&#9998;</span>',
            label: 'Rename...',
            onClick: handleRenameItem
          });
          menuItems.push({
            icon: '<span style="color:#f87171">&#128465;</span>',
            label: 'Delete',
            onClick: async () => {
              await window.mobaApi.sftp.delete(active.id, fullPath, item.isDir);
              refreshSftpPanel(state.sftpPath);
            }
          });
          showContextMenu(e.clientX, e.clientY, menuItems);
        });

        const editBtn = row.querySelector('.btn-edit-file');
        if (editBtn) {
          editBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            openFileInEditor(fullPath);
          });
        }

        row.querySelector('.btn-ren').addEventListener('click', (e) => {
          e.stopPropagation();
          handleRenameItem();
        });

        row.querySelector('.btn-dl').addEventListener('click', (e) => {
          e.stopPropagation();
          if (item.isDir) refreshSftpPanel(fullPath);
          else window.mobaApi.sftp.download(active.id, fullPath, item.name);
        });

        row.querySelector('.btn-rm').addEventListener('click', async (e) => {
          e.stopPropagation();
          await window.mobaApi.sftp.delete(active.id, fullPath, item.isDir);
          refreshSftpPanel(state.sftpPath);
        });

        els.sftpList.appendChild(row);
      }
    }

    async function refreshSftpPanel(targetPath) {
      const active = getTab(state.activeTabId);
      if (!active) {
        els.sftpEmpty.classList.remove('hidden');
        els.sftpBrowser.classList.add('hidden');
        return;
      }

      if (active.browserType === 'none' || (active.type === 'ssh' && active.status !== 'connected')) {
        els.sftpEmpty.classList.remove('hidden');
        els.sftpBrowser.classList.add('hidden');
        return;
      }

      els.sftpEmpty.classList.add('hidden');
      els.sftpBrowser.classList.remove('hidden');
      els.sftpStatus.textContent = 'Loading directory...';

      const pathToLoad = targetPath || active.sftpPath || state.sftpPath || '.';
      try {
        const res = await window.mobaApi.sftp.list(active.id, pathToLoad);
        state.sftpPath = res.path;
        active.sftpPath = res.path;
        state.sftpEntries = res.entries || [];
        state.sftpMode = res.mode || (active.type === 'ssh' ? 'sftp' : 'local');

        els.sftpPathInput.value = res.path;
        els.sftpModeBadge.textContent = state.sftpMode === 'sftp' ? 'SFTP' : 'LOCAL';
        els.sftpModeBadge.classList.toggle('local', state.sftpMode !== 'sftp');
        renderSftpEntries();
      } catch (err) {
        els.sftpStatus.textContent = err.message;
      }
    }

    async function openFileInEditor(remotePath, isNewFile = false) {
      const active = getTab(state.activeTabId);
      if (!active) return;

      const customEditor = (state.settings?.defaultTextEditor || '').trim();
      const useExternal = customEditor && customEditor !== '<NovaX Text Editor>' && customEditor !== '<MobaTextEditor>';
      if (useExternal) {
        try {
          els.sftpStatus.textContent = 'Opening in external text editor...';
          const res = await window.mobaApi.sftp.editExternal(active.id, remotePath, isNewFile);
          if (res?.ok) {
            els.sftpStatus.textContent = res.mode === 'remote-sync'
              ? 'Opened in external editor (saving auto-uploads back to server)'
              : 'Opened in external editor';
            if (isNewFile) refreshSftpPanel(state.sftpPath);
            return;
          }
        } catch (err) {
          els.sftpStatus.textContent = `External editor failed (${err.message}); falling back to built-in editor.`;
        }
      }

      state.editorFilePath = remotePath;
      els.editorFilepath.textContent = remotePath;
      els.editorStatus.textContent = isNewFile ? 'New File (Unsaved)' : 'Loading...';
      els.editorTextarea.value = '';
      els.editorModal.classList.remove('hidden');

      if (isNewFile) {
        els.editorTextarea.focus();
        return;
      }

      try {
        const res = await window.mobaApi.sftp.readFile(active.id, remotePath);
        els.editorTextarea.value = res.content || '';
        els.editorStatus.textContent = `${(res.content || '').length} bytes • UTF-8`;
        els.editorTextarea.focus();
      } catch (err) {
        els.editorStatus.textContent = `Error: ${err.message}`;
      }
    }

    async function saveEditorFile() {
      const active = getTab(state.activeTabId);
      if (!active || !state.editorFilePath) return;
      els.editorStatus.textContent = 'Saving...';
      try {
        await window.mobaApi.sftp.writeFile(active.id, state.editorFilePath, els.editorTextarea.value);
        els.editorStatus.textContent = 'Saved successfully ✓';
        if (active.protocol === 'sftp' && active.refreshFullSftp) {
          active.refreshFullSftp(active.sftpPath);
        } else {
          refreshSftpPanel(state.sftpPath);
        }
      } catch (err) {
        els.editorStatus.textContent = `Save failed: ${err.message}`;
      }
    }

    function closeEditorModal() {
      els.editorModal.classList.add('hidden');
      state.editorFilePath = null;
    }

    function initSftpEvents() {
      document.getElementById('btn-sftp-up')?.addEventListener('click', () => {
        refreshSftpPanel(getParentPath(state.sftpPath));
      });
      document.getElementById('btn-sftp-home')?.addEventListener('click', () => {
        refreshSftpPanel('.');
      });
      document.getElementById('btn-sftp-refresh')?.addEventListener('click', () => {
        refreshSftpPanel(els.sftpPathInput.value);
      });
      els.sftpPathInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') refreshSftpPanel(els.sftpPathInput.value);
      });
      els.sftpFilterInput?.addEventListener('input', renderSftpEntries);
      els.chkSftpFollow?.addEventListener('change', (e) => {
        state.followTerminalFolder = e.target.checked;
      });

      document.getElementById('btn-sftp-upload')?.addEventListener('click', async () => {
        if (!state.activeTabId || state.activeTabId === HOME_TAB_ID) return;
        await window.mobaApi.sftp.upload(state.activeTabId, state.sftpPath);
        refreshSftpPanel(state.sftpPath);
      });

      document.getElementById('btn-sftp-mkdir')?.addEventListener('click', async () => {
        if (!state.activeTabId || state.activeTabId === HOME_TAB_ID) return;
        const name = await askInputModal({
          title: 'Create New Folder',
          label: 'Folder name:',
          defaultValue: 'new_folder'
        });
        if (!name) return;
        try {
          const target = joinTargetPath(state.sftpPath, name);
          await window.mobaApi.sftp.mkdir(state.activeTabId, target);
          refreshSftpPanel(state.sftpPath);
        } catch (err) {
          els.sftpStatus.textContent = `Create folder failed: ${err.message}`;
        }
      });

      document.getElementById('btn-sftp-newfile')?.addEventListener('click', async () => {
        if (!state.activeTabId || state.activeTabId === HOME_TAB_ID) return;
        const name = await askInputModal({
          title: 'Create New File',
          label: 'File name:',
          defaultValue: 'notes.txt'
        });
        if (!name) return;
        const target = joinTargetPath(state.sftpPath, name);
        openFileInEditor(target, true);
      });

      els.sftpDropzone?.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        els.sftpDropOverlay.classList.remove('hidden');
      });
      els.sftpDropzone?.addEventListener('dragleave', (e) => {
        e.preventDefault();
        e.stopPropagation();
        els.sftpDropOverlay.classList.add('hidden');
      });
      els.sftpDropzone?.addEventListener('drop', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        els.sftpDropOverlay.classList.add('hidden');
        if (!state.activeTabId || state.activeTabId === HOME_TAB_ID) return;
        const files = [...(e.dataTransfer?.files || [])].map((f) => f.path).filter(Boolean);
        if (files.length > 0) {
          els.sftpStatus.textContent = `Uploading ${files.length} file(s)...`;
          await window.mobaApi.sftp.uploadPaths(state.activeTabId, state.sftpPath, files);
          refreshSftpPanel(state.sftpPath);
        }
      });

      document.getElementById('btn-editor-close')?.addEventListener('click', closeEditorModal);
      document.getElementById('btn-editor-cancel')?.addEventListener('click', closeEditorModal);
      document.getElementById('btn-editor-save')?.addEventListener('click', saveEditorFile);

      window.mobaApi.sftp.onProgress?.((payload) => {
        const { tabId, direction, fileName, pct, done } = payload;
        const targetTab = getTab(tabId);
        if (targetTab?.updateFullSftpProgress) {
          targetTab.updateFullSftpProgress(payload);
        }
        if (tabId && tabId !== state.activeTabId) return;
        const wrap = document.getElementById('sftp-progress-wrap');
        const lbl = document.getElementById('sftp-progress-label');
        const pctEl = document.getElementById('sftp-progress-pct');
        const fill = document.getElementById('sftp-progress-fill');
        if (!wrap || !lbl || !pctEl || !fill) return;

        if (sftpProgressHideTimer) {
          clearTimeout(sftpProgressHideTimer);
          sftpProgressHideTimer = null;
        }
        const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
        const arrow = direction === 'upload' ? '↑' : '↓';
        wrap.classList.remove('hidden');
        lbl.textContent = `${arrow} ${fileName || 'Transferring...'}`;
        pctEl.textContent = `${safePct}%`;
        fill.style.width = `${safePct}%`;
        fill.classList.toggle('done', Boolean(done));

        if (done) {
          sftpProgressHideTimer = setTimeout(() => {
            wrap.classList.add('hidden');
            fill.style.width = '0%';
            fill.classList.remove('done');
          }, 1800);
        }
      });
    }

    return {
      initSftpEvents,
      formatSize,
      permsStringToOctal,
      formatMtime,
      showFullSftpPane,
      hideFullSftpPane,
      mountFullSftpPane,
      joinTargetPath,
      getParentPath,
      renderSftpEntries,
      refreshSftpPanel,
      openFileInEditor,
      saveEditorFile,
      closeEditorModal
    };
  }

  global.NovaXSftpUi = { create };
})(window);
