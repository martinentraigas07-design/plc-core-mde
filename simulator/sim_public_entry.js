/* GitHub Pages no tiene las rutas ni las API del ESP32. Entrar siempre por el runtime único. */
(function () {
  if (window.top !== window.self) return;
  if (!/\.github\.io$/i.test(location.hostname) && !new URLSearchParams(location.search).has('public')) return;
  var page = location.pathname.split('/').pop() || 'index.html';
  var routes = { 'index.html':'portal.html', 'portal.html':'portal.html', 'config':'index.html', 'config.html':'index.html', 'hmi':'hmi.html', 'hmi.html':'hmi.html' };
  var target = new URL('simulador.html', location.href);
  target.searchParams.set('public', '1');
  target.searchParams.set('p', routes[page] || page);
  if (location.hash) target.searchParams.set('section', location.hash.slice(1));
  location.replace(target.href);
}());
