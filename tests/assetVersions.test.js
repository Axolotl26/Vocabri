import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const strip = (u) => u.replace(/^\.\//, '').split('?')[0];

const index = read('index.html');
const sw = read('sw.js');
const mainJs = read('app/main.js');
const precache = [...(sw.match(/PRECACHE_URLS\s*=\s*\[([\s\S]*?)\]/) || [, ''])[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const precachePaths = new Set(precache.map(strip));

describe('?v= coherente entre index.html, sw.js y app/main.js', () => {
  it('cada recurso con ?v= usa la misma version en todos los archivos', () => {
    const seen = {};
    for (const text of [index, sw, mainJs]) {
      for (const m of text.matchAll(/([\w./-]+\.(?:css|js))\?v=([\w.-]+)/g)) {
        (seen[m[1].replace(/^\.\//, '')] ??= new Set()).add(m[2]);
      }
    }
    const mismatched = Object.entries(seen).filter(([, v]) => v.size > 1).map(([k, v]) => `${k}: ${[...v].join(' vs ')}`);
    expect(mismatched).toEqual([]);
  });
});

describe('index.html carga solo recursos precacheados', () => {
  it('todo <script src> y <link href> local esta en PRECACHE_URLS', () => {
    const refs = [...index.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="([^"]+)"/g)]
      .map((m) => m[1])
      .filter((u) => !/^(https?:)?\/\//.test(u) && !u.startsWith('data:') && !u.startsWith('#'))
      .map(strip);
    const missing = [...new Set(refs)].filter((r) => !precachePaths.has(r));
    expect(missing).toEqual([]);
  });
  it('los estilos que app/main.js agrega por JS tambien estan precacheados', () => {
    const refs = [...mainJs.matchAll(/href\s*=\s*'([^']+\.css[^']*)'/g)].map((m) => strip(m[1]));
    expect(refs.length).toBeGreaterThan(0);
    expect(refs.filter((r) => !precachePaths.has(r))).toEqual([]);
  });
});
