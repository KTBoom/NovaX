(function (global) {
  function create({
    state,
    els,
    getTab,
    escapeHtmlSafe,
    showContextMenu,
    askInputModal,
    showConfirmModal
  }) {
    let pendingSnippetVarsPrompt = null;

    function parseSnippetVars(commandText) {
      const vars = [];
      const seen = new Set();
      const re = /\{\{\s*([a-zA-Z0-9_.-]+)(?:=([^}]*))?\s*\}\}/g;
      let m;
      while ((m = re.exec(String(commandText || ''))) !== null) {
        const name = m[1];
        const defVal = m[2] !== undefined ? m[2] : '';
        if (!seen.has(name)) {
          seen.add(name);
          vars.push({ name, defaultValue: defVal });
        }
      }
      return vars;
    }

    function applySnippetVars(commandText, valuesMap) {
      return String(commandText || '').replace(/\{\{\s*([a-zA-Z0-9_.-]+)(?:=([^}]*))?\s*\}\}/g, (_all, name, defVal) => {
        if (valuesMap && Object.prototype.hasOwnProperty.call(valuesMap, name)) {
          return valuesMap[name];
        }
        return defVal !== undefined ? defVal : '';
      });
    }

    function resolveSnippetVarsPrompt(result) {
      const modal = document.getElementById('snippet-vars-modal');
      modal?.classList.add('hidden');
      const cb = pendingSnippetVarsPrompt?.resolve;
      pendingSnippetVarsPrompt = null;
      if (cb) cb(result);
    }

    function submitSnippetVarsPrompt() {
      if (!pendingSnippetVarsPrompt) return;
      const vals = {};
      for (const v of pendingSnippetVarsPrompt.vars) {
        const inp = document.getElementById(`snip-var-input-${v.name}`);
        vals[v.name] = inp ? inp.value : v.defaultValue;
      }
      resolveSnippetVarsPrompt(vals);
    }

    function promptSnippetVars(snippet, vars) {
      return new Promise((resolve) => {
        pendingSnippetVarsPrompt = { snippet, vars, resolve };
        const titleEl = document.getElementById('snip-vars-title');
        const fieldsEl = document.getElementById('snip-vars-fields');
        const previewEl = document.getElementById('snip-vars-preview');
        if (titleEl) titleEl.textContent = `Run: ${snippet.name}`;
        if (fieldsEl) fieldsEl.innerHTML = '';

        const updatePreview = () => {
          const vals = {};
          for (const v of vars) {
            const inp = document.getElementById(`snip-var-input-${v.name}`);
            vals[v.name] = inp ? inp.value : v.defaultValue;
          }
          if (previewEl) previewEl.textContent = applySnippetVars(snippet.command, vals);
        };

        for (const v of vars) {
          const row = document.createElement('div');
          row.className = 'form-row';
          row.innerHTML = `
            <label for="snip-var-input-${escapeHtmlSafe(v.name)}">${escapeHtmlSafe(v.name)}</label>
            <input id="snip-var-input-${escapeHtmlSafe(v.name)}" type="text" value="${escapeHtmlSafe(v.defaultValue)}" placeholder="Enter ${escapeHtmlSafe(v.name)}" required />
          `;
          row.querySelector('input')?.addEventListener('input', updatePreview);
          fieldsEl?.appendChild(row);
        }

        updatePreview();
        document.getElementById('snippet-vars-modal')?.classList.remove('hidden');
        setTimeout(() => {
          const firstInput = fieldsEl?.querySelector('input');
          firstInput?.focus();
          firstInput?.select();
        }, 20);
      });
    }

    function sendSnippetTextToTerminal(commandText, pressEnter = true) {
      const normalized = String(commandText || '').replace(/\r\n/g, '\r').replace(/\n/g, '\r');
      const payload = pressEnter && !normalized.endsWith('\r') ? `${normalized}\r` : normalized;

      if (state.multiExec) {
        const targets = state.tabs.filter((t) => t.term && !t.isSftpOnly && !state.multiExecExcludedIds.has(t.id));
        if (!targets.length) {
          els.statusText.textContent = 'No active MultiExec terminals to run macro.';
          return;
        }
        for (const t of targets) {
          window.mobaApi.term.write(t.id, payload);
        }
        els.statusText.textContent = `Ran macro across ${targets.length} MultiExec terminal${targets.length === 1 ? '' : 's'}.`;
        const active = getTab(state.activeTabId);
        active?.term?.focus();
        return;
      }

      const active = getTab(state.activeTabId);
      if (!active || !active.term || active.isSftpOnly) {
        els.statusText.textContent = 'Open a terminal tab first to run a macro.';
        return;
      }
      window.mobaApi.term.write(active.id, payload);
      active.term.focus();
    }

    async function runSnippet(snippet, forceAutoEnter = null) {
      if (!snippet) return;
      const vars = parseSnippetVars(snippet.command);
      let finalCmd = snippet.command;
      if (vars.length > 0) {
        const vals = await promptSnippetVars(snippet, vars);
        if (!vals) return;
        finalCmd = applySnippetVars(snippet.command, vals);
      }
      const autoEnter = forceAutoEnter !== null ? forceAutoEnter : snippet.autoEnter !== false;
      sendSnippetTextToTerminal(finalCmd, autoEnter);
    }

    function renderSnippetsList() {
      const listEl = document.getElementById('snippets-list');
      if (!listEl) return;
      const q = (document.getElementById('snippets-filter')?.value || '').trim().toLowerCase();
      listEl.innerHTML = '';

      const filtered = state.snippets.filter((s) => {
        if (!q) return true;
        return (
          String(s.name || '').toLowerCase().includes(q) ||
          String(s.category || '').toLowerCase().includes(q) ||
          String(s.command || '').toLowerCase().includes(q) ||
          String(s.description || '').toLowerCase().includes(q)
        );
      });

      if (!filtered.length) {
        listEl.innerHTML = `
          <div class="snippets-empty">
            <div>${q ? 'No matching macros found.' : 'No macros yet.<br>Save reusable commands with <code>{{var}}</code> placeholders and run them in 1 click.'}</div>
            ${!q ? '<button type="button" id="btn-empty-new-snippet" class="moba-btn primary">+ New Macro</button>' : ''}
          </div>
        `;
        listEl.querySelector('#btn-empty-new-snippet')?.addEventListener('click', () => openSnippetModal(null));
        return;
      }

      const byCat = new Map();
      for (const s of filtered) {
        const cat = (s.category || 'General').trim() || 'General';
        if (!byCat.has(cat)) byCat.set(cat, []);
        byCat.get(cat).push(s);
      }

      const sortedCats = [...byCat.keys()].sort((a, b) => a.localeCompare(b));
      for (const cat of sortedCats) {
        const items = byCat.get(cat);
        const isCollapsed = !q && state.collapsedSnippetCats.has(cat);

        const group = document.createElement('div');
        group.className = 'snip-cat-group';

        const head = document.createElement('div');
        head.className = 'snip-cat-head';
        head.innerHTML = `
          <span class="snip-cat-left">
            <span>${isCollapsed ? '&#9656;' : '&#9662;'}</span>
            <span>${escapeHtmlSafe(cat)}</span>
          </span>
          <span class="snip-cat-count">${items.length}</span>
        `;
        head.addEventListener('click', () => {
          if (state.collapsedSnippetCats.has(cat)) state.collapsedSnippetCats.delete(cat);
          else state.collapsedSnippetCats.add(cat);
          renderSnippetsList();
        });
        head.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          showContextMenu(e.clientX, e.clientY, [
            {
              icon: '<span style="color:#4ade80">&#43;</span>',
              label: 'New macro here',
              onClick: () => openSnippetModal(null, cat)
            },
            { sep: true },
            {
              icon: '<span style="color:#93c5fd">&#9998;</span>',
              label: 'Rename category...',
              onClick: async () => {
                const nextName = await askInputModal({
                  title: 'Rename Macro Category',
                  label: `New name for "${cat}"`,
                  defaultValue: cat,
                  placeholder: 'Category name'
                });
                if (!nextName || nextName === cat) return;
                state.snippets = await window.mobaApi.snippets.renameCategory(cat, nextName);
                if (state.collapsedSnippetCats.has(cat)) {
                  state.collapsedSnippetCats.delete(cat);
                  state.collapsedSnippetCats.add(nextName);
                }
                renderSnippetsList();
              }
            },
            {
              icon: '<span style="color:#f87171">&#128465;</span>',
              label: 'Delete category',
              onClick: async () => {
                const totalInCat = state.snippets.filter(
                  (s) => (String(s.category || 'General').trim() || 'General') === cat
                ).length;
                const ok = await showConfirmModal({
                  title: 'Delete Macro Category',
                  message: `Delete category "${cat}" and all ${totalInCat} macro${totalInCat === 1 ? '' : 's'} inside it?`,
                  confirmText: 'Delete',
                  danger: true
                });
                if (!ok) return;
                state.snippets = await window.mobaApi.snippets.deleteCategory(cat);
                state.collapsedSnippetCats.delete(cat);
                renderSnippetsList();
              }
            }
          ]);
        });

        const body = document.createElement('div');
        body.className = `snip-cat-items${isCollapsed ? ' collapsed' : ''}`;

        for (const s of items) {
          const row = document.createElement('div');
          row.className = 'snip-item';
          const firstLine = String(s.command || '').split(/\r?\n/)[0] || '';
          row.title = s.description ? `${s.description}\n\n${s.command}` : s.command;
          row.innerHTML = `
            <div class="snip-item-info">
              <div class="snip-item-name">${escapeHtmlSafe(s.name)}</div>
              <div class="snip-item-cmd">${escapeHtmlSafe(firstLine)}</div>
            </div>
            <button type="button" class="snip-run-btn" title="${s.autoEnter !== false ? 'Run command in terminal' : 'Paste command in terminal'}">&#9654;</button>
          `;

          row.querySelector('.snip-run-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            runSnippet(s);
          });
          row.addEventListener('dblclick', () => runSnippet(s));
          row.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            showContextMenu(e.clientX, e.clientY, [
              { icon: '<span style="color:#4ade80">&#9654;</span>', label: 'Run in terminal', onClick: () => runSnippet(s, true) },
              { icon: '<span style="color:#7dd3fc">&#128203;</span>', label: 'Paste without Enter', onClick: () => runSnippet(s, false) },
              { sep: true },
              { icon: '<span style="color:#93c5fd">&#9998;</span>', label: 'Edit macro...', onClick: () => openSnippetModal(s) },
              {
                icon: '<span style="color:#cbd5e1">&#128196;</span>',
                label: 'Duplicate',
                onClick: async () => {
                  state.snippets = await window.mobaApi.snippets.save({
                    ...s,
                    id: `snip-${Date.now()}`,
                    name: `${s.name} (Copy)`
                  });
                  renderSnippetsList();
                }
              },
              { sep: true },
              {
                icon: '<span style="color:#f87171">&#128465;</span>',
                label: 'Delete',
                onClick: async () => {
                  state.snippets = await window.mobaApi.snippets.delete(s.id);
                  renderSnippetsList();
                }
              }
            ]);
          });

          body.appendChild(row);
        }

        group.appendChild(head);
        group.appendChild(body);
        listEl.appendChild(group);
      }
    }

    function getExistingSnippetCategories() {
      const counts = new Map();
      for (const s of state.snippets) {
        const cat = (String(s.category || 'General').trim() || 'General');
        counts.set(cat, (counts.get(cat) || 0) + 1);
      }
      if (counts.size === 0) {
        counts.set('General', 0);
      }
      return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    }

    function renderSnippetCategoryDropdown() {
      const dropdown = document.getElementById('snip-cat-dropdown');
      const input = document.getElementById('snip-category');
      if (!dropdown) return;
      const currentVal = (input?.value || '').trim();
      const categories = getExistingSnippetCategories();
      dropdown.innerHTML = '';
      for (const [cat, count] of categories) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `snip-cat-option${currentVal === cat ? ' active' : ''}`;
        btn.innerHTML = `
          <span>${escapeHtmlSafe(cat)}</span>
          <span class="snip-cat-option-count">${count}</span>
        `;
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (input) input.value = cat;
          closeSnippetCategoryDropdown();
          input?.focus();
        });
        dropdown.appendChild(btn);
      }
    }

    function openSnippetCategoryDropdown() {
      const dropdown = document.getElementById('snip-cat-dropdown');
      if (!dropdown) return;
      renderSnippetCategoryDropdown();
      dropdown.classList.remove('hidden');
    }

    function closeSnippetCategoryDropdown() {
      document.getElementById('snip-cat-dropdown')?.classList.add('hidden');
    }

    function toggleSnippetCategoryDropdown() {
      const dropdown = document.getElementById('snip-cat-dropdown');
      if (!dropdown) return;
      if (dropdown.classList.contains('hidden')) openSnippetCategoryDropdown();
      else closeSnippetCategoryDropdown();
    }

    function openSnippetModal(existing = null, defaultCategory = null) {
      const titleEl = document.getElementById('snippet-modal-title');
      if (titleEl) titleEl.textContent = existing ? 'Edit Macro' : 'New Macro';

      closeSnippetCategoryDropdown();

      document.getElementById('snip-id').value = existing?.id || '';
      document.getElementById('snip-name').value = existing?.name || '';
      document.getElementById('snip-category').value = existing?.category || defaultCategory || 'General';
      document.getElementById('snip-command').value = existing?.command || '';
      document.getElementById('snip-desc').value = existing?.description || '';
      document.getElementById('snip-auto-enter').checked = existing ? existing.autoEnter !== false : true;

      document.getElementById('snippet-modal')?.classList.remove('hidden');
      setTimeout(() => document.getElementById('snip-name')?.focus(), 20);
    }

    function closeSnippetModal() {
      closeSnippetCategoryDropdown();
      document.getElementById('snippet-modal')?.classList.add('hidden');
    }

    async function saveSnippetFromModal() {
      const id = document.getElementById('snip-id').value.trim();
      const payload = {
        id: id || `snip-${Date.now()}`,
        name: document.getElementById('snip-name').value.trim() || 'Untitled Macro',
        category: document.getElementById('snip-category').value.trim() || 'General',
        command: document.getElementById('snip-command').value,
        description: document.getElementById('snip-desc').value.trim(),
        autoEnter: document.getElementById('snip-auto-enter').checked
      };
      state.snippets = await window.mobaApi.snippets.save(payload);
      closeSnippetModal();
      renderSnippetsList();
    }

    function initSnippetsEvents() {
      document.getElementById('snippets-filter')?.addEventListener('input', renderSnippetsList);
      document.getElementById('btn-new-snippet')?.addEventListener('click', () => openSnippetModal(null));
      document.getElementById('btn-snippet-close')?.addEventListener('click', closeSnippetModal);
      document.getElementById('btn-snippet-cancel')?.addEventListener('click', closeSnippetModal);
      document.getElementById('btn-snip-cat-toggle')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleSnippetCategoryDropdown();
      });
      document.getElementById('snip-category')?.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          closeSnippetCategoryDropdown();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          openSnippetCategoryDropdown();
        }
      });
      document.addEventListener('click', (e) => {
        const combo = document.getElementById('snip-cat-combo');
        if (combo && !combo.contains(e.target)) {
          closeSnippetCategoryDropdown();
        }
      });
      document.getElementById('snippet-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        await saveSnippetFromModal();
      });
      document.getElementById('btn-snip-vars-close')?.addEventListener('click', () => resolveSnippetVarsPrompt(null));
      document.getElementById('btn-snip-vars-cancel')?.addEventListener('click', () => resolveSnippetVarsPrompt(null));
      document.getElementById('snippet-vars-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        submitSnippetVarsPrompt();
      });
    }

    return {
      initSnippetsEvents,
      parseSnippetVars,
      applySnippetVars,
      resolveSnippetVarsPrompt,
      submitSnippetVarsPrompt,
      promptSnippetVars,
      sendSnippetTextToTerminal,
      runSnippet,
      renderSnippetsList,
      getExistingSnippetCategories,
      renderSnippetCategoryDropdown,
      openSnippetCategoryDropdown,
      closeSnippetCategoryDropdown,
      toggleSnippetCategoryDropdown,
      openSnippetModal,
      closeSnippetModal,
      saveSnippetFromModal
    };
  }

  global.NovaXSnippetsUi = { create };
})(window);
