import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig, publicConfig } from '../src/server/config.js';

/**
 * Which thresholds a new selection uses (#114): `selection.*`, else the walk's value if the user
 * changed it from the shipped 0.55 and 0.35, else 0.30 and 0.15 for jev-1.16.
 */

const SHIPPED = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');

/** The `jev` block of config/config.yaml as releases 0.4.0 and 0.5.0 shipped it. */
const SHIPPED_040 = 'jev:\n  model: typesafe/jev-1.14\n  relevanceThreshold: 0.55\n  minSignal: 0.35\n';
const SHIPPED_050 = 'jev:\n  model: typesafe/jev-1.16\n  relevanceThreshold: 0.55\n  minSignal: 0.35\n';

const previous = process.env.CONFIG_PATH;
afterAll(() => {
  if (previous === undefined) delete process.env.CONFIG_PATH;
  else process.env.CONFIG_PATH = previous;
  loadConfig();
});

function selectionOf(yaml: string) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bd-thresholds-')), 'config.yaml');
  fs.writeFileSync(file, yaml);
  process.env.CONFIG_PATH = file;
  return publicConfig(loadConfig()).selection;
}

const given = (relevanceThreshold: number, relevanceFrom: string, minSignal: number, signalFrom: string) => ({
  relevanceThreshold,
  minSignal,
  from: { relevanceThreshold: relevanceFrom, minSignal: signalFrom },
});

describe('the thresholds of a new selection', () => {
  it('are the measured ones for a config that names neither', () => {
    expect(selectionOf('server:\n  port: 4477\n')).toEqual(given(0.3, 'default', 0.15, 'default'));
  });

  it('are the measured ones for the shipped config of this release', () => {
    expect(selectionOf(SHIPPED)).toEqual(given(0.3, 'default', 0.15, 'default'));
  });

  it('are the measured ones for the shipped config of 0.5.0', () => {
    expect(selectionOf(SHIPPED_050)).toEqual(given(0.3, 'default', 0.15, 'default'));
  });

  it('stay the walk’s for the shipped config of 0.4.0, whose Jev model wasn’t measured with the lower ones', () => {
    expect(selectionOf(SHIPPED_040)).toEqual(given(0.55, 'other_model', 0.35, 'other_model'));
  });

  it('are the walk’s value where the user changed it, one by one', () => {
    expect(selectionOf('jev:\n  relevanceThreshold: 0.7\n')).toEqual(given(0.7, 'walk', 0.15, 'default'));
    expect(selectionOf('jev:\n  minSignal: 0.5\n')).toEqual(given(0.3, 'default', 0.5, 'walk'));
  });

  it('are `selection.*` before everything else', () => {
    const yaml = 'jev:\n  relevanceThreshold: 0.7\n  minSignal: 0.5\nselection:\n  relevanceThreshold: 0.4\n  minSignal: 0.2\n';
    expect(selectionOf(yaml)).toEqual(given(0.4, 'config', 0.2, 'config'));
  });

  it('keep a `selection.*` that equals the walk’s shipped value', () => {
    expect(selectionOf('selection:\n  relevanceThreshold: 0.55\n')).toEqual(given(0.55, 'config', 0.15, 'default'));
  });

  it('can’t tell a shipped value that the user typed from the shipped one', () => {
    expect(selectionOf('jev:\n  relevanceThreshold: 0.55\n  minSignal: 0.35\n')).toEqual(given(0.3, 'default', 0.15, 'default'));
  });

  it('do not move the walk’s', () => {
    selectionOf('');
    expect(loadConfig().jev).toMatchObject({ relevanceThreshold: 0.55, minSignal: 0.35 });
  });
});
