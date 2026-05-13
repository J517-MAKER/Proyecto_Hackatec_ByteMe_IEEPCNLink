/*
 * Supervisión Central — IEEPCNLink
 *
 *  - Mapa Leaflet con clustering para mostrar las casillas del estado.
 *  - Filtros por municipio (AMM por defecto) y fase.
 *  - Feed en vivo vía WebSocket con incidencias entrantes.
 *  - Chart.js con la distribución por categoría.
 *  - Botón "Exportar CSV" descarga el reporte completo.
 */
(function () {
  'use strict';

  // ===== Constantes =====

  // 15 municipios del Área Metropolitana de Monterrey (AMM).
  const AMM_MUNICIPIOS = [
    'Monterrey', 'San Pedro Garza Garcia', 'San Nicolas De Los Garza',
    'Guadalupe', 'Apodaca', 'Gral. Escobedo', 'Santa Catarina',
    'Garcia', 'Juarez', 'Cadereyta Jimenez', 'Salinas Victoria',
    'Cienega De Flores', 'Gral. Zuazua', 'Pesqueria', 'Santiago',
  ];

  // Colores por fase (consistentes con la leyenda del mapa)
  const COLOR_FASE = {
    PREPARACION:  '#94a3b8',
    INSTALADA:    '#1d4ed8',
    VOTACION:     '#1d4ed8',
    CIERRE:       '#b45309',
    ESCRUTINIO:   '#b45309',
    INTEGRACION:  '#b45309',
    TRASLADO:     '#7c3aed',
    RECIBIDA:     '#059669',
  };

  // ===== Estado =====
  let map = null;
  let clusterLayer = null;
  let incLayer = null;
  let incMarkers = {};        // id -> marker para refresco rápido
  let heatLayer = null;
  let modoHeatmap = false;
  let chart = null;
  let feedPausado = false;
  let ws = null;
  let sonidoActivo = localStorage.getItem('ieepcn_sonido_alertas') === '1';

  // ===== Beep para alertas críticas (Web Audio API, sin archivos externos)
  // Emite dos tonos cortos consecutivos cuando llega una incidencia CRÍTICA
  // y el toggle del sidebar está activo. El AudioContext se crea perezosamente
  // tras la primera interacción del usuario (requisito de autoplay policy).
  let _audioCtx = null;
  function _ctx(){
    if (_audioCtx) return _audioCtx;
    try { _audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
    catch(_) { _audioCtx = null; }
    return _audioCtx;
  }
  function _tono(frec, delay, dur){
    const ctx = _ctx(); if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.value = frec;
    const t0 = ctx.currentTime + delay;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.18, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }
  function playAlertaCritica(){
    if (!sonidoActivo) return;
    _tono(880, 0.00, 0.18);   // A5
    _tono(660, 0.20, 0.30);   // E5 (un tono más grave para que se distinga)
  }

  // ===== Init mapa =====
  function initMapa() {
    map = L.map('map', { zoomControl: true, attributionControl: true })
           .setView([25.6866, -100.3161], 10); // Monterrey

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);

    clusterLayer = L.markerClusterGroup({
      chunkedLoading: true,
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
      disableClusteringAtZoom: 16,
      maxClusterRadius: 50,
    });
    map.addLayer(clusterLayer);

    // Capa adicional para incidencias activas (pines clickables con popup
    // detallado). Va por encima del cluster de casillas para que destaquen.
    incLayer = L.layerGroup().addTo(map);
  }

  // ===== Pines de incidencia en el mapa =====
  function escapeHtml(s){
    if (s == null) return '';
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function iconoInc(prioridad){
    const cls = prioridad === 'CRITICA' ? 'leaflet-inc--critica'
              : prioridad === 'ALTA'    ? 'leaflet-inc--alta'
              : prioridad === 'BAJA'    ? 'leaflet-inc--baja'
              : 'leaflet-inc--media';
    return L.divIcon({
      className: '',
      html: `<div class="leaflet-inc ${cls}" title="${escapeHtml(prioridad)}">!</div>`,
      iconSize: [24, 24], iconAnchor: [12, 12],
    });
  }
  function renderIncPopup(i){
    const catCls = i.prioridad === 'CRITICA' ? '' :
                   i.prioridad === 'ALTA'    ? 'inc-pop__cat--alta' :
                   i.prioridad === 'BAJA'    ? 'inc-pop__cat--baja' :
                                               'inc-pop__cat--media';
    const ts = window.fmt && window.fmt.relativa ? window.fmt.relativa(i.ts) : i.ts;
    const yaAtendida = i.estado === 'EN_ATENCION' || i.estado === 'RESUELTA';
    const yaEscaladaPop = i.estado === 'ESCALADA';
    const btn = (yaAtendida || yaEscaladaPop)
      ? `<span class="inc-pop__estado">${escapeHtml((i.estado||'').replace('_',' '))}</span>`
      : `<button class="inc-pop__btn" data-atender-inc="${i.id}">Marcar en atención</button>`;
    const btnEsc = (yaAtendida || yaEscaladaPop || i.estado === 'RESUELTA')
      ? ''
      : `<button class="inc-pop__btn inc-pop__btn--warn" data-escalar-inc="${i.id}" title="Escalar a Coordinación">Escalar</button>`;
    const me = (window.api.user.get && window.api.user.get()) || {};
    const btnAdmin = me.rol === 'ADMIN'
      ? `<button class="inc-pop__btn inc-pop__btn--danger" data-quitar-inc="${i.id}" title="Eliminar este reporte del sistema (sólo Admin)">Quitar reporte</button>`
      : '';
    const reportante = i.reportante_nombre
      ? `${escapeHtml(i.reportante_nombre)} <small>(${escapeHtml(i.reportante_folio || '')})</small>`
      : '<span style="color:#94a3b8">No identificado</span>';
    const foto = i.foto_url
      ? `<div class="inc-pop__foto"><img src="${i.foto_url}" alt="Evidencia fotográfica" loading="lazy"></div>`
      : '';
    return `
      <div class="inc-pop">
        <div class="inc-pop__hd">
          <span class="inc-pop__cat ${catCls}">${escapeHtml(i.categoria || '—')} · ${escapeHtml(i.prioridad || '—')}</span>
          <span class="inc-pop__ts">${escapeHtml(ts)}</span>
        </div>
        <div class="inc-pop__txt">${escapeHtml(i.texto || '')}</div>
        ${foto}
        <div class="inc-pop__sep"></div>
        <div class="inc-pop__row"><strong>Casilla</strong><span>Sección ${escapeHtml(i.seccion)} ${escapeHtml(i.tipo_casilla || '')}</span></div>
        <div class="inc-pop__row"><strong>Municipio</strong><span>${escapeHtml(window.fmt.municipio(i.municipio || '—'))}</span></div>
        ${i.ubicacion ? `<div class="inc-pop__row"><strong>Ubicación</strong><span>${escapeHtml(i.ubicacion)}</span></div>` : ''}
        <div class="inc-pop__row"><strong>Reportada por</strong><span>${reportante}</span></div>
        ${i.reportante_telefono ? `<div class="inc-pop__row"><strong>Teléfono</strong><a href="tel:${escapeHtml(i.reportante_telefono)}">${escapeHtml(i.reportante_telefono)}</a></div>` : ''}
        ${i.asignado_nombre ? `<div class="inc-pop__row"><strong>Asignada a</strong><span>${escapeHtml(i.asignado_nombre)}</span></div>` : ''}
        ${i.sugerencia ? `<div class="inc-pop__sug"><strong>Sugerencia operativa:</strong><br>${escapeHtml(i.sugerencia)}</div>` : ''}
        <div class="inc-pop__actions">${btn}${btnEsc}${btnAdmin}</div>
      </div>`;
  }
  async function cargarIncidenciasEnMapa(){
    if (!incLayer) return;
    const muniSel = document.getElementById('filtroMunicipio').value;
    const catSel  = (document.getElementById('filtroCategoriaInc') || {}).value || '';
    const seccion = ((document.getElementById('filtroSeccion') || {}).value || '').trim();
    const params = new URLSearchParams();
    params.set('limit', '500');
    params.set('solo_activas', 'true');
    if (muniSel === 'amm')           params.set('municipios', AMM_MUNICIPIOS.join(','));
    else if (muniSel && muniSel !== 'all') params.set('municipio', muniSel);
    try {
      let incs = await window.api.get('/api/dashboard/incidencias-recientes?' + params.toString());
      // Filtros cliente (la API enriquecida no expone categoría/sección como query).
      if (catSel)  incs = incs.filter(i => (i.categoria || '') === catSel);
      if (seccion) incs = incs.filter(i => String(i.seccion || '') === seccion);
      incLayer.clearLayers();
      incMarkers = {};
      incs.forEach(i => {
        if (i.lat == null || i.lng == null) return;
        const m = L.marker([Number(i.lat), Number(i.lng)], {
          icon: iconoInc(i.prioridad),
          zIndexOffset: i.prioridad === 'CRITICA' ? 1000 : 100,
        });
        m.bindPopup(renderIncPopup(i), { maxWidth: 340 });
        m._inc = i;
        m.addTo(incLayer);
        incMarkers[i.id] = m;
      });
    } catch (e) {
      console.error('Error cargando incidencias del mapa:', e);
    }
  }

  function iconoFase(fase) {
    const color = COLOR_FASE[fase] || '#94a3b8';
    return L.divIcon({
      className: '',
      html: `<div class="leaflet-fase" style="background:${color}"></div>`,
      iconSize: [12, 12],
    });
  }

  // ===== Cargar casillas en el mapa =====
  function renderCasillaPopupBasico(c){
    return `
      <div class="cas-pop">
        <div class="cas-pop__hd">
          <strong>Sección ${escapeHtml(c.seccion)} ${escapeHtml(c.tipo)}</strong>
          <div class="cas-pop__sub">${escapeHtml(window.fmt.municipio(c.municipio || '—'))}</div>
          <div class="cas-pop__sub">${escapeHtml(c.ubicacion || '—')}</div>
        </div>
        <span class="cas-pop__fase">${escapeHtml(c.fase)}</span>
        <div style="margin-top:8px;font-size:.7rem;color:#94a3b8">Cargando detalle…</div>
      </div>`;
  }

  function renderCasillaPopupRico(d){
    const muni = escapeHtml(window.fmt.municipio(d.municipio || '—'));
    const ult = d.ultima_fase_ts
      ? `<div class="cas-pop__row"><strong>Última fase</strong><span>${escapeHtml(window.fmt.relativa(d.ultima_fase_ts))}</span></div>`
      : '';
    const alertaInc = (d.incidencias_activas > 0)
      ? `<div class="cas-pop__alert">${d.incidencias_criticas > 0
            ? `${d.incidencias_criticas} incidencia(s) CRÍTICA(s) abierta(s)`
            : `${d.incidencias_activas} incidencia(s) activa(s)`}</div>`
      : '';
    return `
      <div class="cas-pop">
        <div class="cas-pop__hd">
          <strong>Sección ${escapeHtml(d.seccion)} ${escapeHtml(d.tipo)}</strong>
          <div class="cas-pop__sub">${muni} · Distrito ${escapeHtml(d.distrito || '—')}</div>
        </div>
        <div class="cas-pop__row"><strong>Ubicación</strong><span>${escapeHtml(d.ubicacion || '—')}</span></div>
        ${d.domicilio ? `<div class="cas-pop__row"><strong>Domicilio</strong><span>${escapeHtml(d.domicilio)}</span></div>` : ''}
        <div class="cas-pop__row"><strong>CAEL asignado</strong><span>${d.cael_nombre ? escapeHtml(d.cael_nombre) + (d.cael_folio ? ' <small style="color:#94a3b8">(' + escapeHtml(d.cael_folio) + ')</small>' : '') : '<span style="color:#94a3b8">Sin asignar</span>'}</span></div>
        ${d.cael_telefono ? `<div class="cas-pop__row"><strong>Teléfono</strong><span><a href="tel:${escapeHtml(d.cael_telefono)}" style="color:#8B3A62;font-weight:600">${escapeHtml(d.cael_telefono)}</a></span></div>` : ''}
        <div class="cas-pop__row"><strong>Incidencias</strong><span>${d.incidencias_activas} activas · ${d.incidencias_total} históricas</span></div>
        ${ult}
        <span class="cas-pop__fase">${escapeHtml(d.fase)}</span>
        ${alertaInc}
      </div>`;
  }

  async function cargarMapa() {
    const muniSel = document.getElementById('filtroMunicipio').value;
    const fase = document.getElementById('filtroFaseMapa').value;
    const seccion = ((document.getElementById('filtroSeccion') || {}).value || '').trim();
    const params = new URLSearchParams();
    if (muniSel === 'amm')      params.set('municipios', AMM_MUNICIPIOS.join(','));
    else if (muniSel !== 'all' && muniSel) params.set('municipios', muniSel);
    if (fase) params.set('fase', fase);
    if (seccion) params.set('seccion', seccion);
    params.set('limit', '8000');

    try {
      const casillas = await window.api.get('/api/casillas/mapa?' + params.toString());

      clusterLayer.clearLayers();
      const markers = [];
      casillas.forEach(c => {
        if (c.lat == null || c.lng == null) return;
        const m = L.marker([c.lat, c.lng], { icon: iconoFase(c.fase) });
        m.bindPopup(renderCasillaPopupBasico(c), { maxWidth: 320 });
        // Lazy load del detalle enriquecido al abrir el popup
        m.on('popupopen', async () => {
          if (m._cargado) return;
          try {
            const det = await window.api.get(`/api/casillas/${c.id}/popup`);
            m.setPopupContent(renderCasillaPopupRico(det));
            m._cargado = true;
          } catch (_) { /* mantiene el popup básico */ }
        });
        markers.push(m);
      });
      clusterLayer.addLayers(markers);

      // Ajusta encuadre si hay marcadores
      if (markers.length > 0) {
        const grp = L.featureGroup(markers);
        map.fitBounds(grp.getBounds().pad(0.05), { maxZoom: 13 });
      }
    } catch (e) {
      window.toastMsg && window.toastMsg('Error cargando mapa: ' + e.message, 'err');
    }
  }

  // ===== KPIs =====
  async function cargarKPIs() {
    try {
      const s = await window.api.get('/api/dashboard/stats');
      document.getElementById('kpiTotal').textContent     = s.casillas_total.toLocaleString('es-MX');
      document.getElementById('kpiVotacion').textContent  = s.casillas_votacion.toLocaleString('es-MX');
      document.getElementById('kpiAbiertas').textContent  = s.incidencias_abiertas;
      document.getElementById('kpiCriticas').textContent  = s.incidencias_criticas;
      document.getElementById('kpiPaquetes').textContent  = s.paquetes_recibidos;
    } catch (e) {
      console.error(e);
    }
    // Resumen de alertas operativas: se calcula con su propio endpoint
    // para no contaminar el contrato de /dashboard/stats.
    refrescarBadgeAlertas();
  }

  // ===== Alertas operativas (retraso / inactividad) =====
  let _alertasCache = null;
  async function refrescarBadgeAlertas(){
    try {
      const r = await window.api.get('/api/dashboard/alertas-operacion?horas_max=2');
      _alertasCache = r;
      const kpi   = document.getElementById('kpiAlertas');
      const badge = document.getElementById('alertasBadge');
      if (kpi)   kpi.textContent = r.total.toLocaleString('es-MX');
      if (badge) {
        if (r.total > 0) {
          badge.hidden = false;
          badge.textContent = r.total > 99 ? '99+' : r.total;
          badge.classList.toggle('is-critica', r.criticas > 0);
        } else {
          badge.hidden = true;
        }
      }
    } catch(_) { /* sin permisos o sin red — ignoramos */ }
  }

  async function cargarAlertas() {
    const tbody = document.querySelector('#tblAlertas tbody');
    if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Cargando alertas…</td></tr>';
    const horas = (document.getElementById('alertasUmbral') || {}).value || '2';
    const sev   = (document.getElementById('alertasSeveridad') || {}).value || '';
    try {
      const r = await window.api.get('/api/dashboard/alertas-operacion?horas_max=' + encodeURIComponent(horas));
      let items = r.items || [];
      if (sev) items = items.filter(it => it.severidad === sev);
      if (!items.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Sin alertas para el umbral seleccionado.</td></tr>';
        return;
      }
      const badgeSev = (s) => {
        const m = { CRITICA: 'err', ALTA: 'warn', MEDIA: 'info' };
        return `<span class="badge badge--${m[s] || 'mute'}">${s}</span>`;
      };
      tbody.innerHTML = items.map(it => `
        <tr>
          <td><strong>${it.seccion}</strong> ${escapeHtml(it.tipo || '')}</td>
          <td>${escapeHtml(window.fmt.municipio(it.municipio || '—'))}</td>
          <td>${escapeHtml(it.fase)}</td>
          <td style="white-space:nowrap">${it.horas_inactivo} h</td>
          <td>${badgeSev(it.severidad)}</td>
          <td>${it.cael_nombre ? escapeHtml(it.cael_nombre) + (it.cael_telefono ? ' · <a href="tel:' + escapeHtml(it.cael_telefono) + '" style="color:var(--brand);font-weight:600">' + escapeHtml(it.cael_telefono) + '</a>' : '') : '<span style="color:var(--text-3)">Sin asignar</span>'}</td>
          <td><button class="btn-secondary" data-alerta-ver-mapa="${it.casilla_id}" data-lat="${it.lat || ''}" data-lng="${it.lng || ''}" style="padding:6px 10px;font-size:.72rem">Ver en mapa</button></td>
        </tr>
      `).join('');
    } catch (e) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-state">Error: ${escapeHtml(e.message || '')}</td></tr>`;
    }
  }

  document.addEventListener('change', (e) => {
    if (e.target && (e.target.id === 'alertasUmbral' || e.target.id === 'alertasSeveridad')) {
      cargarAlertas();
    }
  });

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-alerta-ver-mapa]');
    if (!btn) return;
    e.preventDefault();
    const lat = parseFloat(btn.dataset.lat);
    const lng = parseFloat(btn.dataset.lng);
    activarVista('mapa');
    setTimeout(() => {
      if (!isNaN(lat) && !isNaN(lng) && map) map.setView([lat, lng], 16);
    }, 200);
  });

  // ===== Feed en vivo (WebSocket) =====
  function iconoCategoria(cat) {
    // SVG simplificado tipo alert
    return '<svg viewBox="0 0 24 24"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
  }

  function renderFeedItem(i, esNuevo) {
    const div = document.createElement('div');
    div.className = 'feed-item' + (esNuevo ? ' is-new' : '');
    if (i && i.id != null) div.dataset.iid = i.id;
    const cls = i.prioridad === 'CRITICA' ? 'is-critica'
            : i.prioridad === 'ALTA'    ? 'is-alta'
            : i.prioridad === 'BAJA'    ? 'is-baja'
            : 'is-media';
    // Escapar todo lo que venga del WS / backend: texto, categoría, municipio
    // y sección los puede capturar el CAEL desde un dispositivo en campo y
    // podrían contener HTML hostil.
    const txt = (i.texto || '').slice(0, 160);
    const txtCorte = (i.texto || '').length > 160 ? '…' : '';
    div.innerHTML = `
      <div class="feed-item__dot ${cls}">${iconoCategoria(i.categoria)}</div>
      <div class="feed-item__body">
        <strong>${escapeHtml(i.categoria || 'OTRO')} · ${escapeHtml(i.prioridad || '—')}</strong>
        <p>${escapeHtml(txt)}${txtCorte}</p>
        <div class="meta">${escapeHtml(i.municipio || '—')} · Sección ${escapeHtml(String(i.seccion || '—'))} ${escapeHtml(i.tipo_casilla || '')}</div>
      </div>
      <span class="feed-item__time">${escapeHtml(window.fmt.relativa(i.ts))}</span>
    `;
    return div;
  }

  async function cargarFeedInicial() {
    try {
      const rows = await window.api.get('/api/dashboard/incidencias-recientes?limit=15');
      const list = document.getElementById('feedList');
      if (!rows || rows.length === 0) {
        list.innerHTML = '<div class="empty-state">Sin incidencias registradas todavía.</div>';
        return;
      }
      list.innerHTML = '';
      rows.forEach(r => list.appendChild(renderFeedItem(r, false)));
    } catch (e) {
      console.error(e);
    }
  }

  function pintarPulseCritico(lat, lng) {
    if (lat == null || lng == null) return;
    const icon = L.divIcon({ className: '', html: '<div class="leaflet-pulse"></div>', iconSize: [18, 18] });
    const m = L.marker([lat, lng], { icon, zIndexOffset: 10000 });
    m.addTo(map);
    setTimeout(() => map.removeLayer(m), 8000);
  }

  // Marca el topbar como "online" / "offline" según el estado del WS.
  // Solo afecta el indicador visual: el feed y el resto del dashboard
  // siguen funcionando vía polling/refresh manual aunque el WS muera.
  function setWSEstado(online) {
    const meta = document.querySelector('.shell__topbar-meta');
    const lbl  = document.getElementById('connStatus');
    if (meta) meta.classList.toggle('is-offline', !online);
    if (lbl) lbl.firstChild.textContent = (online ? 'Conectado en vivo · ' : 'Sin conexión · ');
  }

  function conectarWS() {
    const url = window.api.wsUrl('/api/ws/alertas');
    try {
      ws = new WebSocket(url);
    } catch (e) {
      setWSEstado(false);
      setTimeout(conectarWS, 4000);
      return;
    }

    ws.addEventListener('open', () => {
      setWSEstado(true);
    });
    ws.addEventListener('error', () => {
      setWSEstado(false);
    });
    ws.addEventListener('message', (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }

      // Eventos admin: el operador disparó un cambio masivo desde otra
      // sesión (o esta misma). Refrescamos todo el dashboard en caliente.
      if (m.evento === 'operacion_reseteada'
          || m.evento === 'demo_cargada'
          || m.evento === 'jornada_cael_reiniciada') {
        Promise.all([cargarKPIs(), cargarFeedInicial(), cargarChart(), refrescarMapaActivo(), cargarAlertas()]);
        incidenciasCache = [];
        paquetesCache = [];
        // Las acciones admin pueden mover casillas entre CAELs o reiniciar
        // jornadas: el dropdown de CAEL del panel admin debe refrescarse.
        _caelsCache = null;
        incDetalleId = null;
        const det = document.getElementById('incDetalle');
        if (det) det.innerHTML = '<div class="empty-state">Selecciona una incidencia para ver su detalle completo.</div>';
        const verBtn = document.getElementById('incVerMapa');
        if (verBtn) verBtn.hidden = true;
        if (m.evento === 'demo_cargada' && window.toastMsg) {
          window.toastMsg(
            `Demo cargada: ${m.incidencias_creadas || 0} incidencias, ${m.paquetes_creados || 0} paquetes.`,
            'ok',
          );
        } else if (m.evento === 'operacion_reseteada' && window.toastMsg) {
          window.toastMsg('Operación vaciada por coordinación.', 'ok');
        }
        // Re-refresca el botón "Modo demo" si el ADMIN está logueado
        if (typeof refrescarEstadoDemo === 'function') refrescarEstadoDemo();
        return;
      }

      // Eliminación de incidencia (broadcast del admin desde otra sesión o
      // ésta misma): saca el pin del mapa y la fila del feed sin recargar.
      if (m.evento === 'incidencia_eliminada') {
        quitarDelMapa(m.id);
        cargarKPIs();
        return;
      }

      if (m.evento !== 'incidencia_nueva' || feedPausado) return;
      const list = document.getElementById('feedList');
      if (list.querySelector('.empty-state')) list.innerHTML = '';
      list.prepend(renderFeedItem(m, true));
      // Cap del feed a 30 items para no crecer infinito
      while (list.children.length > 30) list.removeChild(list.lastChild);

      if (m.prioridad === 'CRITICA') {
        pintarPulseCritico(m.lat, m.lng);
        window.toastMsg && window.toastMsg(`Incidencia CRÍTICA: ${m.categoria} en ${m.municipio}`, 'err');
        playAlertaCritica();
      }
      // Agregar el pin permanente al incLayer si trae coordenadas. El WS ya
      // envía payload enriquecido (reportante, sugerencia, ubicación) para
      // que el popup quede completo sin segundo round-trip.
      if (m.lat != null && m.lng != null && incLayer) {
        const incData = {
          id: m.id, lat: m.lat, lng: m.lng,
          categoria: m.categoria, prioridad: m.prioridad,
          estado: m.estado || 'CLASIFICADA',
          texto: m.texto, ts: m.ts, sugerencia: m.sugerencia,
          seccion: m.seccion, tipo_casilla: m.tipo_casilla,
          municipio: m.municipio, ubicacion: m.ubicacion,
          distrito: m.distrito,
          reportante_folio: m.reportante_folio,
          reportante_nombre: m.reportante_nombre,
          reportante_telefono: m.reportante_telefono,
          reportante_zona: m.reportante_zona,
          foto_url: m.foto_url,
        };
        // Si ya existía un marker del mismo id (reentrega), reemplazarlo
        if (incMarkers[m.id]) incLayer.removeLayer(incMarkers[m.id]);
        const mk = L.marker([Number(m.lat), Number(m.lng)], {
          icon: iconoInc(m.prioridad),
          zIndexOffset: m.prioridad === 'CRITICA' ? 1000 : 100,
        });
        mk.bindPopup(renderIncPopup(incData), { maxWidth: 340 });
        mk._inc = incData;
        mk.addTo(incLayer);
        incMarkers[m.id] = mk;
      }
      cargarKPIs();
      cargarChart();
      // Si el operador está viendo el heatmap, refresca con la nueva incidencia
      if (modoHeatmap) cargarHeatmap();
    });
    ws.addEventListener('close', () => {
      setWSEstado(false);
      // Reintenta cada 4s
      setTimeout(conectarWS, 4000);
    });
    // Keep-alive: ping cada 25s
    setInterval(() => { try { ws && ws.readyState === 1 && ws.send('ping'); } catch (_) {} }, 25 * 1000);
  }

  // ===== Chart.js: distribución por categoría =====
  async function cargarChart() {
    try {
      const rows = await window.api.get('/api/incidencias?limit=500');
      const conteo = {};
      rows.forEach(r => { conteo[r.categoria || 'OTRO'] = (conteo[r.categoria || 'OTRO'] || 0) + 1; });
      const labels = Object.keys(conteo).sort((a, b) => conteo[b] - conteo[a]);
      const data = labels.map(l => conteo[l]);

      const ctx = document.getElementById('chartCategorias').getContext('2d');
      if (chart) chart.destroy();
      chart = new Chart(ctx, {
        type: 'bar',
        data: {
          labels,
          datasets: [{
            data,
            backgroundColor: 'rgba(139, 58, 98, .85)',
            borderRadius: 4,
          }],
        },
        options: {
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { ticks: { font: { size: 10 }, color: '#475569' }, grid: { display: false } },
            y: { beginAtZero: true, ticks: { font: { size: 10 }, color: '#475569', stepSize: 1 }, grid: { color: '#e2e0e5' } },
          },
        },
      });
    } catch (e) {
      console.error(e);
    }
  }

  // ===== Routing entre vistas (sidebar + bottom nav móvil) =====
  const VISTAS_ADMIN = new Set(['casillas-admin', 'usuarios-admin']);

  function esAdmin() {
    const me = (window.api.user.get && window.api.user.get()) || {};
    return me.rol === 'ADMIN';
  }

  function activarVista(view) {
    // Vistas restringidas a ADMIN: si alguien las invoca sin permiso (hash URL,
    // sheet móvil mal oculto, devtools) caemos al mapa antes de pegarle al
    // backend con /api/admin/* y obtener un 403 ruidoso en consola.
    if (VISTAS_ADMIN.has(view) && !esAdmin()) {
      view = 'mapa';
    }
    document.querySelectorAll('a[data-view], button[data-view]').forEach(el => {
      el.classList.toggle('is-active', el.dataset.view === view);
    });
    document.querySelectorAll('[data-view]').forEach(sec => {
      if (sec.tagName === 'SECTION') {
        sec.hidden = sec.dataset.view !== view;
      }
    });
    const titulos = {
      mapa:             'Mapa operativo — Jornada Electoral 2027',
      incidencias:      'Incidencias del estado',
      cadena:           'Cadena de custodia de paquetes',
      reportes:         'Reportes de lapso enviados por SEL',
      alertas:          'Alertas operativas',
      'casillas-admin': 'Administración de casillas',
      'usuarios-admin': 'Administración de usuarios',
    };
    const t = document.getElementById('viewTitle');
    if (t) t.textContent = titulos[view] || 'Supervisión Central';

    // Cargas perezosas por vista
    if (view === 'incidencias')      cargarIncidenciasCentral();
    if (view === 'cadena')           cargarPaquetes();
    if (view === 'reportes')         cargarReportesSEL();
    if (view === 'alertas')          cargarAlertas();
    if (view === 'casillas-admin')   cargarCasillasAdmin();
    if (view === 'usuarios-admin')   cargarUsuariosAdmin();
    if (view === 'mapa' && map) setTimeout(() => map.invalidateSize(), 50);
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-view]');
    if (!a) return;
    e.preventDefault();
    activarVista(a.dataset.view);
  });

  // ===== Vista Incidencias =====
  function badgePrioridad(p) {
    const map = { CRITICA: 'err', ALTA: 'warn', MEDIA: 'info', BAJA: 'mute' };
    return `<span class="badge badge--${map[p] || 'mute'}">${p}</span>`;
  }
  function badgeEstado(e) {
    const map = {
      REPORTADA: 'warn', CLASIFICADA: 'info', ASIGNADA: 'info',
      EN_ATENCION: 'warn', RESUELTA: 'ok', ESCALADA: 'err',
    };
    return `<span class="badge badge--${map[e] || 'mute'}">${(e || '').replace('_', ' ')}</span>`;
  }
  function badgePkgEstado(s) {
    const m = { PENDIENTE: 'info', EN_TRASLADO: 'warn', RECIBIDO: 'ok' };
    return `<span class="badge badge--${m[s] || 'mute'}">${(s || '').replace('_', ' ')}</span>`;
  }

  let incidenciasCache = [];
  async function cargarIncidenciasCentral() {
    const tbody = document.querySelector('#tblIncCentral tbody');
    if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Cargando incidencias…</td></tr>';
    try {
      // Endpoint enriquecido: trae municipio, seccion, tipo_casilla, ubicacion.
      incidenciasCache = await window.api.get('/api/dashboard/incidencias-recientes?limit=500');
      renderIncidenciasCentral();
    } catch (e) {
      if (tbody) tbody.innerHTML = `<tr><td colspan="8" class="empty-state">Error: ${e.message}</td></tr>`;
    }
  }
  function renderIncidenciasCentral() {
    const p = (document.getElementById('incFiltroPrioridad') || {}).value || '';
    const s = (document.getElementById('incFiltroEstado')    || {}).value || '';
    const m = ((document.getElementById('incFiltroMunicipio')|| {}).value || '').toLowerCase();
    const rows = incidenciasCache.filter(i => {
      if (p && i.prioridad !== p) return false;
      if (s && i.estado !== s) return false;
      if (m && !(i.municipio || '').toLowerCase().includes(m)) return false;
      return true;
    });
    const tbody = document.querySelector('#tblIncCentral tbody');
    if (!tbody) return;
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Sin incidencias con esos filtros.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(i => {
      const noActuable = i.estado === 'RESUELTA' || i.estado === 'ESCALADA';
      const btnAtender = (noActuable || i.estado === 'EN_ATENCION')
        ? ''
        : `<button class="btn-secondary" data-atender-inc="${i.id}" style="padding:6px 10px;font-size:.72rem">Atender</button>`;
      const btnEscalar = noActuable
        ? ''
        : `<button class="btn-secondary" data-escalar-inc="${i.id}" style="padding:6px 10px;font-size:.72rem;background:#fff7ed;color:#b45309;border-color:#fed7aa" title="Escalar a Coordinación Central">Escalar</button>`;
      const txt = (i.texto || '').slice(0, 120);
      const txtCorte = (i.texto || '').length > 120 ? '…' : '';
      return `
      <tr data-inc-row="${i.id}" class="${i.id === incDetalleId ? 'is-selected' : ''}">
        <td style="white-space:nowrap">${escapeHtml(window.fmt.relativa(i.ts))}</td>
        <td>${escapeHtml(window.fmt.municipio(i.municipio || '—'))}</td>
        <td>${escapeHtml(String(i.seccion || '—'))} ${escapeHtml(i.tipo_casilla || '')}</td>
        <td>${escapeHtml(i.categoria || '—')}</td>
        <td>${badgePrioridad(i.prioridad)}</td>
        <td>${badgeEstado(i.estado)}</td>
        <td>${escapeHtml(txt)}${txtCorte}</td>
        <td style="white-space:nowrap;display:flex;gap:4px">${btnAtender}${btnEscalar}</td>
      </tr>`;
    }).join('');
  }

  // ===== Panel lateral de detalle de incidencia =====
  let incDetalleId = null;   // id de la incidencia actualmente seleccionada

  function renderIncDetalle(i){
    if (!i) {
      return '<div class="empty-state">Selecciona una incidencia para ver su detalle completo.</div>';
    }
    const ts = new Date(i.ts);
    const horaExacta = window.fmt.horaCorta(i.ts);
    const fechaExacta = ts.toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
    const relativa = window.fmt.relativa(i.ts);
    const yaAtendida = i.estado === 'EN_ATENCION' || i.estado === 'RESUELTA';
    const tel = i.reportante_telefono;
    const yaEscalada = i.estado === 'ESCALADA';
    const accion = yaAtendida || yaEscalada
      ? ''
      : `<button class="btn-primary" data-atender-inc="${i.id}">Marcar en atención</button>`;
    const escalar = yaResuelta(i.estado) || yaEscalada
      ? ''
      : `<button class="btn-secondary" data-escalar-inc="${i.id}" style="background:#fff7ed;color:#b45309;border-color:#fed7aa" title="Escalar a Coordinación Central / Jefatura">Escalar</button>`;
    const verMapa = (i.lat != null && i.lng != null)
      ? `<button class="btn-secondary" data-inc-ver-mapa="${i.id}">Ver en mapa</button>`
      : '';
    return `
      <div class="inc-det__hd">
        <div>
          <div class="inc-det__cat">${escapeHtml(i.categoria || 'OTRO')}</div>
          <div class="inc-det__prio">${badgePrioridad(i.prioridad)} ${badgeEstado(i.estado)}</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:.78rem;font-weight:700">${escapeHtml(horaExacta)}</div>
          <div style="font-size:.66rem;color:var(--text-3)">${escapeHtml(fechaExacta)} · ${escapeHtml(relativa)}</div>
        </div>
      </div>

      <div class="inc-det__txt">${escapeHtml(i.texto || '')}</div>

      ${i.foto_url ? `<div class="inc-det__foto"><img src="${i.foto_url}" alt="Evidencia fotográfica" loading="lazy"></div>` : ''}

      <div class="inc-det__row"><strong>Casilla</strong><span>Sección ${escapeHtml(i.seccion || '—')} ${escapeHtml(i.tipo_casilla || '')}</span></div>
      <div class="inc-det__row"><strong>Municipio</strong><span>${escapeHtml(window.fmt.municipio(i.municipio || '—'))}</span></div>
      ${i.ubicacion ? `<div class="inc-det__row"><strong>Ubicación</strong><span>${escapeHtml(i.ubicacion)}</span></div>` : ''}
      ${i.domicilio ? `<div class="inc-det__row"><strong>Domicilio</strong><span>${escapeHtml(i.domicilio)}</span></div>` : ''}
      <div class="inc-det__row"><strong>Distrito</strong><span>${escapeHtml(i.distrito || '—')}</span></div>
      <div class="inc-det__row"><strong>Fase casilla</strong><span>${escapeHtml(i.casilla_fase || '—')}</span></div>

      <div class="inc-det__row"><strong>Reportada por</strong><span>${i.reportante_nombre ? escapeHtml(i.reportante_nombre) + ' <small style="color:var(--text-3)">(' + escapeHtml(i.reportante_folio || '') + ')</small>' : '<span style="color:var(--text-3)">No identificado</span>'}</span></div>
      ${tel ? `<div class="inc-det__row"><strong>Teléfono</strong><span><a href="tel:${escapeHtml(tel)}" style="color:var(--brand);font-weight:600">${escapeHtml(tel)}</a></span></div>` : ''}
      ${i.reportante_zona ? `<div class="inc-det__row"><strong>Zona ARE</strong><span>${escapeHtml(i.reportante_zona)}</span></div>` : ''}
      ${i.asignado_nombre ? `<div class="inc-det__row"><strong>Asignada a</strong><span>${escapeHtml(i.asignado_nombre)} <small style="color:var(--text-3)">(${escapeHtml(i.asignado_folio || '')})</small></span></div>` : ''}

      ${i.sugerencia ? `<div class="inc-det__sug"><span class="inc-det__sug-lbl">Sugerencia operativa</span>${escapeHtml(i.sugerencia)}</div>` : ''}

      <div class="inc-det__actions">${accion} ${escalar} ${verMapa}</div>
    `;
  }
  function yaResuelta(estado){ return estado === 'RESUELTA'; }

  function mostrarDetalleInc(iid){
    incDetalleId = iid;
    const i = incidenciasCache.find(x => x.id === iid);
    const cont = document.getElementById('incDetalle');
    const verBtn = document.getElementById('incVerMapa');
    if (cont) cont.innerHTML = renderIncDetalle(i);
    if (verBtn) verBtn.hidden = !(i && i.lat != null);
    // Resalta la fila seleccionada
    document.querySelectorAll('#tblIncCentral tbody tr').forEach(tr => {
      tr.classList.toggle('is-selected', Number(tr.dataset.incRow) === iid);
    });
  }

  // Refresca el contenido del panel si está mostrando la incidencia indicada
  function refrescarDetalleSiAbierto(iid){
    if (iid === incDetalleId) mostrarDetalleInc(iid);
  }

  // Click en una fila de la tabla → muestra detalle en panel
  document.addEventListener('click', (e) => {
    const tr = e.target.closest('#tblIncCentral tbody tr[data-inc-row]');
    if (!tr) return;
    // Si el click fue sobre el botón Atender, dejamos que su handler corra
    if (e.target.closest('button[data-atender-inc]')) return;
    const iid = Number(tr.dataset.incRow);
    mostrarDetalleInc(iid);
  });

  // "Ver en mapa" del header del panel: navega al mapa y centra/abre popup
  document.addEventListener('click', (e) => {
    const a = e.target.closest('#incVerMapa, [data-inc-ver-mapa]');
    if (!a) return;
    e.preventDefault();
    const iid = a.dataset.incVerMapa
      ? Number(a.dataset.incVerMapa)
      : incDetalleId;
    if (!iid) return;
    const mk = incMarkers[iid];
    const i  = incidenciasCache.find(x => x.id === iid);
    activarVista('mapa');
    setTimeout(() => {
      if (mk && i && i.lat != null) {
        map.setView([Number(i.lat), Number(i.lng)], 15);
        mk.openPopup();
      }
    }, 200);
  });

  // Acción "Marcar atendida" con refresco optimista. Funciona desde la
  // tabla de Incidencias, el panel lateral de detalle y el popup del mapa.
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-atender-inc]');
    if (!btn) return;
    const iid = Number(btn.dataset.atenderInc);
    btn.disabled = true;
    if (btn.tagName === 'BUTTON') btn.textContent = '…';

    const inc = incidenciasCache.find(x => x.id === iid);
    const estadoPrevio = inc ? inc.estado : null;
    if (inc) {
      inc.estado = 'EN_ATENCION';
      renderIncidenciasCentral();
    }
    // Actualiza el marker del mapa si está visible
    const mk = incMarkers[iid];
    if (mk && mk._inc) {
      mk._inc.estado = 'EN_ATENCION';
      mk.setPopupContent(renderIncPopup(mk._inc));
    }
    try {
      await window.api.patch(`/api/incidencias/${iid}`, { estado: 'EN_ATENCION' });
      window.toastMsg && window.toastMsg('Incidencia marcada en atención', 'ok');
      // Cerrar popup del mapa si está abierto
      if (mk) mk.closePopup();
      // Refrescar el panel lateral si está visible para esa incidencia
      if (typeof refrescarDetalleSiAbierto === 'function') refrescarDetalleSiAbierto(iid);
    } catch (err) {
      if (inc) { inc.estado = estadoPrevio; renderIncidenciasCentral(); }
      if (mk && mk._inc) {
        mk._inc.estado = estadoPrevio;
        mk.setPopupContent(renderIncPopup(mk._inc));
      }
      window.toastMsg && window.toastMsg(err.message || 'No se pudo actualizar', 'err');
    }
  });

  // Acción "Escalar a Coordinación": cambia estado a ESCALADA. Aceptable
  // para SEL/CENTRAL/ADMIN (el backend ya valida). Refresco optimista en
  // tabla, panel y marker del mapa para mantener UX consistente con Atender.
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-escalar-inc]');
    if (!btn) return;
    e.preventDefault();
    const iid = Number(btn.dataset.escalarInc);
    if (!confirm('¿Escalar esta incidencia a Coordinación Central?\nQuedará marcada como ESCALADA y requerirá atención de un mando superior.')) return;
    btn.disabled = true;
    if (btn.tagName === 'BUTTON') btn.textContent = '…';

    const inc = incidenciasCache.find(x => x.id === iid);
    const estadoPrevio = inc ? inc.estado : null;
    if (inc) { inc.estado = 'ESCALADA'; renderIncidenciasCentral(); }
    const mk = incMarkers[iid];
    if (mk && mk._inc) {
      mk._inc.estado = 'ESCALADA';
      mk.setPopupContent(renderIncPopup(mk._inc));
    }
    try {
      await window.api.patch(`/api/incidencias/${iid}`, { estado: 'ESCALADA' });
      window.toastMsg && window.toastMsg('Incidencia escalada a Coordinación', 'ok');
      if (mk) mk.closePopup();
      if (typeof refrescarDetalleSiAbierto === 'function') refrescarDetalleSiAbierto(iid);
    } catch (err) {
      if (inc) { inc.estado = estadoPrevio; renderIncidenciasCentral(); }
      if (mk && mk._inc) {
        mk._inc.estado = estadoPrevio;
        mk.setPopupContent(renderIncPopup(mk._inc));
      }
      window.toastMsg && window.toastMsg(err.message || 'No se pudo escalar', 'err');
    }
  });

  // Acción "Quitar reporte" (solo ADMIN, visible únicamente en el popup del
  // mapa). Borra la incidencia y sus evidencias; el WS propaga la eliminación.
  function quitarDelMapa(iid) {
    const mk = incMarkers[iid];
    if (mk) { mk.closePopup(); incLayer.removeLayer(mk); delete incMarkers[iid]; }
    incidenciasCache = incidenciasCache.filter(x => x.id !== iid);
    const feedItem = document.querySelector(`.feed-item[data-iid="${iid}"]`);
    if (feedItem) feedItem.remove();
    const list = document.getElementById('feedList');
    if (list && !list.children.length) {
      list.innerHTML = '<div class="empty-state">Sin incidencias registradas todavía.</div>';
    }
    if (incDetalleId === iid) {
      incDetalleId = null;
      const det = document.getElementById('incDetalle');
      if (det) det.innerHTML = '<div class="empty-state">Selecciona una incidencia para ver su detalle.</div>';
    }
    renderIncidenciasCentral();
  }

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-quitar-inc]');
    if (!btn) return;
    const iid = Number(btn.dataset.quitarInc);
    if (!confirm('¿Eliminar este reporte de manera permanente?\nSe borrarán también sus evidencias asociadas.')) return;
    btn.disabled = true; btn.textContent = 'Quitando…';
    try {
      await window.api.del(`/api/incidencias/${iid}`);
      quitarDelMapa(iid);
      cargarKPIs();
      window.toastMsg && window.toastMsg('Reporte eliminado del sistema.', 'ok');
    } catch (err) {
      btn.disabled = false; btn.textContent = 'Quitar reporte';
      window.toastMsg && window.toastMsg(err.message || 'No se pudo eliminar', 'err');
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target && (e.target.id === 'incFiltroMunicipio')) renderIncidenciasCentral();
  });
  document.addEventListener('change', (e) => {
    if (e.target && (e.target.id === 'incFiltroPrioridad' || e.target.id === 'incFiltroEstado')) {
      renderIncidenciasCentral();
    }
    if (e.target && e.target.id === 'pkgFiltroEstado') cargarPaquetes();
  });

  // ===== Vista Cadena de custodia =====
  let paquetesCache = [];
  async function cargarPaquetes() {
    const tbody = document.querySelector('#tblPaquetes tbody');
    if (tbody) tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Cargando paquetes…</td></tr>';
    try {
      const estado = (document.getElementById('pkgFiltroEstado') || {}).value || '';
      const q = estado ? '?estado=' + encodeURIComponent(estado) : '';
      paquetesCache = await window.api.get('/api/paquetes' + q);
      renderPaquetes();
    } catch (e) {
      if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="empty-state">Error: ${e.message}</td></tr>`;
    }
  }
  function renderPaquetes() {
    const tbody = document.querySelector('#tblPaquetes tbody');
    if (!tbody) return;
    if (!paquetesCache || paquetesCache.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Sin paquetes registrados.</td></tr>';
      return;
    }
    tbody.innerHTML = paquetesCache.map(p => `
      <tr style="cursor:pointer" data-pkg="${p.id}">
        <td><strong style="font-family:'JetBrains Mono',ui-monospace,monospace;font-size:.78rem">${p.folio}</strong></td>
        <td>${p.seccion} ${p.tipo_casilla}</td>
        <td>${window.fmt.municipio(p.municipio)}</td>
        <td>${badgePkgEstado(p.estado)}</td>
        <td style="white-space:nowrap">${p.ultimo_evento ? window.fmt.relativa(p.ultimo_evento) : '—'}</td>
      </tr>
    `).join('');
  }
  document.addEventListener('click', async (e) => {
    const tr = e.target.closest('tr[data-pkg]');
    if (!tr) return;
    const pid = Number(tr.dataset.pkg);
    const det = document.getElementById('pkgDetalle');
    if (det) det.innerHTML = '<div class="empty-state">Cargando…</div>';
    try {
      const p = await window.api.get('/api/paquetes/' + pid);
      const eventos = (p.eventos || []).slice().sort((a, b) => new Date(a.ts) - new Date(b.ts));
      det.innerHTML = `
        <div style="margin-bottom:14px">
          <div style="font-size:.7rem;letter-spacing:.06em;color:var(--text-3);font-weight:700">FOLIO</div>
          <div style="font-family:'JetBrains Mono',ui-monospace,monospace;font-size:.86rem;font-weight:700">${p.folio}</div>
        </div>
        <div style="display:flex;gap:18px;margin-bottom:18px">
          <div><div style="font-size:.66rem;letter-spacing:.06em;color:var(--text-3)">ESTADO</div>${badgePkgEstado(p.estado)}</div>
          <div><div style="font-size:.66rem;letter-spacing:.06em;color:var(--text-3)">DESTINO</div><div style="font-size:.84rem">${p.destino || '—'}</div></div>
        </div>
        <div style="font-size:.68rem;letter-spacing:.06em;color:var(--text-3);font-weight:700;margin-bottom:8px">CADENA DE CUSTODIA (${eventos.length} EVENTOS)</div>
        <div class="pkg-timeline">
          ${eventos.map(ev => `
            <div class="pkg-tl-row">
              <div class="pkg-tl-dot"></div>
              <div class="pkg-tl-body">
                <strong>${ev.tipo.replace('_', ' ')}</strong>
                <span class="pkg-tl-time">${window.fmt.relativa(ev.ts)}</span>
                ${ev.responsable ? `<div class="pkg-tl-meta">Responsable: ${ev.responsable}</div>` : ''}
                ${ev.observaciones ? `<div class="pkg-tl-meta">${ev.observaciones}</div>` : ''}
              </div>
            </div>
          `).join('')}
        </div>
      `;
    } catch (err) {
      det.innerHTML = `<div class="empty-state">Error: ${err.message}</div>`;
    }
  });

  // ===== Vista Reportes SEL =====
  async function cargarReportesSEL() {
    const tbody = document.querySelector('#tblReportesSEL tbody');
    if (tbody) tbody.innerHTML = '<tr><td colspan="4" class="empty-state">Cargando reportes…</td></tr>';
    try {
      // Los reportes de lapso se guardan como Incidencia categoría 'OTRO'
      // y el texto empieza con "Reporte de lapso".
      const rows = await window.api.get('/api/dashboard/incidencias-recientes?limit=500');
      const reportes = rows.filter(r =>
        r.categoria === 'OTRO' && (r.texto || '').startsWith('Reporte de lapso')
      );
      if (!tbody) return;
      if (reportes.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="empty-state">Sin reportes de lapso aún. Captura uno desde el panel SEL.</td></tr>';
        return;
      }
      tbody.innerHTML = reportes.map(r => `
        <tr>
          <td style="white-space:nowrap">${window.fmt.relativa(r.ts)}</td>
          <td>${window.fmt.municipio(r.municipio || '—')}</td>
          <td>${r.seccion || '—'} ${r.tipo_casilla || ''}</td>
          <td>${(r.texto || '').slice(0, 220)}${(r.texto || '').length > 220 ? '…' : ''}</td>
        </tr>
      `).join('');
    } catch (e) {
      if (tbody) tbody.innerHTML = `<tr><td colspan="4" class="empty-state">Error: ${e.message}</td></tr>`;
    }
  }

  // ===== Filtros mapa =====
  document.addEventListener('change', (e) => {
    if (e.target && (
        e.target.id === 'filtroMunicipio' ||
        e.target.id === 'filtroFaseMapa' ||
        e.target.id === 'filtroCategoriaInc' ||
        e.target.id === 'filtroSeccion')) {
      if (modoHeatmap) cargarHeatmap();
      else cargarMapa();
      cargarIncidenciasEnMapa();
    }
  });
  // El número de sección se escribe con teclado: respondemos a "input"
  // con un debounce corto para no recargar el mapa en cada tecla.
  let _seccionDb = null;
  document.addEventListener('input', (e) => {
    if (!(e.target && e.target.id === 'filtroSeccion')) return;
    clearTimeout(_seccionDb);
    _seccionDb = setTimeout(() => {
      if (modoHeatmap) cargarHeatmap();
      else cargarMapa();
      cargarIncidenciasEnMapa();
    }, 350);
  });

  // Refresca el mapa respetando el modo actual (clustering vs heatmap).
  // Las incidencias siempre se cargan en ambos modos para mantener los
  // pines de reporte clickables encima.
  function refrescarMapaActivo() {
    const base = modoHeatmap ? cargarHeatmap() : cargarMapa();
    return Promise.all([base, cargarIncidenciasEnMapa()]);
  }

  // ===== Heatmap: alterna entre clustering de casillas y mapa de calor de
  // incidencias (densidad geográfica de reportes). Peso por prioridad.
  async function cargarHeatmap() {
    if (heatLayer) { map.removeLayer(heatLayer); heatLayer = null; }
    if (typeof L.heatLayer !== 'function') {
      window.toastMsg && window.toastMsg('Plugin de heatmap no cargado (sin conexión a CDN).', 'err');
      return;
    }
    const muniSel = document.getElementById('filtroMunicipio').value;
    const params = new URLSearchParams();
    params.set('limit', '1000');
    if (muniSel && muniSel !== 'all' && muniSel !== 'amm') {
      params.set('municipio', muniSel);
    }
    try {
      const incs = await window.api.get('/api/incidencias?' + params.toString());
      const PESO = { CRITICA: 1.0, ALTA: 0.75, MEDIA: 0.5, BAJA: 0.3 };
      const pts = incs
        .filter(i => i.lat != null && i.lng != null)
        .map(i => [Number(i.lat), Number(i.lng), PESO[i.prioridad] || 0.5]);
      if (pts.length === 0) {
        window.toastMsg && window.toastMsg('No hay incidencias con coordenadas para mostrar.', 'ok');
        return;
      }
      heatLayer = L.heatLayer(pts, {
        radius: 32, blur: 22, maxZoom: 14, minOpacity: 0.35,
        gradient: { 0.3: '#1d4ed8', 0.5: '#b45309', 0.75: '#dc2626', 1: '#7f1d1d' },
      }).addTo(map);
    } catch (e) {
      window.toastMsg && window.toastMsg('Error cargando heatmap: ' + (e.message || e), 'err');
    }
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('#btnHeatmap');
    if (!btn) return;
    e.preventDefault();
    modoHeatmap = !modoHeatmap;
    // El botón mantiene su icono SVG; solo cambiamos el <span> interno.
    const lbl = btn.querySelector('span');
    if (modoHeatmap) {
      if (clusterLayer) map.removeLayer(clusterLayer);
      if (lbl) lbl.textContent = 'Casillas por fase';
      btn.classList.add('is-active');
      cargarHeatmap();
    } else {
      if (heatLayer) { map.removeLayer(heatLayer); heatLayer = null; }
      if (clusterLayer) map.addLayer(clusterLayer);
      if (lbl) lbl.textContent = 'Mapa de calor';
      btn.classList.remove('is-active');
      cargarMapa();
    }
  });

  document.addEventListener('DOMContentLoaded', async () => {
    initMapa();
    await Promise.all([cargarKPIs(), cargarFeedInicial(), cargarChart(), refrescarMapaActivo()]);
    conectarWS();
    setInterval(cargarKPIs, 30 * 1000);

    // Cargar municipios reales al selector
    try {
      const munis = await window.api.get('/api/casillas-meta/municipios');
      const sel = document.getElementById('filtroMunicipio');
      munis.forEach(m => {
        const opt = document.createElement('option');
        opt.value = m.municipio;
        opt.textContent = `${m.municipio} (${m.n.toLocaleString('es-MX')})`;
        sel.appendChild(opt);
      });
    } catch (_) {}

    // Pausar feed
    const pausaBtn = document.getElementById('btnPausarFeed');
    pausaBtn.addEventListener('click', (e) => {
      e.preventDefault();
      feedPausado = !feedPausado;
      pausaBtn.textContent = feedPausado ? 'Reanudar' : 'Pausar';
    });

    // Toggle de alerta sonora (persistido en localStorage)
    // Usa clase para que sidebar y bottom-sheet móvil compartan el handler.
    const refrescarSonido = () => {
      document.querySelectorAll('.js-sonido-label').forEach(el => {
        el.textContent = sonidoActivo ? 'On' : 'Off';
      });
    };
    refrescarSonido();
    document.querySelectorAll('.js-sonido-toggle').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        sonidoActivo = !sonidoActivo;
        localStorage.setItem('ieepcn_sonido_alertas', sonidoActivo ? '1' : '0');
        refrescarSonido();
        // Si lo activan, "destrabamos" el AudioContext con un tono de prueba.
        if (sonidoActivo) playAlertaCritica();
      });
    });

    // ===== Modo demo + Administración (solo ADMIN) =====
    const me = (window.api.user.get && window.api.user.get()) || {};
    if (me.rol === 'ADMIN') {
      document.querySelectorAll('.js-admin-only').forEach(el => { el.hidden = false; });
      refrescarEstadoDemo();
      document.querySelectorAll('.js-demo-toggle').forEach(el =>
        el.addEventListener('click', alternarModoDemo));
      document.querySelectorAll('.js-reiniciar-cael').forEach(el =>
        el.addEventListener('click', reiniciarJornadaCAEL));

      // Listeners de Casillas-admin
      document.getElementById('btnNuevaCasilla').addEventListener('click', () => mostrarFormCasilla(null));
      document.getElementById('btnImportarCSV').addEventListener('click', mostrarImportarCSV);
      document.getElementById('adminCasBuscar').addEventListener('input', debounce(cargarCasillasAdmin, 300));
      document.getElementById('adminCasMunicipio').addEventListener('change', cargarCasillasAdmin);
      document.getElementById('adminCasFase').addEventListener('change', cargarCasillasAdmin);

      // Bulk casillas
      document.getElementById('chkAllCas').addEventListener('change', (e) => {
        const checked = e.target.checked;
        const tbody = document.querySelector('#tblCasillasAdmin tbody');
        tbody.querySelectorAll('input.row-check').forEach(ck => {
          ck.checked = checked;
          const tr = ck.closest('tr');
          const id = +tr.dataset.id;
          if (checked) _selCas.add(id); else _selCas.delete(id);
          tr.classList.toggle('is-checked', checked);
        });
        actualizarBulkBarCas();
      });
      document.getElementById('btnBulkDelCas').addEventListener('click', bulkEliminarCasillas);
      document.getElementById('btnBulkEditCas').addEventListener('click', bulkEditarCasillas);
      document.getElementById('btnBulkClearCas').addEventListener('click', () => {
        _selCas.clear();
        document.querySelectorAll('#tblCasillasAdmin input.row-check').forEach(ck => { ck.checked = false; });
        document.querySelectorAll('#tblCasillasAdmin tbody tr.is-checked').forEach(tr => tr.classList.remove('is-checked'));
        actualizarBulkBarCas();
      });

      // Listeners de Usuarios-admin
      document.getElementById('btnNuevoUsuario').addEventListener('click', () => mostrarFormUsuario(null));
      document.getElementById('adminUsrBuscar').addEventListener('input', debounce(cargarUsuariosAdmin, 300));
      document.getElementById('adminUsrRol').addEventListener('change', cargarUsuariosAdmin);
      document.getElementById('adminUsrActivo').addEventListener('change', cargarUsuariosAdmin);

      // Bulk usuarios
      document.getElementById('chkAllUsr').addEventListener('change', (e) => {
        const checked = e.target.checked;
        const tbody = document.querySelector('#tblUsuariosAdmin tbody');
        tbody.querySelectorAll('input.row-check').forEach(ck => {
          ck.checked = checked;
          const tr = ck.closest('tr');
          const id = +tr.dataset.id;
          if (checked) _selUsr.add(id); else _selUsr.delete(id);
          tr.classList.toggle('is-checked', checked);
        });
        actualizarBulkBarUsr();
      });
      document.getElementById('btnBulkDelUsr').addEventListener('click', bulkDesactivarUsuarios);
      document.getElementById('btnBulkActUsr').addEventListener('click', bulkActivarUsuarios);
      document.getElementById('btnBulkEditUsr').addEventListener('click', bulkEditarUsuarios);
      document.getElementById('btnBulkClearUsr').addEventListener('click', () => {
        _selUsr.clear();
        document.querySelectorAll('#tblUsuariosAdmin input.row-check').forEach(ck => { ck.checked = false; });
        document.querySelectorAll('#tblUsuariosAdmin tbody tr.is-checked').forEach(tr => tr.classList.remove('is-checked'));
        actualizarBulkBarUsr();
      });

      // Modal: solo se cierra con la X o con "Cancelar".
      // Click en el fondo NO cierra (evita perder lo escrito por accidente).
      document.getElementById('modalClose').addEventListener('click', cerrarModal);
      document.getElementById('modalCancel').addEventListener('click', cerrarModal);
    }

    // Funciones del modo demo definidas más abajo en este IIFE.

    // Export CSV (sidebar + sheet móvil)
    const exportCSV = async (e) => {
      e.preventDefault();
      try {
        const res = await fetch(window.api.baseUrl + '/api/dashboard/export.csv', {
          headers: { Authorization: 'Bearer ' + window.api.token.get() },
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const blob = await res.blob();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'ieepcnlink_reporte.csv';
        a.click();
        URL.revokeObjectURL(a.href);
      } catch (err) {
        window.toastMsg && window.toastMsg('Error exportando: ' + err.message, 'err');
      }
    };
    document.querySelectorAll('.js-export-csv').forEach(el =>
      el.addEventListener('click', exportCSV));
  });

  // ===== Funciones del modo demo (solo se usan si user.rol === 'ADMIN') =====
  let demoEstadoActual = null;  // 'vacio' | 'lleno' | null

  async function refrescarEstadoDemo() {
    const lbls = document.querySelectorAll('.js-demo-toggle-label');
    const sts  = document.querySelectorAll('.js-demo-status');
    if (!lbls.length || !sts.length) return;  // panel admin no visible
    const setAll = (els, txt) => els.forEach(el => { el.textContent = txt; });
    try {
      const data = await window.api.get('/api/admin/demo-status');
      demoEstadoActual = data.modo;
      if (data.modo === 'vacio') {
        setAll(lbls, 'Cargar datos demo');
        setAll(sts,  'BD operativa: vacía');
      } else {
        setAll(lbls, 'Vaciar operación');
        setAll(sts,  `${data.incidencia} incidencias · ${data.paquete} paquetes`);
      }
    } catch (e) {
      setAll(sts, 'No se pudo leer el estado.');
    }
  }

  async function alternarModoDemo(ev) {
    ev.preventDefault();
    const btns = document.querySelectorAll('.js-demo-toggle');
    const lbls = document.querySelectorAll('.js-demo-toggle-label');
    const accion = demoEstadoActual === 'vacio' ? 'cargar' : 'vaciar';
    const msgConfirm = accion === 'vaciar'
      ? '¿Vaciar incidencias, paquetes y eventos de cadena? Las casillas y usuarios no se tocan.'
      : '¿Cargar 70 incidencias + 30 paquetes (sustituye lo que haya)?';
    if (!confirm(msgConfirm)) return;

    btns.forEach(b => { b.style.pointerEvents = 'none'; });
    const txt = accion === 'vaciar' ? 'Vaciando…' : 'Cargando…';
    lbls.forEach(l => { l.textContent = txt; });

    try {
      if (accion === 'vaciar') {
        await window.api.post('/api/admin/reset-operacion', {});
        window.toastMsg && window.toastMsg('Operación vacía. Lista para captura en vivo.', 'ok');
      } else {
        const r = await window.api.post('/api/admin/cargar-demo', {});
        window.toastMsg && window.toastMsg(
          `Demo cargada: ${r.incidencias_creadas} incidencias y ${r.paquetes_creados} paquetes.`,
          'ok',
        );
      }
      await refrescarEstadoDemo();
      // Refrescar todos los datos visibles del dashboard
      await Promise.all([cargarKPIs(), cargarFeedInicial(), cargarChart(), refrescarMapaActivo()]);
      incidenciasCache = [];
      paquetesCache = [];
    } catch (err) {
      window.toastMsg && window.toastMsg('Error: ' + (err.message || err), 'err');
      // Si falla, recuperamos el label
      await refrescarEstadoDemo();
    } finally {
      btns.forEach(b => { b.style.pointerEvents = ''; });
    }
  }

  async function reiniciarJornadaCAEL(ev) {
    ev.preventDefault();
    if (!confirm(
      '¿Reiniciar la jornada del CAEL demo?\n\n' +
      'Esto pondrá todas sus casillas en fase PREPARACION y borrará sus ' +
      'incidencias y paquetes. Las demás casillas y CAELs no se tocan.'
    )) return;
    try {
      const r = await window.api.post('/api/admin/reiniciar-jornada-cael', {});
      window.toastMsg && window.toastMsg(
        r.ok ? `${r.casillas_reiniciadas} casillas del CAEL listas para empezar jornada.`
             : r.mensaje || 'No se pudo reiniciar.',
        r.ok ? 'ok' : 'err',
      );
      await Promise.all([cargarKPIs(), cargarFeedInicial(), cargarChart(), refrescarMapaActivo()]);
      await refrescarEstadoDemo();
    } catch (err) {
      window.toastMsg && window.toastMsg('Error: ' + (err.message || err), 'err');
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  //                    ADMINISTRACIÓN — CASILLAS Y USUARIOS
  // ═══════════════════════════════════════════════════════════════════

  function debounce(fn, ms) {
    let h;
    return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); };
  }

  function escapeHTML(s) {
    if (s == null) return '';
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // ───── Modal genérico ─────
  let _modalOnSave = null;
  function abrirModal({ titulo, fields, valores, onSave, textoBoton }) {
    document.getElementById('modalTitle').textContent = titulo;
    const saveBtn = document.getElementById('modalSave');
    const cancelBtn = document.getElementById('modalCancel');
    saveBtn.textContent = textoBoton || 'Guardar';
    saveBtn.disabled = false;
    cancelBtn.disabled = false;
    const cont = document.getElementById('modalFields');
    cont.innerHTML = fields.map(f => renderField(f, (valores || {})[f.name])).join('');
    document.getElementById('modalErr').hidden = true;
    document.getElementById('modalBg').hidden = false;
    _modalOnSave = onSave;

    const form = document.getElementById('modalForm');
    form.onsubmit = async (e) => {
      e.preventDefault();
      const payload = {};
      fields.forEach(f => {
        const el = document.getElementById('mf_' + f.name);
        if (!el) return;
        let v = el.type === 'checkbox' ? el.checked : el.value;
        if (f.type === 'number' && v !== '') v = Number(v);
        if (f.type === 'select' && v === '__null__') v = null;
        if (v === '' && !f.required) v = (f.type === 'checkbox' ? false : null);
        payload[f.name] = v;
      });
      const btn = document.getElementById('modalSave');
      btn.disabled = true;
      try {
        await _modalOnSave(payload);
        cerrarModal();
      } catch (err) {
        const errBox = document.getElementById('modalErr');
        errBox.textContent = err.message || String(err);
        errBox.hidden = false;
      } finally {
        btn.disabled = false;
      }
    };
    setTimeout(() => {
      const first = cont.querySelector('input, select, textarea');
      if (first) first.focus();
    }, 50);
  }

  function cerrarModal() {
    document.getElementById('modalBg').hidden = true;
    _modalOnSave = null;
  }

  function renderField(f, valor) {
    const id = 'mf_' + f.name;
    const req = f.required ? 'required' : '';
    const wrapStart = f.half ? '' : '<div>';
    const wrapEnd   = f.half ? '' : '</div>';
    const labelHtml = `<label for="${id}">${escapeHTML(f.label)}${f.required ? '' : ' <small>(opcional)</small>'}</label>`;
    let input = '';

    if (f.type === 'select') {
      const opts = f.options.map(o => {
        const ov = o.value === null ? '__null__' : o.value;
        const sel = (valor === o.value || (valor == null && o.value === null && f.includeNull))
          ? 'selected' : '';
        return `<option value="${escapeHTML(ov)}" ${sel}>${escapeHTML(o.label)}</option>`;
      }).join('');
      input = `<select id="${id}" name="${f.name}" ${req}>${opts}</select>`;
    } else if (f.type === 'checkbox') {
      input = `<label style="display:flex;align-items:center;gap:8px;font-weight:500;font-size:.84rem;cursor:pointer;margin-top:6px;">
        <input type="checkbox" id="${id}" name="${f.name}" ${valor ? 'checked' : ''} style="width:auto;margin:0"/>
        ${escapeHTML(f.label)}
      </label>`;
      return `<div>${input}</div>`;
    } else if (f.type === 'textarea') {
      input = `<textarea id="${id}" name="${f.name}" rows="${f.rows || 2}" ${req}>${escapeHTML(valor || '')}</textarea>`;
    } else {
      const t = f.type === 'number' ? 'number' : (f.type === 'password' ? 'password' : 'text');
      const minmax = (f.type === 'number' && f.min != null) ? `min="${f.min}"` : '';
      input = `<input type="${t}" id="${id}" name="${f.name}" value="${escapeHTML(valor == null ? '' : valor)}" ${req} ${minmax} placeholder="${escapeHTML(f.placeholder || '')}"/>`;
    }
    return `${wrapStart}${labelHtml}${input}${wrapEnd}`;
  }

  // ───── ADMIN: lista municipios (cacheada) ─────
  let _munisCache = null;
  async function obtenerMunicipios() {
    if (_munisCache) return _munisCache;
    _munisCache = await window.api.get('/api/casillas-meta/municipios');
    return _munisCache;
  }

  // ───── ADMIN: lista CAELs (cacheada, se refresca al editar usuarios) ─────
  let _caelsCache = null;
  async function obtenerCAELs(forzar) {
    if (_caelsCache && !forzar) return _caelsCache;
    _caelsCache = await window.api.get('/api/admin/usuarios?rol=CAEL&activo=true&limit=500');
    return _caelsCache;
  }

  // ═══════════════ CASILLAS ADMIN ═══════════════

  // Estado de la selección múltiple. Reset cada vez que se recarga la tabla.
  const _selCas = new Set();
  let _casCache = [];

  async function cargarCasillasAdmin() {
    const tbody = document.querySelector('#tblCasillasAdmin tbody');
    tbody.innerHTML = '<tr><td colspan="9" class="empty-state">Cargando…</td></tr>';

    // Llenar dropdown de municipios la primera vez
    const muniSel = document.getElementById('adminCasMunicipio');
    if (muniSel.options.length <= 1) {
      try {
        const munis = await obtenerMunicipios();
        munis.forEach(m => {
          const o = document.createElement('option');
          o.value = m.municipio;
          o.textContent = m.municipio;
          muniSel.appendChild(o);
        });
      } catch (_) {}
    }

    const params = new URLSearchParams();
    params.set('size', '100');
    const q = document.getElementById('adminCasBuscar').value.trim();
    const muni = muniSel.value;
    const fase = document.getElementById('adminCasFase').value;
    if (q) params.set('q', q);
    if (muni) params.set('municipio', muni);
    if (fase) params.set('fase', fase);

    try {
      const [casillas, caels] = await Promise.all([
        window.api.get('/api/casillas?' + params.toString()),
        obtenerCAELs(),
      ]);
      const caelMap = {};
      caels.forEach(u => { caelMap[u.id] = u; });

      _casCache = casillas;
      // Limpia selecciones de filas que ya no están en pantalla
      const visibleIds = new Set(casillas.map(c => c.id));
      [..._selCas].forEach(id => { if (!visibleIds.has(id)) _selCas.delete(id); });

      if (!casillas.length) {
        tbody.innerHTML = '<tr><td colspan="9" class="empty-state">Sin casillas que coincidan con los filtros.</td></tr>';
      } else {
        tbody.innerHTML = casillas.map(c => {
          const cael = c.are_id ? caelMap[c.are_id] : null;
          const caelTxt = cael ? `${escapeHTML(cael.folio)}` : '<span style="color:var(--text-3)">— Sin asignar</span>';
          const ck = _selCas.has(c.id) ? 'checked' : '';
          const klass = _selCas.has(c.id) ? ' class="is-checked"' : '';
          return `<tr data-id="${c.id}"${klass}>
            <td class="col-check"><input type="checkbox" class="row-check" ${ck} aria-label="Seleccionar casilla ${c.seccion} ${escapeHTML(c.tipo)}" /></td>
            <td><strong>${c.seccion}</strong></td>
            <td>${escapeHTML(c.tipo)}</td>
            <td>${escapeHTML(c.municipio)}</td>
            <td>${escapeHTML(c.distrito)}</td>
            <td style="max-width:280px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${escapeHTML(c.ubicacion || '')}">${escapeHTML(c.ubicacion || '—')}</td>
            <td><span class="tag is-info">${escapeHTML(c.fase)}</span></td>
            <td>${caelTxt}</td>
            <td style="white-space:nowrap;text-align:right">
              <button class="icon-btn" data-act="edit" title="Editar"><svg><use href="#i-edit"/></svg></button>
              <button class="icon-btn is-danger" data-act="del" title="Eliminar"><svg><use href="#i-trash"/></svg></button>
            </td>
          </tr>`;
        }).join('');
      }
      document.getElementById('adminCasPager').textContent =
        `Mostrando ${casillas.length} de las casillas que cumplen el filtro (máx. 100).`;

      tbody.querySelectorAll('button[data-act]').forEach(btn => {
        const tr = btn.closest('tr');
        const id = +tr.dataset.id;
        btn.addEventListener('click', () => {
          if (btn.dataset.act === 'edit') {
            const cas = casillas.find(x => x.id === id);
            mostrarFormCasilla(cas);
          } else {
            eliminarCasilla(id);
          }
        });
      });

      tbody.querySelectorAll('input.row-check').forEach(ck => {
        const tr = ck.closest('tr');
        const id = +tr.dataset.id;
        ck.addEventListener('change', () => {
          if (ck.checked) _selCas.add(id); else _selCas.delete(id);
          tr.classList.toggle('is-checked', ck.checked);
          actualizarBulkBarCas();
        });
      });
      sincronizarHeadCheck('chkAllCas', tbody);
      actualizarBulkBarCas();
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="9" class="empty-state">Error: ${escapeHTML(err.message || err)}</td></tr>`;
    }
  }

  function actualizarBulkBarCas() {
    const bar = document.getElementById('bulkBarCas');
    const n = _selCas.size;
    if (!bar) return;
    bar.hidden = n === 0;
    const nLbl = document.getElementById('bulkBarCasN');
    if (nLbl) nLbl.textContent = n;
    sincronizarHeadCheck('chkAllCas', document.querySelector('#tblCasillasAdmin tbody'));
  }

  function sincronizarHeadCheck(headId, tbody) {
    const head = document.getElementById(headId);
    if (!head || !tbody) return;
    const rows = tbody.querySelectorAll('input.row-check');
    if (!rows.length) { head.checked = false; head.indeterminate = false; return; }
    const total = rows.length;
    const sel = [...rows].filter(r => r.checked).length;
    head.checked = sel === total;
    head.indeterminate = sel > 0 && sel < total;
  }

  async function bulkEliminarCasillas() {
    const ids = [..._selCas];
    if (!ids.length) return;
    if (!confirm(
      `Vas a eliminar ${ids.length} casilla(s) y todo lo que depende de ellas ` +
      `(incidencias, paquetes, eventos). Esta acción no se puede deshacer.\n\n¿Continuar?`,
    )) return;
    const btn = document.getElementById('btnBulkDelCas');
    btn.disabled = true;
    try {
      const resultados = await Promise.allSettled(
        ids.map(id => window.api.del(`/api/admin/casillas/${id}`)),
      );
      const ok = resultados.filter(r => r.status === 'fulfilled').length;
      const fail = resultados.length - ok;
      window.toastMsg && window.toastMsg(
        fail
          ? `${ok} eliminadas, ${fail} con error. Revisa los filtros y vuelve a intentar.`
          : `${ok} casilla(s) eliminada(s).`,
        fail ? 'err' : 'ok',
      );
      _selCas.clear();
      await Promise.all([cargarCasillasAdmin(), cargarKPIs(), cargarMapa && cargarMapa()].filter(Boolean));
    } finally {
      btn.disabled = false;
    }
  }

  async function bulkEditarCasillas() {
    const ids = [..._selCas];
    if (!ids.length) return;
    const munis = await obtenerMunicipios();
    const caels = await obtenerCAELs(true);

    abrirModal({
      titulo: `Editar ${ids.length} casilla(s) en lote`,
      textoBoton: 'Aplicar a seleccionadas',
      fields: [
        {
          name: 'fase', label: 'Cambiar fase', type: 'select', includeNull: true,
          options: [
            { value: null, label: '— No cambiar' },
            { value: 'PREPARACION', label: 'Preparación' },
            { value: 'INSTALADA', label: 'Instalada' },
            { value: 'VOTACION', label: 'En votación' },
            { value: 'CIERRE', label: 'Cierre' },
            { value: 'ESCRUTINIO', label: 'Escrutinio' },
            { value: 'INTEGRACION', label: 'Integración' },
            { value: 'TRASLADO', label: 'Traslado' },
            { value: 'RECIBIDA', label: 'Recibida' },
          ],
        },
        {
          name: 'are_id', label: 'Reasignar CAEL', type: 'select', includeNull: true,
          options: [
            { value: null, label: '— No cambiar' },
            { value: '__UNSET__', label: '— Desasignar (dejar sin CAEL)' },
            ...caels.map(u => ({ value: u.id, label: `${u.folio} · ${u.nombre}` })),
          ],
        },
        {
          name: 'municipio', label: 'Cambiar municipio', type: 'select', includeNull: true,
          options: [
            { value: null, label: '— No cambiar' },
            ...munis.map(m => ({ value: m.municipio, label: m.municipio })),
          ],
        },
      ],
      valores: { fase: null, are_id: null, municipio: null },
      onSave: async (raw) => {
        // Construye el payload sólo con campos cambiados.
        const payload = {};
        if (raw.fase) payload.fase = raw.fase;
        if (raw.municipio) payload.municipio = raw.municipio;
        if (raw.are_id !== null && raw.are_id !== undefined) {
          payload.are_id = raw.are_id === '__UNSET__' ? null : Number(raw.are_id);
        }
        if (!Object.keys(payload).length) {
          throw new Error('Selecciona al menos un campo para cambiar.');
        }
        const resultados = await Promise.allSettled(
          ids.map(id => window.api.patch(`/api/admin/casillas/${id}`, payload)),
        );
        const ok = resultados.filter(r => r.status === 'fulfilled').length;
        const fail = resultados.length - ok;
        window.toastMsg && window.toastMsg(
          fail
            ? `${ok} actualizadas, ${fail} con error.`
            : `${ok} casilla(s) actualizada(s).`,
          fail ? 'err' : 'ok',
        );
        _selCas.clear();
        await Promise.all([cargarCasillasAdmin(), cargarKPIs(), cargarMapa && cargarMapa()].filter(Boolean));
      },
    });
  }

  async function mostrarFormCasilla(casilla) {
    const munis = await obtenerMunicipios();
    const caels = await obtenerCAELs(true);  // refrescar por si se acaba de crear uno

    const fields = [
      { name: 'seccion', label: 'Sección', type: 'number', required: true, min: 1 },
      { name: 'tipo', label: 'Tipo (B, C1, E1, S1…)', type: 'text', required: true, placeholder: 'B' },
      {
        name: 'municipio', label: 'Municipio', type: 'select', required: true,
        options: munis.map(m => ({ value: m.municipio, label: m.municipio })),
      },
      { name: 'distrito', label: 'Distrito', type: 'text', required: true, placeholder: '40' },
      {
        name: 'tipo_seccion', label: 'Tipo de sección', type: 'select',
        options: [
          { value: '', label: '— Sin especificar' },
          { value: 'URBANA', label: 'URBANA' },
          { value: 'NO URBANA', label: 'NO URBANA' },
        ],
      },
      {
        name: 'tipo_domicilio', label: 'Tipo de domicilio', type: 'select',
        options: [
          { value: '', label: '— Sin especificar' },
          { value: 'ESCUELA', label: 'Escuela' },
          { value: 'OFICINA PUBLICA', label: 'Oficina pública' },
          { value: 'PARTICULAR', label: 'Domicilio particular' },
          { value: 'LUGAR PUBLICO', label: 'Lugar público' },
        ],
      },
      { name: 'ubicacion', label: 'Ubicación / Nombre del lugar', type: 'text', placeholder: 'Esc. Primaria…' },
      { name: 'domicilio', label: 'Domicilio completo', type: 'textarea', rows: 2 },
      {
        name: 'are_id', label: 'CAEL asignado', type: 'select', includeNull: true,
        options: [
          { value: null, label: '— Sin asignar' },
          ...caels.map(u => ({ value: u.id, label: `${u.folio} · ${u.nombre}` })),
        ],
      },
      { name: 'urna_electronica', label: 'Urna electrónica', type: 'checkbox' },
    ];

    if (casilla) {
      // En edición, sección y tipo no son editables para no romper el unique
      fields[0].readonly = true;
      fields.shift();  // sacar sección
      fields.shift();  // sacar tipo
      fields.unshift({ name: '__seccion_label', label: `Sección (no editable)`, type: 'text', placeholder: `${casilla.seccion} ${casilla.tipo}` });
    }

    abrirModal({
      titulo: casilla ? `Editar casilla ${casilla.seccion} ${casilla.tipo}` : 'Nueva casilla',
      fields,
      valores: casilla || {},
      textoBoton: casilla ? 'Guardar cambios' : 'Crear casilla',
      onSave: async (payload) => {
        delete payload.__seccion_label;
        if (casilla) {
          // En PATCH no mandamos seccion/tipo (no se editan) — los quité de fields
          await window.api.patch(`/api/admin/casillas/${casilla.id}`, payload);
          window.toastMsg && window.toastMsg('Casilla actualizada.', 'ok');
        } else {
          await window.api.post('/api/admin/casillas', payload);
          window.toastMsg && window.toastMsg('Casilla creada.', 'ok');
        }
        await Promise.all([cargarCasillasAdmin(), cargarKPIs(), cargarMapa && cargarMapa()].filter(Boolean));
      },
    });
  }

  async function eliminarCasilla(id) {
    if (!confirm('Eliminar esta casilla y todos sus datos asociados (incidencias, paquetes, eventos). Esta acción no se puede deshacer.')) return;
    try {
      await window.api.del(`/api/admin/casillas/${id}`);
      window.toastMsg && window.toastMsg('Casilla eliminada.', 'ok');
      await Promise.all([cargarCasillasAdmin(), cargarKPIs(), cargarMapa && cargarMapa()].filter(Boolean));
    } catch (err) {
      window.toastMsg && window.toastMsg('Error: ' + (err.message || err), 'err');
    }
  }

  // ═══════════════ USUARIOS ADMIN ═══════════════

  const _selUsr = new Set();
  let _usrCache = [];

  async function cargarUsuariosAdmin() {
    const tbody = document.querySelector('#tblUsuariosAdmin tbody');
    tbody.innerHTML = '<tr><td colspan="9" class="empty-state">Cargando…</td></tr>';

    const params = new URLSearchParams();
    params.set('limit', '500');
    const q   = document.getElementById('adminUsrBuscar').value.trim();
    const rol = document.getElementById('adminUsrRol').value;
    const act = document.getElementById('adminUsrActivo').value;
    if (q)   params.set('q', q);
    if (rol) params.set('rol', rol);
    if (act) params.set('activo', act);

    try {
      const usuarios = await window.api.get('/api/admin/usuarios?' + params.toString());
      _usrCache = usuarios;
      const visibleIds = new Set(usuarios.map(u => u.id));
      [..._selUsr].forEach(id => { if (!visibleIds.has(id)) _selUsr.delete(id); });

      if (!usuarios.length) {
        tbody.innerHTML = '<tr><td colspan="9" class="empty-state">Sin usuarios que coincidan con los filtros.</td></tr>';
      } else {
        const me = window.api.user.get() || {};
        tbody.innerHTML = usuarios.map(u => {
          const tagRol = `<span class="tag ${u.rol === 'ADMIN' ? 'is-warn' : (u.rol === 'CAEL' ? 'is-info' : 'is-ok')}">${u.rol}</span>`;
          const tagAct = u.activo
            ? '<span class="tag is-ok">Activo</span>'
            : '<span class="tag is-off">Inactivo</span>';
          const esYo = u.id === me.id;
          const ck = _selUsr.has(u.id) ? 'checked' : '';
          const klass = _selUsr.has(u.id) ? ' class="is-checked"' : '';
          // No permitimos seleccionar al usuario actual (no se puede auto-desactivar).
          const ckCell = esYo
            ? '<td class="col-check" title="No puedes seleccionarte"></td>'
            : `<td class="col-check"><input type="checkbox" class="row-check" ${ck} aria-label="Seleccionar ${escapeHTML(u.folio)}" /></td>`;
          return `<tr data-id="${u.id}"${klass}>
            ${ckCell}
            <td><strong>${escapeHTML(u.folio)}</strong>${esYo ? ' <span class="tag is-info" style="margin-left:6px">tú</span>' : ''}</td>
            <td>${escapeHTML(u.nombre)}</td>
            <td>${tagRol}</td>
            <td>${escapeHTML(u.zona || '—')}</td>
            <td>${escapeHTML(u.telefono || '—')}</td>
            <td>${u.casillas_asignadas || 0}</td>
            <td>${tagAct}</td>
            <td style="white-space:nowrap;text-align:right">
              <button class="icon-btn" data-act="edit" title="Editar"><svg><use href="#i-edit"/></svg></button>
              ${esYo ? '' : '<button class="icon-btn is-danger" data-act="del" title="Desactivar"><svg><use href="#i-trash"/></svg></button>'}
            </td>
          </tr>`;
        }).join('');
      }

      tbody.querySelectorAll('button[data-act]').forEach(btn => {
        const tr = btn.closest('tr');
        const id = +tr.dataset.id;
        btn.addEventListener('click', () => {
          if (btn.dataset.act === 'edit') {
            const u = usuarios.find(x => x.id === id);
            mostrarFormUsuario(u);
          } else {
            eliminarUsuario(id);
          }
        });
      });

      tbody.querySelectorAll('input.row-check').forEach(ck => {
        const tr = ck.closest('tr');
        const id = +tr.dataset.id;
        ck.addEventListener('change', () => {
          if (ck.checked) _selUsr.add(id); else _selUsr.delete(id);
          tr.classList.toggle('is-checked', ck.checked);
          actualizarBulkBarUsr();
        });
      });
      sincronizarHeadCheck('chkAllUsr', tbody);
      actualizarBulkBarUsr();
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="9" class="empty-state">Error: ${escapeHTML(err.message || err)}</td></tr>`;
    }
  }

  function actualizarBulkBarUsr() {
    const bar = document.getElementById('bulkBarUsr');
    const n = _selUsr.size;
    if (!bar) return;
    bar.hidden = n === 0;
    const nLbl = document.getElementById('bulkBarUsrN');
    if (nLbl) nLbl.textContent = n;
    // Botón Activar solo tiene sentido si hay al menos una inactiva entre las selecciones.
    const algunInactivo = _usrCache.some(u => _selUsr.has(u.id) && !u.activo);
    const btnAct = document.getElementById('btnBulkActUsr');
    if (btnAct) btnAct.hidden = !algunInactivo;
    sincronizarHeadCheck('chkAllUsr', document.querySelector('#tblUsuariosAdmin tbody'));
  }

  async function bulkDesactivarUsuarios() {
    const ids = [..._selUsr];
    if (!ids.length) return;
    if (!confirm(
      `Vas a desactivar ${ids.length} usuario(s). No podrán iniciar sesión, pero ` +
      `las casillas que tengan asignadas se mantienen vinculadas a su id.\n\n¿Continuar?`,
    )) return;
    const btn = document.getElementById('btnBulkDelUsr');
    btn.disabled = true;
    try {
      const resultados = await Promise.allSettled(
        ids.map(id => window.api.del(`/api/admin/usuarios/${id}`)),
      );
      const ok = resultados.filter(r => r.status === 'fulfilled').length;
      const fail = resultados.length - ok;
      window.toastMsg && window.toastMsg(
        fail
          ? `${ok} desactivados, ${fail} con error.`
          : `${ok} usuario(s) desactivado(s).`,
        fail ? 'err' : 'ok',
      );
      _selUsr.clear();
      _caelsCache = null;
      await cargarUsuariosAdmin();
    } finally {
      btn.disabled = false;
    }
  }

  async function bulkActivarUsuarios() {
    const ids = _usrCache.filter(u => _selUsr.has(u.id) && !u.activo).map(u => u.id);
    if (!ids.length) {
      window.toastMsg && window.toastMsg('No hay usuarios inactivos seleccionados.', 'err');
      return;
    }
    if (!confirm(`Reactivar ${ids.length} usuario(s) inactivo(s)? Podrán volver a iniciar sesión.`)) return;
    const btn = document.getElementById('btnBulkActUsr');
    btn.disabled = true;
    try {
      const resultados = await Promise.allSettled(
        ids.map(id => window.api.patch(`/api/admin/usuarios/${id}`, { activo: true })),
      );
      const ok = resultados.filter(r => r.status === 'fulfilled').length;
      const fail = resultados.length - ok;
      window.toastMsg && window.toastMsg(
        fail ? `${ok} reactivados, ${fail} con error.` : `${ok} usuario(s) reactivado(s).`,
        fail ? 'err' : 'ok',
      );
      _selUsr.clear();
      _caelsCache = null;
      await cargarUsuariosAdmin();
    } finally {
      btn.disabled = false;
    }
  }

  async function bulkEditarUsuarios() {
    const ids = [..._selUsr];
    if (!ids.length) return;

    abrirModal({
      titulo: `Editar ${ids.length} usuario(s) en lote`,
      textoBoton: 'Aplicar a seleccionados',
      fields: [
        {
          name: 'rol', label: 'Cambiar rol', type: 'select', includeNull: true,
          options: [
            { value: null, label: '— No cambiar' },
            { value: 'CAEL', label: 'CAEL' },
            { value: 'SEL', label: 'SEL' },
            { value: 'CENTRAL', label: 'CENTRAL' },
            { value: 'ADMIN', label: 'ADMIN' },
          ],
        },
        { name: 'zona', label: 'Cambiar zona (déjalo vacío para no tocar)', type: 'text', placeholder: 'D01Z02A031' },
        {
          name: 'activo', label: 'Cambiar estado', type: 'select', includeNull: true,
          options: [
            { value: null, label: '— No cambiar' },
            { value: 'true', label: 'Activar' },
            { value: 'false', label: 'Desactivar' },
          ],
        },
      ],
      valores: { rol: null, zona: '', activo: null },
      onSave: async (raw) => {
        const payload = {};
        if (raw.rol) payload.rol = raw.rol;
        if (raw.zona && raw.zona.trim()) payload.zona = raw.zona.trim();
        if (raw.activo === 'true') payload.activo = true;
        else if (raw.activo === 'false') payload.activo = false;
        if (!Object.keys(payload).length) {
          throw new Error('Selecciona al menos un campo para cambiar.');
        }
        const resultados = await Promise.allSettled(
          ids.map(id => window.api.patch(`/api/admin/usuarios/${id}`, payload)),
        );
        const ok = resultados.filter(r => r.status === 'fulfilled').length;
        const fail = resultados.length - ok;
        window.toastMsg && window.toastMsg(
          fail ? `${ok} actualizados, ${fail} con error.` : `${ok} usuario(s) actualizado(s).`,
          fail ? 'err' : 'ok',
        );
        _selUsr.clear();
        _caelsCache = null;
        await cargarUsuariosAdmin();
      },
    });
  }

  function mostrarFormUsuario(usuario) {
    const esEdicion = !!usuario;
    const fields = [
      { name: 'folio', label: 'Folio (único)', type: 'text', required: !esEdicion, placeholder: 'CAEL-D01Z01A005' },
      { name: 'nombre', label: 'Nombre completo', type: 'text', required: true },
      {
        name: 'rol', label: 'Rol', type: 'select', required: true,
        options: [
          { value: 'CAEL', label: 'CAEL — Capacitador en campo' },
          { value: 'SEL', label: 'SEL — Supervisor zonal' },
          { value: 'CENTRAL', label: 'CENTRAL — Supervisión Central' },
          { value: 'ADMIN', label: 'ADMIN — Administración' },
        ],
      },
      { name: 'zona', label: 'Zona / ARE / ZORE', type: 'text', placeholder: 'D01Z02A031' },
      { name: 'telefono', label: 'Teléfono', type: 'text', placeholder: '+52 81…' },
      {
        name: 'password', label: esEdicion ? 'Nueva contraseña (sólo si quieres cambiarla)' : 'Contraseña',
        type: 'password', required: !esEdicion, placeholder: 'mínimo 4 caracteres',
      },
      { name: 'activo', label: 'Usuario activo (puede iniciar sesión)', type: 'checkbox' },
    ];

    // En edición, folio no es editable
    if (esEdicion) {
      fields[0] = { name: '__folio_label', label: 'Folio (no editable)', type: 'text', placeholder: usuario.folio };
    }

    const valores = esEdicion
      ? { ...usuario, activo: usuario.activo, password: '' }
      : { activo: true, rol: 'CAEL' };

    abrirModal({
      titulo: esEdicion ? `Editar ${usuario.folio}` : 'Nuevo usuario',
      fields,
      valores,
      textoBoton: esEdicion ? 'Guardar cambios' : 'Crear usuario',
      onSave: async (payload) => {
        delete payload.__folio_label;
        if (esEdicion) {
          // En PATCH no mandamos folio. Si password viene vacío, lo quitamos.
          delete payload.folio;
          if (!payload.password) delete payload.password;
          await window.api.patch(`/api/admin/usuarios/${usuario.id}`, payload);
          window.toastMsg && window.toastMsg('Usuario actualizado.', 'ok');
        } else {
          await window.api.post('/api/admin/usuarios', payload);
          window.toastMsg && window.toastMsg('Usuario creado.', 'ok');
        }
        _caelsCache = null;  // invalida caché para que aparezca al asignar casillas
        await cargarUsuariosAdmin();
      },
    });
  }

  async function eliminarUsuario(id) {
    if (!confirm('Marcar este usuario como inactivo (no podrá iniciar sesión).\n\nLas casillas que tiene asignadas se mantendrán asignadas a su id; reasígnalas desde el catálogo de casillas si es necesario.')) return;
    try {
      await window.api.del(`/api/admin/usuarios/${id}`);
      window.toastMsg && window.toastMsg('Usuario desactivado.', 'ok');
      _caelsCache = null;
      await cargarUsuariosAdmin();
    } catch (err) {
      window.toastMsg && window.toastMsg('Error: ' + (err.message || err), 'err');
    }
  }

  // ═══════════════ IMPORTAR CSV DE CASILLAS ═══════════════
  // Columnas esperadas (separador ; igual que el CSV oficial del IEEPCNL):
  //   seccion;tipo;municipio;distrito;ubicacion;domicilio;tipo_seccion;tipo_domicilio;urna_electronica
  // Las 4 primeras son obligatorias; el resto se rellena con null/false.

  const CSV_COLS = [
    'seccion', 'tipo', 'municipio', 'distrito',
    'ubicacion', 'domicilio', 'tipo_seccion', 'tipo_domicilio', 'urna_electronica',
  ];

  function descargarPlantillaCSV() {
    const ejemplo = [
      CSV_COLS.join(';'),
      '9999;B;MONTERREY;40;Esc. Demo;Av. Demo 123, Centro, MTY;URBANA;ESCUELA;NO',
      '9999;C1;MONTERREY;40;Esc. Demo;Av. Demo 123, Centro, MTY;URBANA;ESCUELA;NO',
    ].join('\n');
    const blob = new Blob(['﻿' + ejemplo], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ieepcnlink_plantilla_casillas.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // Parser de CSV minimal: soporta separadores ; o , y entrecomillado simple "...".
  function parseCSV(texto) {
    // Quita BOM si existe
    if (texto.charCodeAt(0) === 0xFEFF) texto = texto.slice(1);
    const lineas = texto.split(/\r?\n/).filter(l => l.trim().length > 0);
    if (!lineas.length) return { header: [], rows: [] };
    // Detecta separador: el más frecuente entre ; y , en la cabecera.
    const sep = (lineas[0].split(';').length >= lineas[0].split(',').length) ? ';' : ',';

    const splitLine = (linea) => {
      const out = [];
      let cur = '';
      let inQ = false;
      for (let i = 0; i < linea.length; i++) {
        const ch = linea[i];
        if (ch === '"') {
          if (inQ && linea[i + 1] === '"') { cur += '"'; i++; }
          else { inQ = !inQ; }
        } else if (ch === sep && !inQ) {
          out.push(cur); cur = '';
        } else {
          cur += ch;
        }
      }
      out.push(cur);
      return out.map(s => s.trim());
    };

    const header = splitLine(lineas[0]).map(h => h.toLowerCase().replace(/\s+/g, '_'));
    const rows = lineas.slice(1).map(splitLine);
    return { header, rows };
  }

  // Mapea una fila parseada al payload de CasillaCreate. Devuelve { ok, payload, error }.
  function filaACasilla(header, fila) {
    const obj = {};
    header.forEach((h, i) => { obj[h] = fila[i]; });
    const errores = [];

    const seccion = parseInt(obj.seccion, 10);
    if (!Number.isFinite(seccion) || seccion < 1) errores.push('sección inválida');

    const tipo = (obj.tipo || '').trim().toUpperCase();
    if (!tipo) errores.push('tipo vacío');

    const municipio = (obj.municipio || '').trim();
    if (!municipio) errores.push('municipio vacío');

    const distrito = (obj.distrito || '').trim();
    if (!distrito) errores.push('distrito vacío');

    if (errores.length) return { ok: false, error: errores.join(', ') };

    const norm = (v) => {
      const s = (v == null ? '' : String(v)).trim();
      return s ? s : null;
    };
    const urnaRaw = (obj.urna_electronica || '').trim().toUpperCase();
    const urna = ['SI', 'SÍ', 'TRUE', '1', 'YES', 'Y'].includes(urnaRaw);

    return {
      ok: true,
      payload: {
        seccion,
        tipo,
        municipio,
        distrito,
        tipo_seccion: norm(obj.tipo_seccion),
        urna_electronica: urna,
        domicilio: norm(obj.domicilio),
        ubicacion: norm(obj.ubicacion),
        tipo_domicilio: norm(obj.tipo_domicilio),
      },
    };
  }

  async function mostrarImportarCSV() {
    // Construimos el modal manualmente porque tiene preview interactivo —
    // el modal genérico de campos no encaja aquí.
    document.getElementById('modalTitle').textContent = 'Importar casillas desde CSV';
    document.getElementById('modalSave').textContent = 'Importar';
    document.getElementById('modalSave').disabled = true;
    document.getElementById('modalErr').hidden = true;

    const cont = document.getElementById('modalFields');
    cont.innerHTML = `
      <div class="csv-import">
        <div class="csv-import__drop">
          Selecciona un archivo CSV con las columnas: <br>
          <strong>${CSV_COLS.join('; ')}</strong>
          <div style="margin-top:10px;display:flex;justify-content:center;gap:8px;flex-wrap:wrap">
            <input type="file" id="csvFile" accept=".csv,text/csv" style="font-size:.8rem"/>
            <button type="button" class="btn-secondary" id="csvDescargarPlantilla" style="padding:8px 14px;font-size:.78rem;margin-top:0;width:auto">
              Descargar plantilla
            </button>
          </div>
        </div>
        <div id="csvPreviewWrap" hidden>
          <div class="csv-import__msg" id="csvMsg">—</div>
          <div class="csv-import__preview" id="csvPreview"></div>
        </div>
        <div id="csvProgressWrap" hidden>
          <div class="csv-import__msg" id="csvProgressMsg">Importando…</div>
          <div class="csv-import__bar"><div id="csvProgressBar" style="width:0%"></div></div>
        </div>
      </div>
    `;
    document.getElementById('modalBg').hidden = false;
    document.getElementById('csvDescargarPlantilla').addEventListener('click', descargarPlantillaCSV);

    // Estado del import
    let filasValidas = [];

    document.getElementById('csvFile').addEventListener('change', async (ev) => {
      const file = ev.target.files[0];
      if (!file) return;
      const wrap = document.getElementById('csvPreviewWrap');
      const msg = document.getElementById('csvMsg');
      const prev = document.getElementById('csvPreview');
      wrap.hidden = false;
      msg.classList.remove('is-err', 'is-ok');
      msg.textContent = 'Analizando archivo…';
      prev.innerHTML = '';

      try {
        const texto = await file.text();
        const { header, rows } = parseCSV(texto);
        if (!header.length) throw new Error('El archivo está vacío.');

        // Valida que el header tenga al menos las 4 columnas obligatorias.
        const obligatorias = ['seccion', 'tipo', 'municipio', 'distrito'];
        const faltantes = obligatorias.filter(c => !header.includes(c));
        if (faltantes.length) {
          throw new Error(`Faltan columnas obligatorias: ${faltantes.join(', ')}`);
        }

        filasValidas = [];
        const filasInvalidas = [];
        rows.forEach((fila, idx) => {
          const r = filaACasilla(header, fila);
          if (r.ok) filasValidas.push(r.payload);
          else filasInvalidas.push({ linea: idx + 2, error: r.error });
        });

        if (!filasValidas.length) {
          msg.classList.add('is-err');
          msg.textContent = `Sin filas válidas. ${filasInvalidas.length} con error.`;
          document.getElementById('modalSave').disabled = true;
          return;
        }

        // Preview: las primeras 5 válidas + resumen.
        const muestra = filasValidas.slice(0, 5);
        const headTbl = ['seccion', 'tipo', 'municipio', 'distrito', 'ubicacion'];
        prev.innerHTML = `
          <table>
            <thead><tr>${headTbl.map(h => `<th>${h}</th>`).join('')}</tr></thead>
            <tbody>
              ${muestra.map(p => `<tr>${headTbl.map(h => `<td>${escapeHTML(p[h] == null ? '' : p[h])}</td>`).join('')}</tr>`).join('')}
            </tbody>
          </table>
        `;
        msg.classList.add('is-ok');
        let txt = `${filasValidas.length} casilla(s) lista(s) para importar`;
        if (filasInvalidas.length) {
          txt += ` · ${filasInvalidas.length} fila(s) con error serán omitidas`;
        }
        msg.textContent = txt;
        document.getElementById('modalSave').disabled = false;
      } catch (err) {
        filasValidas = [];
        msg.classList.add('is-err');
        msg.textContent = 'Error: ' + (err.message || err);
        document.getElementById('modalSave').disabled = true;
      }
    });

    const form = document.getElementById('modalForm');
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!filasValidas.length) return;
      const save = document.getElementById('modalSave');
      const cancel = document.getElementById('modalCancel');
      save.disabled = true;
      cancel.disabled = true;
      document.getElementById('csvPreviewWrap').hidden = true;
      document.getElementById('csvProgressWrap').hidden = false;
      const bar = document.getElementById('csvProgressBar');
      const pMsg = document.getElementById('csvProgressMsg');

      let ok = 0, fail = 0, done = 0;
      const total = filasValidas.length;
      // Concurrencia limitada para no saturar al backend (paralelismo de 6).
      const CONC = 6;
      let cursor = 0;
      const tareas = new Array(CONC).fill(0).map(async () => {
        while (cursor < total) {
          const i = cursor++;
          try {
            await window.api.post('/api/admin/casillas', filasValidas[i]);
            ok++;
          } catch (_) {
            fail++;
          }
          done++;
          const pct = Math.round((done / total) * 100);
          bar.style.width = pct + '%';
          pMsg.textContent = `Importando ${done} / ${total}…`;
        }
      });
      await Promise.all(tareas);

      pMsg.textContent = fail
        ? `Importación finalizada: ${ok} creadas, ${fail} con error (probablemente ya existían).`
        : `Importación exitosa: ${ok} casilla(s) creadas.`;
      window.toastMsg && window.toastMsg(pMsg.textContent, fail ? 'err' : 'ok');

      // Pequeña pausa para que se lea el resumen y cerramos.
      setTimeout(async () => {
        cerrarModal();
        await Promise.all([cargarCasillasAdmin(), cargarKPIs(), cargarMapa && cargarMapa()].filter(Boolean));
      }, 1200);
    };
  }
})();
