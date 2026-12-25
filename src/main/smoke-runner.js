async function runInteractiveSmokeSuite(webContents) {
  const script = `
  (async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const waitFor = async (fn, timeoutMs = 2500, stepMs = 25) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        try {
          const val = fn();
          if (val) return val;
        } catch {}
        await sleep(stepMs);
      }
      return false;
    };
    const isVisible = (id) => {
      const el = document.getElementById(id);
      return Boolean(el && !el.classList.contains('hidden'));
    };
    const isHidden = (id) => {
      const el = document.getElementById(id);
      return Boolean(!el || el.classList.contains('hidden'));
    };

    const summary = {
      title: document.title,
      sessions: document.querySelectorAll('.session-item').length,
      wizardTypes: document.querySelectorAll('.wiz-type-btn').length,
      panes: document.querySelectorAll('.terminal-pane').length,
      hasTunnelsModal: Boolean(document.getElementById('tunnels-modal')),
      hasNetToolsModal: Boolean(document.getElementById('net-tools-modal')),
      hasVaultModal: Boolean(document.getElementById('credentials-modal')),
      hasHighlightModal: Boolean(document.getElementById('highlight-modal')),
      hasConfirmModal: Boolean(document.getElementById('confirm-modal')),
      hasToastContainer: Boolean(document.getElementById('toast-container')),
      hasContextMenu: Boolean(document.getElementById('context-menu')),
      hasTerminal: typeof window.Terminal === 'function'
    };

    const checks = {};
    const failures = [];
    const runCheck = async (name, fn) => {
      try {
        await fn();
        checks[name] = true;
      } catch (err) {
        checks[name] = false;
        failures.push(name + ': ' + (err && err.message ? err.message : String(err)));
      }
    };

    const openViaCommandPalette = async (queryText) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
      if (!(await waitFor(() => isVisible('cmd-palette-modal')))) {
        throw new Error('Command palette did not open');
      }
      const inp = document.getElementById('cmd-palette-input');
      if (!inp) throw new Error('Missing #cmd-palette-input');
      inp.value = queryText;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      const firstItem = await waitFor(() => document.querySelector('#cmd-palette-list .cp-item'));
      if (!firstItem) throw new Error('No command palette match for: ' + queryText);
      firstItem.click();
    };

    // 1. Command Palette (Ctrl+K) open, filter, Escape close
    await runCheck('commandPalette', async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
      if (!(await waitFor(() => isVisible('cmd-palette-modal') && document.querySelectorAll('#cmd-palette-list .cp-item').length > 0))) {
        throw new Error('Ctrl+K did not open with items');
      }
      const inp = document.getElementById('cmd-palette-input');
      inp.value = 'settings';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      if (!(await waitFor(() => document.querySelectorAll('#cmd-palette-list .cp-item').length > 0))) {
        throw new Error('Filter for "settings" returned 0 items');
      }
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      if (!(await waitFor(() => isHidden('cmd-palette-modal')))) {
        throw new Error('Escape did not close command palette');
      }
    });

    // 2. Settings Modal + live #cfg-search + Terminal Colors Modal + Input Modal submit + Toast render & dismiss
    await runCheck('settingsAndColorsAndToast', async () => {
      document.getElementById('btn-settings')?.click();
      if (!(await waitFor(() => isVisible('settings-modal')))) {
        throw new Error('Settings modal did not open');
      }
      const allRows = document.querySelectorAll('#settings-modal .cfg-row').length;
      const searchEl = document.getElementById('cfg-search');
      if (!searchEl) throw new Error('Missing #cfg-search');
      searchEl.value = 'scrollback';
      searchEl.dispatchEvent(new Event('input', { bubbles: true }));
      const visibleAfterSearch = document.querySelectorAll('#settings-modal .cfg-row:not(.cfg-hide)').length;
      if (!(visibleAfterSearch > 0 && visibleAfterSearch < allRows)) {
        throw new Error('Settings search did not filter rows (visible=' + visibleAfterSearch + ', total=' + allRows + ')');
      }
      searchEl.value = '';
      searchEl.dispatchEvent(new Event('input', { bubbles: true }));

      document.getElementById('btn-default-color-settings')?.click();
      if (!(await waitFor(() => isVisible('term-colors-modal')))) {
        throw new Error('Terminal colors modal did not open');
      }
      const ansiCount = document.querySelectorAll('#tc-ansi-strip .tc-ansi-item').length;
      const galleryCount = document.querySelectorAll('#tc-theme-gallery .tc-gal-item').length;
      if (ansiCount !== 16 || galleryCount === 0) {
        throw new Error('Unexpected terminal colors UI (ansi=' + ansiCount + ', gallery=' + galleryCount + ')');
      }

      // Trigger Custom color theme -> Rename -> reserved name -> Toast warning
      const bgInp = document.getElementById('tc-col-bg');
      bgInp.value = '#123456';
      bgInp.dispatchEvent(new Event('input', { bubbles: true }));
      const renameBtn = document.getElementById('btn-tc-rename-theme');
      if (!renameBtn || renameBtn.disabled) {
        throw new Error('Rename theme button stayed disabled after custom color pick');
      }
      renameBtn.click();
      if (!(await waitFor(() => isVisible('input-modal')))) {
        throw new Error('Input modal did not open for theme rename');
      }
      const inpField = document.getElementById('input-modal-field');
      inpField.value = 'Dracula';
      document.getElementById('input-modal-form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      if (!(await waitFor(() => isHidden('input-modal')))) {
        throw new Error('Input modal did not close on submit');
      }
      const toastEl = await waitFor(() => document.querySelector('#toast-container .novax-toast'));
      if (!toastEl) {
        throw new Error('Validation toast did not appear');
      }
      toastEl.querySelector('.novax-toast-close')?.click();
      if (!(await waitFor(() => document.querySelectorAll('#toast-container .novax-toast').length === 0))) {
        throw new Error('Toast did not dismiss on close button click');
      }

      document.getElementById('btn-tc-cancel')?.click();
      if (!(await waitFor(() => isHidden('term-colors-modal')))) {
        throw new Error('Terminal colors modal did not close');
      }
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      if (!(await waitFor(() => isHidden('settings-modal')))) {
        throw new Error('Settings modal did not close on Escape');
      }
    });

    // 3. Highlight Rules Manager + Input Modal Escape dismissal
    await runCheck('highlightAndInputEscape', async () => {
      await openViaCommandPalette('Manage Keyword Highlighting');
      if (!(await waitFor(() => isVisible('highlight-modal')))) {
        throw new Error('Highlight modal did not open');
      }
      document.getElementById('btn-hl-new-set')?.click();
      if (!(await waitFor(() => isVisible('input-modal')))) {
        throw new Error('Input modal did not open from Highlight Manager');
      }
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      if (!(await waitFor(() => isHidden('input-modal')))) {
        throw new Error('Escape did not dismiss input modal');
      }
      document.getElementById('btn-hl-cancel')?.click();
      if (!(await waitFor(() => isHidden('highlight-modal')))) {
        throw new Error('Highlight modal did not close');
      }
    });

    // 4. Sidebar Vault tab + Master Password prompt modal
    await runCheck('vaultSidebarAndMasterPrompt', async () => {
      document.querySelector('.sidebar-tab[data-panel="vault"]')?.click();
      if (!(await waitFor(() => document.getElementById('panel-vault')?.classList.contains('active')))) {
        throw new Error('Vault sidebar panel did not activate');
      }
      document.getElementById('btn-sb-vault-open-full')?.click();
      if (!(await waitFor(() => isVisible('master-pass-modal')))) {
        throw new Error('Master password modal did not open when no master password is set');
      }
      document.getElementById('btn-master-cancel')?.click();
      if (!(await waitFor(() => isHidden('master-pass-modal')))) {
        throw new Error('Master password modal did not close');
      }
      document.querySelector('.sidebar-tab[data-panel="sessions"]')?.click();
    });

    // 5. Session Tree folder expand + Context Menu + Confirm Modal (Cancel preserves session)
    await runCheck('sessionTreeContextMenuAndConfirmCancel', async () => {
      const folderHdr = document.querySelector('#session-tree .folder-header');
      if (folderHdr) {
        const group = folderHdr.closest('.folder-group');
        if (group && group.classList.contains('collapsed')) {
          folderHdr.click();
        }
      }
      const sessItem = await waitFor(() => document.querySelector('#session-tree .session-item'));
      if (!sessItem) throw new Error('Seeded session item not rendered in session tree');
      summary.sessions = document.querySelectorAll('#session-tree .session-item').length;

      sessItem.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 160 }));
      if (!(await waitFor(() => isVisible('context-menu')))) {
        throw new Error('Session context menu did not open');
      }
      const delBtn = [...document.querySelectorAll('#context-menu .ctx-item')]
        .find((el) => /delete session/i.test(el.textContent || ''));
      if (!delBtn) throw new Error('Delete session item not found in context menu');
      delBtn.click();

      if (!(await waitFor(() => isVisible('confirm-modal') && document.getElementById('confirm-modal')?.classList.contains('is-danger')))) {
        throw new Error('Danger confirm modal did not open');
      }
      document.getElementById('btn-confirm-cancel')?.click();
      if (!(await waitFor(() => isHidden('confirm-modal')))) {
        throw new Error('Confirm modal did not close on cancel');
      }
      if (document.querySelectorAll('#session-tree .session-item').length < 1) {
        throw new Error('Session was unexpectedly removed after clicking Cancel');
      }
    });

    // 6. Tools popover -> Tunnels, SSH Keys, Network Tools modals
    await runCheck('toolsModals', async () => {
      const openTool = (toolName) => {
        const pop = document.getElementById('tools-popover');
        if (pop && pop.classList.contains('hidden')) {
          document.getElementById('btn-tools')?.click();
        }
        document.querySelector('.tools-opt[data-tool="' + toolName + '"]')?.click();
      };

      openTool('tunnels');
      if (!(await waitFor(() => isVisible('tunnels-modal')))) throw new Error('Tunnels modal did not open');
      const tunBackdrop = document.getElementById('tunnels-modal');
      tunBackdrop?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
      if (!(await waitFor(() => isHidden('tunnels-modal')))) throw new Error('Tunnels modal did not close on backdrop click');

      openTool('ssh-keys');
      if (!(await waitFor(() => isVisible('ssh-keys-modal')))) throw new Error('SSH Keys modal did not open');
      document.getElementById('btn-ssh-keys-close')?.click();
      if (!(await waitFor(() => isHidden('ssh-keys-modal')))) throw new Error('SSH Keys modal did not close');

      openTool('ping');
      if (!(await waitFor(() => isVisible('net-tools-modal')))) throw new Error('Network Tools modal did not open');
      document.getElementById('btn-net-close')?.click();
      if (!(await waitFor(() => isHidden('net-tools-modal')))) throw new Error('Network Tools modal did not close');
    });

    // 7. Bulk Edit Modal + Snippets Sidebar & New Macro Modal
    await runCheck('bulkEditAndSnippets', async () => {
      await openViaCommandPalette('Bulk Edit Sessions');
      if (!(await waitFor(() => isVisible('bulk-edit-modal')))) throw new Error('Bulk Edit modal did not open');
      document.getElementById('btn-bulk-cancel')?.click();
      if (!(await waitFor(() => isHidden('bulk-edit-modal')))) throw new Error('Bulk Edit modal did not close');

      document.querySelector('.sidebar-tab[data-panel="snippets"]')?.click();
      if (!(await waitFor(() => document.getElementById('panel-snippets')?.classList.contains('active')))) {
        throw new Error('Snippets sidebar panel did not activate');
      }
      document.getElementById('btn-new-snippet')?.click();
      if (!(await waitFor(() => isVisible('snippet-modal')))) throw new Error('Snippet modal did not open');
      document.getElementById('btn-snippet-cancel')?.click();
      if (!(await waitFor(() => isHidden('snippet-modal')))) throw new Error('Snippet modal did not close');
      document.querySelector('.sidebar-tab[data-panel="sessions"]')?.click();
    });

    // 8. Local Shells Split Picker + Keyboard Shortcuts Cheatsheet (Ctrl+/)
    await runCheck('localShellsAndShortcuts', async () => {
      document.getElementById('btn-tab-add-menu')?.click();
      if (!(await waitFor(() => isVisible('local-shell-popover') && document.querySelectorAll('#local-shell-popover .local-shell-opt').length >= 2))) {
        throw new Error('Local shell popover did not open with detected shells');
      }
      document.getElementById('btn-tab-add-menu')?.click();
      if (!(await waitFor(() => isHidden('local-shell-popover')))) {
        throw new Error('Local shell popover did not close on toggle');
      }

      window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', code: 'Slash', ctrlKey: true, bubbles: true, cancelable: true }));
      if (!(await waitFor(() => isVisible('shortcuts-modal') && document.querySelectorAll('#shortcuts-grid .shortcut-row').length >= 10))) {
        throw new Error('Ctrl+/ did not open shortcuts cheatsheet modal');
      }
      const totalRows = document.querySelectorAll('#shortcuts-grid .shortcut-row').length;
      const scSearch = document.getElementById('shortcuts-search');
      if (!scSearch) throw new Error('Missing #shortcuts-search');
      scSearch.value = 'Command Palette';
      scSearch.dispatchEvent(new Event('input', { bubbles: true }));
      const visibleRows = document.querySelectorAll('#shortcuts-grid .shortcut-row:not(.hidden)').length;
      if (!(visibleRows >= 1 && visibleRows < totalRows)) {
        throw new Error('Shortcuts search did not filter rows (visible=' + visibleRows + ', total=' + totalRows + ')');
      }
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      if (!(await waitFor(() => isHidden('shortcuts-modal')))) {
        throw new Error('Escape did not close shortcuts cheatsheet modal');
      }
    });

    return {
      summary,
      interactive: {
        ok: failures.length === 0,
        checks,
        failures
      }
    };
  })()
  `;

  return webContents.executeJavaScript(script, true);
}

module.exports = { runInteractiveSmokeSuite };
