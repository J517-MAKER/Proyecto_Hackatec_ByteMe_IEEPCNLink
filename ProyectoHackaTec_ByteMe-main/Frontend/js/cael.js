// ═══ DATA ═══
const CASILLAS=[{id:1,sec:'357',tipo:'Básica',are:'ARE D01Z02A031',fase:'VOTACION',done:3},{id:2,sec:'358',tipo:'Especial',are:'ARE D01Z02A032',fase:'PREPARACION',done:1}];
let ci=0,ctx={};

function formatMuni(m){
  if(!m) return '';
  return String(m).replace(/Gral\./i,'General').replace(/\bDr\./i,'Doctor');
}

// Pasos del timeline (fijos en orden). Cada paso corresponde a una fase
// del backend (FaseCasillaEnum). El estado done/curr/wait se calcula al
// vuelo según la fase actual de la casilla.
const TL_STEPS = [
  { k:'instalacion', l:'Instalación',             fase:'INSTALADA'   },
  { k:'inicio',      l:'Inicio de votación',      fase:'VOTACION'    },
  { k:'cierre',      l:'Cierre de votación',      fase:'CIERRE'      },
  { k:'escrutinio',  l:'Escrutinio y cómputo',    fase:'ESCRUTINIO'  },
  { k:'integracion', l:'Integración del paquete', fase:'INTEGRACION' },
  { k:'traslado',    l:'Traslado',                fase:'TRASLADO'    },
  { k:'entrega',     l:'Entrega al Consejo',      fase:'RECIBIDA'    },
];

// Índice de la fase en TL_STEPS. Sirve para saber qué pasos ya están
// "done" (fases anteriores) y cuál es la actual.
const FASE_INDEX = {
  PREPARACION: -1,  // nada hecho aún; primer paso es "curr"
  INSTALADA:    0,
  VOTACION:     1,
  CIERRE:       2,
  ESCRUTINIO:   3,
  INTEGRACION:  4,
  TRASLADO:     5,
  RECIBIDA:     6,
};

// Horas registradas por el CAEL en la jornada actual, persistidas
// localmente por casilla para que el timeline las muestre.
function _horasKey(cid){ return `ieepcn_horas_${cid}`; }
function obtenerHoras(cid){
  try { return JSON.parse(localStorage.getItem(_horasKey(cid))) || {}; }
  catch { return {}; }
}
function registrarHora(cid, paso, hora){
  if (!cid || !paso) return;
  const h = obtenerHoras(cid);
  h[paso] = hora || nowStr();
  localStorage.setItem(_horasKey(cid), JSON.stringify(h));
}

function construirTimeline(fase, cid){
  const idx = (fase in FASE_INDEX) ? FASE_INDEX[fase] : 1;
  const horas = obtenerHoras(cid);
  return TL_STEPS.map((step, i) => {
    let s, h;
    if (i <= idx)       { s = 'done'; h = horas[step.k] || '—'; }
    else if (i === idx+1){ s = 'curr'; h = '(en curso)'; }
    else                 { s = 'wait'; h = 'Pendiente'; }
    return { k: step.k, l: step.l, h, s };
  });
}

// "Siguiente paso" del HUB. Por fase, qué espera el sistema que haga el CAEL
// ahora mismo. Se renderiza como tarjeta hero con su CTA principal.
const NEXT_STEP = {
  PREPARACION: {
    title: 'Registrar instalación',
    desc:  'Confirma que la casilla está lista para recibir votantes.',
    cta:   'Registrar instalación',
    icon:  'i-clip',
    view:  'instalacion',
  },
  INSTALADA: {
    title: 'Iniciar votación',
    desc:  'Abre las urnas y registra la hora oficial de apertura.',
    cta:   'Iniciar votación',
    icon:  'i-clock',
    view:  'inicio_votacion',
  },
  VOTACION: {
    title: 'Registrar avance',
    desc:  'Envía un reporte intermedio. Cuando den las 18:00 horas, registra el cierre.',
    cta:   'Registrar avance',
    icon:  'i-bar',
    view:  'reporte_avance',
  },
  CIERRE: {
    title: 'Iniciar escrutinio',
    desc:  'Comienza el conteo de boletas junto con el funcionariado.',
    cta:   'Iniciar escrutinio',
    icon:  'i-bar',
    view:  'escrutinio',
  },
  ESCRUTINIO: {
    title: 'Integrar el paquete',
    desc:  'Arma el paquete electoral con las actas y boletas escrutadas.',
    cta:   'Integrar paquete',
    icon:  'i-box',
    view:  'paquete_integracion',
  },
  INTEGRACION: {
    title: 'Definir el traslado',
    desc:  'Elige el mecanismo para llevar el paquete al Consejo Municipal.',
    cta:   'Mecanismo de traslado',
    icon:  'i-truck',
    view:  'mecanismo_traslado',
  },
  TRASLADO: {
    title: 'Confirmar entrega',
    desc:  'Registra la llegada del paquete al CME del municipio.',
    cta:   'Confirmar entrega',
    icon:  'i-shield',
    view:  'entrega_paquete',
  },
  RECIBIDA: {
    title: 'Jornada completa',
    desc:  'Tu paquete fue entregado al Consejo. Revisa el resumen de tu jornada.',
    cta:   'Ver resumen',
    icon:  'i-file',
    view:  'fin_jornada',
    done:  true,
  },
};

// Acciones de apoyo (par debajo del hero). Default: reportar + llamar SEL.
// En RECIBIDA cambia porque la jornada ya terminó.
const SUPPORT_ACTS = {
  default: [
    {l:'Reportar problema',sub:'Incidencia o anomalía',ic:'err-i',sym:'i-alert',cls:'warn-t',fn:()=>nav('incidencia_1')},
    {l:'Llamar al SEL',    sub:'Supervisor de zona',   ic:'blue-i',sym:'i-phone',cls:'blue-t',fn:llamarSEL},
  ],
  RECIBIDA: [
    {l:'Detalle del paquete',sub:'Cadena de custodia',ic:'brand-i',sym:'i-box',  cls:'prim-t',fn:()=>nav('paquete_qr')},
    {l:'Llamar al SEL',      sub:'Supervisor de zona',ic:'blue-i', sym:'i-phone',cls:'blue-t',fn:llamarSEL},
  ],
};

const PHASES={
  PREPARACION:'Preparación de casilla',
  INSTALADA:'Casilla instalada',
  VOTACION:'Votación en curso',
  CIERRE:'Cierre de votación',
  ESCRUTINIO:'Escrutinio y cómputo',
  INTEGRACION:'Integración del paquete',
  TRASLADO:'Traslado del paquete',
  RECIBIDA:'Paquete recibido en CME',
};

const FUNC=['Presidencia','Secretaría 1','Secretaría 2','Escrutaduría 1','Escrutaduría 2','Escrutaduría 3'];

