(function (global) {
  function create({ state, els, getTab }) {
    let confirmModalQueue = Promise.resolve();

    function showConfirmModal({
      title = 'Confirm',
      message = '',
      confirmText = 'Confirm',
      cancelText = 'Cancel',
      danger = false
    } = {}) {
      const run = () => new Promise((resolve) => {
        const modal = document.getElementById('confirm-modal');
        const titleEl = document.getElementById('confirm-modal-title');
        const msgEl = document.getElementById('confirm-modal-message');
        const okBtn = document.getElementById('btn-confirm-ok');
        const cancelBtn = document.getElementById('btn-confirm-cancel');
        const closeBtn = document.getElementById('btn-confirm-close');

        if (!modal || !titleEl || !msgEl || !okBtn || !cancelBtn || !closeBtn) {
          resolve(false);
          return;
        }

        const prevFocused = document.activeElement;
        titleEl.textContent = title;
        msgEl.textContent = String(message ?? '');
        okBtn.textContent = confirmText;
        cancelBtn.textContent = cancelText;
        modal.classList.toggle('is-danger', Boolean(danger));
        okBtn.classList.toggle('danger', Boolean(danger));
        okBtn.classList.toggle('primary', !danger);
        modal.classList.remove('hidden');

        let settled = false;
        const finish = (accepted) => {
          if (settled) return;
          settled = true;
          modal.classList.add('hidden');
          okBtn.removeEventListener('click', onOk);
          cancelBtn.removeEventListener('click', onCancel);
          closeBtn.removeEventListener('click', onCancel);
          modal.removeEventListener('click', onBackdrop);
          window.removeEventListener('keydown', onKeyDown, true);

          if (prevFocused && typeof prevFocused.focus === 'function' && document.contains(prevFocused)) {
            try { prevFocused.focus(); } catch {}
          } else {
            const hasOpenModal = Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));
            if (!hasOpenModal) {
              getTab(state.activeTabId)?.term?.focus();
            }
          }
          resolve(Boolean(accepted));
        };

        const onOk = () => finish(true);
        const onCancel = () => finish(false);
        const onBackdrop = (e) => {
          if (e.target === modal) finish(false);
        };
        const onKeyDown = (e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopImmediatePropagation();
            finish(false);
          } else if (e.key === 'Enter') {
            if (document.activeElement === cancelBtn || document.activeElement === closeBtn) {
              e.preventDefault();
              e.stopImmediatePropagation();
              finish(false);
            } else {
              e.preventDefault();
              e.stopImmediatePropagation();
              finish(true);
            }
          }
        };

        okBtn.addEventListener('click', onOk);
        cancelBtn.addEventListener('click', onCancel);
        closeBtn.addEventListener('click', onCancel);
        modal.addEventListener('click', onBackdrop);
        window.addEventListener('keydown', onKeyDown, true);

        if (danger) cancelBtn.focus();
        else okBtn.focus();
      });

      const next = confirmModalQueue.then(run, run);
      confirmModalQueue = next.catch(() => {});
      return next;
    }

    function showToast(message, type = 'info', durationMs = 4500) {
      const container = document.getElementById('toast-container');
      if (!container) return;

      const safeType = type === 'error' || type === 'warn' ? type : 'info';
      while (container.children.length >= 4) {
        container.firstElementChild?.remove();
      }

      const toast = document.createElement('div');
      toast.className = `novax-toast toast-${safeType}`;
      toast.setAttribute('role', safeType === 'error' ? 'alert' : 'status');

      const ico = document.createElement('span');
      ico.className = 'novax-toast-ico';
      ico.textContent = safeType === 'error' ? '✕' : safeType === 'warn' ? '⚠' : 'ℹ';

      const msg = document.createElement('span');
      msg.className = 'novax-toast-msg';
      msg.textContent = String(message ?? '');

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'novax-toast-close';
      closeBtn.setAttribute('aria-label', 'Dismiss notification');
      closeBtn.textContent = '✕';

      toast.appendChild(ico);
      toast.appendChild(msg);
      toast.appendChild(closeBtn);
      container.appendChild(toast);

      let dismissed = false;
      let timer = null;
      let remaining = Math.max(1500, Number(durationMs) || 4500);
      let startedAt = Date.now();

      const dismiss = () => {
        if (dismissed) return;
        dismissed = true;
        clearTimeout(timer);
        toast.classList.add('is-leaving');
        setTimeout(() => { toast.remove(); }, 160);
      };

      const startTimer = (ms) => {
        clearTimeout(timer);
        startedAt = Date.now();
        timer = setTimeout(dismiss, Math.max(1500, ms));
      };

      closeBtn.addEventListener('click', dismiss);
      toast.addEventListener('mouseenter', () => {
        clearTimeout(timer);
        remaining = Math.max(1500, remaining - (Date.now() - startedAt));
      });
      toast.addEventListener('mouseleave', () => {
        if (!dismissed) startTimer(remaining);
      });

      startTimer(remaining);
    }

    function askInputModal({ title = 'Input', label = 'Value', defaultValue = '', placeholder = '' }) {
      return new Promise((resolve) => {
        const prevFocused = document.activeElement;
        const closeBtn = document.getElementById('btn-input-close');
        const cancelBtn = document.getElementById('btn-input-cancel');

        els.inputModalTitle.textContent = title;
        els.inputModalLabel.textContent = label;
        els.inputModalField.value = defaultValue;
        els.inputModalField.placeholder = placeholder;
        els.inputModal.classList.remove('hidden');
        els.inputModalField.focus();
        els.inputModalField.select();

        let settled = false;
        const finish = (result) => {
          if (settled) return;
          settled = true;
          els.inputModal.classList.add('hidden');
          els.inputModalForm.removeEventListener('submit', onSubmit);
          closeBtn?.removeEventListener('click', onCancel);
          cancelBtn?.removeEventListener('click', onCancel);
          els.inputModal.removeEventListener('click', onBackdrop);
          window.removeEventListener('keydown', onKeyDown, true);

          if (prevFocused && typeof prevFocused.focus === 'function' && document.contains(prevFocused)) {
            try { prevFocused.focus(); } catch {}
          } else {
            const hasOpenModal = Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));
            if (!hasOpenModal) {
              getTab(state.activeTabId)?.term?.focus();
            }
          }
          resolve(result);
        };

        const onSubmit = (e) => {
          e.preventDefault();
          const val = els.inputModalField.value.trim();
          finish(val || null);
        };
        const onCancel = () => finish(null);
        const onBackdrop = (e) => {
          if (e.target === els.inputModal) finish(null);
        };
        const onKeyDown = (e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopImmediatePropagation();
            finish(null);
          }
        };

        els.inputModalForm.addEventListener('submit', onSubmit);
        closeBtn?.addEventListener('click', onCancel);
        cancelBtn?.addEventListener('click', onCancel);
        els.inputModal.addEventListener('click', onBackdrop);
        window.addEventListener('keydown', onKeyDown, true);
      });
    }

    function registerModalDismissHandlers(entries = []) {
      const priorityOverlayIds = [
        'confirm-modal',
        'input-modal',
        'hostkey-modal',
        'ask-save-pw-modal',
        'cmd-palette-modal'
      ];

      const focusFirstControl = (modalEl) => {
        if (!modalEl || modalEl.classList.contains('hidden')) return;
        const dlg = modalEl.querySelector('.modal') || modalEl;
        if (dlg.contains(document.activeElement)) return;
        const focusable = dlg.querySelector(
          'input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable && typeof focusable.focus === 'function') {
          try { focusable.focus({ preventScroll: true }); } catch {}
        }
      };

      const restoreTerminalFocusIfIdle = () => {
        const hasOpenModal = Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));
        if (!hasOpenModal) {
          getTab(state.activeTabId)?.term?.focus();
        }
      };

      for (const entry of entries) {
        const modalEl = document.getElementById(entry.id);
        if (!modalEl) continue;

        if (entry.backdrop !== false && !modalEl.dataset.novaxBackdropBound) {
          modalEl.dataset.novaxBackdropBound = '1';
          modalEl.addEventListener('click', (e) => {
            if (e.target === modalEl) {
              entry.close();
              restoreTerminalFocusIfIdle();
            }
          });
        }

        if (!modalEl.dataset.novaxFocusObserver) {
          modalEl.dataset.novaxFocusObserver = '1';
          let wasHidden = modalEl.classList.contains('hidden');
          const observer = new MutationObserver(() => {
            const isHiddenNow = modalEl.classList.contains('hidden');
            if (wasHidden && !isHiddenNow) {
              requestAnimationFrame(() => focusFirstControl(modalEl));
            }
            wasHidden = isHiddenNow;
          });
          observer.observe(modalEl, { attributes: true, attributeFilter: ['class'] });
        }
      }

      window.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        for (const pId of priorityOverlayIds) {
          const el = document.getElementById(pId);
          if (el && !el.classList.contains('hidden')) return;
        }
        for (const entry of entries) {
          const modalEl = document.getElementById(entry.id);
          if (modalEl && !modalEl.classList.contains('hidden')) {
            e.preventDefault();
            entry.close();
            restoreTerminalFocusIfIdle();
            return;
          }
        }
      });
    }

    return { showConfirmModal, showToast, askInputModal, registerModalDismissHandlers };
  }

  global.NovaXDialogs = { create };
})(window);
