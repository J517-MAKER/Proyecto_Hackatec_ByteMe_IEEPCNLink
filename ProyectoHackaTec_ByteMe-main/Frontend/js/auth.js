/*
 * Autenticación del frontend:
 *  - En index.html: maneja el submit del formulario.
 *  - En SEL.html / cael.html / central.html: protege la página y
 *    rellena nombre/zona; cablea el botón "Cerrar sesión".
 */
(function () {
  'use strict';

  function redirigirSegunRol(rol) {
    if (rol === 'CAEL')       location.href = 'cael.html';
    else if (rol === 'SEL')   location.href = 'SEL.html';
    else                       location.href = 'central.html';
  }

  function initials(name) {
    return (name || '?').split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase();
  }

  document.addEventListener('DOMContentLoaded', () => {
    // ====== Login (index.html) ======
    const form = document.getElementById('loginForm');
    if (form) {
      // Si ya hay sesión activa, redirige
      const u = window.api.user.get();
      if (u && window.api.token.get()) {
        redirigirSegunRol(u.rol);
        return;
      }

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const folio = document.getElementById('folio').value.trim();
        const password = document.getElementById('password').value;
        const alertBox = document.getElementById('loginAlert');
        const btn = document.getElementById('submitBtn');

        alertBox.classList.remove('is-visible');
        btn.disabled = true;
        const original = btn.textContent;
        btn.textContent = 'Verificando…';

        try {
          const r = await window.api.post('/api/auth/login', { folio, password });
          window.api.token.set(r.access_token);
          window.api.user.set(r.user);
          redirigirSegunRol(r.user.rol);
        } catch (err) {
          alertBox.textContent = err.message || 'No se pudo iniciar sesión';
          alertBox.classList.add('is-visible');
          btn.disabled = false;
          btn.textContent = original;
        }
      });
      return;
    }

    // ====== Páginas protegidas ======
    const usuario = window.api.user.get();
    const token = window.api.token.get();
    if (!usuario || !token) {
      location.href = 'index.html';
      return;
    }

    // Rellena cabecera de usuario en shells (SEL, central) — sidebar + sheet móvil
    const sufijo =
      usuario.rol === 'SEL'     ? `SEL · ${usuario.zona || ''}` :
      usuario.rol === 'CENTRAL' ? 'Supervisión Central' :
      usuario.rol === 'ADMIN'   ? 'Administración' :
      `CAEL · ${usuario.zona || ''}`;
    const ini = initials(usuario.nombre);
    [['userName','sheetName'], ['userZona','sheetZona'], ['userInitials','sheetInitials']]
      .forEach(([sidebarId, sheetId], i) => {
        const val = i === 0 ? usuario.nombre : i === 1 ? sufijo : ini;
        const a = document.getElementById(sidebarId);
        const b = document.getElementById(sheetId);
        if (a) a.textContent = val;
        if (b) b.textContent = val;
      });

    // Reloj de topbar
    const ts = document.getElementById('ts');
    if (ts) {
      const tick = () => {
        const n = new Date();
        ts.textContent =
          String(n.getHours()).padStart(2, '0') + ':' +
          String(n.getMinutes()).padStart(2, '0');
      };
      tick(); setInterval(tick, 30 * 1000);
    }

    // Logout (sidebar + sheet móvil)
    const onLogout = () => {
      if (confirm('¿Cerrar sesión?')) {
        window.api.token.clear();
        location.href = 'index.html';
      }
    };
    ['logoutBtn', 'logoutBtnMobile'].forEach(id => {
      const b = document.getElementById(id);
      if (b) b.addEventListener('click', onLogout);
    });
  });
})();