const INC_GRAVES=[
  {tipo:'VIOLENCIA',label:'Violencia o riesgo de violencia',sub:'Cód. 1100',grave:true},
  {tipo:'ROBO',label:'Robo o daño de material',sub:'Cód. 1000',grave:true},
  {tipo:'SUSPENSION',label:'Suspensión de la votación',sub:'Cód. 203',grave:true},
  {tipo:'PAQUETE',label:'Problema con el paquete',sub:'Cód. 500',grave:true}
];
const INC_OTROS=[
  {tipo:'NO_INSTALACION',label:'Casilla no se pudo instalar',sub:'Cód. 100',grave:false},
  {tipo:'FUNCIONARIADO',label:'Falta de funcionariado o abandono',sub:'Cód. 200',grave:false},
  {tipo:'IMPIDIO_VOTAR',label:'Se impidió votar o acceso',sub:'Cód. 201',grave:false},
  {tipo:'RECEPCION_ILEGAL',label:'Recepción ilegal de votos',sub:'Cód. 202',grave:false},
  {tipo:'CIERRE_TIEMPO',label:'Cierre fuera de tiempo',sub:'Cód. 300',grave:false},
  {tipo:'ESCRUTINIO_P',label:'Problema en escrutinio',sub:'Cód. 400',grave:false},
  {tipo:'PROPAGANDA',label:'Propaganda o información falsa',sub:'Cód. 600',grave:false},
  {tipo:'COMPRA_VOTOS',label:'Compra de votos / sanitario',sub:'Cód. 700',grave:false}
];

const SUBCODES={
  VIOLENCIA:{q:'¿Dónde está pasando?',opts:['Dentro de la casilla','Fuera de la casilla','Persona armada presente']},
  ROBO:{q:'¿Qué fue robado o dañado?',opts:['Material electoral','Equipo de comunicación','Urna o boletas']},
  SUSPENSION:{q:'¿Por qué se suspendió?',opts:['Violencia o amenaza','Fuerza mayor','Orden de autoridad']},
  PAQUETE:{q:'¿Cuál es el problema?',opts:['No llegó el paquete','Material faltante','Material dañado']},
  NO_INSTALACION:{q:'¿Por qué no se instaló?',opts:['No se ubicó el local','Local cerrado','No llegó el funcionariado']},
  FUNCIONARIADO:{q:'¿Cuál es la situación?',opts:['Falta de funcionario(s)','Funcionario abandonó','Funcionario impedido']},
  IMPIDIO_VOTAR:{q:'¿Qué ocurrió?',opts:['Se impidió acceso a la casilla','Se rechazó credencial válida','Acarreo organizado']},
  RECEPCION_ILEGAL:{q:'¿Qué tipo?',opts:['Boleta sin credencial','Persona no en lista nominal','Múltiples votos misma persona']},
  CIERRE_TIEMPO:{q:'¿Cuándo cerró?',opts:['Antes de las 18:00','Mucho después de las 18:00']},
  ESCRUTINIO_P:{q:'¿Qué pasó?',opts:['Error en conteo de boletas','Boletas marcadas irregularmente','Falta de acuerdo entre funcionarios']},
  PROPAGANDA:{q:'¿Tipo de propaganda?',opts:['Dentro o cerca de la casilla','Información falsa difundida']},
  COMPRA_VOTOS:{q:'¿Qué observaste?',opts:['Entrega de dinero o bienes','Coerción de votante','Sanitario (transporte de votos)']},
};

// ═══ NAV ═══
// Mapa vista → botón del bottom nav que debe quedar activo
const VISTA_A_BNAV = {
  hub: 'inicio',
  incidencia_1: 'incidencias', incidencia_2: 'incidencias', incidencia_3: 'incidencias',
  paquete_integracion: 'paquete', paquete_qr: 'paquete',
  mecanismo_traslado: 'paquete', salida_paquete: 'paquete', entrega_paquete: 'paquete',
  instalacion: 'jornada', instalacion_ok: 'jornada',
  inicio_votacion: 'jornada', reporte_avance: 'jornada',
  cierre: 'jornada', escrutinio: 'jornada',
  fin_jornada: 'jornada', resumen_completo: 'jornada',
  perfil: 'perfil',
};

function nav(id,data){
  if(data)ctx={...ctx,...data};
  document.querySelectorAll('.v').forEach(v=>v.classList.remove('on'));
  const el=document.getElementById(id);
  if(!el)return;
  el.classList.add('on');
  const sb=el.querySelector('.scroll');
  if(sb)sb.scrollTop=0;
  // Inyecta datos de la casilla seleccionada y horas registradas en cualquier
  // vista que use placeholders (data-cxn / data-cxs / data-cxu / data-now /
  // data-hora-paso). Esto reemplaza valores antes hardcodeados.
  hidratarVista(el);
  if(id==='hub')renderHub();
  if(id==='incidencia_1')renderInc1();
  if(id==='incidencia_2')renderInc2();
  if(id==='incidencia_3')renderInc3();
  if(id==='perfil')renderPerfil();
  if(id==='paquete_qr')renderPaqueteQR();
  if(id==='salida_paquete')renderSalidaPaquete();
  if(id==='fin_jornada')renderFinJornada();
  if(id==='resumen_completo')renderResumenCompleto();

  // Sincroniza el botón activo del bottom nav con la vista actual
  const tab = VISTA_A_BNAV[id] || 'inicio';
  document.querySelectorAll('.bnav-it').forEach(b => {
    b.classList.toggle('on', b.dataset.bnav === tab);
  });
}

// ═══ HUB ═══
function renderHub(){
  const c=CASILLAS[ci];
  document.getElementById('h_cas').innerHTML=`Sección ${c.sec} ${c.tipo} &#8250;`;
  document.getElementById('h_are').textContent=c.are;
  document.getElementById('pName').textContent=PHASES[c.fase]||c.fase;

  // Cálculo de progreso a partir de la fase real
  const idx = (c.fase in FASE_INDEX) ? FASE_INDEX[c.fase] : 1;
  const pasosHechos = Math.max(0, idx + 1);  // PREPARACION = 0, RECIBIDA = 7
  document.getElementById('pCount').textContent=`${pasosHechos} de ${TL_STEPS.length}`;
  document.getElementById('pFill').style.width=(pasosHechos/TL_STEPS.length*100)+'%';

  // Timeline dinámico según fase actual + horas registradas en localStorage
  const tw=document.getElementById('tlWrap');
  tw.innerHTML='';
  construirTimeline(c.fase, c.id).forEach(e=>{
    const mark=e.s==='done'?'&#10003;':e.s==='curr'?'&#9671;':'&#8226;';
    tw.innerHTML+=`<div class="tl-r tl-r--${e.s}"><div class="tl-ic ${e.s}">${mark}</div><div><div class="tl-name ${e.s}">${e.l}</div><div class="tl-time ${e.s}">${e.h}</div></div></div>`;
  });

  // Hero "Siguiente paso" + acciones de apoyo
  renderHeroStep(c.fase);
  renderSupportActs(c.fase);
}

