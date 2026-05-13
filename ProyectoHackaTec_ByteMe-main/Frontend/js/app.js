/*
 * Bootstrap general del frontend IEEPCNLink.
 * Registra el service worker, expone helpers de toasts y formato,
 * y reintenta la cola offline cuando vuelve la conexión.
 */
(function () {
  'use strict';

  // ===== Registro de Service Worker (PWA + offline) =====
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {
        // Ignoramos errores: el SW solo agrega offline,
        // la app funciona online sin él.
      });
    });
  }

  // ===== Reintento de la cola offline al volver online =====
  window.addEventListener('online', () => {
    if (window.offline && typeof window.offline.flush === 'function') {
      window.offline.flush();
    }
  });

  // ===== Helpers de formato compartidos =====
  window.fmt = {
    horaCorta(dateLike) {
      if (!dateLike) return '—';
      const d = new Date(dateLike);
      return String(d.getHours()).padStart(2, '0') + ':' +
             String(d.getMinutes()).padStart(2, '0');
    },
    relativa(dateLike) {
      if (!dateLike) return '—';
      const d = new Date(dateLike);
      const seg = Math.round((Date.now() - d.getTime()) / 1000);
      if (seg < 60)       return `hace ${seg} s`;
      if (seg < 3600)     return `hace ${Math.floor(seg / 60)} min`;
      if (seg < 86400)    return `hace ${Math.floor(seg / 3600)} h`;
      return d.toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    },
    municipio(m) {
      return (m || '').replace(/Gral\./i, 'General').replace(/\bDr\./i, 'Doctor');
    },
  };

  // ===== Tabla responsive: etiqueta cada celda con su <th> =====
  // En móvil el CSS oculta el thead y muestra los labels via `data-label`,
  // así no hay que tocar sel.js ni central.js cuando re-renderean tablas.
  function tagTableRow(tr, ths) {
    Array.from(tr.children).forEach((td, i) => {
      const label = ths[i];
      if (!label) return;
      // Una sola celda colspan=N es estado vacío: no se etiqueta.
      if (td.getAttribute('colspan')) return;
      if (td.getAttribute('data-label') !== label) td.setAttribute('data-label', label);
    });
  }
  function tagTable(table) {
    const ths = Array.from(table.querySelectorAll('thead th')).map(th => th.textContent.trim());
    if (!ths.length) return;
    table.querySelectorAll('tbody tr').forEach(tr => tagTableRow(tr, ths));
  }
  const TAGGED = new WeakSet();
  function attachTable(table) {
    if (TAGGED.has(table)) return;
    TAGGED.add(table);
    tagTable(table);
    const tbody = table.querySelector('tbody');
    if (tbody) {
      new MutationObserver(() => tagTable(table))
        .observe(tbody, { childList: true, subtree: true });
    }
  }
  function setupResponsiveTables() {
    document.querySelectorAll('.table').forEach(attachTable);
    // Observa el documento para tablas creadas dinámicamente
    // (p.ej. sel.js construye una tabla dentro del resumen al cargar).
    new MutationObserver((muts) => {
      muts.forEach(m => {
        m.addedNodes.forEach(node => {
          if (node.nodeType !== 1) return;
          if (node.matches && node.matches('.table')) attachTable(node);
          if (node.querySelectorAll) node.querySelectorAll('.table').forEach(attachTable);
        });
      });
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupResponsiveTables);
  } else {
    setupResponsiveTables();
  }

  // ===== Sheet "más opciones" del bottom nav (admin/extras) =====
  function setupMoreSheet() {
    const trigger = document.querySelector('[data-bnav-more]');
    const sheet   = document.getElementById('bnavSheet');
    if (!trigger || !sheet) return;

    // Mientras el sheet está abierto bloqueamos el scroll del documento
    // para que el mapa / KPIs no se desplacen al hacer flick en el área
    // del backdrop ni cuando el scroll del sheet llega a su límite.
    // En iOS necesitamos posicionar el body fixed y restaurar scroll al
    // cerrar; en desktop alcanza con overflow:hidden.
    let _scrollY = 0;
    const open  = () => {
      _scrollY = window.scrollY || document.documentElement.scrollTop || 0;
      document.body.style.top = `-${_scrollY}px`;
      document.body.classList.add('sheet-open');
      sheet.classList.add('open');
    };
    const close = () => {
      sheet.classList.remove('open');
      document.body.classList.remove('sheet-open');
      document.body.style.top = '';
      if (_scrollY) window.scrollTo(0, _scrollY);
    };
    trigger.addEventListener('click', (e) => { e.preventDefault(); open(); });
    sheet.addEventListener('click', (e) => {
      if (e.target === sheet) close();                // backdrop
      if (e.target.closest('[data-bnav-close]')) close();
      // si el click activa una vista, cerramos el sheet
      if (e.target.closest('a[data-view]') || e.target.closest('button[data-view]')) {
        setTimeout(close, 80);
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && sheet.classList.contains('open')) close();
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupMoreSheet);
  } else {
    setupMoreSheet();
  }

  // ===== Toast global ligero (no depende de cael.css) =====
  function ensureToastEl() {
    let el = document.getElementById('appToast');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'appToast';
    // bottom calcula la altura del bottom nav móvil + safe-area
    el.style.cssText = `
      position:fixed;
      bottom: calc(24px + var(--bnav-offset, 0px) + env(safe-area-inset-bottom, 0px));
      left:50%; transform:translateX(-50%) translateY(16px);
      background:#0f172a; color:#fff; padding:12px 18px; border-radius:8px;
      font-family:'DM Sans',sans-serif; font-size:.86rem; font-weight:500;
      box-shadow:0 8px 24px rgba(0,0,0,.18); z-index:9999; opacity:0;
      transition:opacity .25s, transform .25s; pointer-events:none; max-width:90vw;
    `;
    document.body.appendChild(el);
    return el;
  }
  let toastTimer = null;
  window.toastMsg = function (msg, tipo) {
    const el = ensureToastEl();
    el.textContent = msg;
    el.style.background = tipo === 'err' ? '#b91c1c'
                       : tipo === 'ok'  ? '#059669'
                       : '#0f172a';
    el.style.opacity = '1';
    el.style.transform = 'translateX(-50%) translateY(0)';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateX(-50%) translateY(16px)';
    }, 3200);
  };
})();
