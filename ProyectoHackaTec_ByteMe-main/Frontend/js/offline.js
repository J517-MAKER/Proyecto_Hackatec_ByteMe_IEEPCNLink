/*
 * Capa de operación offline para el CAEL:
 *  - Guarda incidencias capturadas sin red en IndexedDB.
 *  - Al recuperar conexión las envía al servidor en orden.
 *  - Expone `window.offline.enqueue(payload)` y `window.offline.flush()`.
 *
 * Cumple el requisito del reto: "tolerancia a conectividad limitada".
 */
(function () {
  'use strict';

  const DB_NAME = 'ieepcn-offline';
  const STORE = 'incidencias_pendientes';
  const VERSION = 1;

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror   = () => reject(req.error);
    });
  }

  async function add(payload) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).add({
        ...payload,
        ts_local: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror    = () => reject(tx.error);
    });
  }

  async function listar() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror   = () => reject(req.error);
    });
  }

  async function remove(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror    = () => reject(tx.error);
    });
  }

  async function flush() {
    if (!navigator.onLine) return { enviadas: 0, pendientes: -1 };
    const items = await listar();
    let enviadas = 0;
    for (const it of items) {
      const { id, ts_local, ...payload } = it;
      try {
        await window.api.post('/api/incidencias', payload);
        await remove(id);
        enviadas++;
      } catch (e) {
        // Si vuelve a fallar la red, dejamos el resto para el próximo intento
        if (e.isNetwork) break;
        // Si el error es semántico (400/422), no tiene caso reintentar:
        await remove(id);
      }
    }
    if (enviadas > 0 && window.toastMsg) {
      window.toastMsg(`Sincronizadas ${enviadas} incidencias offline`, 'ok');
    }
    return { enviadas, pendientes: (await listar()).length };
  }

  async function enqueue(payload) {
    // Si hay red, enviamos directo.
    if (navigator.onLine) {
      try {
        return await window.api.post('/api/incidencias', payload);
      } catch (e) {
        if (!e.isNetwork) throw e;
        // Sin red real: caemos al modo offline
      }
    }
    await add(payload);
    if (window.toastMsg) window.toastMsg('Guardado offline. Se enviará al reconectar.', 'ok');
    return { offline: true };
  }

  window.offline = { enqueue, flush, listar };
})();