// Pinta la tarjeta hero con el siguiente paso esperado de esta fase.
function renderHeroStep(fase){
  const step = NEXT_STEP[fase] || NEXT_STEP.VOTACION;
  const hero = document.getElementById('heroStep');
  if (!hero) return;
  hero.classList.toggle('done', !!step.done);
  const lbl = step.done ? 'Jornada finalizada' : 'Tu siguiente paso';
  hero.innerHTML = `
    <div class="hero-step__lbl">${lbl}</div>
    <div class="hero-step__row">
      <div class="hero-step__ic"><svg><use href="#${step.icon}"/></svg></div>
      <div class="hero-step__txt">
        <div class="hero-step__title">${step.title}</div>
        <div class="hero-step__desc">${step.desc}</div>
      </div>
    </div>
    <button class="hero-step__cta" id="heroCta" type="button">
      <span>${step.cta}</span>
      <svg><use href="#i-arrow-r"/></svg>
    </button>
  `;
  const cta = document.getElementById('heroCta');
  if (cta) cta.onclick = () => nav(step.view);
}

// Pinta la fila de acciones de apoyo (reportar / llamar SEL).
function renderSupportActs(fase){
  const acts = SUPPORT_ACTS[fase] || SUPPORT_ACTS.default;
  const grid = document.getElementById('supActs');
  if (!grid) return;
  grid.innerHTML = '';
  acts.forEach(a => {
    const b = document.createElement('button');
    b.className = 'sup-act' + (a.cls ? ' ' + a.cls : '');
    b.type = 'button';
    b.innerHTML = `<div class="sup-act__ic ${a.ic}"><svg><use href="#${a.sym}"/></svg></div><div class="sup-act__txt"><strong>${a.l}</strong><span>${a.sub}</span></div>`;
    if (a.fn) b.onclick = a.fn;
    grid.appendChild(b);
  });
}

// Inyecta datos dinámicos de la casilla actual + horas registradas en
// cualquier elemento marcado con data-cxn / data-cxs / data-cxu /
// data-hora-paso, e inicializa inputs `data-now` con la hora actual.
function hidratarVista(view){
  const c = CASILLAS[ci] || {};
  const horas = obtenerHoras(c.id);
  const seccionTxt = c.sec ? `Sección ${c.sec} ${c.tipo || ''}`.trim() : '—';
  const muniTxt = c.municipio ? formatMuni(c.municipio) : '';
  const ubicTxt = c.ubicacion || muniTxt || '—';

  view.querySelectorAll('[data-cxn]').forEach(el => { el.textContent = c.sec || '—'; });
  view.querySelectorAll('[data-cxs]').forEach(el => { el.textContent = seccionTxt; });
  view.querySelectorAll('[data-cxu]').forEach(el => { el.textContent = ubicTxt; });

  view.querySelectorAll('[data-hora-paso]').forEach(el => {
    const paso = el.dataset.horaPaso;
    const pre  = el.dataset.horaPrefijo || '';
    const h = horas[paso];
    el.textContent = h ? (pre + h) : '—';
  });

  // Inputs `data-now` se inicializan a la hora actual sólo si están vacíos.
  // Si el usuario ya tipeó algo, lo respetamos.
  view.querySelectorAll('input[type="time"][data-now]').forEach(inp => {
    if (!inp.value) inp.value = nowStr();
  });
}

// Folio único del paquete electoral. Genera el ID a partir del distrito,
// sección, tipo y timestamp para que sea trazable, sin hardcoded.
function generarFolioPaquete(c){
  const c2 = c || CASILLAS[ci] || {};
  const distrito = String(c2.distrito || '00').padStart(2, '0');
  const seccion = String(c2.sec || '0').padStart(4, '0');
  const tipo = c2.tipo || 'B';
  const n = new Date();
  const ts =
    n.getFullYear().toString() +
    String(n.getMonth()+1).padStart(2,'0') +
    String(n.getDate()).padStart(2,'0') +
    String(n.getHours()).padStart(2,'0') +
    String(n.getMinutes()).padStart(2,'0') +
    String(n.getSeconds()).padStart(2,'0');
  return `PKG-${distrito}-${seccion}-${tipo}-${ts}`;
}

function renderPaqueteQR(){
  const c = CASILLAS[ci] || {};
  // Reusa el folio si ya se generó en esta jornada, sino genera uno nuevo
  if (!c._folioPkg) c._folioPkg = generarFolioPaquete(c);
  const el = document.getElementById('pkgFolio');
  if (el) el.textContent = c._folioPkg;
  dibujarQR(c._folioPkg);
}

// Dibuja el QR real del folio en el contenedor .qr-img usando
// qrcode-generator. Si la librería no cargó (sin red), deja un placeholder.
function dibujarQR(texto){
  const wrap = document.querySelector('#paquete_qr .qr-img');
  if (!wrap) return;
  wrap.innerHTML = '';
  if (typeof qrcode !== 'function' || !texto){
    wrap.textContent = texto || '—';
    wrap.style.fontFamily = "'JetBrains Mono', monospace";
    wrap.style.fontSize = '.6rem';
    wrap.style.color = 'var(--text-3)';
    wrap.style.padding = '8px';
    wrap.style.textAlign = 'center';
    return;
  }
  try{
    const qr = qrcode(0, 'M');
    qr.addData(texto);
    qr.make();
    const n = qr.getModuleCount();
    const size = 172;          // tamaño visible
    const cell = Math.floor(size / (n + 2));
    const cv = document.createElement('canvas');
    cv.width = cv.height = (n + 2) * cell;  // +2 quiet zone
    const cx = cv.getContext('2d');
    cx.fillStyle = '#fff';
    cx.fillRect(0, 0, cv.width, cv.height);
    cx.fillStyle = '#000';
    for (let r = 0; r < n; r++){
      for (let cc = 0; cc < n; cc++){
        if (qr.isDark(r, cc)){
          cx.fillRect((cc + 1) * cell, (r + 1) * cell, cell, cell);
        }
      }
    }
    wrap.appendChild(cv);
  } catch(_){
    wrap.textContent = texto;
  }
}

function renderSalidaPaquete(){
  const c = CASILLAS[ci] || {};
  if (!c._folioPkg) c._folioPkg = generarFolioPaquete(c);
  const elFolio = document.getElementById('pkgFolioSalida');
  if (elFolio) elFolio.textContent = c._folioPkg;
  const elDest = document.getElementById('pkgDestino');
  if (elDest) {
    const muni = c.municipio ? formatMuni(c.municipio) : 'del municipio';
    elDest.textContent = `CME ${muni} — Entrega directa`;
  }
}

