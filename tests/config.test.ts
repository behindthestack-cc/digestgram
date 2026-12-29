import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { configLine, configSchema, interpolate, loadConfig, publicConfig } from '../src/server/config.js';
import { normalizeDoc } from '../src/server/pipeline/writer.js';

/** The config as this config.yaml gives it; afterwards the shipped one is loaded again. */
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

describe('a model of the Claude subscription in config.yaml (#176)', () => {
  it.each(['llm.plannerModel', 'llm.filterModel', 'llm.readerModel', 'llm.reconcilerModel', 'llm.writerModel', 'llm.proofreadModel', 'scopeCheck.readerModel'])(
    'is refused with the reason as %s',
    (setting) => {
      const [section, key] = setting.split('.');
      const load = () => loadFrom(`${section}:\n  ${key}: claude-subscription/claude-haiku-5-5\n`);
      expect(load).toThrow(`${setting}: `);
      expect(load).toThrow('switch in Settings');
    },
  );
});

describe('config defaults added for digest quality', () => {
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

describe('an empty value in config.yaml (#133)', () => {
  /** The keys of an object of the schema, behind its defaults and preprocessing; null for a setting. */
  function shapeOf(node: any): Record<string, unknown> | null {
    const def = node._zod.def;
    if (def.type === 'object') return def.shape;
    if (def.type === 'pipe') return shapeOf(def.in._zod.def.type === 'transform' ? def.out : def.in);
    return def.innerType ? shapeOf(def.innerType) : null;
  }

  /** Every section and every setting the schema has, so that one added later is covered too. */
  function walk(node: unknown, at: string[] = []): { sections: string[][]; settings: string[][] } {
    const found = { sections: [] as string[][], settings: [] as string[][] };
    for (const [key, child] of Object.entries(shapeOf(node)!)) {
      const here = [...at, key];
      if (!shapeOf(child)) found.settings.push(here);
      else {
        const inner = walk(child, here);
        found.sections.push(here, ...inner.sections);
        found.settings.push(...inner.settings);
      }
    }
    return found;
  }
  const { sections, settings } = walk(configSchema);

  const yamlFor = (at: string[], value: string) =>
    at.map((key, i) => `${'  '.repeat(i)}${key}:${i === at.length - 1 ? value : ''}\n`).join('');
  /** The config a file with this one value gives, or why it is refused. */
  const given = (at: string[], value: string): unknown => {
    try {
      return loadFrom(yamlFor(at, value));
    } catch (err) {
      return (err as Error).message.split('\n  ')[1];
    }
  };
  /** An optional setting that is left out has its key or not; both are the same config. */
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const EMPTY = { nothing: '', quotes: ' ""', blanks: ' "   "', 'unset variable': ' "${DIGESTGRAM_UNSET}"' };

  it('is the same as leaving it out, for every setting and every section of the schema', () => {
    const without = loadFrom('');
    // The walk reaches every setting the loaded config has.
    const loaded = Object.entries(without)
      .filter(([section]) => section !== 'selectionFrom')
      .flatMap(([section, values]) => Object.keys(values).map((key) => `${section}.${key}`));
    expect(settings.map((at) => at.join('.'))).toEqual(expect.arrayContaining(loaded));

    const differing: string[] = [];
    for (const at of [...sections, ...settings]) {
      for (const [name, value] of Object.entries(EMPTY)) {
        if (!same(given(at, value), without)) differing.push(`${at.join('.')}: ${name}`);
      }
    }
    expect(differing).toEqual([]);
  });

  it('keeps a written null as "send nothing" for the five efforts, and only for them', () => {
    const efforts = [
      'scopeCheck.readerEffort',
      'llm.reasoningEffort',
      'llm.plannerReasoningEffort',
      'llm.readerReasoningEffort',
      'llm.reconcilerReasoningEffort',
    ];
    const without = loadFrom('');
    const differing: string[] = [];
    for (const at of [...sections, ...settings]) {
      for (const written of [' null', ' ~']) {
        const cfg = given(at, written) as any;
        const effort = efforts.includes(at.join('.'));
        if (effort ? cfg[at[0]!]?.[at[1]!] !== null : !same(cfg, without)) differing.push(`${at.join('.')}:${written}`);
      }
    }
    expect(differing).toEqual([]);
  });

  it('counts as left out in the short form of a section', () => {
    const cfg = loadFrom('server: { port: , host: 0.0.0.0 }\n');
    expect(cfg.server).toEqual({ host: '0.0.0.0', port: 4477, publicDir: './dist/client' });
    expect(loadFrom('server: { port, host: 0.0.0.0 }\n').server.port).toBe(4477);
  });

  it('is judged where an alias stands, not where its anchor does', () => {
    const empty = loadFrom('server:\n  port: &same\ncrawl:\n  maxDepth: *same\n');
    expect([empty.server.port, empty.crawl.maxDepth]).toEqual([4477, 2]);
    const written = loadFrom('jev:\n  minSignal: &same null\nllm:\n  reasoningEffort: *same\n  temperature: *same\n');
    expect([written.jev.minSignal, written.llm.reasoningEffort, written.llm.temperature]).toEqual([0.35, null, 0.2]);
  });

  it('leaves the items of a list and a value that is wrong as they were', () => {
    for (const key of ['prefilter:\n  languages', 'digest:\n  sections']) {
      expect(() => loadFrom(`${key}:\n    - en\n    -\n`), key).toThrow(/\.1: Invalid input: expected string, received null/);
    }
    expect(loadFrom('prefilter:\n  languages: [""]\n').prefilter.languages).toEqual(['']);
    expect(() => loadFrom('server:\n  port: abc\n')).toThrow('server.port: Invalid input: expected number, received NaN');
  });
});

describe('the config line of the start (#95)', () => {
  const lineWith = (configPath: string | undefined) => {
    vi.stubEnv('CONFIG_PATH', configPath);
    try {
      return configLine();
    } finally {
      vi.unstubAllEnvs();
    }
  };

  it('is as ever without CONFIG_PATH, also from another directory and without the file', () => {
    expect(lineWith(undefined)).toBe('  config   : config/config.yaml');
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(path.join(process.cwd(), 'tests'));
    const exists = vi.spyOn(fs, 'existsSync').mockReturnValue(false);
    try {
      expect(lineWith(undefined)).toBe('  config   : ../config/config.yaml');
    } finally {
      cwd.mockRestore();
      exists.mockRestore();
    }
  });

  it('names the file of CONFIG_PATH by its absolute path, and says if there is none', () => {
    expect(lineWith('config/config.yaml')).toBe(`  config   : ${path.join(process.cwd(), 'config', 'config.yaml')}`);
    expect(lineWith('nowhere/other.yaml')).toBe(
      `  config   : ${path.join(process.cwd(), 'nowhere', 'other.yaml')} (not found, defaults are used)`,
    );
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
  const says = (value: string) => loadFrom(`telegram:\n  joinPublicChannels: ${value}\n`).telegram.joinPublicChannels;

  it('is off unless somebody switched it on, in the code and in the shipped file', () => {
    expect(loadFrom('server:\n  port: 4477\n').telegram.joinPublicChannels).toBe(false);
    expect(loadFrom(fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8')).telegram.joinPublicChannels).toBe(false);
  });

  it.each(['true', 'TRUE', 'Yes', 'on', 'oN', '1', '"True"', "'yes'", '"ON"', '"1"'])('is on for %s', (value) => {
    expect(says(value)).toBe(true);
  });

  it.each(['false', 'False', 'NO', 'off', 'Off', '0', '"false"', "'No'", '"OFF"', '"0"'])('is off for %s', (value) => {
    expect(says(value)).toBe(false);
  });

  it('is off for an empty value, also one of a variable that is not set', () => {
    for (const value of ['', '~', 'null', '""', '"   "', '"${SOMETHING_UNSET}"', '${SOMETHING_UNSET}']) expect(says(value), value).toBe(false);
  });

  it('refuses the start for anything else, naming the setting and the words', () => {
    for (const value of ['maybe', '2', '[1]']) {
      expect(() => says(value), value).toThrow(/telegram\.joinPublicChannels: use true, yes, on or 1, or false, no, off or 0/);
    }
  });
});
