import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';

const publicDir = new URL('../public/', import.meta.url);
const routes = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8')).rewrites;
const files = new Set(await readdir(publicDir));
const htmlFiles = [...files].filter(file => file.endsWith('.html'));
const pages = new Map(await Promise.all(htmlFiles.map(async file => [file, await readFile(new URL(file, publicDir), 'utf8')])));

test('the deployed default index is the public website and the Academy initializes only at its separate entry', () => {
  assert.equal(routes.find(route => route.source === '/').destination, '/index.html');
  assert.equal(routes.find(route => route.source === '/academy').destination, '/academy.html');
  const home = pages.get('index.html'), studio = pages.get('academy.html');
  assert.match(home, /<script src="\/marketing\.js"/); assert.match(home, /data-account-start/);
  assert.doesNotMatch(home, /<script src="\/app\.js(?:\?[^"]*)?"/);
  assert.match(studio, /<script src="\/app\.js(?:\?[^"]*)?"/); assert.match(studio, /id="scenario-form"/);
  assert.doesNotMatch(studio, /<script src="\/marketing\.js"/);
});

test('public navigation and assets resolve through deployed rewrites or actual public files', async () => {
  let checked = 0;
  for (const [file, html] of pages) {
    for (const match of html.matchAll(/\b(?:href|src)\s*=\s*(["'])([^"']+)\1/g)) {
      const value = match[2];
      if (!value.startsWith('/') && !value.startsWith('#')) continue;
      const url = new URL(value.replaceAll('&amp;', '&'), `https://academy.example.test/${file}`);
      assert.equal(url.origin, 'https://academy.example.test', `${file}: unexpected protocol-relative internal URL ${value}`);
      if (url.pathname.startsWith('/api/')) continue;
      const rewrite = routes.find(route => route.source === url.pathname);
      const destination = rewrite?.destination || url.pathname;
      const target = destination.replace(/^\//, '');
      assert.ok(files.has(target), `${file}: ${value} has no deployment rewrite or public file`);
      assert.equal((await stat(new URL(target, publicDir))).isFile(), true, `${file}: ${value} must resolve to a file`);
      if (url.hash && pages.has(target)) {
        const ids = [...pages.get(target).matchAll(/\bid\s*=\s*["']([^"']+)["']/g)].map(match => match[1]);
        assert.ok(ids.includes(decodeURIComponent(url.hash.slice(1))), `${file}: ${value} points to a missing section`);
      }
      checked++;
    }
  }
  assert.ok(checked > 50, 'Audit should cover the linked account, marketing, owner, and Academy pages.');
});

test('all public page deployment rewrites have a real HTML destination', () => {
  const pageRoutes = routes.filter(route => route.destination.endsWith('.html'));
  assert.ok(pageRoutes.length >= 8);
  for (const route of pageRoutes) assert.ok(pages.has(route.destination.replace(/^\//, '')), `${route.source} -> ${route.destination} is missing`);
});