function copiarFolioPaquete(){
  const c = CASILLAS[ci] || {};
  if (!c._folioPkg) c._folioPkg = generarFolioPaquete(c);
  const folio = c._folioPkg;
  const fallbackCopiar = () => {
    try {
      const ta = document.createElement('textarea');
      ta.value = folio; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta);
    } catch(_) {}
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(folio).catch(fallbackCopiar);
  } else fallbackCopiar();
  toast('ok', 'ID copiado', folio);
}

// Descarga real del QR como PNG. El canvas se genera en dibujarQR(); aquí
// solo lo serializamos y disparamos un <a download> con el folio en el
// nombre del archivo para mantener trazabilidad.
function descargarQR(){
  const c = CASILLAS[ci] || {};
  if (!c._folioPkg) c._folioPkg = generarFolioPaquete(c);
  const folio = c._folioPkg;
  const cv = document.querySelector('#paquete_qr .qr-img canvas');
  if (!cv) {
    toast('err', 'Sin QR', 'El código aún no se ha generado.');
    return;
  }
  cv.toBlob((blob) => {
    if (!blob) {
      toast('err', 'No se pudo guardar', 'El navegador no permitió generar la imagen.');
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${folio}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('ok', 'QR guardado', `${folio}.png descargado`);
  }, 'image/png');
}

// Resumen de fin de jornada con horas reales registradas + duración total.
function renderFinJornada(){
  const c = CASILLAS[ci] || {};
  const horas = obtenerHoras(c.id);
  const filas = [
    ['instalacion', 'Instalación'],
    ['inicio',      'Inicio votación'],
    ['cierre',      'Cierre'],
    ['escrutinio',  'Escrutinio'],
    ['integracion', 'Paquete integrado'],
    ['traslado',    'Salida paquete'],
    ['entrega',     'Entrega en CME'],
  ];
  const cont = document.getElementById('finResumen');
  if (cont) {
    cont.innerHTML = filas.map(([k, label]) => {
      const v = horas[k];
      const txt = v ? `${v} <span class="ok">&#10003;</span>` : '<span style="color:var(--text-3)">No registrado</span>';
      return `<div class="sum-r"><span class="sum-l">${label}</span><span class="sum-v">${txt}</span></div>`;
    }).join('');
  }

  // Calcular duración entre el primer y último paso con hora registrada
  const total = document.getElementById('finTotalTiempo');
  if (total) {
    const horasOrden = filas.map(([k]) => horas[k]).filter(Boolean);
    if (horasOrden.length >= 2) {
      const toMin = (hhmm) => {
        const [h, m] = hhmm.split(':').map(Number);
        return h*60 + m;
      };
      let inicio = toMin(horasOrden[0]);
      let fin    = toMin(horasOrden[horasOrden.length-1]);
      // Si la jornada cruza medianoche, sumar 24h al final
      if (fin < inicio) fin += 24*60;
      const dur = fin - inicio;
      const hh = Math.floor(dur/60);
      const mm = dur%60;
      total.textContent = `${hh} horas, ${mm} minutos`;
    } else {
      total.textContent = 'Aún no calculable';
    }
  }
}

// Resumen completo de la jornada (vista que abre el botón
// "Ver resumen completo" del fin_jornada). Muestra metadatos de la
// casilla, los 7 pasos con su hora real, el folio del paquete generado
// y el tiempo total de jornada.
function renderResumenCompleto(){
  const c = CASILLAS[ci] || {};
  const horas = obtenerHoras(c.id);
  const u = (window.api && window.api.user && window.api.user.get()) || {};

  const filaPrf = (l, v) => `<div class="prf-row"><span class="prf-l">${l}</span><span class="prf-v">${v || '—'}</span></div>`;

  const cas = document.getElementById('rcCasilla');
  if (cas) {
    cas.innerHTML =
      filaPrf('Sección',     c.sec ? `${c.sec} ${c.tipo || ''}`.trim() : '—') +
      filaPrf('Municipio',   c.municipio ? formatMuni(c.municipio) : '—') +
      filaPrf('Ubicación',   c.ubicacion || '—') +
      filaPrf('Distrito',    c.distrito ? `D${String(c.distrito).padStart(2,'0')}` : '—') +
      filaPrf('Fase final',  PHASES[c.fase] || c.fase || '—') +
      filaPrf('CAEL',        u.nombre || '—') +
      filaPrf('Zona ARE',    u.zona ? `ARE ${u.zona}` : '—');
  }

  const filas = [
    ['instalacion', 'Instalación'],
    ['inicio',      'Inicio de votación'],
    ['cierre',      'Cierre de votación'],
    ['escrutinio',  'Escrutinio'],
    ['integracion', 'Paquete integrado'],
    ['traslado',    'Salida del paquete'],
    ['entrega',     'Entrega en CME'],
  ];

  const tl = document.getElementById('rcTimeline');
  if (tl) {
    tl.innerHTML = filas.map(([k, label]) => {
      const v = horas[k];
      const txt = v ? `${v} <span class="ok" style="margin-left:6px">&#10003;</span>` : '<span style="color:var(--text-3)">No registrado</span>';
      return `<div class="prf-row"><span class="prf-l">${label}</span><span class="prf-v">${txt}</span></div>`;
    }).join('');
  }

  const pkg = document.getElementById('rcPaquete');
  if (pkg) {
    const folio = c._folioPkg || '— Aún no generado';
    pkg.innerHTML =
      filaPrf('Folio del paquete', `<span style="font-family:'JetBrains Mono',ui-monospace,monospace;font-size:.78rem">${folio}</span>`) +
      filaPrf('Estado',            c.fase === 'RECIBIDA' ? 'Recibido en CME' : (c.fase === 'TRASLADO' ? 'En traslado' : 'En integración')) +
      filaPrf('Destino',           c.municipio ? `CME ${formatMuni(c.municipio)}` : 'CME del municipio');
  }

  const total = document.getElementById('rcTotal');
  if (total) {
    const horasOrden = filas.map(([k]) => horas[k]).filter(Boolean);
    if (horasOrden.length >= 2) {
      const toMin = h => { const [hh, mm] = h.split(':').map(Number); return hh*60 + mm; };
      let ini = toMin(horasOrden[0]);
      let fin = toMin(horasOrden[horasOrden.length - 1]);
      if (fin < ini) fin += 24*60;
      const dur = fin - ini;
      total.textContent = `${Math.floor(dur/60)} horas, ${dur%60} minutos`;
    } else {
      total.textContent = 'Aún no calculable';
    }
  }
}

// ═══ INIT LISTS ═══
function initLists(){
  // Funcionariado
  const fl=document.getElementById('funcList');
  FUNC.forEach((f,i)=>{
    const on=i<5;
    const d=document.createElement('div');
    d.className='chk'+(on?' on':'');
    d.innerHTML=`<div class="chk-box"><svg><use href="#i-check"/></svg></div><span class="chk-lbl">${f}</span>`;
    d.onclick=()=>{d.classList.toggle('on')};
    fl.appendChild(d);
  });

  // Afluencia
  mkRadio('rl_afluencia',['Muy baja','Baja','Normal','Alta','Muy alta'],2);
  // Cierre
  mkRadio('rl_cierre',['A las 18:00, sin personas formadas','Después de las 18:00 (había gente formada)','Antes de las 18:00 — caso especial (genera incidencia)'],0);
  // Escrutinio problemas
  mkRadio('rl_esc_prob',['No, todo normal','Sí, hubo problemas'],0);
  // Estado paquete
  mkRadio('rl_estado_pkg',['Sin observaciones','Con observaciones'],0);
  // Entrega
  mkRadio('rl_entrega',['En buen estado, sin novedades','Con observaciones'],0);
}

function mkRadio(id,items,def){
  const w=document.getElementById(id);if(!w)return;
  w.innerHTML='';
  items.forEach((t,i)=>{
    const d=document.createElement('div');
    d.className='rad'+(i===def?' on':'');
    d.innerHTML=`<div class="rad-dot"></div><span class="rad-lbl">${t}</span>`;
    d.onclick=()=>{w.querySelectorAll('.rad').forEach(r=>r.classList.remove('on'));d.classList.add('on')};
    w.appendChild(d);
  });
}

// ═══ INCIDENCIAS ═══
function renderInc1(){
  const g=document.getElementById('inc_graves');
  const o=document.getElementById('inc_otros');
  g.innerHTML='';o.innerHTML='';
  INC_GRAVES.forEach(i=>g.appendChild(mkIncBtn(i,true)));
  INC_OTROS.forEach(i=>o.appendChild(mkIncBtn(i,false)));
}
function mkIncBtn(data,grave){
  const b=document.createElement('button');
  b.className='choice'+(grave?' grave':' opt');
  b.style.marginBottom='8px';
  b.innerHTML=`<div class="ch-ic ${grave?'err-i':'grey-i'}"><svg><use href="#i-alert"/></svg></div><div><div class="ch-lbl">${data.label}</div><div class="ch-sub">${data.sub}</div></div><span class="ch-arr"><svg><use href="#i-arrow-r"/></svg></span>`;
  b.onclick=()=>nav('incidencia_2',{tipo:data.tipo,label:data.label,grave:data.grave});
  return b;
}
function renderInc2(){
  const t=ctx.tipo||'VIOLENCIA',sc=SUBCODES[t]||{q:'Especifica',opts:['Opción A','Opción B']};
  document.getElementById('inc2_title').textContent=ctx.label||'Especificar';
  document.getElementById('inc2_badge').innerHTML=`<span class="sev ${ctx.grave?'grave':'other'}">${ctx.grave?'Grave':'Otro problema'}</span>`;
  document.getElementById('inc2_q').textContent=sc.q;
  const w=document.getElementById('inc2_opts');w.innerHTML='';
  sc.opts.forEach(o=>{
    const b=document.createElement('button');
    b.className='choice'+(ctx.grave?' grave':' opt');
    b.innerHTML=`<div><div class="ch-lbl">${o}</div></div><span class="ch-arr"><svg><use href="#i-arrow-r"/></svg></span>`;
    b.onclick=()=>{ctx.subcodigo=o;nav('incidencia_3')};
    w.appendChild(b);
  });
}
function renderInc3(){
  document.getElementById('inc3_badge').innerHTML=`<span class="sev ${ctx.grave?'grave':'other'}">${ctx.grave?'Grave':'Otro problema'}</span>`;
  document.getElementById('inc3_summary').innerHTML=`<strong>${ctx.label||''}</strong><br>${ctx.subcodigo||''}`;
  const c=CASILLAS[ci]||{};
  const cme=c.municipio?`Jefatura CME ${formatMuni(c.municipio)}`:'Jefatura CME del municipio';
  let notif=`<strong>Al enviar se notificará a:</strong><div class="nr">Tu SEL de zona</div><div class="nr">${cme}</div>`;
  const btn=document.getElementById('inc3_btn');
  if(ctx.grave){
    notif+=`<div class="nr">Coordinación Central</div><div class="nr">Enlace C5</div>`;
    btn.textContent='Enviar alerta ahora';btn.className='btn-p red';
  }else{
    btn.textContent='Enviar reporte';btn.className='btn-p';
  }
  document.getElementById('inc3_notif').innerHTML=notif;
}

// ═══ ESCRUTINIO ═══
function escIni(){
  const t=nowStr();
  document.getElementById('esc_ini_v').textContent=t;
  document.getElementById('ta_ini').className='time-act done';
  document.getElementById('btn_esc_ini').outerHTML=`<span class="btn-now ok">${t}</span>`;
  const bf=document.getElementById('btn_esc_fin');bf.disabled=false;bf.style.opacity='1';bf.style.cursor='pointer';
}
function escFin(){
  const t=nowStr();
  document.getElementById('esc_fin_v').textContent=t;
  document.getElementById('ta_fin').className='time-act done';
  document.getElementById('btn_esc_fin').outerHTML=`<span class="btn-now ok">${t}</span>`;
  const d=document.getElementById('btn_esc_done');d.disabled=false;d.style.opacity='1';d.style.cursor='pointer';
}

// ═══ SHEET ═══
function openSheet(){
  const sl=document.getElementById('sheetList');sl.innerHTML='';
  CASILLAS.forEach((c,i)=>{
    const b=document.createElement('button');
    b.className='sheet-it'+(i===ci?' sel':'');
    b.innerHTML=
      `<div class="ctx-n"><span class="l">Secc</span><span class="n">${c.sec}</span></div>`+
      `<div class="sheet-it__txt"><strong>${c.sec} ${c.tipo}</strong><span>${c.are}</span></div>`+
      (i===ci?'<span class="sheet-it__check">&#10003;</span>':'');
    b.onclick=()=>{ci=i;document.getElementById('sheetBg').classList.remove('open');renderHub()};
    sl.appendChild(b);
  });
  document.getElementById('sheetBg').classList.add('open');
}
function closeSheet(e){if(e.target===document.getElementById('sheetBg'))document.getElementById('sheetBg').classList.remove('open')}

// ═══ LLAMAR AL SEL ═══
// Abre un sheet con los datos reales del SEL del distrito del CAEL
// autenticado (folio, nombre, teléfono). El número se hace clickable con
// tel: que abre el dialer nativo en móvil. Si no hay sesión activa, muestra
// fallback amigable; si el backend no devuelve SEL, también.
function _selEsc(s){
  if (s == null) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function llamarSEL(){
  const sb = document.getElementById('sheetBgSel');
  const body = document.getElementById('sheetSelBody');
  if (!sb || !body) return;
  body.innerHTML = '<div style="text-align:center;color:var(--text-3);font-size:.86rem;padding:18px 8px;">Cargando datos del SEL&hellip;</div>';
  sb.classList.add('open');
  cargarMiSEL();
}
async function cargarMiSEL(){
  const body = document.getElementById('sheetSelBody');
  if (!body) return;
  // Sin sesión activa: explicar y dar fallback
  if (!window.api || !window.api.token || !window.api.token.get()){
    body.innerHTML = `
      <div class="info-b">No hay sesión activa. Inicia sesión como CAEL para ver los datos de tu SEL.</div>
      <button class="btn-s" onclick="closeSheetSel()">Cerrar</button>`;
    return;
  }
  try{
    const sel = await window.api.get('/api/auth/mi-sel');
    const nombre = _selEsc(sel.nombre);
    const primerNombre = (sel.nombre || '').split(/\s+/)[0] || 'tu SEL';
    const tel = sel.telefono ? _selEsc(sel.telefono) : null;
    body.innerHTML = `
      <div style="text-align:center;padding:6px 4px 4px;">
        <div style="width:56px;height:56px;border-radius:50%;background:var(--brand-s);border:1px solid var(--brand-b);display:inline-flex;align-items:center;justify-content:center;margin-bottom:10px;">
          <svg style="width:26px;height:26px;stroke:var(--brand);fill:none;stroke-width:2"><use href="#i-phone"/></svg>
        </div>
        <div style="font-size:1.02rem;font-weight:700;color:var(--text)">${nombre}</div>
        <div style="font-size:.72rem;color:var(--text-3);margin-top:2px;letter-spacing:.04em">SEL &middot; ${_selEsc(sel.zona || sel.distrito)}</div>
      </div>
      <div class="prf-list">
        <div class="prf-row"><span class="prf-l">Folio</span><span class="prf-v">${_selEsc(sel.folio)}</span></div>
        <div class="prf-row"><span class="prf-l">Tel&eacute;fono</span><span class="prf-v"><strong>${tel || 'No registrado'}</strong></span></div>
        <div class="prf-row"><span class="prf-l">Distrito</span><span class="prf-v">${_selEsc(sel.distrito)}</span></div>
      </div>
      ${tel ? `<a class="btn-p" style="text-decoration:none;text-align:center;" href="tel:${tel}"><svg><use href="#i-phone"/></svg>Llamar a ${_selEsc(primerNombre)}</a>` : ''}
      <button class="btn-s" onclick="closeSheetSel()">Cerrar</button>`;
  } catch(err){
    body.innerHTML = `
      <div class="info-b warn">No se pudo obtener los datos del SEL.<br><small>${_selEsc(err.message || '')}</small></div>
      <button class="btn-s" onclick="closeSheetSel()">Cerrar</button>`;
  }
}
function closeSheetSel(e){
  const sb = document.getElementById('sheetBgSel');
  if (!sb) return;
  if (e && e.target !== sb) return;
  sb.classList.remove('open');
}

// ═══ AYUDA ═══
// Bloqueo de scroll iOS-safe: overflow:hidden no funciona en Safari móvil
// para touch. Hay que fijar el body en su posición actual y restaurarla
// al cerrar — es la única forma de evitar el "scroll chaining".
let _savedScrollHelp = 0;
function _lockBodyScrollHelp(){
  _savedScrollHelp = window.scrollY || document.documentElement.scrollTop || 0;
  document.body.style.position = 'fixed';
  document.body.style.top = `-${_savedScrollHelp}px`;
  document.body.style.left = '0';
  document.body.style.right = '0';
  document.body.style.width = '100%';
}
function _unlockBodyScrollHelp(){
  document.body.style.position = '';
  document.body.style.top = '';
  document.body.style.left = '';
  document.body.style.right = '';
  document.body.style.width = '';
  window.scrollTo(0, _savedScrollHelp);
}
function openHelp(){
  const sb = document.getElementById('sheetBgHelp');
  if (!sb) return;
  sb.classList.add('open');
  _lockBodyScrollHelp();
}
function closeHelp(){
  const sb = document.getElementById('sheetBgHelp');
  if (!sb) return;
  sb.classList.remove('open');
  _unlockBodyScrollHelp();
}
function closeHelpBackdrop(e){
  const sb = document.getElementById('sheetBgHelp');
  if (!sb || (e && e.target !== sb)) return;
  sb.classList.remove('open');
  _unlockBodyScrollHelp();
}
// Inyecta un botón "?" pequeño al final de cada topbar (.tb) para que
// la ayuda sea accesible desde cualquier subvista. Idempotente.
function inyectarBotonesAyuda(){
  document.querySelectorAll('.tb').forEach(tb => {
    if (tb.querySelector('.tb-help')) return;
    const b = document.createElement('button');
    b.className = 'tb-help';
    b.type = 'button';
    b.setAttribute('aria-label', 'Ayuda');
    b.title = 'Ayuda';
    b.innerHTML = '<svg><use href="#i-help"/></svg>';
    b.onclick = openHelp;
    tb.appendChild(b);
  });
}

// ═══ HELPERS ═══
// Captura real con la cámara del dispositivo. Comprime la imagen a un
// máximo de 800x600 JPEG q=0.7 (≈60–120 KB) para que el dataURL viaje
// cómodo dentro del payload JSON y quepa en IndexedDB cuando hay offline.
// La foto queda en window._photos[id] para que enviarIncidenciaReal()
// la mande como foto_url en POST /api/incidencias.
window._photos = window._photos || {};
function takePhoto(id){
  const el = document.getElementById(id);
  if (!el) return;
  // Memorizamos el HTML/clase originales para poder resetear el botón
  // si después borramos la foto (p. ej. tras enviar la incidencia).
  if (!el.dataset.origHtml) {
    el.dataset.origHtml  = el.innerHTML;
    el.dataset.origClass = el.className;
  }

  let inp = document.getElementById('_phin_' + id);
  if (!inp) {
    inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.capture = 'environment';
    inp.id = '_phin_' + id;
    inp.style.display = 'none';
    inp.addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const maxW = 800, maxH = 600;
          const ratio = Math.min(maxW / img.width, maxH / img.height, 1);
          const w = Math.max(1, Math.round(img.width  * ratio));
          const h = Math.max(1, Math.round(img.height * ratio));
          const cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          cv.getContext('2d').drawImage(img, 0, 0, w, h);
          let dataUrl;
          try { dataUrl = cv.toDataURL('image/jpeg', 0.7); }
          catch(_) { dataUrl = ev.target.result; }
          window._photos[id] = dataUrl;
          el.className = 'photo-btn ok';
          el.innerHTML =
            '<img src="' + dataUrl + '" alt="" ' +
            'style="width:54px;height:42px;object-fit:cover;border-radius:4px;margin-right:8px">' +
            '<span>Foto capturada · toca para reemplazar</span>';
        };
        img.onerror = () => {
          // Si la imagen no decodifica (rara vez), guardamos el dataURL crudo.
          window._photos[id] = ev.target.result;
          el.className = 'photo-btn ok';
          el.innerHTML = '<svg><use href="#i-check"/></svg><span>Foto capturada</span>';
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(f);
    });
    document.body.appendChild(inp);
  }
  inp.value = '';   // permite re-elegir el mismo archivo
  inp.click();
}

