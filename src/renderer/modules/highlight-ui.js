(function (global) {
  function create({ state, els, HOME_TAB_ID, getTab, escapeHtmlSafe, askInputModal }) {
    // ============================================================================
    // Custom Keyword Highlighting (Engine Cache, Quick Pill/Popover, Manager Modal)
    // ============================================================================
    let highlightCacheRev = 1;
    const compiledHighlightCache = new Map();

    const hlModalState = {
      workingSets: [],
      selectedSetId: '',
      stagedGlobalSetId: '',
      filterText: '',
      previewSample: 'ciscoBrief',
      customPreviewText: 'Router01# show ip int brief\nGigabitEthernet0/1 10.0.0.1 YES manual up up\n2026-12-12 15:00:00 [ERROR] Connection refused from 192.168.1.50'
    };

    function invalidateHighlightCache() {
      highlightCacheRev++;
      compiledHighlightCache.clear();
    }

    function getHighlightRuleSetById(setId) {
      if (!setId || setId === 'none') return null;
      return (state.highlightRuleSets || []).find((s) => s.id === setId) || null;
    }

    function getCompiledHighlightSet(setId) {
      if (!setId || setId === 'none' || !window.NovaXHighlight) return null;
      const cached = compiledHighlightCache.get(setId);
      if (cached && cached.rev === highlightCacheRev) return cached.compiled;
      const set = getHighlightRuleSetById(setId);
      if (!set) return null;
      const compiled = window.NovaXHighlight.compileRuleSet(set);
      compiledHighlightCache.set(setId, { rev: highlightCacheRev, compiled });
      return compiled;
    }

    function resolveHighlightSetIdForTab(tab) {
      if (tab && tab.highlightSetId) {
        if (tab.highlightSetId === 'none') return '';
        if (getHighlightRuleSetById(tab.highlightSetId)) return tab.highlightSetId;
      }
      if (state.settings?.highlightEnabled === false) return '';
      const globalId = state.settings?.activeHighlightSetId || '';
      if (globalId && getHighlightRuleSetById(globalId)) return globalId;
      return state.highlightRuleSets?.[0]?.id || '';
    }

    function populateSettingsHighlightSelect(selectedId) {
      const sel = document.getElementById('set-highlight-set');
      if (!sel) return;
      const sets = state.highlightRuleSets || [];
      sel.innerHTML = '';
      for (const s of sets) {
        const opt = document.createElement('option');
        opt.value = s.id;
        opt.textContent = s.name;
        sel.appendChild(opt);
      }
      const target = selectedId || state.settings?.activeHighlightSetId || sets[0]?.id || '';
      if (target && sets.some((s) => s.id === target)) sel.value = target;
    }

    function populateSessionHighlightSelect(selectedId = '') {
      const sel = els.fieldHighlightSet;
      if (!sel) return;
      const sets = state.highlightRuleSets || [];
      sel.innerHTML = '';
      const defOpt = document.createElement('option');
      defOpt.value = '';
      defOpt.textContent = 'Default (Global)';
      sel.appendChild(defOpt);
      const noneOpt = document.createElement('option');
      noneOpt.value = 'none';
      noneOpt.textContent = 'None (Disabled)';
      sel.appendChild(noneOpt);
      for (const s of sets) {
        const opt = document.createElement('option');
        opt.value = s.id;
        opt.textContent = s.name;
        sel.appendChild(opt);
      }
      if (selectedId === 'none' || sets.some((s) => s.id === selectedId)) {
        sel.value = selectedId;
      } else {
        sel.value = '';
      }
    }

    function populateHighlightDropdowns() {
      populateSettingsHighlightSelect(state.settings?.activeHighlightSetId || '');
      populateSessionHighlightSelect(els.fieldHighlightSet?.value || '');
    }

    function updateHighlightQuickPill() {
      const btn = document.getElementById('btn-highlight-quick');
      const lbl = document.getElementById('hl-quick-label');
      if (!btn || !lbl) return;
      const activeTab = state.activeTabId && state.activeTabId !== HOME_TAB_ID ? getTab(state.activeTabId) : null;
      const resolvedId = resolveHighlightSetIdForTab(activeTab);
      const resolvedSet = resolvedId ? getHighlightRuleSetById(resolvedId) : null;
      const isTabOverride = Boolean(activeTab && activeTab.highlightSetId);

      if (!resolvedSet) {
        btn.classList.remove('active');
        lbl.textContent = 'HL: Off';
        btn.title = 'Keyword Highlighting: Off (click to configure)';
      } else {
        btn.classList.add('active');
        const shortName = resolvedSet.name.length > 16 ? `${resolvedSet.name.slice(0, 15)}…` : resolvedSet.name;
        lbl.textContent = `HL: ${shortName}`;
        btn.title = isTabOverride
          ? `Keyword Highlighting (Tab Override): ${resolvedSet.name}`
          : `Keyword Highlighting (Global): ${resolvedSet.name}`;
      }
    }

    async function toggleGlobalHighlight() {
      const nextEnabled = state.settings?.highlightEnabled === false;
      state.settings = await window.mobaApi.settings.save({
        ...state.settings,
        highlightEnabled: nextEnabled
      });
      updateHighlightQuickPill();
      if (els.statusText) {
        els.statusText.textContent = nextEnabled ? 'Keyword Highlighting enabled.' : 'Keyword Highlighting disabled.';
      }
    }

    async function setGlobalHighlightSet(setId) {
      if (!getHighlightRuleSetById(setId)) return;
      state.settings = await window.mobaApi.settings.save({
        ...state.settings,
        highlightEnabled: true,
        activeHighlightSetId: setId
      });
      populateSettingsHighlightSelect(setId);
      updateHighlightQuickPill();
      const set = getHighlightRuleSetById(setId);
      if (els.statusText && set) {
        els.statusText.textContent = `Global Keyword Highlighting set to "${set.name}".`;
      }
    }

    function setActiveTabHighlightSet(setId) {
      const tab = state.activeTabId && state.activeTabId !== HOME_TAB_ID ? getTab(state.activeTabId) : null;
      if (!tab) return;
      tab.highlightSetId = setId || '';
      updateHighlightQuickPill();
    }

    function closeHighlightPopover() {
      document.getElementById('highlight-popover')?.classList.add('hidden');
    }

    function openHighlightPopover() {
      const pop = document.getElementById('highlight-popover');
      const btn = document.getElementById('btn-highlight-quick');
      if (!pop || !btn) return;
      if (!pop.classList.contains('hidden')) {
        closeHighlightPopover();
        return;
      }

      const activeTab = state.activeTabId && state.activeTabId !== HOME_TAB_ID ? getTab(state.activeTabId) : null;
      const globalEnabled = state.settings?.highlightEnabled !== false;
      const globalSetId = state.settings?.activeHighlightSetId || state.highlightRuleSets?.[0]?.id || '';
      const sets = state.highlightRuleSets || [];

      pop.innerHTML = '';

      const head = document.createElement('div');
      head.className = 'hl-pop-head';
      head.innerHTML = `
        <span>Keyword Highlighting</span>
        <label class="cfg-sw" title="Toggle Global Keyword Highlighting">
          <input type="checkbox" id="hl-pop-master-sw" ${globalEnabled ? 'checked' : ''} />
          <span class="cfg-sw-track"></span>
        </label>
      `;
      pop.appendChild(head);
      head.querySelector('#hl-pop-master-sw')?.addEventListener('change', async () => {
        await toggleGlobalHighlight();
        closeHighlightPopover();
      });

      const secGlobal = document.createElement('div');
      secGlobal.className = 'hl-pop-section-label';
      secGlobal.textContent = 'Global Rule Set';
      pop.appendChild(secGlobal);

      for (const s of sets) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = `hl-pop-item${globalEnabled && globalSetId === s.id ? ' active' : ''}`;
        item.innerHTML = `<span class="hl-pop-check">${globalEnabled && globalSetId === s.id ? '&#10003;' : ''}</span><span class="hl-pop-name">${escapeHtmlSafe(s.name)}</span><span class="hl-pop-cnt">${(s.rules || []).filter((r) => !r.isSection && r.enabled).length}</span>`;
        item.addEventListener('click', async () => {
          await setGlobalHighlightSet(s.id);
          closeHighlightPopover();
        });
        pop.appendChild(item);
      }

      if (activeTab) {
        const sep = document.createElement('div');
        sep.className = 'hl-pop-sep';
        pop.appendChild(sep);

        const secTab = document.createElement('div');
        secTab.className = 'hl-pop-section-label';
        secTab.textContent = `Current Tab (${activeTab.title || 'Terminal'})`;
        pop.appendChild(secTab);

        const tabSelect = document.createElement('select');
        tabSelect.className = 'hl-pop-select';
        tabSelect.innerHTML = '<option value="">Use Global Default</option><option value="none">Disable for this tab</option>'
          + sets.map((s) => `<option value="${escapeHtmlSafe(s.id)}">${escapeHtmlSafe(s.name)}</option>`).join('');
        tabSelect.value = activeTab.highlightSetId || '';
        tabSelect.addEventListener('change', () => {
          setActiveTabHighlightSet(tabSelect.value);
          closeHighlightPopover();
        });
        pop.appendChild(tabSelect);
      }

      const sep2 = document.createElement('div');
      sep2.className = 'hl-pop-sep';
      pop.appendChild(sep2);

      const manageBtn = document.createElement('button');
      manageBtn.type = 'button';
      manageBtn.className = 'hl-pop-manage-btn';
      manageBtn.innerHTML = '&#9998; Manage Highlight Rules...';
      manageBtn.addEventListener('click', () => {
        closeHighlightPopover();
        openHighlightModal();
      });
      pop.appendChild(manageBtn);

      pop.classList.remove('hidden');
      const rect = btn.getBoundingClientRect();
      const popW = 248;
      const left = Math.max(8, Math.min(window.innerWidth - popW - 8, rect.right - popW));
      pop.style.left = `${left}px`;
      pop.style.top = `${rect.bottom + 4}px`;
    }

    function getWorkingHighlightSet() {
      return hlModalState.workingSets.find((s) => s.id === hlModalState.selectedSetId) || hlModalState.workingSets[0] || null;
    }

    function setHighlightModalStatus(msg, isError = false) {
      const el = document.getElementById('hl-modal-status');
      if (!el) return;
      el.textContent = msg;
      el.classList.toggle('is-error', Boolean(isError));
    }

    function renderHighlightPreview() {
      const box = document.getElementById('hl-preview-box');
      const customInput = document.getElementById('hl-preview-custom-input');
      if (!box || !window.NovaXHighlight) return;
      const set = getWorkingHighlightSet();
      const compiled = set ? window.NovaXHighlight.compileRuleSet(set) : null;

      let text = '';
      if (hlModalState.previewSample === 'custom') {
        text = customInput ? customInput.value : hlModalState.customPreviewText;
      } else {
        text = window.NovaXHighlight.PREVIEW_SAMPLES[hlModalState.previewSample] || window.NovaXHighlight.PREVIEW_SAMPLES.ciscoBrief;
      }
      box.innerHTML = window.NovaXHighlight.renderPreviewHtml(text, compiled);

      // Also show count of invalid regexes if any
      const errCount = compiled ? Object.keys(compiled.errorsByRuleId || {}).length : 0;
      if (errCount > 0) {
        setHighlightModalStatus(`${errCount} rule(s) have invalid regex syntax (highlighted in red) and will be skipped.`, true);
      }
    }

    function renderHighlightSetList() {
      const listEl = document.getElementById('hl-set-list');
      if (!listEl) return;
      listEl.innerHTML = '';

      for (const s of hlModalState.workingSets) {
        const isSelected = s.id === hlModalState.selectedSetId;
        const isGlobal = s.id === hlModalState.stagedGlobalSetId;
        const activeCount = (s.rules || []).filter((r) => !r.isSection && r.enabled).length;

        const item = document.createElement('button');
        item.type = 'button';
        item.className = `hl-set-item${isSelected ? ' active' : ''}`;
        item.innerHTML = `
          <div class="hl-set-item-top">
            <span class="hl-set-name">${escapeHtmlSafe(s.name)}</span>
            ${isGlobal ? '<span class="hl-badge-global" title="Global Default">Default</span>' : ''}
          </div>
          <div class="hl-set-item-sub">
            <span>${activeCount} active rule${activeCount === 1 ? '' : 's'}</span>
            ${s.builtin ? '<span class="hl-badge-builtin">Preset</span>' : ''}
          </div>
        `;
        item.addEventListener('click', () => {
          hlModalState.selectedSetId = s.id;
          renderHighlightManager();
        });
        listEl.appendChild(item);
      }
    }

    function renderHighlightRulesList() {
      const listEl = document.getElementById('hl-rules-list');
      const titleEl = document.getElementById('hl-current-set-name');
      const badgeEl = document.getElementById('hl-rule-count-badge');
      const setGlobalBtn = document.getElementById('btn-hl-set-global');
      if (!listEl) return;

      const set = getWorkingHighlightSet();
      if (!set) {
        listEl.innerHTML = '<div class="hl-empty">No rule set selected.</div>';
        return;
      }

      if (titleEl) titleEl.textContent = set.name;
      const activeCount = set.rules.filter((r) => !r.isSection && r.enabled).length;
      const totalRules = set.rules.filter((r) => !r.isSection).length;
      if (badgeEl) badgeEl.textContent = `${activeCount}/${totalRules} active`;
      if (setGlobalBtn) {
        const isGlobal = set.id === hlModalState.stagedGlobalSetId;
        setGlobalBtn.textContent = isGlobal ? '✓ Global Default' : 'Set as Global Default';
        setGlobalBtn.disabled = isGlobal;
      }

      const compiled = window.NovaXHighlight ? window.NovaXHighlight.compileRuleSet(set) : { errorsByRuleId: {} };
      const q = (hlModalState.filterText || '').trim().toLowerCase();
      listEl.innerHTML = '';

      const visibleIndices = [];
      set.rules.forEach((rule, idx) => {
        if (!q) {
          visibleIndices.push(idx);
        } else {
          const hay = `${rule.pattern || ''} ${rule.label || ''}`.toLowerCase();
          if (hay.includes(q)) visibleIndices.push(idx);
        }
      });

      if (!visibleIndices.length) {
        listEl.innerHTML = `<div class="hl-empty">${q ? 'No rules match your filter.' : 'No rules yet. Click "+ Add Rule" to create one.'}</div>`;
        return;
      }

      for (const idx of visibleIndices) {
        const rule = set.rules[idx];
        const row = document.createElement('div');
        row.className = `hl-rule-row${rule.isSection ? ' is-section' : ''}${!rule.enabled && !rule.isSection ? ' is-disabled' : ''}`;

        if (rule.isSection) {
          row.innerHTML = `
            <span class="hl-col-en hl-sec-ico" title="Section / Comment Divider">&#128193;</span>
            <div class="hl-col-ord hl-ord-btns">
              <button type="button" class="hl-ord-btn" data-dir="-1" title="Move up" ${idx === 0 ? 'disabled' : ''}>&#9650;</button>
              <button type="button" class="hl-ord-btn" data-dir="1" title="Move down" ${idx === set.rules.length - 1 ? 'disabled' : ''}>&#9660;</button>
            </div>
            <input type="text" class="hl-pat-input hl-sec-input" value="${escapeHtmlSafe(rule.label || rule.pattern.replace(/^\[\*\]/, '').replace(/_/g, ' '))}" placeholder="Section / Group Title" />
            <span class="hl-sec-hint">Section divider (ignored by matcher)</span>
            <button type="button" class="hl-del-btn" title="Delete section">&times;</button>
          `;
          row.querySelector('.hl-sec-input')?.addEventListener('input', (e) => {
            rule.label = e.target.value;
            rule.pattern = `[*]${e.target.value.trim().replace(/\s+/g, '_')}`;
          });
        } else {
          const errMsg = compiled.errorsByRuleId?.[rule.id] || '';
          row.innerHTML = `
            <label class="hl-col-en hl-chk-wrap"><input type="checkbox" class="hl-en-chk" ${rule.enabled ? 'checked' : ''} /></label>
            <div class="hl-col-ord hl-ord-btns">
              <button type="button" class="hl-ord-btn" data-dir="-1" title="Move up (higher priority)" ${idx === 0 ? 'disabled' : ''}>&#9650;</button>
              <button type="button" class="hl-ord-btn" data-dir="1" title="Move down (lower priority)" ${idx === set.rules.length - 1 ? 'disabled' : ''}>&#9660;</button>
            </div>
            <div class="hl-col-pat hl-pat-wrap">
              <input type="text" class="hl-pat-input${errMsg ? ' invalid-regex' : ''}" value="${escapeHtmlSafe(rule.pattern)}" placeholder="Keyword or Regex pattern..." spellcheck="false" title="${errMsg ? escapeHtmlSafe(`Regex error: ${errMsg}`) : 'Keyword or Regex pattern'}" />
            </div>
            <div class="hl-col-opt hl-opt-btns">
              <button type="button" class="hl-tog-btn${rule.isRegex ? ' active' : ''}" data-opt="isRegex" title="Regular Expression (Regex)">.*</button>
              <button type="button" class="hl-tog-btn${!rule.caseInsensitive ? ' active' : ''}" data-opt="caseSensitive" title="Match Case (Case-Sensitive when active)">Aa</button>
              <button type="button" class="hl-tog-btn${rule.bold ? ' active' : ''}" data-opt="bold" title="Bold text"><b>B</b></button>
            </div>
            <div class="hl-col-clr hl-clr-wrap">
              <input type="color" class="hl-color-inp hl-fg-inp" value="${escapeHtmlSafe(rule.fg || '#38bdf8')}" title="Foreground text color" />
              <div class="hl-bg-wrap">
                <input type="color" class="hl-color-inp hl-bg-inp${rule.bg ? '' : ' is-none'}" value="${escapeHtmlSafe(rule.bg || '#1e293b')}" title="${rule.bg ? `Background: ${rule.bg}` : 'No background color (click to set)'}" />
                <button type="button" class="hl-bg-clear${rule.bg ? '' : ' hidden'}" title="Clear background color">&times;</button>
              </div>
            </div>
            <button type="button" class="hl-del-btn hl-col-act" title="Delete rule">&times;</button>
          `;

          row.querySelector('.hl-en-chk')?.addEventListener('change', (e) => {
            rule.enabled = e.target.checked;
            row.classList.toggle('is-disabled', !rule.enabled);
            renderHighlightSetList();
            renderHighlightPreview();
          });

          const patInp = row.querySelector('.hl-pat-input');
          patInp?.addEventListener('input', (e) => {
            rule.pattern = e.target.value;
            // Validate live without full DOM rebuild so cursor stays intact
            if (window.NovaXHighlight) {
              const check = window.NovaXHighlight.compileRuleSet({ ...set, rules: [rule] });
              const err = check.errorsByRuleId?.[rule.id] || '';
              patInp.classList.toggle('invalid-regex', Boolean(err));
              patInp.title = err ? `Regex error: ${err}` : 'Keyword or Regex pattern';
            }
            renderHighlightPreview();
          });

          row.querySelectorAll('.hl-tog-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
              const opt = btn.dataset.opt;
              if (opt === 'isRegex') {
                rule.isRegex = !rule.isRegex;
                btn.classList.toggle('active', rule.isRegex);
              } else if (opt === 'caseSensitive') {
                rule.caseInsensitive = !rule.caseInsensitive;
                btn.classList.toggle('active', !rule.caseInsensitive);
              } else if (opt === 'bold') {
                rule.bold = !rule.bold;
                btn.classList.toggle('active', rule.bold);
              }
              renderHighlightPreview();
            });
          });

          row.querySelector('.hl-fg-inp')?.addEventListener('input', (e) => {
            rule.fg = e.target.value;
            renderHighlightPreview();
          });

          const bgInp = row.querySelector('.hl-bg-inp');
          const bgClr = row.querySelector('.hl-bg-clear');
          bgInp?.addEventListener('input', (e) => {
            rule.bg = e.target.value;
            bgInp.classList.remove('is-none');
            bgInp.title = `Background: ${rule.bg}`;
            bgClr?.classList.remove('hidden');
            renderHighlightPreview();
          });
          bgClr?.addEventListener('click', () => {
            rule.bg = '';
            bgInp?.classList.add('is-none');
            if (bgInp) bgInp.title = 'No background color (click to set)';
            bgClr.classList.add('hidden');
            renderHighlightPreview();
          });
        }

        row.querySelectorAll('.hl-ord-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const dir = Number(btn.dataset.dir);
            const target = idx + dir;
            if (target < 0 || target >= set.rules.length) return;
            const [moved] = set.rules.splice(idx, 1);
            set.rules.splice(target, 0, moved);
            renderHighlightRulesList();
            renderHighlightPreview();
          });
        });

        row.querySelector('.hl-del-btn')?.addEventListener('click', () => {
          set.rules.splice(idx, 1);
          renderHighlightSetList();
          renderHighlightRulesList();
          renderHighlightPreview();
        });

        listEl.appendChild(row);
      }
    }

    function renderHighlightManager() {
      renderHighlightSetList();
      renderHighlightRulesList();
      renderHighlightPreview();
    }

    function openHighlightModal(initialSetId = '') {
      const modal = document.getElementById('highlight-modal');
      if (!modal) return;
      hlModalState.workingSets = JSON.parse(JSON.stringify(state.highlightRuleSets || []));
      if (!hlModalState.workingSets.length && window.NovaXHighlight) {
        hlModalState.workingSets = window.NovaXHighlight.getBuiltinRuleSets();
      }
      hlModalState.stagedGlobalSetId = state.settings?.activeHighlightSetId || hlModalState.workingSets[0]?.id || '';
      const activeTab = state.activeTabId && state.activeTabId !== HOME_TAB_ID ? getTab(state.activeTabId) : null;
      const preferredId = initialSetId || resolveHighlightSetIdForTab(activeTab) || hlModalState.stagedGlobalSetId || hlModalState.workingSets[0]?.id || '';
      hlModalState.selectedSetId = hlModalState.workingSets.some((s) => s.id === preferredId)
        ? preferredId
        : (hlModalState.workingSets[0]?.id || '');
      hlModalState.filterText = '';
      const filterInp = document.getElementById('hl-rule-filter');
      if (filterInp) filterInp.value = '';
      const customInp = document.getElementById('hl-preview-custom-input');
      if (customInp) customInp.value = hlModalState.customPreviewText;

      setHighlightModalStatus('Priority runs top-to-bottom (first match wins). Alternate screen apps (vim/htop) pause automatically.');
      renderHighlightManager();
      modal.classList.remove('hidden');
    }

    function closeHighlightModal() {
      document.getElementById('highlight-modal')?.classList.add('hidden');
    }

    let highlightEventsInitialized = false;
    function initHighlightUiEvents() {
      if (highlightEventsInitialized) return;
      highlightEventsInitialized = true;

      document.getElementById('btn-highlight-quick')?.addEventListener('click', (e) => {
        e.stopPropagation();
        openHighlightPopover();
      });

      document.addEventListener('click', (e) => {
        const pop = document.getElementById('highlight-popover');
        if (!pop || pop.classList.contains('hidden')) return;
        if (!pop.contains(e.target) && !document.getElementById('btn-highlight-quick')?.contains(e.target)) {
          closeHighlightPopover();
        }
      });

      document.getElementById('btn-open-highlight-manager')?.addEventListener('click', () => openHighlightModal());
      document.getElementById('btn-session-manage-highlights')?.addEventListener('click', () => {
        openHighlightModal(els.fieldHighlightSet?.value || '');
      });

      document.getElementById('btn-hl-close')?.addEventListener('click', closeHighlightModal);
      document.getElementById('btn-hl-cancel')?.addEventListener('click', closeHighlightModal);
      document.getElementById('highlight-modal')?.addEventListener('click', (e) => {
        if (e.target.id === 'highlight-modal') closeHighlightModal();
      });

      document.getElementById('hl-rule-filter')?.addEventListener('input', (e) => {
        hlModalState.filterText = e.target.value || '';
        renderHighlightRulesList();
      });

      document.getElementById('btn-hl-set-global')?.addEventListener('click', () => {
        const set = getWorkingHighlightSet();
        if (!set) return;
        hlModalState.stagedGlobalSetId = set.id;
        renderHighlightSetList();
        renderHighlightRulesList();
        setHighlightModalStatus(`"${set.name}" will be set as Global Default when you click Save & Apply.`);
      });

      document.getElementById('btn-hl-add-rule')?.addEventListener('click', () => {
        const set = getWorkingHighlightSet();
        if (!set || !window.NovaXHighlight) return;
        set.rules.push(window.NovaXHighlight.normalizeRule({
          enabled: true,
          isSection: false,
          pattern: '',
          isRegex: false,
          caseInsensitive: true,
          fg: '#38bdf8',
          bg: '',
          bold: false
        }, set.rules.length));
        hlModalState.filterText = '';
        const filterInp = document.getElementById('hl-rule-filter');
        if (filterInp) filterInp.value = '';
        renderHighlightSetList();
        renderHighlightRulesList();
        const listEl = document.getElementById('hl-rules-list');
        if (listEl) {
          listEl.scrollTop = listEl.scrollHeight;
          listEl.querySelector('.hl-rule-row:last-child .hl-pat-input')?.focus();
        }
      });

      document.getElementById('btn-hl-add-section')?.addEventListener('click', () => {
        const set = getWorkingHighlightSet();
        if (!set || !window.NovaXHighlight) return;
        set.rules.push(window.NovaXHighlight.normalizeRule({
          enabled: false,
          isSection: true,
          label: 'New Section',
          pattern: '[*]New_Section',
          isRegex: false,
          caseInsensitive: true,
          fg: '#94a3b8',
          bg: '',
          bold: false
        }, set.rules.length));
        renderHighlightRulesList();
        const listEl = document.getElementById('hl-rules-list');
        if (listEl) {
          listEl.scrollTop = listEl.scrollHeight;
          listEl.querySelector('.hl-rule-row:last-child .hl-sec-input')?.focus();
        }
      });

      document.getElementById('btn-hl-new-set')?.addEventListener('click', async () => {
        const name = await askInputModal({
          title: 'New Highlight Rule Set',
          label: 'Rule set name',
          defaultValue: 'Custom Rules',
          placeholder: 'e.g. Juniper / Firewall'
        });
        if (!name || !name.trim()) return;
        const newSet = window.NovaXHighlight.normalizeRuleSet({
          name: name.trim(),
          builtin: false,
          rules: []
        }, hlModalState.workingSets.length);
        hlModalState.workingSets.push(newSet);
        hlModalState.selectedSetId = newSet.id;
        renderHighlightManager();
      });

      document.getElementById('btn-hl-dup-set')?.addEventListener('click', () => {
        const set = getWorkingHighlightSet();
        if (!set) return;
        const copy = window.NovaXHighlight.normalizeRuleSet({
          ...JSON.parse(JSON.stringify(set)),
          id: '',
          name: `${set.name} (Copy)`,
          builtin: false
        }, hlModalState.workingSets.length);
        hlModalState.workingSets.push(copy);
        hlModalState.selectedSetId = copy.id;
        renderHighlightManager();
      });

      document.getElementById('btn-hl-ren-set')?.addEventListener('click', async () => {
        const set = getWorkingHighlightSet();
        if (!set) return;
        const nextName = await askInputModal({
          title: 'Rename Highlight Rule Set',
          label: 'New name',
          defaultValue: set.name,
          placeholder: 'Rule set name'
        });
        if (!nextName || !nextName.trim()) return;
        set.name = nextName.trim();
        renderHighlightSetList();
        renderHighlightRulesList();
      });

      document.getElementById('btn-hl-del-set')?.addEventListener('click', () => {
        if (hlModalState.workingSets.length <= 1) {
          setHighlightModalStatus('At least one rule set must remain.', true);
          return;
        }
        const idx = hlModalState.workingSets.findIndex((s) => s.id === hlModalState.selectedSetId);
        if (idx < 0) return;
        hlModalState.workingSets.splice(idx, 1);
        hlModalState.selectedSetId = hlModalState.workingSets[Math.max(0, idx - 1)].id;
        if (!hlModalState.workingSets.some((s) => s.id === hlModalState.stagedGlobalSetId)) {
          hlModalState.stagedGlobalSetId = hlModalState.selectedSetId;
        }
        renderHighlightManager();
      });

      document.getElementById('btn-hl-restore-defaults')?.addEventListener('click', () => {
        if (!window.NovaXHighlight) return;
        const builtins = window.NovaXHighlight.getBuiltinRuleSets();
        for (const b of builtins) {
          const existingIdx = hlModalState.workingSets.findIndex((s) => s.id === b.id);
          if (existingIdx >= 0) hlModalState.workingSets[existingIdx] = b;
          else hlModalState.workingSets.unshift(b);
        }
        hlModalState.selectedSetId = builtins[0].id;
        renderHighlightManager();
        setHighlightModalStatus('Restored built-in presets (Network / Cisco & Linux / Logs). Custom sets preserved.');
      });

      document.getElementById('btn-hl-import')?.addEventListener('click', async () => {
        const res = await window.mobaApi.highlights.importFile();
        if (!res || res.canceled) return;
        if (!res.ok) {
          setHighlightModalStatus(res.error || 'Import failed.', true);
          return;
        }
        const parsed = window.NovaXHighlight.parseHighlightImport(res.content, res.fileName);
        if (!parsed.ok || !parsed.ruleSets?.length) {
          setHighlightModalStatus(parsed.error || 'Unsupported file format.', true);
          return;
        }
        for (const imported of parsed.ruleSets) {
          hlModalState.workingSets.push(imported);
          hlModalState.selectedSetId = imported.id;
        }
        renderHighlightManager();
        setHighlightModalStatus(`Imported ${parsed.ruleSets.length} rule set(s) from ${res.fileName}. Click Save & Apply to persist.`);
      });

      document.getElementById('btn-hl-export-ini')?.addEventListener('click', async () => {
        const set = getWorkingHighlightSet();
        if (!set || !window.NovaXHighlight) return;
        const content = window.NovaXHighlight.serializeSecureCrtKeywordIni(set);
        const res = await window.mobaApi.highlights.exportFile({ defaultName: set.name, format: 'ini', content });
        if (res?.ok) setHighlightModalStatus(`Exported SecureCRT .ini to ${res.filePath}`);
        else if (res && !res.canceled) setHighlightModalStatus(res.error || 'Export failed.', true);
      });

      document.getElementById('btn-hl-export-json')?.addEventListener('click', async () => {
        const set = getWorkingHighlightSet();
        if (!set) return;
        const content = JSON.stringify({ format: 'novax-highlight-v1', ruleSets: [set] }, null, 2);
        const res = await window.mobaApi.highlights.exportFile({ defaultName: set.name, format: 'json', content });
        if (res?.ok) setHighlightModalStatus(`Exported NovaX .json to ${res.filePath}`);
        else if (res && !res.canceled) setHighlightModalStatus(res.error || 'Export failed.', true);
      });

      document.querySelectorAll('.hl-ptab').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('.hl-ptab').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          hlModalState.previewSample = btn.dataset.sample || 'ciscoBrief';
          const customInp = document.getElementById('hl-preview-custom-input');
          customInp?.classList.toggle('hidden', hlModalState.previewSample !== 'custom');
          renderHighlightPreview();
        });
      });

      document.getElementById('hl-preview-custom-input')?.addEventListener('input', (e) => {
        hlModalState.customPreviewText = e.target.value;
        renderHighlightPreview();
      });

      document.getElementById('btn-hl-save')?.addEventListener('click', async () => {
        state.highlightRuleSets = await window.mobaApi.highlights.save(hlModalState.workingSets);
        invalidateHighlightCache();
        const nextGlobalId = state.highlightRuleSets.some((s) => s.id === hlModalState.stagedGlobalSetId)
          ? hlModalState.stagedGlobalSetId
          : (state.highlightRuleSets[0]?.id || '');
        if (nextGlobalId && nextGlobalId !== state.settings?.activeHighlightSetId) {
          state.settings = await window.mobaApi.settings.save({
            ...state.settings,
            activeHighlightSetId: nextGlobalId
          });
        }
        populateHighlightDropdowns();
        updateHighlightQuickPill();
        closeHighlightModal();
        if (els.statusText) {
          els.statusText.textContent = 'Saved Custom Keyword Highlighting rules to NovaX.ini.';
        }
      });
    }

    return {
      invalidateHighlightCache,
      getCompiledHighlightSet,
      resolveHighlightSetIdForTab,
      populateSettingsHighlightSelect,
      populateSessionHighlightSelect,
      populateHighlightDropdowns,
      updateHighlightQuickPill,
      toggleGlobalHighlight,
      setGlobalHighlightSet,
      openHighlightModal,
      closeHighlightModal,
      initHighlightUiEvents
    };
  }

  global.NovaXHighlightUi = { create };
})(window);
