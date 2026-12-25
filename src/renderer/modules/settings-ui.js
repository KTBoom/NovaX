(function (global) {
  function create({
    state,
    els,
    getTab,
    escapeHtmlSafe,
    showConfirmModal,
    showToast,
    askInputModal,
    MXTCOLOR_KEYS,
    BUILTIN_COLOR_SCHEMES,
    MODERN_SCHEME_NAMES,
    DEFAULT_TERMINAL_COLORS,
    normalizeHexColor,
    normalizePaletteObj,
    palettesEqual,
    getGlobalPalette,
    applyGlobalUiSettings,
    populateSettingsHighlightSelect,
    updateHighlightQuickPill,
    updateMasterStatusText,
    openCredentialsModal
  }) {
    const termColorsUiState = {
      mode: 'global', // 'global' | 'session'
      baselineGlobalColors: null,
      workingColors: null,
      ansiSwatches: {}
    };

    let lastSyncedHomeForLog = '';
    const hostKeyPromptQueue = [];
    let activeHostKeyPrompt = null;

    function resetSettingsSearch() {
      const q = document.getElementById('cfg-search');
      if (q) q.value = '';
      document.querySelectorAll('#settings-modal .cfg-hide').forEach((el) => el.classList.remove('cfg-hide'));
      document.querySelectorAll('#settings-modal .cfg-panel').forEach((p) => p.classList.remove('cfg-show'));
      document.getElementById('cfg-noresult')?.classList.add('hidden');
    }

    function filterSettings(query) {
      const q = String(query || '').trim().toLowerCase();
      if (!q) {
        resetSettingsSearch();
        selectSettingsTab(state.settingsTab || 'general');
        return;
      }
      let hits = 0;
      document.querySelectorAll('#settings-modal .cfg-panel').forEach((panel) => {
        panel.classList.add('cfg-show');
        panel.querySelectorAll('.cfg-row').forEach((row) => {
          const hit = `${row.dataset.k || ''} ${row.textContent}`.toLowerCase().includes(q);
          row.classList.toggle('cfg-hide', !hit);
          if (hit) hits += 1;
        });
        panel.querySelectorAll('.cfg-card').forEach((card) => {
          card.classList.toggle('cfg-hide', !card.querySelector('.cfg-row:not(.cfg-hide)'));
        });
        panel.querySelectorAll('.cfg-linkcards, .cfg-secbar').forEach((el) => el.classList.add('cfg-hide'));
      });
      document.querySelectorAll('#settings-modal [data-settings-tab]').forEach((b) => b.classList.remove('active'));
      document.getElementById('cfg-noresult')?.classList.toggle('hidden', hits > 0);
    }

    function selectSettingsTab(target = 'general') {
      resetSettingsSearch();
      state.settingsTab = target;
      document.querySelectorAll('#settings-modal [data-settings-tab]').forEach((b) => {
        b.classList.toggle('active', b.dataset.settingsTab === target);
      });
      document.querySelectorAll('#settings-modal .wiz-subpanel').forEach((p) => {
        p.classList.toggle('active', p.id === `settings-panel-${target}`);
      });
    }

    function populateSchemeDropdownElement(selectEl, selectedValue = 'Current global color theme') {
      if (!selectEl) return;
      const fixedNames = [
        'Current global color theme',
        ...Object.keys(BUILTIN_COLOR_SCHEMES),
        'Custom color theme'
      ];
      const customNames = Object.keys(state.settings?.customColorThemes || {})
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
      const all = [...fixedNames, ...customNames];
      selectEl.innerHTML = '';
      for (const name of all) {
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        selectEl.appendChild(opt);
      }
      const normalizedSelected = (!selectedValue || selectedValue === 'dark')
        ? 'Current global color theme'
        : selectedValue;
      if (all.includes(normalizedSelected)) {
        selectEl.value = normalizedSelected;
      } else {
        selectEl.value = 'Current global color theme';
      }
    }

    function populateSessionSchemeSelect(selectedValue = 'Current global color theme') {
      populateSchemeDropdownElement(els.fieldScheme, selectedValue);
    }

    function ensureAnsiSwatchesRendered() {
      const strip = document.getElementById('tc-ansi-strip');
      if (!strip || strip.children.length === 16) return;
      strip.innerHTML = '';
      const ansiKeys = MXTCOLOR_KEYS.slice(0, 16);
      for (const key of ansiKeys) {
        const label = document.createElement('label');
        label.className = 'tc-ansi-item';
        label.dataset.novaxHint = key;

        const inp = document.createElement('input');
        inp.type = 'color';
        inp.className = 'tc-native-color';
        inp.dataset.colorKey = key;

        const sw = document.createElement('span');
        sw.className = 'tc-swatch';

        inp.addEventListener('input', () => {
          handleIndividualColorPick(key, inp.value);
        });

        label.appendChild(inp);
        label.appendChild(sw);
        strip.appendChild(label);
        termColorsUiState.ansiSwatches[key] = { inp, sw };
      }
    }

    function renderTermColorsPreview() {
      const prev = document.getElementById('tc-live-preview');
      const nameEl = document.getElementById('tc-preview-name');
      if (!prev) return;
      const c = termColorsUiState.workingColors || DEFAULT_TERMINAL_COLORS;
      const sel = document.getElementById('tc-scheme-select');
      const curType = document.getElementById('tc-cursor-type')?.value || 'block';
      const boldAsBright = document.getElementById('tc-bold-bright')?.checked !== false;

      if (nameEl && sel) {
        nameEl.textContent = `Preview — ${sel.value || 'Custom color theme'}`;
      }
      prev.style.backgroundColor = c.BackgroundColour;
      prev.style.color = c.ForegroundColour;

      const isBlink = curType.startsWith('blinking_');
      const shapeCls = curType.includes('underline')
        ? 'tc-cur-underline'
        : curType.includes('line')
          ? 'tc-cur-line'
          : 'tc-cur-block';
      const curSpan = `<span class="${shapeCls} ${isBlink ? 'tc-cur-blink' : ''}" style="background:${c.CursorColour}"></span>`;
      const gCol = boldAsBright ? c.BoldGreen : c.Green;
      const bCol = boldAsBright ? c.BoldBlue : c.Blue;
      const yCol = boldAsBright ? c.BoldYellow : c.Yellow;
      const rCol = boldAsBright ? c.BoldRed : c.Red;
      const cCol = boldAsBright ? c.BoldCyan : c.Cyan;
      const fw = boldAsBright ? '700' : '600';

      prev.innerHTML = [
        `<span style="color:${gCol};font-weight:${fw}">root@prod-zbx01</span>:<span style="color:${bCol};font-weight:${fw}">/var/log</span># ls -la`,
        `drwxr-xr-x  4 root root  4096 Nov 28 13:45 <span style="color:${bCol};font-weight:${fw}">zabbix/</span>`,
        `-rw-r--r--  1 root root 18420 Nov 28 13:42 <span style="color:${cCol}">nginx.conf</span>`,
        `-rwxr-xr-x  1 root root  2048 Nov 28 12:10 <span style="color:${gCol}">deploy.sh*</span>`,
        `[<span style="color:${gCol};font-weight:${fw}">OK</span>] Service zabbix-agent2 active (10.251.63.115)`,
        `[<span style="color:${yCol};font-weight:${fw}">WARN</span>] Disk /var/log usage at 78%   [<span style="color:${rCol};font-weight:${fw}">ERROR</span>] 1 failed unit`,
        `<span style="color:${gCol};font-weight:${fw}">root@prod-zbx01</span>:<span style="color:${bCol};font-weight:${fw}">/var/log</span># systemctl status zabbix ${curSpan}`
      ].join('\n');
    }

    function renderTermColorsGallery() {
      const gallery = document.getElementById('tc-theme-gallery');
      const sel = document.getElementById('tc-scheme-select');
      if (!gallery || !sel) return;
      const activeVal = sel.value;
      gallery.innerHTML = '';

      const addGroup = (title, items) => {
        if (!items.length) return;
        const hdr = document.createElement('div');
        hdr.className = 'tc-gal-group';
        hdr.textContent = title;
        gallery.appendChild(hdr);

        for (const { name, pal } of items) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `tc-gal-item ${name === activeVal ? 'active' : ''}`;
          btn.innerHTML = `
            <span class="tc-gal-name"></span>
            <span class="tc-gal-dots" style="background:${pal.BackgroundColour}">
              <span class="tc-gal-dot" style="background:${pal.BoldRed || pal.Red}"></span>
              <span class="tc-gal-dot" style="background:${pal.BoldGreen || pal.Green}"></span>
              <span class="tc-gal-dot" style="background:${pal.BoldBlue || pal.Blue}"></span>
            </span>
          `;
          btn.querySelector('.tc-gal-name').textContent = name;
          btn.addEventListener('click', () => {
            sel.value = name;
            sel.dispatchEvent(new Event('change'));
          });
          gallery.appendChild(btn);
        }
      };

      if (termColorsUiState.mode === 'session') {
        addGroup('Global', [{ name: 'Current global color theme', pal: termColorsUiState.baselineGlobalColors || getGlobalPalette() }]);
      }

      const modernSet = new Set(MODERN_SCHEME_NAMES);
      const classicItems = Object.entries(BUILTIN_COLOR_SCHEMES)
        .filter(([k]) => !modernSet.has(k))
        .map(([name, pal]) => ({ name, pal }));
      const modernItems = MODERN_SCHEME_NAMES
        .filter((k) => BUILTIN_COLOR_SCHEMES[k])
        .map((name) => ({ name, pal: BUILTIN_COLOR_SCHEMES[name] }));
      const customItems = Object.entries(state.settings?.customColorThemes || {})
        .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
        .map(([name, pal]) => ({ name, pal: normalizePaletteObj(pal) }));

      addGroup('Built-in (9 themes)', classicItems);
      addGroup('Modern Dev (5 themes)', modernItems);
      if (customItems.length) {
        addGroup('Custom themes', customItems);
      }
      if (activeVal === 'Custom color theme') {
        addGroup('Unsaved', [{ name: 'Custom color theme', pal: termColorsUiState.workingColors || getGlobalPalette() }]);
      }
    }

    function syncTermColorsSwatches() {
      const c = termColorsUiState.workingColors || DEFAULT_TERMINAL_COLORS;
      const bgInp = document.getElementById('tc-col-bg');
      const bgSw = document.getElementById('tc-swatch-bg');
      const fgInp = document.getElementById('tc-col-fg');
      const fgSw = document.getElementById('tc-swatch-fg');
      const curInp = document.getElementById('tc-col-cursor');
      const curSw = document.getElementById('tc-swatch-cursor');

      if (bgInp) bgInp.value = c.BackgroundColour;
      if (bgSw) bgSw.style.backgroundColor = c.BackgroundColour;
      if (fgInp) fgInp.value = c.ForegroundColour;
      if (fgSw) fgSw.style.backgroundColor = c.ForegroundColour;
      if (curInp) curInp.value = c.CursorColour;
      if (curSw) curSw.style.backgroundColor = c.CursorColour;

      for (const key of MXTCOLOR_KEYS.slice(0, 16)) {
        const ref = termColorsUiState.ansiSwatches[key];
        if (ref) {
          ref.inp.value = c[key];
          ref.sw.style.backgroundColor = c[key];
        }
      }
      renderTermColorsPreview();
    }

    function findMatchingNamedScheme(pal) {
      for (const [name, schemePal] of Object.entries(BUILTIN_COLOR_SCHEMES)) {
        if (palettesEqual(pal, schemePal)) return name;
      }
      const customs = state.settings?.customColorThemes || {};
      for (const [name, schemePal] of Object.entries(customs)) {
        if (palettesEqual(pal, schemePal)) return name;
      }
      return null;
    }

    function updateTermColorsThemeButtons() {
      const sel = document.getElementById('tc-scheme-select');
      const btnRename = document.getElementById('btn-tc-rename-theme');
      const btnDel = document.getElementById('btn-tc-del-theme');
      if (!sel || !btnRename || !btnDel) return;

      const val = sel.value;
      const customs = state.settings?.customColorThemes || {};
      const isSavedCustom = Boolean(customs[val]);

      if (val === 'Custom color theme') {
        btnRename.disabled = false;
        btnDel.disabled = true;
      } else if (val === 'Current global color theme') {
        const matchesKnown = Boolean(findMatchingNamedScheme(termColorsUiState.workingColors));
        btnRename.disabled = matchesKnown;
        btnDel.disabled = true;
      } else if (isSavedCustom) {
        btnRename.disabled = false;
        btnDel.disabled = false;
      } else {
        btnRename.disabled = true;
        btnDel.disabled = true;
      }
      renderTermColorsGallery();
      renderTermColorsPreview();
    }

    function handleIndividualColorPick(key, hexVal) {
      if (!termColorsUiState.workingColors) return;
      termColorsUiState.workingColors[key] = normalizeHexColor(hexVal, termColorsUiState.workingColors[key]);
      syncTermColorsSwatches();

      const sel = document.getElementById('tc-scheme-select');
      if (sel) {
        const match = findMatchingNamedScheme(termColorsUiState.workingColors);
        sel.value = match || 'Custom color theme';
      }
      updateTermColorsThemeButtons();
    }

    function hideMobaHintPopup() {
      document.getElementById('moba-hint-popup')?.classList.add('hidden');
    }

    function openTermColorsModal(mode = 'global') {
      ensureAnsiSwatchesRendered();
      termColorsUiState.mode = mode;

      const globalSnap = normalizePaletteObj(state.stagedTerminalColors || state.settings?.terminalColors || DEFAULT_TERMINAL_COLORS);
      termColorsUiState.baselineGlobalColors = { ...globalSnap };

      const savedGlobalScheme = state.stagedColorScheme || state.settings?.colorScheme || '';
      let initialScheme = (savedGlobalScheme && savedGlobalScheme !== 'dark')
        ? savedGlobalScheme
        : (findMatchingNamedScheme(globalSnap) || 'Dark background / Light text');
      let startColors = { ...globalSnap };
      let startCursorType = state.stagedCursorType || state.settings?.cursorType || 'block';
      let startBold = state.stagedBoldAsBright !== undefined
        ? Boolean(state.stagedBoldAsBright)
        : (state.settings?.boldAsBright !== false);

      if (mode === 'session') {
        const sessScheme = els.fieldScheme?.value || 'Current global color theme';
        initialScheme = sessScheme;
        if (state.editingSessionCustomColors) {
          startColors = { ...state.editingSessionCustomColors };
        } else if (BUILTIN_COLOR_SCHEMES[sessScheme]) {
          startColors = normalizePaletteObj(BUILTIN_COLOR_SCHEMES[sessScheme]);
        } else if (state.settings?.customColorThemes?.[sessScheme]) {
          startColors = normalizePaletteObj(state.settings.customColorThemes[sessScheme]);
        }
        if (state.editingSessionCursorType) {
          startCursorType = state.editingSessionCursorType;
        } else if (els.fieldCursorBlink) {
          startCursorType = els.fieldCursorBlink.checked ? 'blinking_block' : 'block';
        }
        if (state.editingSessionBoldAsBright !== undefined) {
          startBold = Boolean(state.editingSessionBoldAsBright);
        }
      }

      termColorsUiState.workingColors = { ...startColors };
      const sel = document.getElementById('tc-scheme-select');
      populateSchemeDropdownElement(sel, initialScheme);

      const curSel = document.getElementById('tc-cursor-type');
      if (curSel) curSel.value = startCursorType;

      const boldChk = document.getElementById('tc-bold-bright');
      if (boldChk) boldChk.checked = startBold;

      syncTermColorsSwatches();
      updateTermColorsThemeButtons();
      hideMobaHintPopup();
      document.getElementById('term-colors-modal')?.classList.remove('hidden');
    }

    function closeTermColorsModal() {
      hideMobaHintPopup();
      document.getElementById('term-colors-modal')?.classList.add('hidden');
    }

    function maybeSyncLogDirWithHome(nextHomeDir) {
      const cleanHome = String(nextHomeDir || '').trim().replace(/[\\/]+$/, '');
      const logInp = document.getElementById('set-log-dir');
      if (!cleanHome || !logInp) return;
      const curLog = logInp.value.trim();
      const prevDefault = lastSyncedHomeForLog ? `${lastSyncedHomeForLog}\\NovaX_Logs` : '';
      if (!curLog || (prevDefault && curLog.toLowerCase() === prevDefault.toLowerCase())) {
        logInp.value = `${cleanHome}\\NovaX_Logs`;
      }
      lastSyncedHomeForLog = cleanHome;
    }

    async function renderKnownHostsTable() {
      const tbody = document.getElementById('kh-tbody');
      const countLbl = document.getElementById('kh-count-label');
      const clearBtn = document.getElementById('btn-kh-clear-all');
      if (!tbody) return;
      try {
        const list = await window.mobaApi.knownHosts.list();
        if (countLbl) {
          countLbl.textContent = `${list.length} trusted host${list.length === 1 ? '' : 's'} saved in NovaX.ini`;
        }
        if (clearBtn) clearBtn.disabled = list.length === 0;
        tbody.innerHTML = '';
        if (!list.length) {
          tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#71717a;padding:12px">No trusted SSH host keys saved yet.</td></tr>';
          return;
        }
        for (const item of list) {
          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td></td>
            <td></td>
            <td class="kh-fp-cell"></td>
            <td style="text-align:right"><button type="button" class="icon-action btn-kh-del" title="Remove host key">x</button></td>
          `;
          tr.children[0].textContent = `${item.host}:${item.port || 22}`;
          tr.children[1].textContent = item.keyType || 'ssh';
          tr.children[2].textContent = item.fingerprint || '';
          tr.children[2].title = item.fingerprint || '';
          tr.querySelector('.btn-kh-del').addEventListener('click', async () => {
            await window.mobaApi.knownHosts.delete(item.id);
            renderKnownHostsTable();
          });
          tbody.appendChild(tr);
        }
      } catch {}
    }

    function processNextHostKeyPrompt() {
      if (activeHostKeyPrompt || hostKeyPromptQueue.length === 0) return;
      const req = hostKeyPromptQueue.shift();
      activeHostKeyPrompt = req;

      const modal = document.getElementById('hostkey-modal');
      const dialogEl = document.getElementById('hostkey-dialog');
      const icoEl = document.getElementById('hk-header-ico');
      const titleEl = document.getElementById('hk-title');
      const bannerEl = document.getElementById('hk-banner');
      const hostEl = document.getElementById('hk-host');
      const typeEl = document.getElementById('hk-keytype');
      const shaEl = document.getElementById('hk-sha256');
      const md5El = document.getElementById('hk-md5');
      const prevRow = document.getElementById('hk-prev-row');
      const prevShaEl = document.getElementById('hk-prev-sha256');
      const btnSave = document.getElementById('btn-hk-save');
      const btnReject = document.getElementById('btn-hk-reject');
      if (!modal || !dialogEl) {
        window.mobaApi.knownHosts.respondHostKey(req.requestId, 'reject');
        activeHostKeyPrompt = null;
        processNextHostKeyPrompt();
        return;
      }

      const isChanged = req.status === 'changed';
      dialogEl.classList.toggle('changed-warning', isChanged);
      if (icoEl) {
        icoEl.innerHTML = isChanged
          ? '<span style="color:#ef4444">&#9888;</span>'
          : '<span style="color:#38bdf8">&#128737;</span>';
      }
      if (titleEl) {
        titleEl.textContent = isChanged
          ? 'WARNING: SSH Host Key Has Changed!'
          : 'Verify Unknown SSH Host Key';
      }
      if (bannerEl) {
        const safeHost = escapeHtmlSafe(req.host);
        const safePort = escapeHtmlSafe(req.port);
        bannerEl.innerHTML = isChanged
          ? `<b>REMOTE HOST IDENTIFICATION HAS CHANGED!</b><br>The host key for <b>${safeHost}:${safePort}</b> does not match the saved key. This could indicate a Man-in-the-Middle attack, or the server was rebuilt/reinstalled.`
          : `The authenticity of host <b>${safeHost}:${safePort}</b> cannot be established yet.<br>Verify the fingerprint below before trusting this server.`;
      }
      if (hostEl) hostEl.textContent = `${req.host}:${req.port}`;
      if (typeEl) typeEl.textContent = req.keyType || 'unknown';
      if (shaEl) shaEl.textContent = req.fingerprint || '';
      if (md5El) md5El.textContent = req.md5 || '';
      if (prevRow) prevRow.classList.toggle('hidden', !isChanged);
      if (prevShaEl) prevShaEl.textContent = req.previousFingerprint || '';
      if (btnSave) {
        btnSave.textContent = isChanged ? 'Update & Connect' : '✔ Accept & Save';
        btnSave.classList.toggle('primary', !isChanged);
      }
      if (btnReject) {
        btnReject.classList.toggle('primary', isChanged);
      }
      modal.classList.remove('hidden');
      setTimeout(() => {
        if (isChanged) btnReject?.focus();
        else btnSave?.focus();
      }, 0);
    }

    function resolveActiveHostKeyPrompt(decision) {
      if (!activeHostKeyPrompt) return;
      const req = activeHostKeyPrompt;
      activeHostKeyPrompt = null;
      document.getElementById('hostkey-modal')?.classList.add('hidden');
      window.mobaApi.knownHosts.respondHostKey(req.requestId, decision);
      if (hostKeyPromptQueue.length > 0) {
        processNextHostKeyPrompt();
      } else {
        getTab(state.activeTabId)?.term?.focus();
      }
    }

    function handleHostKeyKeydown(e) {
      if (!activeHostKeyPrompt) return false;
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        const focusedId = document.activeElement?.id || '';
        if (focusedId === 'btn-hk-once') resolveActiveHostKeyPrompt('accept-once');
        else if (focusedId === 'btn-hk-reject') resolveActiveHostKeyPrompt('reject');
        else if (focusedId === 'btn-hk-save') resolveActiveHostKeyPrompt('accept-save');
        else resolveActiveHostKeyPrompt(activeHostKeyPrompt.status === 'changed' ? 'reject' : 'accept-save');
        return true;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        resolveActiveHostKeyPrompt('reject');
        return true;
      }
      return false;
    }

    function openSettingsModal() {
      const s = state.settings || {};
      state.stagedTerminalColors = normalizePaletteObj(s.terminalColors || DEFAULT_TERMINAL_COLORS);
      state.stagedCursorType = s.cursorType || 'block';
      state.stagedBoldAsBright = s.boldAsBright !== false;
      state.stagedColorScheme = s.colorScheme || 'Dark background / Light text';
      lastSyncedHomeForLog = String(s.terminalHomeDir || '').trim().replace(/[\\/]+$/, '');
      const setHomeDir = document.getElementById('set-home-dir');
      const setTextEditor = document.getElementById('set-text-editor');
      const setShell = document.getElementById('set-default-shell');
      const setHlEnabled = document.getElementById('set-highlight-enabled');
      const setHlSet = document.getElementById('set-highlight-set');
      const setScrollback = document.getElementById('set-scrollback');
      if (setScrollback) setScrollback.value = Math.min(200000, Math.max(100, Number(s.scrollback) || 5000));
      const setWebgl = document.getElementById('set-terminal-webgl');
      if (setWebgl) setWebgl.checked = s.terminalWebgl !== false;
      const setAutoLock = document.getElementById('set-master-autolock');
      if (setAutoLock) {
        const mins = s.masterAutoLockMinutes !== undefined ? Number(s.masterAutoLockMinutes) : 15;
        setAutoLock.value = String([0, 5, 15, 30, 60].includes(mins) ? mins : 15);
      }
      const setPasteRight = document.getElementById('set-paste-rightclick');
      const setPasteWarn = document.getElementById('set-paste-warn-multiline');
      const setClosePrompt = document.getElementById('set-close-prompt');
      const setLogEnabled = document.getElementById('set-log-enabled');
      const setLogDir = document.getElementById('set-log-dir');
      const setLogFile = document.getElementById('set-log-filename');
      const setLogType = document.getElementById('set-log-type');
      const setBksp = document.getElementById('set-backspace-ctrlh');
      const setWinPath = document.getElementById('set-use-win-path');
      const setPromptType = document.getElementById('set-prompt-type');
      const setSshBrowser = document.getElementById('set-ssh-enable-browser');
      const setSshAutoSwitch = document.getElementById('set-ssh-auto-switch-browser');
      const setSshMon = document.getElementById('set-ssh-remote-monitoring');
      const setSshDates = document.getElementById('set-ssh-preserve-dates');
      const setFollow = document.getElementById('set-follow-folder');
      const setSshLogin = document.getElementById('set-ssh-default-login');
      const setSshComp = document.getElementById('set-ssh-compression');
      const setSshKeepalive = document.getElementById('set-ssh-keepalive');
      const setSshBanner = document.getElementById('set-ssh-banner');
      if (setHomeDir) setHomeDir.value = s.terminalHomeDir || '';
      if (setTextEditor) setTextEditor.value = s.defaultTextEditor || '<NovaX Text Editor>';
      if (setShell) {
        const shells = Array.isArray(state.localShells) && state.localShells.length
          ? state.localShells
          : [
              { id: 'powershell', name: 'Windows PowerShell', shell: 'powershell.exe' },
              { id: 'cmd', name: 'Command Prompt', shell: 'cmd.exe' }
            ];
        const savedShell = s.defaultShell || 'powershell.exe';
        setShell.innerHTML = '';
        for (const item of shells) {
          const opt = document.createElement('option');
          opt.value = item.shell;
          opt.textContent = item.name;
          setShell.appendChild(opt);
        }
        if (savedShell && !shells.some((item) => String(item.shell).toLowerCase() === String(savedShell).toLowerCase())) {
          const customOpt = document.createElement('option');
          customOpt.value = savedShell;
          customOpt.textContent = savedShell;
          setShell.appendChild(customOpt);
        }
        setShell.value = savedShell;
      }
      if (setHlEnabled) setHlEnabled.checked = s.highlightEnabled !== false;
      populateSettingsHighlightSelect(s.activeHighlightSetId || '');
      if (setHlSet && s.activeHighlightSetId) setHlSet.value = s.activeHighlightSetId;
      if (setPasteRight) setPasteRight.checked = s.pasteRightClick !== false;
      if (setPasteWarn) setPasteWarn.checked = s.pasteWarnMultiline !== false;
      if (setClosePrompt) setClosePrompt.checked = Boolean(s.closePrompt);
      if (setLogEnabled) setLogEnabled.checked = s.logTerminalOutput !== false;
      if (setLogDir) setLogDir.value = s.logDirectory || (s.terminalHomeDir ? `${String(s.terminalHomeDir).replace(/[\\/]+$/, '')}\\NovaX_Logs` : '');
      if (setLogFile) setLogFile.value = s.logFilename || '<default>';
      if (setLogType) setLogType.value = s.logType || 'printable';
      if (setBksp) setBksp.checked = Boolean(s.backspaceCtrlH);
      if (setWinPath) setWinPath.checked = s.useWindowsPath !== false;
      if (setPromptType) {
        setPromptType.value = s.promptType === 'classic' ? 'standard' : (s.promptType || 'standard');
      }
      if (setSshBrowser) setSshBrowser.checked = Boolean(s.sshEnableBrowser);
      if (setSshAutoSwitch) setSshAutoSwitch.checked = s.sshAutoSwitchBrowser !== false;
      if (setSshMon) setSshMon.checked = s.sshRemoteMonitoring !== false;
      if (setSshDates) setSshDates.checked = s.sshPreserveDates !== false;
      if (setFollow) setFollow.checked = s.followFolder !== false;
      if (setSshLogin) setSshLogin.value = s.sshDefaultLogin || '';
      if (setSshComp) setSshComp.checked = Boolean(s.sshCompression);
      if (setSshKeepalive) setSshKeepalive.checked = s.sshKeepalive !== false;
      if (setSshBanner) setSshBanner.checked = s.sshDisplayBanner !== false;
      document.getElementById('term-drawer-pastewarn')?.classList.add('hidden');
      document.getElementById('btn-term-paste-warn')?.classList.remove('active');
      updateMasterStatusText();
      renderKnownHostsTable();
      selectSettingsTab('general');
      els.settingsModal?.classList.remove('hidden');
    }

    function closeSettingsModal() {
      document.getElementById('log-filename-tooltip')?.classList.add('hidden');
      hideMobaHintPopup();
      els.settingsModal?.classList.add('hidden');
    }

    function initSettingsEvents() {
      document.getElementById('btn-settings')?.addEventListener('click', openSettingsModal);
      document.getElementById('btn-settings-close')?.addEventListener('click', closeSettingsModal);
      document.getElementById('btn-settings-cancel')?.addEventListener('click', closeSettingsModal);
      document.getElementById('cfg-search')?.addEventListener('input', (e) => {
        filterSettings(e.target.value);
      });
      document.querySelectorAll('#settings-modal [data-settings-tab]').forEach((btn) => {
        btn.addEventListener('click', () => selectSettingsTab(btn.dataset.settingsTab));
      });
      document.getElementById('btn-set-open-creds')?.addEventListener('click', () => {
        closeSettingsModal();
        openCredentialsModal('credential');
      });
      document.getElementById('btn-set-win-login')?.addEventListener('click', () => {
        const inp = document.getElementById('set-ssh-default-login');
        if (inp) inp.value = '<Same as Windows login>';
      });
      document.getElementById('btn-set-open-creds-sec')?.addEventListener('click', () => {
        closeSettingsModal();
        openCredentialsModal('credential');
      });
      document.getElementById('btn-kh-clear-all')?.addEventListener('click', async () => {
        const ok = await showConfirmModal({
          title: 'Clear Trusted Host Keys',
          message: 'Remove all saved SSH host keys (known_hosts)?',
          confirmText: 'Remove All',
          danger: true
        });
        if (!ok) return;
        await window.mobaApi.knownHosts.deleteAll();
        renderKnownHostsTable();
      });
      document.getElementById('btn-hk-save')?.addEventListener('click', () => resolveActiveHostKeyPrompt('accept-save'));
      document.getElementById('btn-hk-once')?.addEventListener('click', () => resolveActiveHostKeyPrompt('accept-once'));
      document.getElementById('btn-hk-reject')?.addEventListener('click', () => resolveActiveHostKeyPrompt('reject'));
      document.getElementById('btn-hk-close')?.addEventListener('click', () => resolveActiveHostKeyPrompt('reject'));
      window.mobaApi.knownHosts?.onHostKeyPrompt((payload) => {
        hostKeyPromptQueue.push(payload);
        processNextHostKeyPrompt();
      });
      document.getElementById('btn-term-paste-warn')?.addEventListener('click', () => {
        const d = document.getElementById('term-drawer-pastewarn');
        const b = document.getElementById('btn-term-paste-warn');
        if (!d) return;
        const willOpen = d.classList.contains('hidden');
        d.classList.toggle('hidden', !willOpen);
        b?.classList.toggle('active', willOpen);
      });
      document.getElementById('set-home-dir')?.addEventListener('change', (e) => {
        maybeSyncLogDirWithHome(e.target.value);
      });
      document.getElementById('btn-set-browse-home')?.addEventListener('click', async () => {
        const picked = await window.mobaApi.dialog.pickFile({
          title: 'Select Terminal Home Directory',
          properties: ['openDirectory']
        });
        if (picked) {
          const inp = document.getElementById('set-home-dir');
          if (inp) inp.value = picked;
          maybeSyncLogDirWithHome(picked);
        }
      });
      document.getElementById('btn-set-browse-editor')?.addEventListener('click', async () => {
        const picked = await window.mobaApi.dialog.pickFile({
          title: 'Select Default Text Editor Program',
          properties: ['openFile'],
          filters: [
            { name: 'Executable Programs (*.exe, *.cmd, *.bat)', extensions: ['exe', 'cmd', 'bat'] },
            { name: 'All Files (*.*)', extensions: ['*'] }
          ]
        });
        if (picked) {
          const inp = document.getElementById('set-text-editor');
          if (inp) inp.value = picked;
        }
      });
      document.getElementById('btn-set-reset-editor')?.addEventListener('click', () => {
        const inp = document.getElementById('set-text-editor');
        if (inp) inp.value = '<NovaX Text Editor>';
      });
      document.getElementById('btn-set-browse-log')?.addEventListener('click', async () => {
        const picked = await window.mobaApi.dialog.pickFile({
          title: 'Select Terminal Log Directory',
          properties: ['openDirectory']
        });
        if (picked) {
          const inp = document.getElementById('set-log-dir');
          if (inp) inp.value = picked;
        }
      });

      const logNameInput = document.getElementById('set-log-filename');
      const logNameTooltip = document.getElementById('log-filename-tooltip');
      const showLogNameTooltip = () => {
        hideMobaHintPopup();
        logNameTooltip?.classList.remove('hidden');
      };
      logNameInput?.addEventListener('focus', () => {
        if (logNameInput.value.trim() === '<default>') {
          logNameInput.value = '';
        }
        showLogNameTooltip();
      });
      logNameInput?.addEventListener('input', showLogNameTooltip);
      logNameInput?.addEventListener('click', showLogNameTooltip);
      logNameInput?.addEventListener('blur', () => {
        if (!logNameInput.value.trim()) {
          logNameInput.value = '<default>';
        }
        logNameTooltip?.classList.add('hidden');
      });
      logNameTooltip?.addEventListener('mousedown', (e) => {
        e.preventDefault();
      });
      document.getElementById('btn-set-reset-logname')?.addEventListener('click', () => {
        if (logNameInput) {
          logNameInput.value = '<default>';
          logNameTooltip?.classList.add('hidden');
        }
      });

      const hintPopup = document.getElementById('moba-hint-popup');
      let activeHintEl = null;
      const positionHintPopup = (clientX, clientY) => {
        if (!hintPopup || hintPopup.classList.contains('hidden')) return;
        const pad = 8;
        const rect = hintPopup.getBoundingClientRect();
        let left = clientX + 2;
        let top = clientY + 22;
        if (left + rect.width + pad > window.innerWidth) {
          left = Math.max(pad, window.innerWidth - rect.width - pad);
        }
        if (top + rect.height + pad > window.innerHeight) {
          top = Math.max(pad, clientY - rect.height - 10);
        }
        hintPopup.style.left = `${left}px`;
        hintPopup.style.top = `${top}px`;
      };
      document.addEventListener('mouseover', (e) => {
        if (!hintPopup) return;
        const target = e.target.closest?.('[data-novax-hint]');
        if (!target || !target.dataset.novaxHint) {
          activeHintEl = null;
          hintPopup.classList.add('hidden');
          return;
        }
        if (target === logNameInput && !logNameTooltip?.classList.contains('hidden')) {
          activeHintEl = null;
          hintPopup.classList.add('hidden');
          return;
        }
        if (target !== activeHintEl) {
          activeHintEl = target;
          hintPopup.innerHTML = target.dataset.novaxHint || '';
          hintPopup.classList.remove('hidden');
          positionHintPopup(e.clientX, e.clientY);
        }
      });
      document.addEventListener('mousemove', (e) => {
        if (activeHintEl && hintPopup && !hintPopup.classList.contains('hidden')) {
          positionHintPopup(e.clientX, e.clientY);
        }
      });
      document.addEventListener('mouseout', (e) => {
        if (!activeHintEl || !hintPopup) return;
        const nextTarget = e.relatedTarget?.closest?.('[data-novax-hint]');
        if (!nextTarget) {
          activeHintEl = null;
          hintPopup.classList.add('hidden');
        }
      });
      document.addEventListener('mousedown', () => {
        activeHintEl = null;
        hintPopup?.classList.add('hidden');
      });

      document.getElementById('btn-default-color-settings')?.addEventListener('click', () => {
        openTermColorsModal('global');
      });
      document.getElementById('btn-session-customize-colors')?.addEventListener('click', () => {
        openTermColorsModal('session');
      });
      els.fieldScheme?.addEventListener('change', () => {
        if (els.fieldScheme.value !== 'Custom color theme') {
          state.editingSessionCustomColors = null;
        }
      });
      document.getElementById('btn-tc-close')?.addEventListener('click', closeTermColorsModal);
      document.getElementById('btn-tc-cancel')?.addEventListener('click', closeTermColorsModal);
      document.getElementById('tc-cursor-type')?.addEventListener('change', renderTermColorsPreview);
      document.getElementById('tc-bold-bright')?.addEventListener('change', renderTermColorsPreview);
      document.getElementById('tc-col-bg')?.addEventListener('input', (e) => handleIndividualColorPick('BackgroundColour', e.target.value));
      document.getElementById('tc-col-fg')?.addEventListener('input', (e) => handleIndividualColorPick('ForegroundColour', e.target.value));
      document.getElementById('tc-col-cursor')?.addEventListener('input', (e) => handleIndividualColorPick('CursorColour', e.target.value));
      document.getElementById('tc-scheme-select')?.addEventListener('change', (e) => {
        const val = e.target.value;
        if (val === 'Current global color theme') {
          termColorsUiState.workingColors = { ...(termColorsUiState.baselineGlobalColors || getGlobalPalette()) };
          syncTermColorsSwatches();
        } else if (BUILTIN_COLOR_SCHEMES[val]) {
          termColorsUiState.workingColors = normalizePaletteObj(BUILTIN_COLOR_SCHEMES[val]);
          syncTermColorsSwatches();
        } else if (state.settings?.customColorThemes?.[val]) {
          termColorsUiState.workingColors = normalizePaletteObj(state.settings.customColorThemes[val]);
          syncTermColorsSwatches();
        }
        updateTermColorsThemeButtons();
      });
      document.getElementById('btn-tc-rename-theme')?.addEventListener('click', async () => {
        const sel = document.getElementById('tc-scheme-select');
        if (!sel) return;
        const curVal = sel.value;
        const customs = { ...(state.settings?.customColorThemes || {}) };
        const isRenamingExisting = Boolean(customs[curVal]);
        const rawName = await askInputModal({
          title: 'NovaX',
          label: 'Please enter a name for this color theme',
          defaultValue: isRenamingExisting ? curVal : ''
        });
        if (!rawName) return;
        const trimmed = rawName.trim();
        if (!trimmed) return;
        const reserved = new Set([
          'Current global color theme',
          'Custom color theme',
          ...Object.keys(BUILTIN_COLOR_SCHEMES)
        ]);
        if (reserved.has(trimmed) || (customs[trimmed] && trimmed !== curVal)) {
          showToast('A color theme with this name already exists.', 'warn');
          return;
        }
        if (isRenamingExisting && trimmed !== curVal) {
          delete customs[curVal];
        }
        customs[trimmed] = { ...termColorsUiState.workingColors };
        state.settings = await window.mobaApi.settings.save({ ...state.settings, customColorThemes: customs });
        populateSchemeDropdownElement(sel, trimmed);
        populateSessionSchemeSelect(els.fieldScheme?.value || 'Current global color theme');
        updateTermColorsThemeButtons();
      });
      document.getElementById('btn-tc-del-theme')?.addEventListener('click', async () => {
        const sel = document.getElementById('tc-scheme-select');
        if (!sel) return;
        const curVal = sel.value;
        const customs = { ...(state.settings?.customColorThemes || {}) };
        if (!customs[curVal]) return;
        const ok = await showConfirmModal({
          title: 'Remove Color Theme',
          message: 'Are you sure you want to remove this custom color theme from the list?',
          confirmText: 'Remove',
          danger: true
        });
        if (!ok) return;
        delete customs[curVal];
        state.settings = await window.mobaApi.settings.save({ ...state.settings, customColorThemes: customs });
        populateSchemeDropdownElement(sel, 'Custom color theme');
        populateSessionSchemeSelect(els.fieldScheme?.value === curVal ? 'Current global color theme' : els.fieldScheme?.value);
        updateTermColorsThemeButtons();
      });
      document.getElementById('btn-tc-import-theme')?.addEventListener('click', async () => {
        const res = await window.mobaApi.colors.importFile();
        if (!res || res.canceled) return;
        if (!res.ok) {
          showToast(res.error || 'This color theme file format is not supported.', 'error', 5500);
          return;
        }
        const importedPal = normalizePaletteObj(res.colors);
        termColorsUiState.workingColors = { ...importedPal };
        syncTermColorsSwatches();

        const sel = document.getElementById('tc-scheme-select');
        const existingMatch = findMatchingNamedScheme(importedPal);
        if (existingMatch) {
          populateSchemeDropdownElement(sel, existingMatch);
        } else {
          const customs = { ...(state.settings?.customColorThemes || {}) };
          const reserved = new Set([
            'Current global color theme',
            'Custom color theme',
            ...Object.keys(BUILTIN_COLOR_SCHEMES)
          ]);
          let candidate = (res.name || 'Imported theme').trim();
          if (reserved.has(candidate)) candidate = `${candidate} (Imported)`;
          let suffix = 2;
          const base = candidate;
          while (customs[candidate] && !palettesEqual(customs[candidate], importedPal)) {
            candidate = `${base} (${suffix++})`;
          }
          customs[candidate] = { ...importedPal };
          state.settings = await window.mobaApi.settings.save({ ...state.settings, customColorThemes: customs });
          populateSchemeDropdownElement(sel, candidate);
          populateSessionSchemeSelect(els.fieldScheme?.value || 'Current global color theme');
        }
        updateTermColorsThemeButtons();
      });
      document.getElementById('btn-tc-export-theme')?.addEventListener('click', async () => {
        const sel = document.getElementById('tc-scheme-select');
        const name = sel?.value || 'Current_global_color_theme';
        await window.mobaApi.colors.exportFile({
          name,
          colors: termColorsUiState.workingColors || getGlobalPalette()
        });
      });
      document.getElementById('btn-tc-ok')?.addEventListener('click', () => {
        const sel = document.getElementById('tc-scheme-select');
        const curType = document.getElementById('tc-cursor-type')?.value || 'block';
        const boldAsBright = Boolean(document.getElementById('tc-bold-bright')?.checked);
        const chosenScheme = sel?.value || 'Current global color theme';
        const chosenColors = { ...(termColorsUiState.workingColors || getGlobalPalette()) };

        if (termColorsUiState.mode === 'session') {
          populateSessionSchemeSelect(chosenScheme);
          state.editingSessionCustomColors = chosenScheme === 'Custom color theme' ? chosenColors : null;
          state.editingSessionCursorType = curType;
          state.editingSessionBoldAsBright = boldAsBright;
          if (els.fieldCursorBlink) {
            els.fieldCursorBlink.checked = curType.startsWith('blinking_');
          }
        } else {
          state.stagedTerminalColors = chosenColors;
          state.stagedCursorType = curType;
          state.stagedBoldAsBright = boldAsBright;
          state.stagedColorScheme = chosenScheme;
        }
        closeTermColorsModal();
      });

      document.getElementById('settings-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const nextCursorType = state.stagedCursorType || state.settings?.cursorType || 'block';
        const next = {
          ...state.settings,
          terminalHomeDir: (document.getElementById('set-home-dir')?.value || '').trim(),
          defaultTextEditor: (document.getElementById('set-text-editor')?.value || '').trim() || '<NovaX Text Editor>',
          defaultShell: document.getElementById('set-default-shell')?.value || 'powershell.exe',
          colorScheme: state.stagedColorScheme || state.settings?.colorScheme || 'Current global color theme',
          terminalColors: normalizePaletteObj(state.stagedTerminalColors || state.settings?.terminalColors || DEFAULT_TERMINAL_COLORS),
          cursorType: nextCursorType,
          cursorBlink: nextCursorType.startsWith('blinking_'),
          boldAsBright: state.stagedBoldAsBright !== undefined ? Boolean(state.stagedBoldAsBright) : (state.settings?.boldAsBright !== false),
          highlightEnabled: Boolean(document.getElementById('set-highlight-enabled')?.checked),
          activeHighlightSetId: document.getElementById('set-highlight-set')?.value || state.settings?.activeHighlightSetId || 'builtin-linux-logs',
          scrollback: Math.min(200000, Math.max(100, Math.round(Number(document.getElementById('set-scrollback')?.value) || 5000))),
          terminalWebgl: Boolean(document.getElementById('set-terminal-webgl')?.checked),
          masterAutoLockMinutes: Number(document.getElementById('set-master-autolock')?.value ?? 15),
          pasteRightClick: Boolean(document.getElementById('set-paste-rightclick')?.checked),
          pasteWarnMultiline: Boolean(document.getElementById('set-paste-warn-multiline')?.checked),
          closePrompt: Boolean(document.getElementById('set-close-prompt')?.checked),
          logTerminalOutput: Boolean(document.getElementById('set-log-enabled')?.checked),
          logDirectory: (document.getElementById('set-log-dir')?.value || '').trim(),
          logFilename: (document.getElementById('set-log-filename')?.value || '').trim() || '<default>',
          logType: document.getElementById('set-log-type')?.value || 'printable',
          backspaceCtrlH: Boolean(document.getElementById('set-backspace-ctrlh')?.checked),
          useWindowsPath: Boolean(document.getElementById('set-use-win-path')?.checked),
          promptType: document.getElementById('set-prompt-type')?.value || 'standard',
          sshEnableBrowser: Boolean(document.getElementById('set-ssh-enable-browser')?.checked),
          sshAutoSwitchBrowser: Boolean(document.getElementById('set-ssh-auto-switch-browser')?.checked),
          sshRemoteMonitoring: Boolean(document.getElementById('set-ssh-remote-monitoring')?.checked),
          sshPreserveDates: Boolean(document.getElementById('set-ssh-preserve-dates')?.checked),
          followFolder: Boolean(document.getElementById('set-follow-folder')?.checked),
          sshDefaultLogin: (document.getElementById('set-ssh-default-login')?.value || '').trim(),
          sshCompression: Boolean(document.getElementById('set-ssh-compression')?.checked),
          sshKeepalive: Boolean(document.getElementById('set-ssh-keepalive')?.checked),
          sshDisplayBanner: Boolean(document.getElementById('set-ssh-banner')?.checked)
        };
        state.settings = await window.mobaApi.settings.save(next);
        applyGlobalUiSettings();
        updateHighlightQuickPill();
        closeSettingsModal();
      });
    }

    return {
      initSettingsEvents,
      resetSettingsSearch,
      filterSettings,
      selectSettingsTab,
      populateSchemeDropdownElement,
      populateSessionSchemeSelect,
      ensureAnsiSwatchesRendered,
      renderTermColorsPreview,
      renderTermColorsGallery,
      syncTermColorsSwatches,
      findMatchingNamedScheme,
      updateTermColorsThemeButtons,
      handleIndividualColorPick,
      openTermColorsModal,
      closeTermColorsModal,
      maybeSyncLogDirWithHome,
      renderKnownHostsTable,
      processNextHostKeyPrompt,
      resolveActiveHostKeyPrompt,
      handleHostKeyKeydown,
      openSettingsModal,
      hideMobaHintPopup,
      closeSettingsModal
    };
  }

  global.NovaXSettingsUi = { create };
})(window);
