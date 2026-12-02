#!/usr/bin/env node
/**
 * Vocabri - herramienta de versionado.
 *
 *   node tools/bump-version.mjs 1.2.1                 Sube la version en todos los sitios
 *   node tools/bump-version.mjs 1.2.1 --date 2026-12-01
 *   node tools/bump-version.mjs --rev styles.css      Sube el "-rNN" de ?v= de ese archivo
 *                                                     en index.html, sw.js y app/main.js
 *   node tools/bump-version.mjs --check               Solo comprueba coherencia (para CI)
 *
 * Antes de subir de version, edita "title" y "changes" en version.json: de ahi se copia la
 * entrada de APP_CHANGELOG (app/settings.js). Si esa version ya esta en APP_CHANGELOG no se toca.
 *
 * Mantiene sincronizados:
 *   version.json (version, date) | sw.js (CACHE_VERSION) | app/settings.js (APP_VERSION + APP_CHANGELOG)
 *   package.json (version)       | ?v= de los .css/.js en index.html, sw.js y app/main.js
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = (f) => path.join(root, f);
const read = (f) => fs.readFileSync(P(f), 'utf8');
const write = (f, s) => fs.writeFileSync(P(f), s);
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const ASSET_FILES = ['index.html', 'sw.js', 'app/main.js'];
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function fail(msg) { console.error('x ' + msg); process.exit(1); }

// { 'styles.css': { 'index.html': ['1.1.8-r56'], 'sw.js': ['1.1.8-r56'] } }
function collectAssetVersions() {
  const out = {};
  for (const f of ASSET_FILES) {
    if (!fs.existsSync(P(f))) continue;
    for (const m of read(f).matchAll(/([\w./-]+\.(?:css|js))\?v=([\w.-]+)/g)) {
      const name = m[1].replace(/^\.\//, '');
      ((out[name] ??= {})[f] ??= []).push(m[2]);
    }
  }
  return out;
}

function checkAll() {
  const problems = [];
  const v = JSON.parse(read('version.json')).version;
  if (!VERSION_RE.test(v)) problems.push(`version.json: version invalida "${v}"`);
  const sw = read('sw.js').match(/CACHE_VERSION\s*=\s*'([^']+)'/);
  if (!sw || sw[1] !== v) problems.push(`sw.js: CACHE_VERSION (${sw && sw[1]}) != version.json (${v})`);
  const settings = read('app/settings.js');
  const st = settings.match(/APP_VERSION\s*=\s*'([^']+)'/);
  if (!st || st[1] !== v) problems.push(`app/settings.js: APP_VERSION (${st && st[1]}) != version.json (${v})`);
  if (!settings.includes(`version: '${v}'`)) problems.push(`app/settings.js: APP_CHANGELOG no tiene la entrada de ${v}`);
  const pkg = JSON.parse(read('package.json'));
  if (pkg.version !== v) problems.push(`package.json: version (${pkg.version}) != version.json (${v})`);
  for (const [asset, byFile] of Object.entries(collectAssetVersions())) {
    if (new Set(Object.values(byFile).flat()).size > 1) {
      problems.push(`?v= distinto para ${asset}: ` +
        Object.entries(byFile).map(([f, vs]) => `${f}=${[...new Set(vs)].join(',')}`).join(' | '));
    }
  }
  return problems;
}

function bumpVersion(version, date) {
  if (!VERSION_RE.test(version)) fail(`Version invalida "${version}" (usa X.Y.Z)`);
  const info = JSON.parse(read('version.json'));
  info.version = version;
  info.date = date;
  write('version.json', JSON.stringify(info, null, 2) + '\n');

  write('sw.js', read('sw.js').replace(/(CACHE_VERSION\s*=\s*')[^']+(')/, `$1${version}$2`));

  let settings = read('app/settings.js').replace(/(APP_VERSION\s*=\s*')[^']+(')/, `$1${version}$2`);
  if (!settings.includes(`version: '${version}'`)) {
    const q = (s) => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
    const entry =
      `  { version: ${q(version)}, date: ${q(date)}, title: ${q(info.title || '')}, changes: [\n` +
      (info.changes || []).map((c) => '    ' + q(c)).join(',\n') +
      `\n  ] },\n`;
    settings = settings.replace(/(export const APP_CHANGELOG = \[\n)/, `$1${entry}`);
  } else {
    console.log(`  (APP_CHANGELOG ya tenia la entrada de ${version}; no se toca)`);
  }
  write('app/settings.js', settings);

  const pkg = JSON.parse(read('package.json'));
  pkg.version = version;
  write('package.json', JSON.stringify(pkg, null, 2) + '\n');
  console.log(`ok Version ${version} (${date}) aplicada.`);
}

function bumpRev(asset) {
  const found = collectAssetVersions()[asset];
  if (!found) fail(`No encontre ${asset}?v=... en ${ASSET_FILES.join(', ')}`);
  const current = [...new Set(Object.values(found).flat())];
  if (current.length > 1) fail(`${asset} tiene ?v= distintos (${current.join(', ')}). Arreglalos antes (usa --check).`);
  const m = current[0].match(/^(.*-r)(\d+)$/);
  if (!m) fail(`El ?v= actual "${current[0]}" no termina en -rNN`);
  const next = m[1] + (Number(m[2]) + 1);
  const re = new RegExp(`(${escRe(asset)}\\?v=)${escRe(current[0])}`, 'g');
  for (const f of Object.keys(found)) write(f, read(f).replace(re, `$1${next}`));
  console.log(`ok ${asset}: ${current[0]} -> ${next} (en ${Object.keys(found).join(', ')})`);
}

const args = process.argv.slice(2);
if (args.includes('--check')) {
  const problems = checkAll();
  if (problems.length) { problems.forEach((p) => console.error('x ' + p)); process.exit(1); }
  console.log('ok Versiones coherentes.');
} else if (args[0] === '--rev') {
  if (!args[1]) fail('Uso: --rev <archivo.css|archivo.js>');
  bumpRev(args[1]);
} else if (args[0] && !args[0].startsWith('--')) {
  const di = args.indexOf('--date');
  const date = di >= 0 ? args[di + 1] : new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) fail('Fecha invalida (usa YYYY-MM-DD)');
  bumpVersion(args[0], date);
  const problems = checkAll();
  if (problems.length) { problems.forEach((p) => console.error('x ' + p)); process.exit(1); }
} else {
  console.log('Uso:\n  node tools/bump-version.mjs 1.2.1 [--date YYYY-MM-DD]\n  node tools/bump-version.mjs --rev styles.css\n  node tools/bump-version.mjs --check');
}