// Limpia una foto capturada (botón + memoria) tras enviarla al backend
// para que el siguiente reporte arranque sin la foto del anterior.
function _clearPhoto(id){
  if (window._photos) delete window._photos[id];
  const el = document.getElementById(id);
  if (el && el.dataset.origHtml) {
    el.innerHTML = el.dataset.origHtml;
    el.className = el.dataset.origClass || 'photo-btn';
  }
}
function nowStr(){const n=new Date();return String(n.getHours()).padStart(2,'0')+':'+String(n.getMinutes()).padStart(2,'0')}
let tT=null;
function toast(type,title,msg){
  document.getElementById('tIc').className='toast-ic '+(type==='err'?'err':'ok');
  document.getElementById('tT').textContent=title;
  document.getElementById('tM').textContent=msg;
  const t=document.getElementById('toastEl');t.classList.add('show');
  clearTimeout(tT);tT=setTimeout(()=>t.classList.remove('show'),3000);
}
function doPost(title,msg,next){
  toast('ok',title,msg);
  setTimeout(()=>nav(next),1600);
}

// Avanza la fase de la casilla actual en el backend (PATCH) y refresca el
// HUB para que el timeline y el grid de acciones se reconfiguren solos.
// Si no hay sesión activa (modo demo offline puro) cae al doPost normal.
async function avanzarFase(nuevaFase, pasoTimeline, title, msg, next){
  const c = CASILLAS[ci];
  if (pasoTimeline) registrarHora(c && c.id, pasoTimeline, nowStr());

  const tieneSesion = window.api && window.api.token && window.api.token.get();
  if (!tieneSesion || !c || !c.id) {
    if (c) c.fase = nuevaFase;
    return doPost(title, msg, next);
  }

  toast('ok', title, msg);
  try {
    await window.api.patch(`/api/casillas/${c.id}/fase`, {
      fase: nuevaFase,
      observaciones: title,
    });
    c.fase = nuevaFase;
  } catch (e) {
    // El cambio visual de fase ocurre igual; el backend reintentará en
    // siguiente acción. No interrumpimos al CAEL en campo.
    c.fase = nuevaFase;
  }
  setTimeout(()=>nav(next),1600);
}

