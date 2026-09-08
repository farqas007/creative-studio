import { bootstrap } from './core/bootstrap.js';

window.addEventListener('DOMContentLoaded', () => {
  try {
    bootstrap();
  } catch (err) {
    console.error('[creative-studio] fatal error during startup', err);
    const app = document.getElementById('app');
    if (app) {
      app.innerHTML = '<div style="padding:40px;color:#ff5c5c;font-family:system-ui;">' +
        '<h1>Creative Studio failed to start</h1>' +
        '<p><tt>' + String(err?.message || err) + '</tt></p></div>';
    }
  }
});