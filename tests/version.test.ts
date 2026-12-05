import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { appVersion, startupLine } from '../src/server/version.js';

const repoVersion = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'),
).version as string;

describe('app version reader', () => {
  it("returns package.json's version, whatever the working directory", () => {
    const here = process.cwd();
    process.chdir(os.tmpdir());
    try {
      expect(appVersion()).toBe(repoVersion);
    } finally {
      process.chdir(here);
    }
  });
});

describe('startup line', () => {
  it('carries the version, host and port', () => {
    const line = startupLine('127.0.0.1', 8787);
    expect(line).toContain(appVersion());
    expect(line).toContain('127.0.0.1');
    expect(line).toContain('8787');
  });
});
