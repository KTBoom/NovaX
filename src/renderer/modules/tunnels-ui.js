(function (global) {
  function create({ state, escapeHtmlSafe, isVaultLocked, hasPlainSecrets, openMasterPassModal }) {
    let tunnelWizardMode = 'L';

    function updateTunnelToolbarBadge() {
      const badge = document.getElementById('tunnels-active-badge');
      const btn = document.getElementById('btn-tools');
      const toolsCount = document.getElementById('tools-tunnel-count');
      const pill = document.getElementById('tunnels-summary-pill');
      const runningCount = state.tunnels.filter((t) => t.status === 'running').length;
      if (badge) {
        badge.textContent = String(runningCount);
        badge.classList.toggle('hidden', runningCount === 0);
      }
      if (btn) {
        btn.classList.toggle('active', runningCount > 0);
      }
      if (toolsCount) {
        toolsCount.textContent = String(runningCount);
        toolsCount.classList.toggle('hidden', runningCount === 0);
      }
      if (pill) {
        pill.textContent = `${runningCount} Running • ${state.tunnels.length} Total`;
        pill.classList.toggle('has-running', runningCount > 0);
      }
    }

    function renderTunnelsList() {
      const listEl = document.getElementById('tunnels-list');
      if (!listEl) return;
      updateTunnelToolbarBadge();
      listEl.innerHTML = '';

      if (!state.tunnels.length) {
        listEl.innerHTML = `
          <div class="tunnels-empty">
            <div class="tunnels-empty-title">No SSH Tunnels Configured Yet</div>
            <div class="tunnels-empty-sub">
              Create a Local (-L) tunnel to reach remote databases or internal web apps, a Remote (-R) tunnel to expose your localhost, or a Dynamic (-D) SOCKS5 proxy.
            </div>
            <button type="button" id="btn-empty-new-tunnel" class="moba-btn primary">+ Create Your First SSH Tunnel</button>
          </div>
        `;
        listEl.querySelector('#btn-empty-new-tunnel')?.addEventListener('click', () => openTunnelEditorModal(null));
        return;
      }

      for (const t of state.tunnels) {
        const mode = String(t.mode || 'L').toUpperCase();
        const status = t.status || 'stopped';
        const isRunning = status === 'running';
        const isConnecting = status === 'connecting';
        const bindAddr = t.bindAddress || '127.0.0.1';
        const localEndpoint = `${bindAddr}:${t.localPort || '?'}`;
        const sshEndpoint = `${t.sshUsername || 'root'}@${t.sshHost || '?'}:${t.sshPort || 22}`;
        const remoteEndpoint = mode === 'D'
          ? 'Dynamic Proxy (SOCKS5)'
          : `${t.remoteHost || '127.0.0.1'}:${t.remotePort || '?'}`;
        const arrow = mode === 'R' ? '◄━━━━━' : '━━━━━►';
        const modeLabel = mode === 'L' ? 'Local -L' : mode === 'R' ? 'Remote -R' : 'Dynamic -D';
        const isReconnecting = status === 'reconnecting';
        const linkedSess = t.sessionId ? state.sessions.find((s) => s.id === t.sessionId) : null;
        const effProxy = t.proxy || linkedSess?.proxy || null;
        const effHops = (Array.isArray(t.jumpHosts) && t.jumpHosts.length ? t.jumpHosts : linkedSess?.jumpHosts || []).filter((h) => h && h.host);
        const routeBadges = [];
        if (effProxy && effProxy.type && effProxy.type !== 'none' && effProxy.host) {
          routeBadges.push(`<span class="t-auto-pill">via ${escapeHtmlSafe(effProxy.type.toUpperCase())} proxy</span>`);
        }
        if (effHops.length > 0) {
          routeBadges.push(`<span class="t-auto-pill">via ${effHops.length} jump hop${effHops.length > 1 ? 's' : ''}</span>`);
        }
        const statusText = isRunning
          ? `Running${t.activeConns ? ` • ${t.activeConns} conn${t.activeConns === 1 ? '' : 's'}` : ''}`
          : isReconnecting
            ? `Reconnecting (#${t.reconnectAttempt || 1}${t.nextRetrySec ? ` in ${t.nextRetrySec}s` : ''})...`
            : isConnecting
              ? 'Connecting...'
              : status === 'error'
                ? 'Error'
                : 'Stopped';
        const copyVal = mode === 'R' ? remoteEndpoint : localEndpoint;

        const card = document.createElement('div');
        card.className = `t-card ${isReconnecting ? 'connecting' : status}`;
        card.innerHTML = `
          <div class="t-card-head">
            <div class="t-card-title-wrap">
              <span class="t-status-dot"></span>
              <span class="t-card-name">${escapeHtmlSafe(t.name || 'Unnamed Tunnel')}</span>
              <span class="type-badge type-${mode}">${modeLabel}</span>
              ${t.autoStart ? '<span class="t-auto-pill">Auto-start</span>' : ''}
              ${t.autoReconnect !== false ? '<span class="t-auto-pill">Auto-reconnect</span>' : ''}
              ${routeBadges.join('')}
            </div>
            <div class="t-card-meta">
              <span class="t-status-text">${escapeHtmlSafe(statusText)}</span>
            </div>
          </div>
          <div class="t-flow">
            <div class="t-node local">
              <span class="t-node-lbl">${mode === 'R' ? 'Local Target' : 'Local Listen'}</span>
              <span class="t-node-val" title="${escapeHtmlSafe(localEndpoint)}">${escapeHtmlSafe(localEndpoint)}</span>
            </div>
            <div class="t-arrow">${arrow}</div>
            <div class="t-node ssh">
              <span class="t-node-lbl">SSH Gateway</span>
              <span class="t-node-val" title="${escapeHtmlSafe(sshEndpoint)}">${escapeHtmlSafe(sshEndpoint)}</span>
            </div>
            <div class="t-arrow">${arrow}</div>
            <div class="t-node remote">
              <span class="t-node-lbl">${mode === 'D' ? 'Proxy Mode' : mode === 'R' ? 'Remote Listen' : 'Remote Target'}</span>
              <span class="t-node-val" title="${escapeHtmlSafe(remoteEndpoint)}">${escapeHtmlSafe(remoteEndpoint)}</span>
            </div>
          </div>
          ${t.error ? `<div class="t-error-bar">${escapeHtmlSafe(t.error)}</div>` : ''}
          <div class="t-card-foot">
            <button type="button" class="mini-btn btn-tun-copy" title="Copy endpoint address">Copy ${escapeHtmlSafe(copyVal)}</button>
            <div class="t-card-actions">
              ${isRunning || isConnecting || isReconnecting
                ? '<button type="button" class="moba-btn t-btn-stop btn-tun-stop">&#9632; Stop</button>'
                : '<button type="button" class="moba-btn t-btn-start btn-tun-start">&#9654; Start</button>'}
              <button type="button" class="moba-btn btn-tun-edit">Edit</button>
              <button type="button" class="moba-btn btn-tun-del">Delete</button>
            </div>
          </div>
        `;

        card.querySelector('.btn-tun-copy')?.addEventListener('click', (e) => {
          navigator.clipboard.writeText(copyVal).catch(() => {});
          const btn = e.currentTarget;
          const orig = btn.textContent;
          btn.textContent = 'Copied!';
          setTimeout(() => { btn.textContent = orig; }, 1200);
        });

        card.querySelector('.btn-tun-start')?.addEventListener('click', async () => {
          if (isVaultLocked() && (t.hasLockedSecret || linkedSess?.hasLockedSecret)) {
            openMasterPassModal('unlock', async () => {
              await window.mobaApi.tunnels.start(t.id);
            });
            return;
          }
          await window.mobaApi.tunnels.start(t.id);
        });

        card.querySelector('.btn-tun-stop')?.addEventListener('click', async () => {
          await window.mobaApi.tunnels.stop(t.id);
        });

        card.querySelector('.btn-tun-edit')?.addEventListener('click', () => {
          openTunnelEditorModal(t);
        });

        card.querySelector('.btn-tun-del')?.addEventListener('click', async () => {
          state.tunnels = await window.mobaApi.tunnels.delete(t.id);
          renderTunnelsList();
        });

        listEl.appendChild(card);
      }
    }

    async function openTunnelsModal() {
      state.tunnels = await window.mobaApi.tunnels.list();
      renderTunnelsList();
      document.getElementById('tunnels-modal')?.classList.remove('hidden');
    }

    function closeTunnelsModal() {
      document.getElementById('tunnels-modal')?.classList.add('hidden');
    }

    function setTunnelWizardMode(mode) {
      tunnelWizardMode = ['L', 'R', 'D'].includes(mode) ? mode : 'L';
      document.querySelectorAll('.tun-mode-tab').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.tunMode === tunnelWizardMode);
      });

      const desc = document.getElementById('tun-mode-desc');
      const arrow1 = document.getElementById('tun-arrow-1');
      const arrow2 = document.getElementById('tun-arrow-2');
      const localTitle = document.getElementById('tun-local-box-title');
      const bindLbl = document.getElementById('tun-bind-lbl');
      const localPortLbl = document.getElementById('tun-local-port-lbl');
      const remoteTitle = document.getElementById('tun-remote-box-title');
      const remoteHostLbl = document.getElementById('tun-remote-host-lbl');
      const remotePortLbl = document.getElementById('tun-remote-port-lbl');
      const remoteFields = document.getElementById('tun-remote-fields');
      const socksInfo = document.getElementById('tun-socks-info');
      const remoteHostInput = document.getElementById('tun-remote-host');
      const remotePortInput = document.getElementById('tun-remote-port');

      if (tunnelWizardMode === 'L') {
        if (desc) desc.textContent = 'Forward a local port on your PC through the SSH server to reach a remote service (e.g. Database, Redis, Internal Web UI).';
        if (arrow1) arrow1.textContent = '━━━►';
        if (arrow2) arrow2.textContent = '━━━►';
        if (localTitle) localTitle.textContent = 'My PC (Local Listen)';
        if (bindLbl) bindLbl.textContent = 'Bind Address';
        if (localPortLbl) localPortLbl.textContent = 'Local Port';
        if (remoteTitle) remoteTitle.textContent = 'Remote Target';
        if (remoteHostLbl) remoteHostLbl.textContent = 'Remote Host';
        if (remotePortLbl) remotePortLbl.textContent = 'Remote Port';
        remoteFields?.classList.remove('hidden');
        socksInfo?.classList.add('hidden');
        if (remoteHostInput) remoteHostInput.required = true;
        if (remotePortInput) remotePortInput.required = true;
      } else if (tunnelWizardMode === 'R') {
        if (desc) desc.textContent = 'Expose a service running on your local PC to the remote SSH server (e.g. share localhost:3000 for webhook testing).';
        if (arrow1) arrow1.textContent = '◄━━━';
        if (arrow2) arrow2.textContent = '◄━━━';
        if (localTitle) localTitle.textContent = 'My PC (Local Service)';
        if (bindLbl) bindLbl.textContent = 'Local Target Host';
        if (localPortLbl) localPortLbl.textContent = 'Local Service Port';
        if (remoteTitle) remoteTitle.textContent = 'Remote Listen';
        if (remoteHostLbl) remoteHostLbl.textContent = 'Remote Bind Host';
        if (remotePortLbl) remotePortLbl.textContent = 'Remote Listen Port';
        remoteFields?.classList.remove('hidden');
        socksInfo?.classList.add('hidden');
        if (remoteHostInput) remoteHostInput.required = true;
        if (remotePortInput) remotePortInput.required = true;
      } else {
        if (desc) desc.textContent = 'Start a local SOCKS5 proxy that dynamically tunnels browser or application traffic through the SSH server.';
        if (arrow1) arrow1.textContent = '━━━►';
        if (arrow2) arrow2.textContent = '━━━►';
        if (localTitle) localTitle.textContent = 'My PC (SOCKS5 Listen)';
        if (bindLbl) bindLbl.textContent = 'Bind Address';
        if (localPortLbl) localPortLbl.textContent = 'SOCKS5 Port';
        if (remoteTitle) remoteTitle.textContent = 'Dynamic Proxy';
        remoteFields?.classList.add('hidden');
        socksInfo?.classList.remove('hidden');
        if (remoteHostInput) remoteHostInput.required = false;
        if (remotePortInput) remotePortInput.required = false;
        const prev = document.getElementById('tun-socks-port-preview');
        const lp = document.getElementById('tun-local-port');
        if (prev && lp) prev.textContent = lp.value || '1080';
      }
    }

    function openTunnelEditorModal(existing = null) {
      const titleEl = document.getElementById('tun-editor-title');
      const pickEl = document.getElementById('tun-session-pick');
      if (titleEl) titleEl.textContent = existing ? 'Edit SSH Tunnel' : 'New SSH Tunnel';

      if (pickEl) {
        pickEl.innerHTML = '<option value="">— Manual SSH server —</option>';
        const sshSessions = state.sessions.filter((s) => !s.type || s.type === 'ssh');
        for (const s of sshSessions) {
          const opt = document.createElement('option');
          opt.value = s.id;
          opt.textContent = `${s.name || s.host} (${s.username || 'root'}@${s.host}:${s.port || 22})`;
          pickEl.appendChild(opt);
        }
        pickEl.value = existing?.sessionId || '';
      }

      document.getElementById('tun-id').value = existing?.id || '';
      document.getElementById('tun-name').value = existing?.name || '';
      document.getElementById('tun-bind-addr').value = existing?.bindAddress || '127.0.0.1';
      document.getElementById('tun-local-port').value = existing?.localPort || '';
      document.getElementById('tun-ssh-host').value = existing?.sshHost || '';
      document.getElementById('tun-ssh-port').value = existing?.sshPort || 22;
      document.getElementById('tun-ssh-user').value = existing?.sshUsername || 'root';
      document.getElementById('tun-ssh-pass').value = existing?.password || existing?.sshPassword || '';
      document.getElementById('tun-ssh-key').value = existing?.privateKeyPath || existing?.sshPrivateKeyPath || '';
      document.getElementById('tun-remote-host').value = existing?.remoteHost || '127.0.0.1';
      document.getElementById('tun-remote-port').value = existing?.remotePort || '';
      document.getElementById('tun-autostart').checked = Boolean(existing?.autoStart);
      const autoReconnEl = document.getElementById('tun-autoreconnect');
      if (autoReconnEl) autoReconnEl.checked = existing ? existing.autoReconnect !== false : true;

      setTunnelWizardMode(existing?.mode || 'L');
      document.getElementById('tunnel-editor-modal')?.classList.remove('hidden');
      setTimeout(() => document.getElementById('tun-name')?.focus(), 20);
    }

    function closeTunnelEditorModal() {
      document.getElementById('tunnel-editor-modal')?.classList.add('hidden');
    }

    async function saveTunnelFromWizard(startAfterSave = false) {
      const existingId = document.getElementById('tun-id').value.trim();
      const payload = {
        id: existingId || `tun-${Date.now()}`,
        name: document.getElementById('tun-name').value.trim() || 'SSH Tunnel',
        mode: tunnelWizardMode,
        sessionId: document.getElementById('tun-session-pick').value || '',
        bindAddress: document.getElementById('tun-bind-addr').value.trim() || '127.0.0.1',
        localPort: Number(document.getElementById('tun-local-port').value) || 0,
        sshHost: document.getElementById('tun-ssh-host').value.trim(),
        sshPort: Number(document.getElementById('tun-ssh-port').value) || 22,
        sshUsername: document.getElementById('tun-ssh-user').value.trim() || 'root',
        password: document.getElementById('tun-ssh-pass').value,
        privateKeyPath: document.getElementById('tun-ssh-key').value.trim(),
        remoteHost: tunnelWizardMode === 'D' ? '' : (document.getElementById('tun-remote-host').value.trim() || '127.0.0.1'),
        remotePort: tunnelWizardMode === 'D' ? 0 : (Number(document.getElementById('tun-remote-port').value) || 0),
        autoStart: document.getElementById('tun-autostart').checked,
        autoReconnect: Boolean(document.getElementById('tun-autoreconnect')?.checked)
      };

      const saveTunnelPayload = async () => {
        state.tunnels = await window.mobaApi.tunnels.save(payload);
        closeTunnelEditorModal();
        renderTunnelsList();
      };
      if (isVaultLocked() && hasPlainSecrets(payload)) {
        openMasterPassModal('unlock', () => { saveTunnelPayload(); });
        return;
      }
      await saveTunnelPayload();

      if (startAfterSave) {
        await window.mobaApi.tunnels.start(payload.id);
      }
    }

    return {
      updateTunnelToolbarBadge,
      renderTunnelsList,
      openTunnelsModal,
      closeTunnelsModal,
      setTunnelWizardMode,
      openTunnelEditorModal,
      closeTunnelEditorModal,
      saveTunnelFromWizard
    };
  }

  global.NovaXTunnelsUi = { create };
})(window);