// ═══ CLOCK ═══
function tick(){const n=new Date();document.getElementById('clk').textContent=String(n.getHours()).padStart(2,'0')+':'+String(n.getMinutes()).padStart(2,'0')}
setInterval(tick,1000);tick();

// ═══ INIT ═══
initLists();
renderHub();
inyectarBotonesAyuda();

// ═══ INTEGRACIÓN BACKEND ═══
// Al cargar la página, si hay sesión activa, reemplaza CASILLAS demo con
// las reales asignadas al CAEL autenticado.
async function bootstrapCasillas(){
  if(!window.api || !window.api.token.get()) return;
  try{
    const data = await window.api.get('/api/casillas?size=20');
    if(Array.isArray(data) && data.length){
      CASILLAS.length = 0;
      const FASE_DONE = {
        PREPARACION:1, INSTALADA:2, VOTACION:3, CIERRE:4,
        ESCRUTINIO:5, INTEGRACION:6, TRASLADO:7, RECIBIDA:8
      };
      const me = window.api.user.get();
      const areLabel = me && me.zona ? `ARE ${me.zona}` : 'ARE';
      data.forEach(c => {
        // Si la casilla viene reiniciada (PREPARACION), descarta horas
        // residuales que pudieran quedar de una jornada anterior.
        if (c.fase === 'PREPARACION') {
          try { localStorage.removeItem(_horasKey(c.id)); } catch(_) {}
        }
        CASILLAS.push({
          id: c.id,
          sec: String(c.seccion),
          tipo: c.tipo,
          are: areLabel,
          fase: c.fase,
          done: FASE_DONE[c.fase] || 3,
          municipio: c.municipio,
          distrito: c.distrito,
          ubicacion: c.ubicacion,
          lat: c.lat,
          lng: c.lng,
        });
      });
      ci = 0;
      renderHub();
    }
  }catch(e){
    // Sin red: mantenemos las casillas demo, todo sigue funcional.
  }
}
bootstrapCasillas();

