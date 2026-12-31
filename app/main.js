"use strict";

(() => {
  const $ = id => document.getElementById(id);

  // ── Global Toast System ──────────────────────────────────────────────────
  window.DocStudio = window.DocStudio || {};

  window.DocStudio.toast = function (message, type = 'info', duration = 3500) {
    const container = $('toast-container');
    if (!container) return;

    const el = document.createElement('div');
    el.className = `toast toast-${type}`;

    let iconSvg = '';
    if (type === 'success') {
      iconSvg = '<svg class="toast-icon i"><use href="#i-ok"/></svg>';
    } else if (type === 'error') {
      iconSvg = '<svg class="toast-icon i"><use href="#i-x"/></svg>';
    } else {
      iconSvg = '<svg class="toast-icon i"><use href="#i-file"/></svg>';
    }

    el.innerHTML = `
      ${iconSvg}
      <div class="toast-body">${message}</div>
      <button class="toast-close" type="button" aria-label="Dismiss">&times;</button>
    `;

    const dismiss = () => {
      if (el.classList.contains('toast-hide')) return;
      el.classList.add('toast-hide');
      setTimeout(() => el.remove(), 200);
    };

    el.onclick = dismiss;
    const closeBtn = el.querySelector('.toast-close');
    if (closeBtn) {
      closeBtn.onclick = e => {
        e.stopPropagation();
        dismiss();
      };
    }

    container.appendChild(el);

    if (duration > 0) {
      setTimeout(dismiss, duration);
    }
  };

  // ── Version Badge Sync ───────────────────────────────────────────────────
  function initVersion() {
    if (window.location.protocol === 'file:') {
      const badge = $('app-ver-badge');
      if (badge) badge.textContent = 'v1.1.0';
      return;
    }
    fetch('version.json')
      .then(res => res.json())
      .then(data => {
        if (data && data.version) {
          const badge = $('app-ver-badge');
          if (badge) badge.textContent = `v${data.version}`;
        }
      })
      .catch(() => {});
  }

  // ── Tabs Navigation ──────────────────────────────────────────────────────
  function setupTabs() {
    const tabs = document.querySelectorAll('.tab');
    const panes = document.querySelectorAll('.tab-pane');

    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        const targetId = tab.dataset.tab;
        if (!targetId) return;

        tabs.forEach(t => {
          t.classList.remove('active');
          t.setAttribute('aria-selected', 'false');
        });
        tab.classList.add('active');
        tab.setAttribute('aria-selected', 'true');

        panes.forEach(pane => {
          if (pane.id === targetId) {
            pane.classList.add('active');
            pane.hidden = false;
          } else {
            pane.classList.remove('active');
            pane.hidden = true;
          }
        });

        if (targetId === 'tab-letters' && window.LetterStudio) {
          window.LetterStudio.redraw();
        } else if (targetId === 'tab-cert' && window.CertificateStudio) {
          window.CertificateStudio.updatePreview();
        }
      });
    });
  }

  // ── Canvas Zoom Controls (Certificates & Letters) ────────────────────────
  function setupZoomControls() {
    // 1. Certificate Canvas Zoom
    const certCanvas = $('cert-canvas');
    const certVal = $('cert-zoom-val');
    const certOut = $('cert-zoom-out');
    const certIn = $('cert-zoom-in');
    const certFit = $('cert-zoom-fit');
    const certPreview = $('cert-preview');

    let certZoom = 1.0;
    const CERT_BASE_WIDTH = 840; // baseline display width in px

    function applyCertZoom(val) {
      certZoom = Math.max(0.4, Math.min(2.5, val));
      if (certCanvas) {
        certCanvas.style.width = Math.round(CERT_BASE_WIDTH * certZoom) + 'px';
        certCanvas.style.maxWidth = 'none';
      }
      if (certVal) {
        certVal.textContent = Math.round(certZoom * 100) + '%';
      }
    }

    if (certOut) certOut.onclick = () => applyCertZoom(certZoom - 0.15);
    if (certIn) certIn.onclick = () => applyCertZoom(certZoom + 0.15);
    if (certVal) certVal.onclick = () => applyCertZoom(1.0);
    if (certFit) {
      certFit.onclick = () => {
        if (!certPreview) return;
        const availableW = certPreview.clientWidth - 64;
        applyCertZoom(availableW / CERT_BASE_WIDTH);
      };
    }

    if (certPreview) {
      certPreview.addEventListener('wheel', e => {
        if (e.ctrlKey) {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.08 : -0.08;
          applyCertZoom(certZoom + delta);
        }
      }, { passive: false });
    }

    // 2. Letter Canvas Zoom
    const cw = $('cw');
    const letVal = $('let-zoom-val');
    const letOut = $('let-zoom-out');
    const letIn = $('let-zoom-in');
    const letFit = $('let-zoom-fit');
    const stage = $('stage');

    let letZoom = 1.0;
    const LET_BASE_WIDTH = 680; // baseline letter width in px

    function applyLetZoom(val) {
      letZoom = Math.max(0.4, Math.min(2.2, val));
      if (cw) {
        cw.style.width = Math.round(LET_BASE_WIDTH * letZoom) + 'px';
        cw.style.maxWidth = 'none';
      }
      if (letVal) {
        letVal.textContent = Math.round(letZoom * 100) + '%';
      }
      if (window.LetterStudio && typeof window.LetterStudio.overlays === 'function') {
        window.LetterStudio.overlays();
      }
    }

    if (letOut) letOut.onclick = () => applyLetZoom(letZoom - 0.15);
    if (letIn) letIn.onclick = () => applyLetZoom(letZoom + 0.15);
    if (letVal) letVal.onclick = () => applyLetZoom(1.0);
    if (letFit) {
      letFit.onclick = () => {
        if (!stage) return;
        const availableW = stage.clientWidth - 80;
        applyLetZoom(availableW / LET_BASE_WIDTH);
      };
    }

    if (stage) {
      stage.addEventListener('wheel', e => {
        if (e.ctrlKey) {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.08 : -0.08;
          applyLetZoom(letZoom + delta);
        }
      }, { passive: false });
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    initVersion();
    setupTabs();
    setupZoomControls();

    if (window.CertificateStudio) {
      window.CertificateStudio.init();
    }

    if (window.LetterStudio) {
      window.LetterStudio.init();
    }
  });
})();
