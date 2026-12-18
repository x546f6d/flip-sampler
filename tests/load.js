// Loads the built extension's content scripts (dist/), in the order the manifest lists them,
// so the test page runs exactly what the browser would run.
(() => {
  const req = new XMLHttpRequest();
  req.open('GET', '/dist/manifest.json', false);
  req.send();
  const files = JSON.parse(req.responseText).content_scripts[0].js;
  files.forEach((f) => document.write(`<script src="/dist/${f}"><\/script>`));
})();
