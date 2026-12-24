(function (global) {
  function create({
    state,
    escapeHtmlSafe,
    openCredentialsModal,
    openSshKeysModal,
    openTunnelsModal,
    createTerminalTab
  }) {
    // Tools: Network Tools Suite (Ping Monitor, DNS Lookup, Traceroute, Subnet / CIDR)
    const netPing = { timer: null, running: false, busy: false, sent: 0, lost: 0, samples: [], max: 60 };
    const netMultiPing = { timer: null, running: false, busy: false, runSeq: 0, round: 0, filter: 'all', hosts: [], maxHosts: 64, concurrency: 8 };
    const netTrace = { running: false, runId: null, hops: [], infoLines: [], target: '', unsub: null };
    let netSubnetLastResult = null;

    function getActiveTabHost() {
      const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
      return String(activeTab?.sessionConfig?.host || '').trim();
    }

    function populateNetTargetSelect(selectId) {
      const sel = document.getElementById(selectId);
      if (!sel) return;
      sel.innerHTML = '<option value="">-- Custom host --</option>';

      const openTabsWithHost = state.tabs.filter((t) => t.sessionConfig?.host);
      if (openTabsWithHost.length) {
        const grp = document.createElement('optgroup');
        grp.label = 'Open Tabs';
        for (const t of openTabsWithHost) {
          const host = String(t.sessionConfig.host).trim();
          const opt = document.createElement('option');
          opt.value = host;
          opt.textContent = `${t.title || host} (${host})${t.id === state.activeTabId ? ' • Active' : ''}`;
          grp.appendChild(opt);
        }
        sel.appendChild(grp);
      }

      const savedWithHost = state.sessions.filter((s) => s.host);
      if (savedWithHost.length) {
        const grp = document.createElement('optgroup');
        grp.label = 'Saved Sessions';
        for (const s of savedWithHost) {
          const host = String(s.host).trim();
          const opt = document.createElement('option');
          opt.value = host;
          opt.textContent = `${s.name} (${host})`;
          grp.appendChild(opt);
        }
        sel.appendChild(grp);
      }
    }

    function getNetTabHostInput(tab) {
      if (tab === 'ping') return document.getElementById('net-ping-host');
      if (tab === 'dns') return document.getElementById('net-dns-host');
      if (tab === 'traceroute') return document.getElementById('net-trace-host');
      return null;
    }

    function pivotNetToolsHost(fromTab, toTab) {
      const fromInput = getNetTabHostInput(fromTab);
      const toInput = getNetTabHostInput(toTab);
      const host = fromInput?.value.trim();
      if (host && toInput) toInput.value = host;
      switchNetToolsTab(toTab);
      setTimeout(() => toInput?.focus(), 20);
    }

    function copyTextWithFeedback(text, btn, doneLabel = 'Copied!') {
      if (!text) return;
      navigator.clipboard?.writeText(text).then(() => {
        if (!btn) return;
        const prev = btn.textContent;
        btn.textContent = doneLabel;
        setTimeout(() => { btn.textContent = prev; }, 1200);
      }).catch(() => {});
    }

    function initNetToolsHelpers() {
      const toolsPop = document.getElementById('tools-popover');
      document.getElementById('btn-tools')?.addEventListener('click', (e) => {
        e.stopPropagation();
        toolsPop?.classList.toggle('hidden');
      });
      toolsPop?.querySelectorAll('.tools-opt').forEach((opt) => {
        opt.addEventListener('click', () => {
          toolsPop.classList.add('hidden');
          const tool = opt.dataset.tool;
          if (tool === 'vault') openCredentialsModal('credential');
          else if (tool === 'ssh-keys') openSshKeysModal('keys');
          else if (tool === 'tunnels') openTunnelsModal();
          else openNetToolsModal(tool);
        });
      });
      window.addEventListener('click', (e) => {
        if (toolsPop && !toolsPop.contains(e.target) && !document.getElementById('btn-tools')?.contains(e.target)) {
          toolsPop.classList.add('hidden');
        }
      });
      document.getElementById('btn-net-close')?.addEventListener('click', closeNetToolsModal);
      document.getElementById('net-tools-modal')?.addEventListener('click', (e) => {
        if (e.target?.id === 'net-tools-modal') closeNetToolsModal();
      });
      document.querySelectorAll('.net-tab').forEach((btn) => {
        btn.addEventListener('click', () => switchNetToolsTab(btn.dataset.netTab));
      });
      document.querySelectorAll('.net-pivot-btn').forEach((btn) => {
        btn.addEventListener('click', () => pivotNetToolsHost(btn.dataset.pivotFrom, btn.dataset.pivotTo));
      });

      // Ping controls
      document.getElementById('btn-net-ping-toggle')?.addEventListener('click', () => {
        if (netPing.running) stopNetPing();
        else startNetPing();
      });
      document.getElementById('btn-net-ping-clear')?.addEventListener('click', resetNetPingStats);
      document.getElementById('net-ping-session')?.addEventListener('change', (e) => {
        if (e.target.value) document.getElementById('net-ping-host').value = e.target.value;
      });
      document.getElementById('net-ping-host')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); if (!netPing.running) startNetPing(); }
      });
      document.getElementById('net-ping-interval')?.addEventListener('change', () => {
        if (netPing.running) { stopNetPing(); startNetPing(); }
      });

      // DNS controls
      document.getElementById('net-dns-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        await runNetDnsLookup();
      });

      // Multi-Host Ping controls
      document.getElementById('btn-net-mp-load')?.addEventListener('click', loadMultiPingFromSource);
      document.getElementById('btn-net-mp-add')?.addEventListener('click', () => addMultiPingFromInput());
      const mpAddInput = document.getElementById('net-mp-add-input');
      mpAddInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); addMultiPingFromInput(); }
      });
      mpAddInput?.addEventListener('paste', (e) => {
        const pasted = e.clipboardData?.getData('text') || '';
        if (pasted.includes('\n')) {
          e.preventDefault();
          addMultiPingFromText(pasted);
          mpAddInput.value = '';
        }
      });
      document.getElementById('btn-net-mp-toggle')?.addEventListener('click', () => {
        if (netMultiPing.running) stopNetMultiPing();
        else startNetMultiPing();
      });
      document.getElementById('net-mp-interval')?.addEventListener('change', () => {
        if (netMultiPing.running) { stopNetMultiPing(); startNetMultiPing(); }
      });
      document.getElementById('btn-net-mp-reset')?.addEventListener('click', resetNetMultiPingStats);
      document.getElementById('btn-net-mp-clear')?.addEventListener('click', clearNetMultiPingList);
      document.getElementById('btn-net-mp-copy')?.addEventListener('click', (e) => {
        const mp = window.NovaXMultiPing;
        if (!mp || !netMultiPing.hosts.length) return;
        copyTextWithFeedback(mp.formatMultiPingCsv(netMultiPing.hosts), e.currentTarget);
      });
      document.querySelectorAll('.net-mp-filter').forEach((btn) => {
        btn.addEventListener('click', () => {
          netMultiPing.filter = btn.dataset.mpFilter || 'all';
          document.querySelectorAll('.net-mp-filter').forEach((b) => b.classList.toggle('active', b === btn));
          renderNetMultiPingTable();
        });
      });

      // Traceroute controls
      document.getElementById('net-trace-session')?.addEventListener('change', (e) => {
        if (e.target.value) document.getElementById('net-trace-host').value = e.target.value;
      });
      document.getElementById('net-trace-host')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); if (!netTrace.running) startNetTraceroute(); }
      });
      document.getElementById('btn-net-trace-toggle')?.addEventListener('click', () => {
        if (netTrace.running) stopNetTraceroute();
        else startNetTraceroute();
      });
      document.getElementById('btn-net-trace-clear')?.addEventListener('click', clearNetTraceroute);
      document.getElementById('btn-net-trace-copy')?.addEventListener('click', (e) => {
        copyNetTracerouteResult(e.currentTarget);
      });
      if (!netTrace.unsub && window.mobaApi?.netTools?.onTracerouteEvent) {
        netTrace.unsub = window.mobaApi.netTools.onTracerouteEvent(handleNetTracerouteEvent);
      }

      // Subnet / CIDR Calculator controls
      const cidrSel = document.getElementById('net-sub-cidr');
      if (cidrSel && !cidrSel.options.length) {
        for (let p = 32; p >= 0; p--) {
          const opt = document.createElement('option');
          opt.value = String(p);
          opt.textContent = `/${p}`;
          if (p === 24) opt.selected = true;
          cidrSel.appendChild(opt);
        }
      }
      document.getElementById('net-sub-input')?.addEventListener('input', () => updateNetSubnetCalc('input'));
      cidrSel?.addEventListener('change', () => updateNetSubnetCalc('cidr'));
      document.getElementById('net-sub-mask')?.addEventListener('input', () => updateNetSubnetCalc('mask'));
      document.querySelectorAll('.net-cidr-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (cidrSel) cidrSel.value = btn.dataset.cidr;
          updateNetSubnetCalc('cidr');
        });
      });
      document.getElementById('net-sub-split-prefix')?.addEventListener('change', renderNetSubnetSplit);
      updateNetSubnetCalc('input');
    }

    function switchNetToolsTab(name = 'ping') {
      document.querySelectorAll('.net-tab').forEach((b) => b.classList.toggle('active', b.dataset.netTab === name));
      document.querySelectorAll('.net-pane').forEach((p) => p.classList.toggle('active', p.id === `net-pane-${name}`));
      if (name === 'subnet') updateNetSubnetCalc('input');
    }

    function openNetToolsModal(tab = 'ping') {
      const targetTab = typeof tab === 'string' ? tab : 'ping';
      populateNetTargetSelect('net-ping-session');
      populateNetTargetSelect('net-trace-session');
      populateMultiPingSourceSelect();

      const activeHost = getActiveTabHost();
      if (activeHost) {
        const tabInput = getNetTabHostInput(targetTab);
        if (tabInput && !tabInput.value.trim()) tabInput.value = activeHost;
      }

      switchNetToolsTab(targetTab);
      document.getElementById('net-tools-modal')?.classList.remove('hidden');
      if (targetTab === 'ping') drawNetPingChart();
      if (targetTab === 'multiping') renderNetMultiPingTable();

      const focusMap = {
        ping: 'net-ping-host',
        multiping: 'net-mp-add-input',
        dns: 'net-dns-host',
        traceroute: 'net-trace-host',
        subnet: 'net-sub-input'
      };
      setTimeout(() => document.getElementById(focusMap[targetTab] || 'net-ping-host')?.focus(), 20);
    }

    function closeNetToolsModal() {
      stopNetPing();
      stopNetMultiPing();
      stopNetTraceroute();
      document.getElementById('net-tools-modal')?.classList.add('hidden');
    }

    // --- Multi-Host Ping Monitor ---
    function populateMultiPingSourceSelect() {
      const sel = document.getElementById('net-mp-source');
      if (!sel) return;
      const prev = sel.value;
      sel.innerHTML = '';
      const addOpt = (val, text) => {
        const o = document.createElement('option');
        o.value = val;
        o.textContent = text;
        sel.appendChild(o);
      };
      const allWithHost = state.sessions.filter((s) => s.host);
      const openWithHost = state.tabs.filter((t) => t.sessionConfig?.host);
      addOpt('all-sessions', `All Saved Sessions (${allWithHost.length})`);
      addOpt('open-tabs', `Open Tabs (${openWithHost.length})`);

      const folders = [...new Set(allWithHost.map((s) => s.folder || 'Default'))].sort((a, b) => a.localeCompare(b));
      for (const f of folders) {
        const cnt = allWithHost.filter((s) => (s.folder || 'Default') === f).length;
        addOpt(`folder:${f}`, `Folder: ${f} (${cnt})`);
      }
      if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
    }

    function addMultiPingItems(items) {
      const mp = window.NovaXMultiPing;
      if (!mp || !Array.isArray(items)) return;
      const existing = new Set(netMultiPing.hosts.map((h) => h.host.toLowerCase()));
      for (const item of items) {
        if (netMultiPing.hosts.length >= netMultiPing.maxHosts) break;
        const host = String(item.host || '').trim();
        if (!host) continue;
        const key = host.toLowerCase();
        if (existing.has(key)) continue;
        existing.add(key);
        netMultiPing.hosts.push(mp.createHostState(item));
      }
      renderNetMultiPingTable();
    }

    function loadMultiPingFromSource() {
      const val = document.getElementById('net-mp-source')?.value || 'all-sessions';
      let items = [];
      if (val === 'all-sessions') {
        items = state.sessions.filter((s) => s.host).map((s) => ({ host: s.host, label: s.name, sessionId: s.id }));
      } else if (val === 'open-tabs') {
        items = state.tabs.filter((t) => t.sessionConfig?.host).map((t) => ({
          host: t.sessionConfig.host,
          label: t.title || t.sessionConfig.host,
          sessionId: t.sessionConfig?.id || ''
        }));
      } else if (val.startsWith('folder:')) {
        const folder = val.slice(7);
        items = state.sessions
          .filter((s) => s.host && (s.folder || 'Default') === folder)
          .map((s) => ({ host: s.host, label: s.name, sessionId: s.id }));
      }
      addMultiPingItems(items);
    }

    function addMultiPingFromText(text) {
      const mp = window.NovaXMultiPing;
      if (!mp) return;
      const remaining = Math.max(0, netMultiPing.maxHosts - netMultiPing.hosts.length);
      if (!remaining) return;
      const parsed = mp.parseHostList(text, remaining);
      addMultiPingItems(parsed);
    }

    function addMultiPingFromInput() {
      const inp = document.getElementById('net-mp-add-input');
      if (!inp) return;
      const text = inp.value.trim();
      if (!text) return;
      addMultiPingFromText(text);
      inp.value = '';
    }

    function setMultiPingAlert(text, kind = '') {
      const el = document.getElementById('net-mp-alert');
      if (!el) return;
      if (!text) {
        el.className = 'net-mp-alert hidden';
        el.textContent = '';
        return;
      }
      el.className = `net-mp-alert ${kind}`.trim();
      el.textContent = text;
    }

    function resetNetMultiPingStats() {
      const mp = window.NovaXMultiPing;
      netMultiPing.round = 0;
      netMultiPing.hosts = netMultiPing.hosts.map((h) => mp.createHostState({ host: h.host, label: h.label, sessionId: h.sessionId }));
      setMultiPingAlert('');
      renderNetMultiPingTable();
    }

    function clearNetMultiPingList() {
      stopNetMultiPing();
      netMultiPing.round = 0;
      netMultiPing.hosts = [];
      setMultiPingAlert('');
      renderNetMultiPingTable();
    }

    function renderNetMultiPingTable() {
      const tbody = document.getElementById('net-mp-tbody');
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
      const upCount = netMultiPing.hosts.filter((h) => h.status === 'up').length;
      const downCount = netMultiPing.hosts.filter((h) => h.status === 'down').length;
      set('net-mp-st-total', netMultiPing.hosts.length);
      set('net-mp-st-up', upCount);
      set('net-mp-st-down', downCount);
      set('net-mp-st-round', netMultiPing.round);

      if (!tbody) return;
      const visible = netMultiPing.hosts.filter((h) => {
        if (netMultiPing.filter === 'up') return h.status === 'up';
        if (netMultiPing.filter === 'down') return h.status === 'down';
        return true;
      });

      if (!visible.length) {
        const msg = netMultiPing.hosts.length
          ? `No hosts match filter "${netMultiPing.filter.toUpperCase()}".`
          : 'Load a folder/sessions or add hosts above, then click Start. (Double-click a saved session row to connect)';
        tbody.innerHTML = `<tr><td colspan="7" class="net-table-empty">${escapeHtmlSafe(msg)}</td></tr>`;
        return;
      }

      const now = Date.now();
      tbody.innerHTML = visible.map((h) => {
        const isFreshFlip = h.lastChangedAt && (now - h.lastChangedAt) < 5000;
        const rowCls = [
          h.sessionId ? 'net-mp-row-session' : '',
          isFreshFlip && h.lastTransition === 'up->down' ? 'net-mp-row-flash-down' : '',
          isFreshFlip && h.lastTransition === 'down->up' ? 'net-mp-row-flash-up' : ''
        ].filter(Boolean).join(' ');
        const badge = h.status === 'up'
          ? '<span class="net-badge net-badge-ok">UP</span>'
          : h.status === 'down'
            ? '<span class="net-badge net-badge-timeout">DOWN</span>'
            : '<span class="net-badge net-badge-wait">WAIT</span>';
        const lastTxt = h.lastMs !== null ? `${h.lastMs} ms` : (h.status === 'down' ? 'timeout' : '-');
        const avgTxt = h.avgMs !== null ? `${h.avgMs} ms` : '-';
        const minMaxTxt = h.minMs !== null ? `${h.minMs} / ${h.maxMs}` : '-';
        const lossTxt = h.sent ? `${h.lost}/${h.sent} (${h.lossPct}%)` : '-';
        const nameHtml = h.label && h.label !== h.host
          ? `<span>${escapeHtmlSafe(h.label)}</span><span class="net-hop-host">${escapeHtmlSafe(h.host)}</span>`
          : `<span>${escapeHtmlSafe(h.host)}</span>`;
        const connBtn = h.sessionId
          ? `<button type="button" class="mini-btn net-mp-connect" data-mp-sid="${escapeHtmlSafe(h.sessionId)}" title="Open session">SSH</button>`
          : '';
        return `<tr class="${rowCls}" data-mp-host="${escapeHtmlSafe(h.host)}" data-mp-sid="${escapeHtmlSafe(h.sessionId || '')}">
          <td>${nameHtml}</td>
          <td>${badge}</td>
          <td>${escapeHtmlSafe(lastTxt)}</td>
          <td>${escapeHtmlSafe(avgTxt)}</td>
          <td>${escapeHtmlSafe(minMaxTxt)}</td>
          <td>${escapeHtmlSafe(lossTxt)}</td>
          <td><div class="net-mp-actions">
            ${connBtn}
            <button type="button" class="mini-btn net-mp-trace" data-mp-host="${escapeHtmlSafe(h.host)}" title="Send to Traceroute">Trace</button>
            <button type="button" class="mini-btn net-mp-del" data-mp-host="${escapeHtmlSafe(h.host)}" title="Remove">x</button>
          </div></td>
        </tr>`;
      }).join('');

      tbody.querySelectorAll('.net-mp-row-session').forEach((tr) => {
        tr.addEventListener('dblclick', () => {
          const sid = tr.dataset.mpSid;
          const sess = state.sessions.find((s) => s.id === sid);
          if (sess) {
            closeNetToolsModal();
            createTerminalTab(sess);
          }
        });
      });
      tbody.querySelectorAll('.net-mp-connect').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const sess = state.sessions.find((s) => s.id === btn.dataset.mpSid);
          if (sess) {
            closeNetToolsModal();
            createTerminalTab(sess);
          }
        });
      });
      tbody.querySelectorAll('.net-mp-trace').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const host = btn.dataset.mpHost;
          const trInput = document.getElementById('net-trace-host');
          if (host && trInput) trInput.value = host;
          switchNetToolsTab('traceroute');
          setTimeout(() => trInput?.focus(), 20);
        });
      });
      tbody.querySelectorAll('.net-mp-del').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const host = btn.dataset.mpHost;
          netMultiPing.hosts = netMultiPing.hosts.filter((h) => h.host !== host);
          renderNetMultiPingTable();
        });
      });
    }

    async function runNetMultiPingRound() {
      if (!netMultiPing.running || netMultiPing.busy || !netMultiPing.hosts.length) return;
      const mp = window.NovaXMultiPing;
      if (!mp) return;
      netMultiPing.busy = true;
      const mySeq = netMultiPing.runSeq;
      netMultiPing.round += 1;
      const snapshot = [...netMultiPing.hosts];
      let idx = 0;

      const worker = async () => {
        while (idx < snapshot.length && netMultiPing.running && netMultiPing.runSeq === mySeq) {
          const row = snapshot[idx++];
          if (!row) continue;
          let res;
          try {
            res = await window.mobaApi.netTools.ping(row.host, 2000);
          } catch (err) {
            res = { ok: false, alive: false, error: err?.message || 'Ping failed' };
          }
          if (!netMultiPing.running || netMultiPing.runSeq !== mySeq) return;
          const { transition } = mp.applyPingSample(row, res?.ok ? res : { alive: false, error: res?.error || 'Error' });
          if (transition) {
            const t = new Date().toLocaleTimeString();
            const name = row.label || row.host;
            if (transition === 'up->down') {
              setMultiPingAlert(`[${t}] ${name} (${row.host}) UP -> DOWN`, 'down');
            } else {
              setMultiPingAlert(`[${t}] ${name} (${row.host}) DOWN -> UP`, 'up');
            }
          }
          renderNetMultiPingTable();
        }
      };

      const workers = [];
      const count = Math.min(netMultiPing.concurrency, snapshot.length);
      for (let i = 0; i < count; i++) workers.push(worker());
      await Promise.all(workers);
      if (netMultiPing.runSeq === mySeq) netMultiPing.busy = false;
    }

    function startNetMultiPing() {
      if (!netMultiPing.hosts.length) {
        loadMultiPingFromSource();
        if (!netMultiPing.hosts.length) {
          document.getElementById('net-mp-add-input')?.focus();
          return;
        }
      }
      netMultiPing.runSeq += 1;
      netMultiPing.running = true;
      netMultiPing.busy = false;
      const btn = document.getElementById('btn-net-mp-toggle');
      if (btn) btn.innerHTML = '&#9632; Stop';
      const every = Number(document.getElementById('net-mp-interval')?.value) || 2000;
      runNetMultiPingRound();
      netMultiPing.timer = setInterval(runNetMultiPingRound, every);
    }

    function stopNetMultiPing() {
      netMultiPing.running = false;
      netMultiPing.busy = false;
      netMultiPing.runSeq += 1;
      if (netMultiPing.timer) clearInterval(netMultiPing.timer);
      netMultiPing.timer = null;
      const btn = document.getElementById('btn-net-mp-toggle');
      if (btn) btn.innerHTML = '&#9654; Start';
    }

    // --- Traceroute ---
    function setNetTraceStatus(text, kind = '') {
      const el = document.getElementById('net-trace-status');
      if (!el) return;
      el.className = `net-trace-status ${kind}`.trim();
      el.textContent = text;
    }

    function setNetTraceRunningUi(running) {
      netTrace.running = running;
      const btn = document.getElementById('btn-net-trace-toggle');
      if (btn) btn.innerHTML = running ? '&#9632; Stop' : '&#9654; Start';
    }

    function renderNetTraceRows() {
      const tbody = document.getElementById('net-trace-tbody');
      if (!tbody) return;
      if (!netTrace.hops.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="net-table-empty">No hops yet.</td></tr>';
        return;
      }
      tbody.innerHTML = netTrace.hops.map((h) => {
        const hostDisplay = h.timedOut
          ? '<span class="net-log-err">* (Request timed out)</span>'
          : h.hostname
            ? `<span>${escapeHtmlSafe(h.ip)}</span><span class="net-hop-host">${escapeHtmlSafe(h.hostname)}</span>`
            : `<span>${escapeHtmlSafe(h.ip)}</span>`;
        const badge = h.timedOut
          ? '<span class="net-badge net-badge-timeout">TIMEOUT *</span>'
          : h.partial
            ? '<span class="net-badge net-badge-partial">PARTIAL</span>'
            : '<span class="net-badge net-badge-ok">OK</span>';
        return `<tr>
          <td>${escapeHtmlSafe(String(h.hop))}</td>
          <td>${hostDisplay}</td>
          <td>${escapeHtmlSafe(h.rtt1)}</td>
          <td>${escapeHtmlSafe(h.rtt2)}</td>
          <td>${escapeHtmlSafe(h.rtt3)}</td>
          <td>${badge}</td>
        </tr>`;
      }).join('');
      const wrap = tbody.closest('.net-table-wrap');
      if (wrap) wrap.scrollTop = wrap.scrollHeight;
    }

    function clearNetTraceroute() {
      netTrace.hops = [];
      netTrace.infoLines = [];
      renderNetTraceRows();
      if (!netTrace.running) setNetTraceStatus('Ready. Enter a host or IP and click Start.');
    }

    async function startNetTraceroute() {
      const host = document.getElementById('net-trace-host')?.value.trim();
      if (!host) {
        document.getElementById('net-trace-host')?.focus();
        return;
      }
      const maxHops = Number(document.getElementById('net-trace-maxhops')?.value) || 30;
      const timeoutMs = Number(document.getElementById('net-trace-timeout')?.value) || 2000;
      const resolveHostnames = Boolean(document.getElementById('net-trace-resolve')?.checked);

      netTrace.hops = [];
      netTrace.infoLines = [];
      netTrace.target = host;
      renderNetTraceRows();
      setNetTraceRunningUi(true);
      setNetTraceStatus(`Tracing route to ${host} (max ${maxHops} hops, ${resolveHostnames ? 'DNS resolve on' : '-d fast mode'})...`, 'running');

      const res = await window.mobaApi.netTools.tracerouteStart({ host, maxHops, timeoutMs, resolveHostnames });
      if (!res?.ok) {
        setNetTraceRunningUi(false);
        setNetTraceStatus(res?.error || 'Failed to start traceroute.', 'err');
        return;
      }
      netTrace.runId = res.runId;
    }

    async function stopNetTraceroute() {
      if (!netTrace.running && !netTrace.runId) return;
      const runId = netTrace.runId;
      setNetTraceRunningUi(false);
      if (runId) {
        try { await window.mobaApi.netTools.tracerouteStop(runId); } catch {}
      }
      setNetTraceStatus(`Stopped after ${netTrace.hops.length} hop(s).`);
    }

    function handleNetTracerouteEvent(payload) {
      if (!payload || !netTrace.runId || payload.runId !== netTrace.runId) return;
      if (payload.type === 'hop' && payload.hop) {
        netTrace.hops.push(payload.hop);
        renderNetTraceRows();
        setNetTraceStatus(`Tracing ${netTrace.target} — ${netTrace.hops.length} hop(s) received...`, 'running');
      } else if (payload.type === 'info' && payload.text) {
        netTrace.infoLines.push(payload.text);
        if (netTrace.running && !netTrace.hops.length) {
          setNetTraceStatus(payload.text, 'running');
        }
      } else if (payload.type === 'error') {
        setNetTraceRunningUi(false);
        setNetTraceStatus(payload.error || 'Traceroute error.', 'err');
      } else if (payload.type === 'done') {
        setNetTraceRunningUi(false);
        if (payload.stopped) {
          setNetTraceStatus(`Stopped after ${netTrace.hops.length} hop(s).`);
        } else if (!netTrace.hops.length && netTrace.infoLines.length) {
          setNetTraceStatus(netTrace.infoLines[netTrace.infoLines.length - 1], payload.code ? 'err' : '');
        } else {
          setNetTraceStatus(`Trace complete to ${netTrace.target} (${netTrace.hops.length} hop(s)).`);
        }
      }
    }

    function copyNetTracerouteResult(btn) {
      if (!netTrace.hops.length && !netTrace.infoLines.length) return;
      const header = `Traceroute to ${netTrace.target || 'target'}\nHop\tIP / Host\tRTT 1\tRTT 2\tRTT 3\tStatus`;
      const rows = netTrace.hops.map((h) => {
        const dest = h.timedOut ? '*' : (h.hostname ? `${h.ip} (${h.hostname})` : h.ip);
        const st = h.timedOut ? 'TIMEOUT' : (h.partial ? 'PARTIAL' : 'OK');
        return `${h.hop}\t${dest}\t${h.rtt1}\t${h.rtt2}\t${h.rtt3}\t${st}`;
      });
      copyTextWithFeedback([header, ...rows].join('\n'), btn);
    }

    // --- Subnet / CIDR & Cisco Wildcard Calculator ---
    function updateNetSubnetCalc(source = 'input') {
      const calc = window.NovaXSubnetCalc;
      if (!calc) return;
      const inputEl = document.getElementById('net-sub-input');
      const cidrEl = document.getElementById('net-sub-cidr');
      const maskEl = document.getElementById('net-sub-mask');
      const errEl = document.getElementById('net-sub-error');
      if (!inputEl || !cidrEl || !maskEl) return;

      let raw = inputEl.value.trim();
      let ipOnly = raw.includes('/') ? raw.slice(0, raw.indexOf('/')).trim() : raw;
      let res;

      if (source === 'cidr') {
        const p = Number(cidrEl.value);
        if (ipOnly) inputEl.value = `${ipOnly}/${p}`;
        res = calc.calculateSubnet(ipOnly || '192.168.10.25', p);
        if (res.ok) maskEl.value = res.mask;
      } else if (source === 'mask') {
        const p = calc.maskToCidr(maskEl.value.trim());
        if (p === null) {
          res = { ok: false, error: 'Invalid subnet mask (bits must be contiguous).' };
        } else {
          cidrEl.value = String(p);
          if (ipOnly) inputEl.value = `${ipOnly}/${p}`;
          res = calc.calculateSubnet(ipOnly || '192.168.10.25', p);
        }
      } else {
        res = calc.calculateSubnet(raw, cidrEl.value);
        if (res.ok) {
          cidrEl.value = String(res.prefix);
          maskEl.value = res.mask;
        }
      }

      if (!res?.ok) {
        netSubnetLastResult = null;
        if (errEl) {
          errEl.textContent = res?.error || 'Invalid input.';
          errEl.classList.remove('hidden');
        }
        return;
      }

      if (errEl) errEl.classList.add('hidden');
      netSubnetLastResult = res;

      const grid = document.getElementById('net-sub-grid');
      if (grid) {
        const cards = [
          { lbl: 'Network Address', val: `${res.network}/${res.prefix}` },
          { lbl: 'Broadcast Address', val: res.broadcast },
          { lbl: 'Usable Host Range', val: res.usableRange },
          { lbl: 'Usable Hosts', val: res.usableHosts.toLocaleString() },
          { lbl: 'Subnet Mask', val: res.mask },
          { lbl: 'Cisco Wildcard Mask', val: res.wildcard, highlight: true },
          { lbl: 'Total Addresses', val: res.totalAddresses.toLocaleString() },
          { lbl: 'IP Scope', val: res.scope }
        ];
        grid.innerHTML = cards.map((c) => `
          <div class="net-sub-card${c.highlight ? ' highlight' : ''}">
            <span class="net-sub-lbl">${escapeHtmlSafe(c.lbl)}</span>
            <span class="net-sub-val">${escapeHtmlSafe(c.val)}</span>
          </div>`).join('');
      }

      const snipWrap = document.getElementById('net-sub-snippets');
      if (snipWrap) {
        const items = [
          { tag: 'OSPF Network', code: res.snippets.ospf },
          { tag: 'Cisco ACL (Std)', code: res.snippets.aclStd },
          { tag: 'Cisco ACL (Ext)', code: res.snippets.aclExt },
          { tag: 'Static Route', code: res.snippets.staticRoute },
          { tag: 'Interface IP', code: res.snippets.iface }
        ];
        snipWrap.innerHTML = items.map((item, i) => `
          <div class="net-cisco-row">
            <span class="net-cisco-tag">${escapeHtmlSafe(item.tag)}</span>
            <code class="net-cisco-code">${escapeHtmlSafe(item.code)}</code>
            <button type="button" class="mini-btn net-cisco-copy" data-snip-idx="${i}">Copy</button>
          </div>`).join('');
        snipWrap.querySelectorAll('.net-cisco-copy').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.dataset.snipIdx);
            copyTextWithFeedback(items[idx]?.code || '', btn);
          });
        });
      }

      // Populate target split prefix options (n+1 .. 32)
      const splitSel = document.getElementById('net-sub-split-prefix');
      if (splitSel) {
        const prevVal = Number(splitSel.value);
        splitSel.innerHTML = '';
        if (res.prefix >= 32) {
          const opt = document.createElement('option');
          opt.value = '';
          opt.textContent = 'Cannot split /32';
          splitSel.appendChild(opt);
          splitSel.disabled = true;
        } else {
          splitSel.disabled = false;
          const defaultTarget = Math.min(res.prefix + 2, 32);
          const chosen = (prevVal > res.prefix && prevVal <= 32) ? prevVal : defaultTarget;
          for (let t = res.prefix + 1; t <= 32; t++) {
            const count = Math.pow(2, t - res.prefix);
            const opt = document.createElement('option');
            opt.value = String(t);
            opt.textContent = `/${t} (${count.toLocaleString()} subnets)`;
            if (t === chosen) opt.selected = true;
            splitSel.appendChild(opt);
          }
        }
      }
      renderNetSubnetSplit();
    }

    function renderNetSubnetSplit() {
      const calc = window.NovaXSubnetCalc;
      const tbody = document.getElementById('net-sub-split-tbody');
      const summary = document.getElementById('net-sub-split-summary');
      const splitSel = document.getElementById('net-sub-split-prefix');
      if (!calc || !tbody || !splitSel) return;

      if (!netSubnetLastResult || netSubnetLastResult.prefix >= 32 || !splitSel.value) {
        if (summary) summary.textContent = '';
        tbody.innerHTML = '<tr><td colspan="5" class="net-table-empty">Prefix /32 cannot be subdivided.</td></tr>';
        return;
      }

      const targetPrefix = Number(splitSel.value);
      const split = calc.splitSubnets(netSubnetLastResult.networkInt, netSubnetLastResult.prefix, targetPrefix, 256);
      if (!split.ok) {
        if (summary) summary.textContent = split.error;
        tbody.innerHTML = '';
        return;
      }

      if (summary) {
        summary.textContent = split.truncated
          ? `Showing first ${split.rows.length} of ${split.totalSubnets.toLocaleString()} subnets`
          : `${split.totalSubnets.toLocaleString()} subnet(s)`;
      }
      tbody.innerHTML = split.rows.map((r) => `
        <tr>
          <td>${r.index}</td>
          <td>${escapeHtmlSafe(r.cidr)}</td>
          <td>${escapeHtmlSafe(r.usableRange)}</td>
          <td>${escapeHtmlSafe(r.broadcast)}</td>
          <td>${r.usableHosts.toLocaleString()}</td>
        </tr>`).join('');
    }

    function resetNetPingStats() {
      netPing.sent = 0;
      netPing.lost = 0;
      netPing.samples = [];
      const log = document.getElementById('net-ping-log');
      if (log) log.innerHTML = '';
      renderNetPingStats();
      drawNetPingChart();
    }

    function renderNetPingStats() {
      const rtts = netPing.samples.filter((v) => v !== null);
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      const fmt = (v) => `${Math.round(v * 10) / 10} ms`;
      set('net-st-sent', netPing.sent);
      set('net-st-lost', netPing.lost);
      set('net-st-loss', `${netPing.sent ? Math.round((netPing.lost / netPing.sent) * 100) : 0}%`);
      const last = netPing.samples[netPing.samples.length - 1];
      set('net-st-last', last === undefined ? '-' : last === null ? 'timeout' : fmt(last));
      set('net-st-min', rtts.length ? fmt(Math.min(...rtts)) : '-');
      set('net-st-max', rtts.length ? fmt(Math.max(...rtts)) : '-');
      set('net-st-avg', rtts.length ? fmt(rtts.reduce((a, b) => a + b, 0) / rtts.length) : '-');
    }

    function drawNetPingChart() {
      const c = document.getElementById('net-ping-chart');
      if (!c) return;
      const ctx = c.getContext('2d');
      const w = c.width;
      const h = c.height;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#12141a';
      ctx.fillRect(0, 0, w, h);
      const data = netPing.samples;
      const rtts = data.filter((v) => v !== null);
      const top = Math.max(10, ...(rtts.length ? rtts : [10])) * 1.2;
      ctx.strokeStyle = '#262a36';
      ctx.fillStyle = '#64748b';
      ctx.font = '10px Consolas, monospace';
      for (let i = 0; i <= 3; i++) {
        const y = 8 + ((h - 20) * i) / 3;
        ctx.beginPath(); ctx.moveTo(34, y); ctx.lineTo(w, y); ctx.stroke();
        ctx.fillText(`${Math.round(top * (1 - i / 3))}`, 2, y + 3);
      }
      const step = (w - 40) / (netPing.max - 1);
      const xOf = (i) => 38 + i * step;
      const yOf = (v) => 8 + (h - 20) * (1 - v / top);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let pen = false;
      data.forEach((v, i) => {
        if (v === null) { pen = false; return; }
        if (!pen) { ctx.moveTo(xOf(i), yOf(v)); pen = true; } else ctx.lineTo(xOf(i), yOf(v));
      });
      ctx.stroke();
      ctx.fillStyle = '#ef4444';
      data.forEach((v, i) => { if (v === null) ctx.fillRect(xOf(i) - 2, h - 12, 4, 8); });
    }

    async function netPingTick() {
      if (!netPing.running || netPing.busy) return;
      const host = document.getElementById('net-ping-host')?.value.trim();
      netPing.busy = true;
      const res = await window.mobaApi.netTools.ping(host, 2000);
      netPing.busy = false;
      if (!netPing.running) return;
      if (!res?.ok) {
        stopNetPing();
        const log = document.getElementById('net-ping-log');
        if (log) log.insertAdjacentHTML('afterbegin', `<div class="net-log-err">${escapeHtmlSafe(res?.error || 'Ping failed')}</div>`);
        return;
      }
      netPing.sent += 1;
      const alive = Boolean(res.alive);
      if (!alive) netPing.lost += 1;
      netPing.samples.push(alive ? res.rtt : null);
      if (netPing.samples.length > netPing.max) netPing.samples.shift();
      const log = document.getElementById('net-ping-log');
      if (log) {
        const t = new Date().toLocaleTimeString();
        log.insertAdjacentHTML('afterbegin', alive
          ? `<div>[${t}] Reply from ${escapeHtmlSafe(host)}: time=${res.rtt} ms</div>`
          : `<div class="net-log-err">[${t}] ${escapeHtmlSafe(res.error || 'Request timed out')}</div>`);
        while (log.children.length > 200) log.lastElementChild.remove();
      }
      renderNetPingStats();
      drawNetPingChart();
    }

    function startNetPing() {
      const host = document.getElementById('net-ping-host')?.value.trim();
      if (!host) {
        document.getElementById('net-ping-host')?.focus();
        return;
      }
      resetNetPingStats();
      netPing.running = true;
      const btn = document.getElementById('btn-net-ping-toggle');
      if (btn) btn.innerHTML = '&#9632; Stop';
      const every = Number(document.getElementById('net-ping-interval')?.value) || 1000;
      netPingTick();
      netPing.timer = setInterval(netPingTick, every);
    }

    function stopNetPing() {
      netPing.running = false;
      if (netPing.timer) clearInterval(netPing.timer);
      netPing.timer = null;
      const btn = document.getElementById('btn-net-ping-toggle');
      if (btn) btn.innerHTML = '&#9654; Start';
    }

    async function runNetDnsLookup() {
      const host = document.getElementById('net-dns-host')?.value.trim();
      const out = document.getElementById('net-dns-result');
      if (!host || !out) return;
      out.innerHTML = '<div class="sk-empty">Looking up...</div>';
      const res = await window.mobaApi.netTools.dns(host);
      if (!res?.ok || !res.records?.length) {
        out.innerHTML = `<div class="sk-empty">${escapeHtmlSafe(res?.error || 'No records found.')}</div>`;
        return;
      }
      out.innerHTML = res.records.map((r) => `
        <div class="sk-card"><div class="sk-card-info"><div class="sk-card-title"><span class="sk-type-badge">${escapeHtmlSafe(r.type)}</span><span>${escapeHtmlSafe(r.value)}</span></div></div></div>`).join('');
    }

    return {
      initNetToolsHelpers,
      openNetToolsModal,
      closeNetToolsModal
    };
  }

  global.NovaXNetToolsUi = { create };
})(window);
