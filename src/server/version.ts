import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

let cached: string | undefined;

/** The app version: `package.json`'s `version`, resolved relative to this file (not the cwd). */
export function appVersion(): string {
  if (cached === undefined) {
    const file = fileURLToPath(new URL('../../package.json', import.meta.url));
    cached = (JSON.parse(fs.readFileSync(file, 'utf8')) as { version: string }).version;
  }
  return cached;
}

/** The first line the server logs once it is listening. */
export function startupLine(host: string, port: number): string {
  return `Digestgram ${appVersion()} running on http://${host}:${port}`;
}
