import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));

test('one daily scheduled request keeps the hosted database active through the public health check', () => {
  assert.equal(config.crons.length, 1);
  const [job] = config.crons;
  assert.equal(job.path, '/api/health');
  const [minute, hour, day, month, weekday] = job.schedule.split(' ');
  assert.match(minute, /^\d+$/); assert.match(hour, /^\d+$/);
  assert.deepEqual([day, month, weekday], ['*', '*', '*'], 'runs every day, once');
  // The scheduled path is served by the API function, not a static file.
  assert.ok(config.rewrites.some(rule => rule.source === '/api/:path*' && rule.destination === '/api'));
});
