import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import { absolutePath, getConfig, ignoredSettings, ignoredSettingsLine, loadConfig } from './config.js';
import { DatabaseRefusal, getDb } from './db.js';
import { buildApp } from './api.js';
import * as tg from './telegram.js';
import { failInterruptedRuns } from './pipeline/runLedger.js';
import { startupLine } from './version.js';

async function main(): Promise<void> {
  const cfg = loadConfig();
  getDb(); // converts a database that is behind this code, or refuses to start
  failInterruptedRuns(); // only here: once this server takes requests, a running run can be its own

  const app = buildApp();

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

  const shutdown = async () => {
    await tg.disconnect();
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ host: cfg.server.host, port: cfg.server.port });
  console.log(startupLine(cfg.server.host, cfg.server.port));
  console.log(`  database : ${absolutePath(cfg.storage.dbPath)}`);
  console.log(`  config   : ${path.relative(process.cwd(), absolutePath('config/config.yaml'))}`);
  const ignored = ignoredSettingsLine(ignoredSettings());
  if (ignored) console.log(ignored);
}

main().catch((err) => {
  console.error(err instanceof DatabaseRefusal ? err.message : err);
  process.exit(1);
});
