import fs from 'node:fs';
import { expect, it } from 'vitest';
import { routesOf } from '../src/server/http/app.js';
import { wholeApp } from './helpers/wholeApp.js';

/**
 * Every route the whole app has. A route that is added or dropped, or gets another address, changes
 * this list, and nothing else would say that one was left out of the app (ADR 0012). The order has no effect.
 */
const stored = fs.readFileSync(new URL('./routes.txt', import.meta.url), 'utf8').trim().split('\n');

it('has the routes of the stored list', async () => {
  const app = await wholeApp();
  await app.ready();
  const routes = routesOf.get(app)!;
  const gets = new Set(routes.filter((r) => r.method === 'GET').map((r) => r.url));
  // Fastify adds a HEAD route to each GET by itself; one without a GET would be the app's own.
  const own = routes.filter((r) => !(r.method === 'HEAD' && gets.has(r.url)));
  expect(own.map((r) => `${r.method} ${r.url}`).sort()).toEqual([...stored].sort());
  await app.close();
});
