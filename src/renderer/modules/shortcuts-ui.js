(function (global) {
  const SHORTCUT_GROUPS = [
    {
      title: 'Tabs & Navigation',
      items: [
        { keys: ['Ctrl', 'T'], label: 'New local terminal tab', keywords: 'tab local shell powershell cmd' },
        { keys: ['Ctrl', 'W'], label: 'Close active tab', keywords: 'tab close' },
        { keys: ['Ctrl', 'Tab'], label: 'Switch to next tab', keywords: 'tab cycle next' },
        { keys: ['Ctrl', 'Shift', 'Tab'], label: 'Switch to previous tab', keywords: 'tab cycle prev' },
        { keys: ['Ctrl', 'B'], label: 'Toggle left sidebar', keywords: 'sidebar collapse expand' }
      ]
    },
    {
      title: 'Terminal & Split',
      items: [
        { keys: ['Ctrl', 'F'], label: 'Find in active terminal', keywords: 'search find output' },
        { keys: ['Ctrl', '+'], label: 'Zoom terminal font in', keywords: 'font size increase zoom' },
        { keys: ['Ctrl', '-'], label: 'Zoom terminal font out', keywords: 'font size decrease zoom' },
        { keys: ['Ctrl', '0'], label: 'Reset terminal font size', keywords: 'font size default reset' },
        { keys: ['Ctrl', 'Scroll'], label: 'Zoom font with mouse wheel', keywords: 'wheel zoom font' },
        { keys: ['Ctrl', 'Shift', 'Insert'], label: 'Paste to all MultiExec terminals', keywords: 'multiexec broadcast paste' },
        { keys: ['R'], label: 'Reconnect disconnected session', keywords: 'reconnect ssh telnet' }
      ]
    },
    {
      title: 'Tools & Command Palette',
      items: [
        { keys: ['Ctrl', 'K'], label: 'Open Quick Command Palette', keywords: 'command palette search actions' },
        { keys: ['Ctrl', '/'], label: 'Open Keyboard Shortcuts Cheatsheet', keywords: 'shortcuts help cheatsheet hotkeys' }
      ]
    },
    {
      title: 'Editor & Dialogs',
      items: [
        { keys: ['Ctrl', 'S'], label: 'Save file in built-in Text Editor', keywords: 'editor save sftp' },
        { keys: ['Escape'], label: 'Close topmost modal, popover, or Find bar', keywords: 'dismiss cancel close' },
        { keys: ['Enter'], label: 'Confirm dialog or Quick Connect in search', keywords: 'submit connect ok' }
      ]
    }
  ];

  function create({ escapeHtmlSafe }) {
    function renderShortcuts(query = '') {
      const grid = document.getElementById('shortcuts-grid');
      const emptyEl = document.getElementById('shortcuts-empty');
      if (!grid) return;

      const q = String(query || '').trim().toLowerCase();
      grid.innerHTML = '';
      let totalVisible = 0;

      for (const group of SHORTCUT_GROUPS) {
        const card = document.createElement('div');
        card.className = 'shortcuts-group';

        const hdr = document.createElement('div');
        hdr.className = 'shortcuts-group-title';
        hdr.textContent = group.title;
        card.appendChild(hdr);

        const list = document.createElement('div');
        list.className = 'shortcuts-group-list';
        let groupVisible = 0;

        for (const item of group.items) {
          const hay = `${group.title} ${item.label} ${item.keys.join(' ')} ${item.keywords || ''}`.toLowerCase();
          const matched = !q || hay.includes(q);
          if (matched) {
            groupVisible += 1;
            totalVisible += 1;
          }

          const row = document.createElement('div');
          row.className = `shortcut-row${matched ? '' : ' hidden'}`;
          const keysHtml = item.keys
            .map((k) => `<kbd class="sc-kbd">${escapeHtmlSafe(k)}</kbd>`)
            .join('<span class="sc-plus">+</span>');
          row.innerHTML = `
            <span class="shortcut-label">${escapeHtmlSafe(item.label)}</span>
            <span class="shortcut-keys">${keysHtml}</span>
          `;
          list.appendChild(row);
        }

        if (groupVisible === 0) {
          card.classList.add('hidden');
        }
        card.appendChild(list);
        grid.appendChild(card);
      }

      emptyEl?.classList.toggle('hidden', totalVisible > 0);
    }

    function openShortcutsModal() {
      const modal = document.getElementById('shortcuts-modal');
      const searchEl = document.getElementById('shortcuts-search');
      if (!modal) return;
      if (searchEl) searchEl.value = '';
      renderShortcuts('');
      modal.classList.remove('hidden');
      setTimeout(() => searchEl?.focus(), 20);
    }

    function closeShortcutsModal() {
      document.getElementById('shortcuts-modal')?.classList.add('hidden');
    }

    function toggleShortcutsModal() {
      const modal = document.getElementById('shortcuts-modal');
      if (!modal) return;
      if (modal.classList.contains('hidden')) openShortcutsModal();
      else closeShortcutsModal();
    }

    function initShortcutsEvents() {
      document.getElementById('btn-status-shortcuts')?.addEventListener('click', openShortcutsModal);
      document.getElementById('btn-shortcuts-close')?.addEventListener('click', closeShortcutsModal);
      document.getElementById('btn-shortcuts-ok')?.addEventListener('click', closeShortcutsModal);
      document.getElementById('shortcuts-search')?.addEventListener('input', (e) => {
        renderShortcuts(e.target.value);
      });
    }

    return {
      initShortcutsEvents,
      openShortcutsModal,
      closeShortcutsModal,
      toggleShortcutsModal
    };
  }

  global.NovaXShortcutsUi = { create };
})(window);