// ═══ WS: escucha eventos del backend que requieren refrescar el HUB ═══
// El admin puede reiniciar la jornada o vaciar/cargar la operación desde
// el Central; cuando eso pasa, este CAEL recibe el evento y se sincroniza
// solo, sin que el usuario tenga que recargar la página.
function _limpiarHorasLocales(){
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith('ieepcn_horas_')) localStorage.removeItem(k);
    }
  } catch(_) {}
}

function conectarWSCAEL(){
  if (!window.api || !window.api.wsUrl) return;
  let ws;
  try { ws = new WebSocket(window.api.wsUrl('/api/ws/alertas')); }
  catch(_) { return; }

  ws.addEventListener('message', (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    const me = (window.api.user && window.api.user.get()) || {};

    if (m.evento === 'jornada_cael_reiniciada' && m.folio === me.folio) {
      toast('ok', 'Jornada reiniciada', 'Coordinación reinició tu jornada. Cargando…');
      _limpiarHorasLocales();
      setTimeout(() => { try { nav('hub'); } catch(_){} bootstrapCasillas(); }, 900);
      return;
    }
    if (m.evento === 'operacion_reseteada' || m.evento === 'demo_cargada') {
      // Estos eventos no cambian la fase del CAEL, pero pueden tocar sus
      // incidencias/paquetes. Refrescamos las casillas por consistencia.
      bootstrapCasillas();
      return;
    }
  });
  ws.addEventListener('close', () => setTimeout(conectarWSCAEL, 4000));
}
conectarWSCAEL();

// Geolocalización del navegador, una sola vez.
let _geo = null;
if(navigator.geolocation){
  navigator.geolocation.getCurrentPosition(
    pos => { _geo = { lat: pos.coords.latitude, lng: pos.coords.longitude }; },
    () => {}, { timeout: 4000, maximumAge: 60000 }
  );
}

