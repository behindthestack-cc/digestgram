import 'dotenv/config';
import fs from 'node:fs';
import fastifyStatic from '@fastify/static';
import { absolutePath, configLine, getConfig, ignoredSettings, ignoredSettingsLine, loadConfig } from './config.js';
import { closeDbForGood, DatabaseRefusal, getDb } from './db.js';
import { buildApp } from './api.js';
import * as tg from './telegram.js';
import { failInterruptedRuns } from './atStart.js';
import { startupLine } from './version.js';
import { stopServer } from './stop.js';
import { endClaudeCode, killClaudeCode } from './models/claudeCode.js';

/** What the stop waits for, all of it together, before it closes the database all the same. */
const STOP_LIMIT_MS = 5000;

/** npm passes a signal on, so one Ctrl-C under `npm start` arrives twice: from the terminal and from npm. */
const SAME_REQUEST_MS = 500;

/** Nothing may run between the two, so that a job under way can't write to a closed database. */
function exit(): never {
  try {
    closeDbForGood();
  } finally {
    process.exit(0);
  }
}

/** SIGINT and SIGTERM end the server with what `leave` waits for. A later signal doesn't wait. */
function stopAtSignal(leave: () => Promise<unknown>[]): void {
  let firstAt: number | null = null;
  const stop = async () => {
    if (firstAt !== null) {
      if (performance.now() - firstAt < SAME_REQUEST_MS) return;
      exit();
    }
    firstAt = performance.now();
    stopServer(); // before anything else: from here on no job goes on and no run ends
    setTimeout(exit, STOP_LIMIT_MS);
    // A step that fails takes nothing from the others.
    await Promise.allSettled(leave());
    exit();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  const app = buildApp();
  // Before the database is opened. `app.close()` takes no more requests and ends the event connections.
  stopAtSignal(() => [endClaudeCode(), app.close(), tg.disconnect()]);
  // A later signal doesn't wait for them; a program in a group of its own would outlive the app.
  process.on('exit', killClaudeCode);
  getDb(); // converts a database that is behind this code, or refuses to start
  failInterruptedRuns(); // only here: once this server takes requests, a running run can be its own

  const publicDir = absolutePath(cfg.server.publicDir);
  if (fs.existsSync(publicDir)) {
    await app.register(fastifyStatic, { root: publicDir, prefix: '/', index: ['index.html'] });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
      return reply.sendFile('index.html');
    });
  } else {
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
      return reply
        .code(200)
        .type('text/html')
        .send(
          `<!doctype html><meta charset="utf-8"><title>Digestgram</title>
           <body style="font:16px/1.6 -apple-system,sans-serif;max-width:640px;margin:80px auto;padding:0 24px">
           <h1>Digestgram API is running</h1>
           <p>The web UI has not been built yet. Run <code>npm run build</code>, or start the dev server with <code>npm run dev:client</code>.</p>
           <p>API status: <a href="/api/status">/api/status</a></p></body>`,
        );
    });
  }

  await app.listen({ host: cfg.server.host, port: cfg.server.port });
  console.log(startupLine(cfg.server.host, cfg.server.port));
  console.log(`  database : ${absolutePath(cfg.storage.dbPath)}`);
  console.log(configLine());
  const ignored = ignoredSettingsLine(ignoredSettings());
  if (ignored) console.log(ignored);
}

main().catch((err) => {
  console.error(err instanceof DatabaseRefusal ? err.message : err);
  process.exit(1);
});
