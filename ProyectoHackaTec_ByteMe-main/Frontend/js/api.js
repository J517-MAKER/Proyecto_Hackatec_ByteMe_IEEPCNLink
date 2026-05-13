/*
 * Cliente HTTP del frontend IEEPCNLink.
 * Se expone como `window.api`. Maneja el token JWT en localStorage,
 * inyecta Authorization, y centraliza el manejo de errores.
 */
(function () {
  'use strict';

  // Si servimos el frontend desde nginx y el backend está en otro host:port,
  // ajustar aquí. En docker-compose se sirve todo desde la misma URL (nginx
  // hace proxy de /api/* hacia el contenedor backend).
  const BASE = window.IEEPCN_API_BASE || '';

  const TOKEN_KEY = 'ieepcn_token';
  const USER_KEY  = 'ieepcn_user';

  const getToken = () => localStorage.getItem(TOKEN_KEY);
  const setToken = (t) => localStorage.setItem(TOKEN_KEY, t);
  const clearToken = () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  };
  const getUser = () => {
    try { return JSON.parse(localStorage.getItem(USER_KEY)); }
    catch { return null; }
  };
  const setUser = (u) => localStorage.setItem(USER_KEY, JSON.stringify(u));

  async function request(method, path, body, extraHeaders) {
    const headers = {
      'Accept': 'application/json',
      ...(extraHeaders || {}),
    };
    if (body && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
    }
    const token = getToken();
    if (token) headers['Authorization'] = 'Bearer ' + token;

    let res;
    try {
      res = await fetch(BASE + path, {
        method,
        headers,
        body: body == null
          ? undefined
          : (body instanceof FormData ? body : JSON.stringify(body)),
      });
    } catch (netErr) {
      // Sin red: el llamador decide si encolar en IndexedDB
      const err = new Error('Sin conexión con el servidor');
      err.isNetwork = true;
      throw err;
    }

    if (res.status === 401) {
      // Token vencido o ausente
      clearToken();
      if (!location.pathname.endsWith('index.html') && location.pathname !== '/') {
        location.href = 'index.html';
      }
      throw new Error('Sesión expirada');
    }
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const j = await res.json();
        if (j && j.detail) msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail);
      } catch { /* ignore */ }
      throw new Error(msg);
    }
    if (res.status === 204) return null;
    const ct = res.headers.get('content-type') || '';
    if (ct.startsWith('application/json')) return res.json();
    return res.text();
  }

  window.api = {
    get:    (path, h)         => request('GET',    path, null,  h),
    post:   (path, body, h)   => request('POST',   path, body,  h),
    patch:  (path, body, h)   => request('PATCH',  path, body,  h),
    del:    (path, h)         => request('DELETE', path, null,  h),

    token:     { get: getToken, set: setToken, clear: clearToken },
    user:      { get: getUser,  set: setUser },
    baseUrl:   BASE,

    /**
     * Devuelve una URL WebSocket apuntando al mismo origen.
     * Útil para suscribirse a alertas en vivo.
     */
    wsUrl(path) {
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const origin = BASE
        ? BASE.replace(/^https?:/, proto)
        : `${proto}//${location.host}`;
      return origin + path;
    },
  };
})();