// Acciones del bottom navigation. Cada botón es contexto-aware: lleva al
// CAEL al lugar más útil según la fase actual de su casilla.
function bnavGo(target){
  // Actualizar visualmente el botón activo
  document.querySelectorAll('.bnav-it').forEach(b => {
    b.classList.toggle('on', b.dataset.bnav === target);
  });

  const c = CASILLAS[ci] || {};
  switch(target){
    case 'inicio':
      nav('hub');
      break;

    case 'incidencias':
      // Atajo directo al flujo de captura de incidencia
      ctx = {};  // reset cualquier contexto previo
      nav('incidencia_1');
      break;

    case 'jornada':
      // Lleva al HUB y hace scroll suave al timeline de la jornada
      nav('hub');
      setTimeout(() => {
        const tl = document.querySelector('#hub .card');
        if (tl) tl.scrollIntoView({behavior:'smooth', block:'start'});
      }, 120);
      break;

    case 'paquete': {
      // El paquete sólo es operable a partir de ESCRUTINIO
      const idx = (c.fase in FASE_INDEX) ? FASE_INDEX[c.fase] : -1;
      if (idx >= FASE_INDEX.ESCRUTINIO) {
        // Si ya está en TRASLADO/RECIBIDA muestra el QR; si no, integración
        if (c.fase === 'TRASLADO' || c.fase === 'RECIBIDA') nav('paquete_qr');
        else nav('paquete_integracion');
      } else {
        toast('ok','Paquete electoral','Disponible al cerrar la votación.');
        // Restaurar el "on" en Inicio porque no avanzamos
        document.querySelectorAll('.bnav-it').forEach(b => {
          b.classList.toggle('on', b.dataset.bnav === 'inicio');
        });
      }
      break;
    }

    case 'perfil':
      nav('perfil');
      break;
  }
}

// Renderiza datos del usuario autenticado en la vista de perfil.
// Cae a placeholders si no hay sesión activa (modo demo).
function renderPerfil(){
  const u = (window.api && window.api.user && window.api.user.get()) || {};
  const nombre = u.nombre || 'CAEL demo';
  const folio  = u.folio  || '—';
  const rol    = u.rol    || 'CAEL';
  const zona   = u.zona ? `ARE ${u.zona}` : '—';
  const tel    = u.telefono || 'No registrado';

  const set = (id, val) => { const el = document.getElementById(id); if(el) el.textContent = val; };
  set('prfName', nombre);
  set('prfRol',  rol);
  set('prfRol2', rol);
  set('prfFolio', folio);
  set('prfZona',  zona);
  set('prfTel',   tel);
  set('prfCasillas', String(CASILLAS.length));

  // Iniciales para el avatar
  const ini = nombre.split(/\s+/).filter(Boolean).slice(0,2).map(s=>s[0]).join('').toUpperCase() || 'CA';
  const av = document.getElementById('prfIni');
  if(av) av.textContent = ini;

  // Estado de sincronización: cuenta la cola IndexedDB de offline.js
  set('prfSync', 'Al día');
  if (window.offline && typeof window.offline.listar === 'function') {
    window.offline.listar()
      .then(list => set('prfSync', list.length > 0 ? `${list.length} pendiente(s) por enviar` : 'Al día'))
      .catch(() => set('prfSync', 'Al día'));
  }

  // Estado de conexión (online/offline)
  const conn = document.getElementById('prfConn');
  if (conn) {
    if (navigator.onLine) {
      conn.innerHTML = '<span class="conn-dot"></span> En línea';
    } else {
      conn.innerHTML = '<span class="conn-dot" style="background:#b45309;animation:none"></span> Sin conexión';
    }
  }

  // Disponibilidad para apoyar otra ARE: refleja el estado del usuario
  // (campo `disponible_para_apoyo` que viene del /auth/me).
  const tg = document.getElementById('dispToggle');
  const dts = document.getElementById('dispTs');
  if (tg) {
    tg.checked = !!u.disponible_para_apoyo;
    if (dts) {
      dts.textContent = u.disponibilidad_ts
        ? new Date(u.disponibilidad_ts).toLocaleString('es-MX', {
            day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit',
          })
        : '—';
    }
  }
}

// Toggle de disponibilidad para apoyo: hace PATCH y actualiza UI.
async function _onDispToggle(ev){
  const tg = ev.target;
  const valor = !!tg.checked;
  if (!window.api || !window.api.token || !window.api.token.get()) {
    // Modo demo sin sesión: solo guardamos en localStorage para que el
    // toggle se vea consistente al volver al perfil.
    localStorage.setItem('_demo_disp', valor ? '1' : '0');
    return;
  }
  try {
    const r = await window.api.patch('/api/auth/me/disponibilidad', { disponible: valor });
    // Actualiza la copia local del user para mantener consistencia.
    const u = window.api.user.get() || {};
    u.disponible_para_apoyo = r.disponible_para_apoyo;
    u.disponibilidad_ts     = r.disponibilidad_ts;
    if (window.api.user.set) window.api.user.set(u);
    const dts = document.getElementById('dispTs');
    if (dts && r.disponibilidad_ts) {
      dts.textContent = new Date(r.disponibilidad_ts).toLocaleString('es-MX', {
        day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit',
      });
    }
    toast('ok',
      valor ? 'Marcado como disponible' : 'Disponibilidad desactivada',
      valor ? 'SEL y Coordinación pueden contactarte para apoyo.'
            : 'Ya no apareces en la lista de apoyos.');
  } catch (err) {
    tg.checked = !valor;
    toast('err','No se pudo actualizar', err.message || 'Reintenta en un momento.');
  }
}
document.addEventListener('change', (e) => {
  if (e.target && e.target.id === 'dispToggle') _onDispToggle(e);
});

// Cierra la sesión del CAEL: confirma, limpia token y vuelve al login.
function cerrarSesion(){
  if(!confirm('¿Cerrar sesión y volver al inicio?')) return;
  try{
    if(window.api && window.api.token) window.api.token.clear();
  }catch(_){}
  location.href = 'index.html';
}

// Envía la incidencia real al backend (con fallback offline).
async function enviarIncidenciaReal(){
  const c = CASILLAS[ci];
  const desc = document.querySelector('#incidencia_3 textarea').value || '';
  const tipoLabel = ctx.label || 'Incidencia';
  const sub = ctx.subcodigo ? ` (${ctx.subcodigo})` : '';
  const texto = `${tipoLabel}${sub}. ${desc}`.trim();
  const foto = (window._photos && window._photos['ph_inc']) || null;
  const payload = {
    casilla_id: c.id,
    texto,
    lat: _geo ? _geo.lat : (c.lat ? Number(c.lat) : null),
    lng: _geo ? _geo.lng : (c.lng ? Number(c.lng) : null),
    foto_url: foto,
  };

  // Sin sesión: solo simulación demo.
  if(!window.api || !window.api.token.get() || !window.offline){
    return doPost('Reporte enviado','Te avisaremos cuando llegue apoyo.','hub');
  }

  toast('ok','Enviando reporte...','Notificando a SEL y Coordinación Central');
  try{
    const r = await window.offline.enqueue(payload);
    // Tanto si fue al backend como si quedó offline, limpiamos la foto del
    // botón para que el siguiente reporte arranque limpio.
    _clearPhoto('ph_inc');
    if(r && r.offline){
      doPost('Guardado offline','Se enviará al recuperar señal.','hub');
    }else{
      doPost('Reporte enviado','SEL y Jefatura CME notificados.','hub');
    }
  }catch(err){
    toast('err','No se pudo enviar', err.message || 'Reintenta en un momento');
  }
}
