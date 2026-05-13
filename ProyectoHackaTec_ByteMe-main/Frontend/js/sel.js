/*
 * Panel del Supervisor Electoral Local (SEL).
 * - Cambia entre vistas (resumen, casillas, incidencias, paquetes).
 * - Llena KPIs propios del SEL.
 * - Listas con filtros.
 */
(function () {
  'use strict';

  // ---- Helper de escape para inyecciones en innerHTML ----
  // Los textos de incidencias provienen de capturas en campo y podrían
  // contener caracteres HTML. Siempre escapamos antes de inyectar.
  function escapeHtml(s) {
    if (s == null) return '';
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // ---- Routing entre tabs del shell (sidebar + bottom nav móvil) ----
  function activarVista(view) {
    document.querySelectorAll('a[data-view], button[data-view]').forEach(el => {
      el.classList.toggle('is-active', el.dataset.view === view);
    });
    document.querySelectorAll('[data-view]').forEach(sec => {
      if (sec.tagName === 'SECTION') {
        sec.hidden = sec.dataset.view !== view;
      }
    });
    const titulos = {
      resumen:     'Resumen de zona',
      casillas:    'Casillas asignadas',
      incidencias: 'Incidencias',
      paquetes:    'Cadena de custodia',
      apoyos:      'CAEL disponibles para apoyo',
    };
    const t = document.getElementById('viewTitle');
    if (t) t.textContent = titulos[view] || 'Panel SEL';
    if (view === 'paquetes') cargarPaquetesSEL();
    if (view === 'apoyos')   cargarApoyos();
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-view]');
    if (!a) return;
    e.preventDefault();
    activarVista(a.dataset.view);
  });

  // ---- KPIs y resumen ----
  function badgePrioridad(p) {
    const map = { CRITICA: 'err', ALTA: 'warn', MEDIA: 'info', BAJA: 'mute' };
    return `<span class="badge badge--${map[p] || 'mute'}">${p}</span>`;
  }
  function badgeEstado(e) {
    const map = {
      REPORTADA: 'warn', CLASIFICADA: 'info', ASIGNADA: 'info',
      EN_ATENCION: 'warn', RESUELTA: 'ok', ESCALADA: 'err',
    };
    return `<span class="badge badge--${map[e] || 'mute'}">${e.replace('_', ' ')}</span>`;
  }
  function badgeFase(f) {
    const ok = ['RECIBIDA'];
    const warn = ['CIERRE', 'ESCRUTINIO', 'INTEGRACION', 'TRASLADO'];
    const info = ['VOTACION'];
    if (ok.includes(f))   return `<span class="badge badge--ok">${f}</span>`;
    if (warn.includes(f)) return `<span class="badge badge--warn">${f}</span>`;
    if (info.includes(f)) return `<span class="badge badge--info">${f}</span>`;
    return `<span class="badge badge--mute">${f}</span>`;
  }

  async function cargarResumen() {
    try {
      const [stats, incs] = await Promise.all([
        window.api.get('/api/dashboard/stats'),
        window.api.get('/api/incidencias?limit=8'),
      ]);

      const grid = document.getElementById('kpiGrid');
      if (grid) {
        grid.innerHTML = `
          <div class="kpi"><span class="kpi__label">Casillas en zona</span>
            <span class="kpi__value">${stats.casillas_total.toLocaleString('es-MX')}</span>
            <span class="kpi__meta">monitoreo activo</span></div>
          <div class="kpi is-info"><span class="kpi__label">En votación</span>
            <span class="kpi__value">${stats.casillas_votacion.toLocaleString('es-MX')}</span>
            <span class="kpi__meta">recibiendo votantes</span></div>
          <div class="kpi is-warn"><span class="kpi__label">Incidencias abiertas</span>
            <span class="kpi__value">${stats.incidencias_abiertas}</span>
            <span class="kpi__meta">requieren seguimiento</span></div>
          <div class="kpi is-err"><span class="kpi__label">Críticas</span>
            <span class="kpi__value">${stats.incidencias_criticas}</span>
            <span class="kpi__meta">prioridad máxima</span></div>
          <div class="kpi is-ok"><span class="kpi__label">Resueltas hoy</span>
            <span class="kpi__value">${stats.incidencias_resueltas}</span>
            <span class="kpi__meta">total acumulado</span></div>
        `;
      }

      const cont = document.getElementById('resumenIncidencias');
      if (cont) {
        if (!incs || incs.length === 0) {
          cont.innerHTML = '<div class="empty-state">Sin incidencias asignadas en este momento.</div>';
        } else {
          cont.innerHTML = `
            <table class="table">
              <thead><tr><th>Hora</th><th>Categoría</th><th>Prioridad</th><th>Estado</th><th>Reporte</th></tr></thead>
              <tbody>
                ${incs.map(i => {
                  const txt = (i.texto || '').slice(0, 90);
                  const txtCorte = (i.texto || '').length > 90 ? '…' : '';
                  return `
                  <tr>
                    <td style="white-space:nowrap">${escapeHtml(window.fmt.relativa(i.ts))}</td>
                    <td>${escapeHtml(i.categoria || '—')}</td>
                    <td>${badgePrioridad(i.prioridad)}</td>
                    <td>${badgeEstado(i.estado)}</td>
                    <td>${escapeHtml(txt)}${txtCorte}</td>
                  </tr>
                `;}).join('')}
              </tbody>
            </table>
          `;
        }
      }
    } catch (e) {
      console.error(e);
    }
  }

  // ---- Casillas ----
  let casillasCache = [];

  async function cargarCasillas() {
    const tbody = document.querySelector('#tblCasillas tbody');
    if (tbody) tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Cargando casillas…</td></tr>';
    try {
      casillasCache = await window.api.get('/api/casillas?size=200');
      renderCasillas();
    } catch (e) {
      if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="empty-state">Error: ${e.message}</td></tr>`;
    }
  }

  function renderCasillas() {
    const fase = (document.getElementById('filtroFase') || {}).value || '';
    const q = ((document.getElementById('qCasillas') || {}).value || '').toLowerCase();
    const rows = casillasCache.filter(c => {
      if (fase && c.fase !== fase) return false;
      if (q) {
        const blob = `${c.seccion} ${c.tipo} ${c.municipio} ${c.ubicacion || ''} ${c.domicilio || ''}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });
    const tbody = document.querySelector('#tblCasillas tbody');
    if (!tbody) return;
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Sin resultados con los filtros actuales.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(c => `
      <tr>
        <td><strong>${escapeHtml(String(c.seccion))}</strong></td>
        <td>${escapeHtml(c.tipo)}</td>
        <td>${escapeHtml(window.fmt.municipio(c.municipio))}</td>
        <td>${escapeHtml(c.ubicacion || '—')}</td>
        <td>${badgeFase(c.fase)}</td>
      </tr>
    `).join('');
  }

  document.addEventListener('input', (e) => {
    if (e.target && (e.target.id === 'filtroFase' || e.target.id === 'qCasillas')) {
      renderCasillas();
    }
  });

  // ---- Incidencias ----
  let incidenciasCache = [];

  async function cargarIncidencias() {
    const tbody = document.querySelector('#tblIncidencias tbody');
    if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Cargando incidencias…</td></tr>';
    try {
      incidenciasCache = await window.api.get('/api/incidencias?limit=200');
      renderIncidencias();
    } catch (e) {
      if (tbody) tbody.innerHTML = `<tr><td colspan="7" class="empty-state">Error: ${e.message}</td></tr>`;
    }
  }

  function renderIncidencias() {
    const p = (document.getElementById('filtroPrioridad') || {}).value || '';
    const s = (document.getElementById('filtroEstado') || {}).value || '';
    const rows = incidenciasCache.filter(i =>
      (!p || i.prioridad === p) && (!s || i.estado === s)
    );
    const tbody = document.querySelector('#tblIncidencias tbody');
    if (!tbody) return;
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Sin incidencias con los filtros actuales.</td></tr>';
      return;
    }
    const casById = new Map(casillasCache.map(c => [c.id, c]));
    tbody.innerHTML = rows.map(i => {
      const c = casById.get(i.casilla_id);
      const casillaLabel = c
        ? escapeHtml(`${c.seccion} ${c.tipo} · ${window.fmt.municipio(c.municipio)}`)
        : `#${escapeHtml(String(i.casilla_id))}`;
      const noActuable = i.estado === 'RESUELTA' || i.estado === 'ESCALADA';
      const yaAtendida = i.estado === 'EN_ATENCION';
      const btnAtender = (noActuable || yaAtendida)
        ? ''
        : `<button class="btn-secondary" data-inc="${i.id}" data-action="atender" style="padding:6px 10px;font-size:.72rem">Atender</button>`;
      const btnEscalar = noActuable
        ? ''
        : `<button class="btn-secondary" data-inc="${i.id}" data-action="escalar" style="padding:6px 10px;font-size:.72rem;background:#fff7ed;color:#b45309;border-color:#fed7aa" title="Escalar a Coordinación Central">Escalar</button>`;
      const accion = (btnAtender || btnEscalar)
        ? `<div style="display:flex;gap:4px">${btnAtender}${btnEscalar}</div>`
        : '<span style="font-size:.7rem;color:var(--text-3)">—</span>';
      const txt = (i.texto || '').slice(0, 110);
      const txtCorte = (i.texto || '').length > 110 ? '…' : '';
      return `
        <tr>
          <td style="white-space:nowrap">${escapeHtml(window.fmt.horaCorta(i.ts))}</td>
          <td>${casillaLabel}</td>
          <td>${escapeHtml(i.categoria || '—')}</td>
          <td>${badgePrioridad(i.prioridad)}</td>
          <td>${badgeEstado(i.estado)}</td>
          <td>${escapeHtml(txt)}${txtCorte}</td>
          <td>${accion}</td>
        </tr>
      `;
    }).join('');
  }

  document.addEventListener('change', (e) => {
    if (e.target && (e.target.id === 'filtroPrioridad' || e.target.id === 'filtroEstado')) {
      renderIncidencias();
    }
  });

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action="atender"], button[data-action="escalar"]');
    if (!btn) return;
    const iid = Number(btn.dataset.inc);
    const accion = btn.dataset.action; // 'atender' | 'escalar'
    const nuevoEstado = accion === 'escalar' ? 'ESCALADA' : 'EN_ATENCION';
    if (accion === 'escalar' &&
        !confirm('¿Escalar esta incidencia a Coordinación Central?')) return;
    btn.disabled = true; btn.textContent = '…';

    // Refresco optimista: marcamos la incidencia localmente y re-renderizamos
    // antes de que conteste el backend; si el PATCH falla, revertimos.
    const inc = incidenciasCache.find(x => x.id === iid);
    const estadoPrevio = inc ? inc.estado : null;
    if (inc) {
      inc.estado = nuevoEstado;
      renderIncidencias();
    }
    try {
      await window.api.patch(`/api/incidencias/${iid}`, { estado: nuevoEstado });
      const msg = accion === 'escalar'
        ? 'Incidencia escalada a Coordinación'
        : 'Incidencia tomada para atención';
      window.toastMsg && window.toastMsg(msg, 'ok');
    } catch (err) {
      if (inc) { inc.estado = estadoPrevio; renderIncidencias(); }
      window.toastMsg && window.toastMsg(err.message || 'No se pudo actualizar', 'err');
    }
  });

  // ---- Paquetes (cadena de custodia) ----
  function badgePkgEstado(s) {
    const m = { PENDIENTE: 'info', EN_TRASLADO: 'warn', RECIBIDO: 'ok' };
    return `<span class="badge badge--${m[s] || 'mute'}">${(s || '').replace('_', ' ')}</span>`;
  }

  let paquetesCacheSEL = [];
  async function cargarPaquetesSEL() {
    const tbody = document.querySelector('#tblPaquetesSEL tbody');
    if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Cargando paquetes…</td></tr>';
    try {
      const params = new URLSearchParams();
      const est = (document.getElementById('selPkgEstado') || {}).value || '';
      if (est) params.set('estado', est);
      params.set('limit', '300');
      paquetesCacheSEL = await window.api.get('/api/paquetes?' + params.toString());
      renderPaquetesSEL();
    } catch (err) {
      if (tbody) tbody.innerHTML = `<tr><td colspan="7" class="empty-state">Error: ${err.message || err}</td></tr>`;
    }
  }

  function renderPaquetesSEL() {
    const tbody = document.querySelector('#tblPaquetesSEL tbody');
    if (!tbody) return;
    if (!paquetesCacheSEL.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No hay paquetes para mostrar.</td></tr>';
      return;
    }
    tbody.innerHTML = paquetesCacheSEL.map(p => {
      const muni = window.fmt && window.fmt.municipio ? window.fmt.municipio(p.municipio) : (p.municipio || '');
      const ult = p.ultimo_evento ? window.fmt.relativa(p.ultimo_evento) : '—';
      return `<tr data-pkg="${p.id}" style="cursor:pointer">
        <td><strong style="font-size:.78rem">${escapeHtml(p.folio)}</strong></td>
        <td>${escapeHtml(String(p.seccion))} ${escapeHtml(p.tipo_casilla || '')}</td>
        <td>${escapeHtml(muni)}</td>
        <td>${badgePkgEstado(p.estado)}</td>
        <td>${p.n_eventos || 0}</td>
        <td style="white-space:nowrap">${escapeHtml(ult)}</td>
        <td><button class="btn-secondary" data-pkg-detalle="${p.id}" style="padding:6px 10px;font-size:.74rem">Ver</button></td>
      </tr>`;
    }).join('');
  }

  document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'selPkgEstado') cargarPaquetesSEL();
  });

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-pkg-detalle]');
    const row = e.target.closest('tr[data-pkg]');
    const pid = btn ? Number(btn.dataset.pkgDetalle)
              : (row ? Number(row.dataset.pkg) : null);
    if (!pid) return;
    e.preventDefault();
    const card = document.getElementById('selPkgDetalleCard');
    const body = document.getElementById('selPkgDetalleBody');
    const titl = document.getElementById('selPkgDetalleTitle');
    if (!card || !body) return;
    card.hidden = false;
    body.innerHTML = '<div class="empty-state">Cargando detalle…</div>';
    try {
      const det = await window.api.get(`/api/paquetes/${pid}`);
      titl.textContent = `Detalle del paquete · ${det.folio}`;
      const eventos = (det.eventos || []).slice().sort((a,b) => new Date(a.ts) - new Date(b.ts));
      const filas = eventos.length
        ? eventos.map(ev => `
            <div class="pkg-tl-row">
              <div class="pkg-tl-dot"></div>
              <div class="pkg-tl-body">
                <strong>${escapeHtml(ev.tipo)}</strong>
                <div class="pkg-tl-time">${escapeHtml(window.fmt.horaCorta(ev.ts))} · ${escapeHtml(window.fmt.relativa(ev.ts))}</div>
                ${ev.responsable ? `<div class="pkg-tl-meta">Responsable: ${escapeHtml(ev.responsable)}</div>` : ''}
                ${ev.observaciones ? `<div class="pkg-tl-meta">${escapeHtml(ev.observaciones)}</div>` : ''}
              </div>
            </div>`).join('')
        : '<div class="empty-state">Aún no hay eventos registrados.</div>';
      body.innerHTML = `
        <div style="display:flex;flex-wrap:wrap;gap:14px 22px;font-size:.84rem;margin-bottom:12px;">
          <div><strong>Estado:</strong> ${escapeHtml(det.estado)}</div>
          <div><strong>Destino:</strong> ${escapeHtml(det.destino || '—')}</div>
          <div><strong>Creado:</strong> ${escapeHtml(window.fmt.horaCorta(det.created_at))}</div>
        </div>
        <div class="pkg-timeline">${filas}</div>`;
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      body.innerHTML = `<div class="empty-state">Error: ${escapeHtml(err.message || String(err))}</div>`;
    }
  });

  document.addEventListener('click', (e) => {
    if (e.target && e.target.id === 'selPkgCerrar') {
      e.preventDefault();
      document.getElementById('selPkgDetalleCard').hidden = true;
    }
  });

  // ---- Apoyos (CAEL disponibles) ----
  let apoyosCache = [];
  async function cargarApoyos() {
    const tbody = document.querySelector('#tblApoyos tbody');
    if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Cargando apoyos…</td></tr>';
    try {
      const r = await window.api.get('/api/apoyos/caeles-disponibles');
      apoyosCache = r.items || [];
      renderApoyos();
    } catch (err) {
      if (tbody) tbody.innerHTML = `<tr><td colspan="7" class="empty-state">Error: ${err.message || err}</td></tr>`;
    }
  }

  function renderApoyos() {
    const tbody = document.querySelector('#tblApoyos tbody');
    if (!tbody) return;
    const q = ((document.getElementById('apoyoQMuni') || {}).value || '').toLowerCase();
    const rows = apoyosCache.filter(a => {
      if (!q) return true;
      return (a.municipios || []).some(m => m.toLowerCase().includes(q));
    });
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Ningún CAEL marcado como disponible en este momento.</td></tr>';
      return;
    }
    const fmtTs = (s) => s
      ? new Date(s).toLocaleString('es-MX', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' })
      : '—';
    tbody.innerHTML = rows.map(a => {
      const tel = a.telefono
        ? `<a href="tel:${encodeURIComponent(a.telefono)}" style="color:var(--brand);font-weight:600">${escapeHtml(a.telefono)}</a>`
        : '<span style="color:var(--text-3)">—</span>';
      const munis = (a.municipios || []).slice(0, 4).map(escapeHtml).join(', ');
      const munisExtra = (a.municipios || []).length > 4
        ? ` <small style="color:var(--text-3)">+${(a.municipios || []).length - 4}</small>`
        : '';
      return `
      <tr>
        <td><strong style="font-family:'JetBrains Mono',monospace;font-size:.74rem">${escapeHtml(a.folio)}</strong></td>
        <td>${escapeHtml(a.nombre || '—')}</td>
        <td>${escapeHtml(a.zona || '—')}</td>
        <td>${escapeHtml(a.distrito || '—')}</td>
        <td>${tel}</td>
        <td style="font-size:.78rem">${munis}${munisExtra}</td>
        <td style="white-space:nowrap;font-size:.78rem">${escapeHtml(fmtTs(a.disponibilidad_ts))}</td>
      </tr>
    `;}).join('');
  }

  document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'apoyoQMuni') renderApoyos();
  });

  // ---- WS: refresca datos cuando admin reinicia/carga o llega incidencia ----
  function conectarWSSEL(){
    if (!window.api || !window.api.wsUrl) return;
    let ws;
    try { ws = new WebSocket(window.api.wsUrl('/api/ws/alertas')); }
    catch(_) { return; }
    ws.addEventListener('message', (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      const refrescar = (
        m.evento === 'incidencia_nueva' ||
        m.evento === 'incidencia_eliminada' ||
        m.evento === 'operacion_reseteada' ||
        m.evento === 'demo_cargada' ||
        m.evento === 'jornada_cael_reiniciada'
      );
      if (!refrescar) return;
      cargarResumen();
      cargarIncidencias();
      cargarCasillas();
    });
    ws.addEventListener('close', () => setTimeout(conectarWSSEL, 4000));
  }

  // ---- Bootstrap ----
  document.addEventListener('DOMContentLoaded', async () => {
    activarVista('resumen');
    await cargarResumen();
    // Pre-carga el resto en segundo plano
    cargarCasillas();
    cargarIncidencias();
    conectarWSSEL();

    // Refresca KPIs cada 30s
    setInterval(cargarResumen, 30 * 1000);
  });
})();
