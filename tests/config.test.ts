import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { interpolate, loadConfig, publicConfig } from '../src/server/config.js';
import { normalizeDoc } from '../src/server/pipeline/writer.js';

describe('interpolate', () => {
  it('substitutes variables and defaults', () => {
    const env = { A: 'value', EMPTY: '' };
    expect(interpolate('x=${A} y=${MISSING} z=${EMPTY:-fallback} w=${MISSING:-d}', env)).toBe(
      'x=value y= z=fallback w=d',
    );
  });
});

describe('loadConfig', () => {
  const cfg = loadConfig();

  it('reads config/config.yaml with defaults applied', () => {
    expect(cfg.server.port).toBe(4477);
    expect(cfg.crawl.expandMinKeptPosts).toBeGreaterThan(0);
    expect(cfg.jev.model).toMatch(/^typesafe\/jev/);
    expect(cfg.llm.writerModel).toBe('minimax/minimax-m4');
  });

  it('never exposes secrets or paths through publicConfig', () => {
    const pub = JSON.stringify(publicConfig(cfg));
    expect(pub).not.toContain('apiKey');
    expect(pub).not.toContain('apiHash');
    expect(pub).not.toContain('dbPath');
    expect(pub).not.toContain('sessionPath');
  });
});

describe('config defaults added for digest quality', () => {
  function loadFrom(yaml: string) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bd-config-'));
    const file = path.join(tmp, 'config.yaml');
    fs.writeFileSync(file, yaml);
    const previous = process.env.CONFIG_PATH;
    process.env.CONFIG_PATH = file;
    try {
      return loadConfig();
    } finally {
      if (previous === undefined) delete process.env.CONFIG_PATH;
      else process.env.CONFIG_PATH = previous;
      loadConfig();
    }
  }

  it('a config.yaml without the new keys loads with the code defaults', () => {
    const cfg = loadFrom('server:\n  port: 4477\n');
    expect(cfg.crawl.lookbackHours).toBe(168);
    expect(cfg.llm.proofread).toBe(true);
    expect(cfg.llm.proofreadModel).toBe('');
    expect(cfg.llm.plannerWebSearch).toBe(true);
  });

  it('an install whose config.yaml says 72 keeps 72', () => {
    expect(loadFrom('crawl:\n  lookbackHours: 72\n').crawl.lookbackHours).toBe(72);
  });

  it('reads the new llm keys from config.yaml', () => {
    const cfg = loadFrom('llm:\n  proofread: false\n  proofreadModel: some/model\n  plannerWebSearch: false\n');
    expect(cfg.llm.proofread).toBe(false);
    expect(cfg.llm.proofreadModel).toBe('some/model');
    expect(cfg.llm.plannerWebSearch).toBe(false);
  });

  it('a selection takes the walk\'s thresholds only where they were changed (#114)', () => {
    const cfg = loadFrom('jev:\n  relevanceThreshold: 0.7\n  minSignal: 0.2\n');
    expect(cfg.selection).toEqual({ relevanceThreshold: 0.7, minSignal: 0.2 });
    expect(loadFrom('server:\n  port: 4477\n').selection).toEqual({ relevanceThreshold: 0.3, minSignal: 0.15 });
  });

  it('each threshold of a selection falls back on its own', () => {
    const cfg = loadFrom('jev:\n  relevanceThreshold: 0.7\n  minSignal: 0.2\nselection:\n  relevanceThreshold: 0.3\n  minSignal:\n');
    expect(cfg.selection).toEqual({ relevanceThreshold: 0.3, minSignal: 0.2 });
    expect(loadFrom('selection:\n  minSignal: 0\n').selection).toEqual({ relevanceThreshold: 0.3, minSignal: 0 });
  });

  it('takes an empty selection section as none', () => {
    expect(loadFrom('selection:\n  # relevanceThreshold: 0.3\n').selection).toEqual({ relevanceThreshold: 0.3, minSignal: 0.15 });
  });

  it('uses jev-1.16 unless the config names another model', () => {
    expect(loadFrom('server:\n  port: 4477\n').jev.model).toBe('typesafe/jev-1.16');
    expect(loadFrom('jev:\n  model: typesafe/jev-1.14\n').jev.model).toBe('typesafe/jev-1.14');
  });

  it('names the thresholds of a selection in the public config', () => {
    const cfg = loadFrom('selection:\n  relevanceThreshold: 0.3\n');
    expect(publicConfig(cfg).selection).toEqual({
      relevanceThreshold: 0.3,
      minSignal: 0.15,
      from: { relevanceThreshold: 'config', minSignal: 'default' },
    });
  });

  it('ships jev-1.16 and names the thresholds of a selection, which it leaves unset', () => {
    const shipped = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
    expect(shipped).toMatch(/^\s*model: typesafe\/jev-1\.16\s*$/m);
    expect(shipped).toMatch(/^# selection:\n#   relevanceThreshold: 0\.30\n#   minSignal: 0\.15$/m);
  });

  it('reads 12,000 characters into a part unless the config says otherwise, and refuses a size that is none', () => {
    expect(loadFrom('server:\n  port: 4477\n').analysis.partChars).toBe(12_000);
    expect(loadFrom('analysis:\n  partChars: 9000\n').analysis.partChars).toBe(9000);
    for (const size of ['0', '-5', '1.5', 'many']) expect(() => loadFrom(`analysis:\n  partChars: ${size}\n`), size).toThrow(/analysis\.partChars/);
  });

  it('ships parts of 12,000 characters, says why in one line, and gives the reconciler a low effort of its own', () => {
    const shipped = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
    expect(shipped).toMatch(/^  # [^\n]*cut off[^\n]*\n  partChars: 12000\s*$/m);
    expect(shipped).toMatch(/^\s*reconcilerReasoningEffort: low\s*$/m);
    expect(loadFrom('llm:\n  reconcilerReasoningEffort: null\n').llm.reconcilerReasoningEffort).toBeNull();
    expect(loadFrom('server:\n  port: 4477\n').llm.reconcilerReasoningEffort).toBe('low');
  });

  it('ships 168 hours and the new llm keys in config.yaml', () => {
    const shipped = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
    expect(shipped).toMatch(/^\s*lookbackHours: 168\s*$/m);
    expect(shipped).toMatch(/^\s*proofread: true\s*$/m);
    expect(shipped).toMatch(/^\s*proofreadModel: ''\s*$/m);
    expect(shipped).toMatch(/^\s*plannerWebSearch: true\s*$/m);
  });
});

describe('numeric and null scalars in config.yaml', () => {
  it('keeps quoted interpolations intact and coerces bare numbers', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bd-config-'));
    const file = path.join(tmp, 'config.yaml');
    fs.writeFileSync(
      file,
      `telegram:
  apiId: 38601234
  apiHash: 51c0ffee51c0ffee51c0ffee51c0ffee
  phone: "+4915112345678"
llm:
  apiKey: \${SOMETHING_UNSET}
`,
    );
    const previous = process.env.CONFIG_PATH;
    process.env.CONFIG_PATH = file;
    try {
      const cfg = loadConfig();
      expect(cfg.telegram.apiId).toBe('38601234');
      expect(cfg.telegram.phone).toBe('+4915112345678');
      expect(cfg.telegram.apiHash).toBe('51c0ffee51c0ffee51c0ffee51c0ffee');
      expect(cfg.llm.apiKey).toBeUndefined();
    } finally {
      if (previous === undefined) delete process.env.CONFIG_PATH;
      else process.env.CONFIG_PATH = previous;
      loadConfig();
    }
  });

  it('ships a config whose telegram scalars are quoted', () => {
    // An unquoted +49… is parsed as an integer and silently loses its plus sign.
    const shipped = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
    for (const key of ['apiId', 'apiHash', 'phone', 'apiKey']) {
      const line = shipped.split('\n').find((l) => l.trim().startsWith(`${key}:`));
      expect(line, `${key} must be quoted in config.yaml`).toMatch(/:\s*"/);
    }
  });
});

describe('normalizeDoc', () => {  it('accepts snake_case, aliases and missing fields', () => {
    const normalized = normalizeDoc({
      title: 'T',
      summary: 'S',
      sections: [
        {
          id: 'signals',
          title: 'Signals',
          blocks: [
            { type: 'list', points: ['a', 'b'] },
            { type: 'blockquote', quote: 'quoted', post_id: 'q1' },
            { type: 'note', heading: 'Note', body: 'body' },
            { type: 'text', content: 'plain' },
            { type: 'bullets', items: [] },
          ],
        },
      ],
      notable: [{ post_id: 'q1', reason: 'because' }, { id: '', why: '' }],
      topics: ['one', 'two'],
    }) as {
      sections: { blocks: { type: string; postId?: string }[] }[];
      notable: { postId: string }[];
      themes: string[];
    };

    expect(normalized.sections[0]?.blocks.map((b) => b.type)).toEqual(['bullets', 'quote', 'callout', 'paragraph']);
    expect(normalized.sections[0]?.blocks[1]?.postId).toBe('q1');
    expect(normalized.notable).toEqual([{ postId: 'q1', why: 'because' }]);
    expect(normalized.themes).toEqual(['one', 'two']);
  });
});

describe('telegram.joinPublicChannels (#4)', () => {
  const read = (yaml: string) => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bd-join-')), 'config.yaml');
    fs.writeFileSync(file, yaml);
    const previous = process.env.CONFIG_PATH;
    process.env.CONFIG_PATH = file;
    try {
      return loadConfig().telegram.joinPublicChannels;
    } finally {
      if (previous === undefined) delete process.env.CONFIG_PATH;
      else process.env.CONFIG_PATH = previous;
      loadConfig();
    }
  };
  const says = (value: string) => read(`telegram:\n  joinPublicChannels: ${value}\n`);

  it('is off unless somebody switched it on, in the code and in the shipped file', () => {
    expect(read('server:\n  port: 4477\n')).toBe(false);
    expect(read(fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8'))).toBe(false);
  });

  it.each(['true', 'TRUE', 'Yes', 'on', 'oN', '1', '"True"', "'yes'", '"ON"', '"1"'])('is on for %s', (value) => {
    expect(says(value)).toBe(true);
  });

  it.each(['false', 'False', 'NO', 'off', 'Off', '0', '"false"', "'No'", '"OFF"', '"0"'])('is off for %s', (value) => {
    expect(says(value)).toBe(false);
  });

  it('is off for an empty value, also one of a variable that is not set', () => {
    vi.stubEnv('JOIN_CHANNELS', '');
    for (const value of ['', '~', 'null', '""', '"   "', '"${JOIN_CHANNELS}"', '${JOIN_CHANNELS}']) expect(says(value), value).toBe(false);
    vi.unstubAllEnvs();
  });

  it('refuses the start for anything else, naming the setting and the words', () => {
    for (const value of ['maybe', '2', '[1]']) {
      expect(() => says(value), value).toThrow(/telegram\.joinPublicChannels: use true, yes, on or 1, or false, no, off or 0/);
    }
  });
});
