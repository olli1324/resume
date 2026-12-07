// Keep Safari-compatible code and its cache version in sync with the HTML.
const fs = require('fs');
const crypto = require('crypto');
const babel = require('@babel/core');
const folder = 'public/es-kartlegging/';
const source = fs.readFileSync(folder + 'app.js', 'utf8');
const { code } = babel.transformSync(source, {
  configFile: false,
  babelrc: false,
  sourceType: 'script',
  presets: [[require.resolve('@babel/preset-env'), { targets: { safari: '12' }, modules: false, useBuiltIns: false }]],
  comments: false,
});
fs.writeFileSync(folder + 'app.compat.js', code + '\n');
const hash = text => crypto.createHash('sha256').update(text).digest('hex').slice(0, 12);
const script = '<script src="/es-kartlegging/app.compat.js?v=' + hash(code) + '" defer onerror="document.getElementById(\'sync\').textContent=\'Kunne ikke laste siden. Last siden på nytt.\'"></script>';
let html = fs.readFileSync(folder + 'index.html', 'utf8');
html = html.replace(/<script src="\/es-kartlegging\/app(?:\.compat)?\.js[^\"]*"[^>]*><\/script>/, script);
html = html.replace(/href="\/es-kartlegging\/style.css[^\"]*"/, 'href="/es-kartlegging/style.css?v=' + hash(fs.readFileSync(folder + 'style.css')) + '"');
fs.writeFileSync(folder + 'index.html', html);
console.log('ES assets: Safari 12 compatibility and content versions generated');
