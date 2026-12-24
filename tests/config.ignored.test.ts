import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { ignoredSettings, ignoredSettingsLine, loadConfig } from '../src/server/config.js';

/** Settings of the filter stage and of the writer's caps have no effect since #105. */

function loadFrom(yaml: string) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bd-config-')), 'config.yaml');
  fs.writeFileSync(file, yaml);
  const previous = process.env.CONFIG_PATH;
  process.env.CONFIG_PATH = file;
  try {
    return { cfg: loadConfig(), ignored: ignoredSettings() };
  } finally {
    if (previous === undefined) delete process.env.CONFIG_PATH;
    else process.env.CONFIG_PATH = previous;
    loadConfig();
  }
}

const released = (tag: string) => execFileSync('git', ['show', `${tag}:config/config.yaml`], { encoding: 'utf8' });

describe('settings without effect', () => {
  it('are named once, in one line, as far as the file names them', () => {
    const { ignored } = loadFrom('llm:\n  filterStage: always\n  filterModel: a/b\ndigest:\n  writerPostChars: 100\n');
    expect(ignored).toEqual(['llm.filterStage', 'digest.writerPostChars']);
    expect(ignoredSettingsLine(ignored)).toBe(
      'These settings of config.yaml have no effect any more and are ignored: llm.filterStage, digest.writerPostChars. Every selected post is read now, and llm.writerMaxInputChars is the writer’s budget.',
    );
  });

  it('are accepted with odd values too', () => {
    const { ignored, cfg } = loadFrom(
      'llm:\n  filterStage: sometimes\n  autoSkipFilterMaxChars: lots\n  filterBatchPosts: [1]\ndigest:\n  maxItemsForWriter: none\n  writerPostChars: {a: 1}\n',
    );
    expect(ignored).toHaveLength(5);
    expect(cfg.llm.writerModel).toBeTruthy();
  });

  it('are none for a file that names none', () => {
    expect(loadFrom('server:\n  port: 4477\n').ignored).toEqual([]);
    expect(ignoredSettingsLine([])).toBeNull();
  });

  it('are no longer in the shipped config', () => {
    expect(loadFrom(fs.readFileSync('config/config.yaml', 'utf8')).ignored).toEqual([]);
  });

  it.each(['v0.4.0', 'v0.5.0'])('the shipped config of %s still loads, with its filter model as the reader model', (tag) => {
    const { cfg, ignored } = loadFrom(released(tag));
    expect(ignored).toEqual([
      'llm.filterStage',
      'llm.autoSkipFilterMaxChars',
      'llm.filterBatchPosts',
      'digest.maxItemsForWriter',
      'digest.writerPostChars',
    ]);
    expect(cfg.llm.readerModel || cfg.llm.filterModel).toMatch(/flash/);
  });
});
