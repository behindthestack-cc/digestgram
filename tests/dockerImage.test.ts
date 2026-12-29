import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OLDEST } from '../src/server/models/claudeCode.js';

/** What the Docker image holds of Claude Code (#289), read from the Dockerfile: building it needs Docker. */

const read = (file: string) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const dockerfile = read('Dockerfile');
const recorded = (JSON.parse(read('tests/fixtures/claude-code/version-and-auth.json')) as { version: string }).version;

describe('the Docker image', () => {
  it('holds one exact version of Claude Code, that of the recordings and one the app accepts', () => {
    const named = [...dockerfile.matchAll(/@anthropic-ai\/claude-code@([^\s"']+)/g)].map((match) => match[1] as string);

    expect(named).toHaveLength(1);
    const [version] = named as [string];
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(`${version} (Claude Code)`).toBe(recorded);
    expect(version.localeCompare(OLDEST.join('.'), 'en', { numeric: true })).toBeGreaterThanOrEqual(0);
  });

  it('holds no token', () => {
    expect(dockerfile).not.toContain('CLAUDE_CODE_OAUTH_TOKEN');
  });
});
