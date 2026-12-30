import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { z } from 'zod';
import type { PublicConfig } from '../shared/types.js';
import { selectionThreshold } from '../shared/selectionThresholds.js';
import { namesOpenRouter, TYPED_REFUSED } from '../shared/subscription.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const projectRoot = path.resolve(here, '..', '..');

/** Replace ${VAR} and ${VAR:-default} with environment values. */
export function interpolate(input: string, env: NodeJS.ProcessEnv = process.env): string {
  return input.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (_m, name: string, def?: string) => {
    const value = env[name];
    if (value === undefined || value === '') return def ?? '';
    return value;
  });
}

const modelName = z.string().refine(namesOpenRouter, TYPED_REFUSED);
const num = (def: number) => z.coerce.number().default(def);

/** A number that may be left out; an empty value counts as left out, not as 0. */
const optNum = z.preprocess((v) => (v === null || v === '' ? undefined : v), z.coerce.number().optional());

/**
 * An unset `${VAR}` interpolates to an empty YAML scalar, which parses as null, and a
 * numeric value such as an api_id or a `+49…` phone number parses as a number — accept
 * both and normalise to a string (or undefined when empty).
 */
const optString = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => {
    if (v === null || v === undefined) return undefined;
    const text = String(v).trim();
    return text === '' ? undefined : text;
  });

/** A switch that is off unless somebody switched it on: any text used to count as true (#4). */
const joinSwitch = z.preprocess(
  (v) => {
    if (typeof v !== 'string' && typeof v !== 'number') return v;
    const word = String(v).trim().toLowerCase();
    if (['true', 'yes', 'on', '1'].includes(word)) return true;
    if (['false', 'no', 'off', '0'].includes(word)) return false;
    return v;
  },
  z.boolean({ error: 'use true, yes, on or 1, or false, no, off or 0' }),
);

export const configSchema = z.object({
  server: z
    .object({
      host: z.string().default('127.0.0.1'),
      port: num(4477),
      publicDir: z.string().default('./dist/client'),
    })
    .prefault({}),
  storage: z
    .object({
      dbPath: z.string().default('./data/digestgram.sqlite'),
      sessionPath: z.string().default('./data/telegram.session'),
    })
    .prefault({}),
  telegram: z
    .object({
      apiId: optString,
      apiHash: optString,
      phone: optString,
      joinPublicChannels: joinSwitch.default(false),
      maxRequestsPerSecond: num(1),
      floodWaitMaxSeconds: num(120),
      maxJoinsPerRun: num(40),
    })
    .prefault({}),
  crawl: z
    .object({
      maxDepth: num(2),
      maxSimilarPerChannel: num(12),
      maxChannelsTotal: num(80),
      postsPerChannel: num(100),
      lookbackHours: num(168),
      /** A channel must yield at least this many surviving posts to be walked further. */
      expandMinKeptPosts: num(2),
      /** 0..1 composite score a channel needs before we ask Telegram for its similar channels. */
      expandMinChannelScore: num(0.35),
      /** How many posts of a candidate channel are sampled for the gate decision. */
      gateSamplePosts: num(30),
    })
    .prefault({}),
  prefilter: z
    .object({
      minTextLength: num(40),
      minViews: num(0),
      dropForwards: z.coerce.boolean().default(false),
      dropAdPatterns: z.coerce.boolean().default(true),
      adPatterns: z.array(z.string()).default([]),
      nearDuplicateThreshold: num(0.78),
      dropLinkOnly: z.coerce.boolean().default(true),
      languages: z.array(z.string()).default([]),
    })
    .prefault({}),
  jev: z
    .object({
      enabled: z.coerce.boolean().default(true),
      model: z.string().default('typesafe/jev-1.16'),
      /** Probability of "yes" on the relevance question required to keep a post. */
      relevanceThreshold: num(0.55),
      /** Normalised 0..1 signal score required to keep a post. */
      minSignal: num(0.35),
      maxPostsPerRequest: num(30),
      /** Stay inside Jev's default (fast) mode: keep each request's text well under 32 KB. */
      maxCharsPerRequest: num(18000),
      maxCharsPerPost: num(900),
      askKind: z.coerce.boolean().default(true),
      requestTimeoutMs: num(60000),
    })
    .prefault({}),
  /**
   * The scope check. `automatic`: it starts by itself (#148, a digest’s
   * only with `automaticDigest`); the Settings page wins over this. Its
   * `secondReader` is the second model, which reads the posts Jev is unsure about (#147).
   */
  scopeCheck: z
    .object({
      automatic: z.boolean().default(true),
      /** A digest’s check too; left out, it is as `DIGEST_CHECK_STARTS_BY_ITSELF` says. */
      automaticDigest: z.boolean().optional(),
      secondReader: z.coerce.boolean().default(true),
      /** Measured choice: docs/research/unclear-posts.md. */
      readerModel: modelName.default('deepseek/deepseek-v4.1-flash-1214'),
      readerEffort: z.enum(['none', 'minimal', 'low', 'medium', 'high']).nullable().default('low'),
      postsPerRequest: z.coerce.number().int('scopeCheck.postsPerRequest is a whole number').min(1, 'scopeCheck.postsPerRequest is at least 1').default(10),
    })
    .prefault({}),
  /**
   * The thresholds of a selection, which decide what reaches a digest. What a left-out one takes is
   * said by `selectionThreshold`.
   */
  selection: z.preprocess((v) => v ?? {}, z.object({ relevanceThreshold: optNum, minSignal: optNum })),
  llm: z
    .object({
      baseUrl: z.string().default('https://openrouter.ai/api/v1'),
      apiKey: optString,
      plannerModel: modelName.default('minimax/minimax-m4'),
      filterModel: modelName.default('minimax/minimax-m3.1-flash'),
      /** The model that reads the posts for a question or a digest; empty means the filter model. */
      readerModel: modelName.default(''),
      /** The model that writes a question's answer from its findings; empty means the writer model. */
      reconcilerModel: modelName.default(''),
      writerModel: modelName.default('minimax/minimax-m4'),
      temperature: num(0.2),
      maxConcurrency: num(4),
      requestTimeoutMs: num(180000),
      // Without effect since 0.6.0: accepted, whatever they hold (see IGNORED). The status API still names them.
      filterStage: z.any().default('auto'),
      autoSkipFilterMaxChars: z.any().default(12000),
      writerMaxInputChars: num(60000),
      /** Output budget for the writer model (a long digest needs room). */
      writerMaxTokens: num(16000),
      /** The writer generates for minutes on a large corpus; do not abort it early. */
      writerTimeoutMs: num(900000),
      /**
       * Reasoning effort sent to OpenRouter. Reasoning models such as minimax/minimax-m4
       * otherwise spend the whole token budget thinking and return an empty answer.
       */
      reasoningEffort: z.enum(['minimal', 'low', 'medium', 'high']).nullable().default('low'),
      /**
       * Effort for the planner's lookup, interview rounds and summary. They shape every later stage, so
       * they think harder than the rest by default.
       */
      plannerReasoningEffort: z.enum(['minimal', 'low', 'medium', 'high']).nullable().default('high'),
      /** Effort of every reader, of a question and of a digest; see appSettings.ts for why it is its own. */
      readerReasoningEffort: z.enum(['minimal', 'low', 'medium', 'high']).nullable().default('low'),
      /** Effort of the reconciler of a question, apart from the writer's and a project's: with more, the thinking fills the room. */
      reconcilerReasoningEffort: z.enum(['minimal', 'low', 'medium', 'high']).nullable().default('low'),
      /** Run the cheap proofreading pass over the digest after the writer. */
      proofread: z.coerce.boolean().default(true),
      /** Model of the proofreading pass; empty means the filter model. */
      proofreadModel: modelName.default(''),
      /** Let the planner's lookup use web search. */
      plannerWebSearch: z.coerce.boolean().default(true),
    })
    .prefault({}),
  analysis: z
    .object({
      /** The characters of the posts of one reader's request. */
      partChars: z.coerce.number().int('analysis.partChars is a whole number').min(1, 'analysis.partChars is at least 1').default(12000),
    })
    .prefault({}),
  /** How many comments a fetch reads at most, as the form proposes. */
  comments: z
    .object({
      perPost: z.coerce.number().int('comments.perPost is a whole number').min(1, 'comments.perPost is at least 1').default(100),
      total: z.coerce.number().int('comments.total is a whole number').min(1, 'comments.total is at least 1').default(5000),
      /** From which probability on a comment counts as hostile or hateful. */
      hostileFrom: z.coerce.number().min(0, 'comments.hostileFrom is between 0 and 1').max(1, 'comments.hostileFrom is between 0 and 1').default(0.5),
    })
    .prefault({}),
  digest: z
    .object({
      language: z.string().default('auto'),
      maxItemsForWriter: z.any().default(60),
      writerPostChars: z.any().default(420),
      sections: z.array(z.string()).default([]),
    })
    .prefault({}),
}).transform((cfg) => {
  const of = (key: 'relevanceThreshold' | 'minSignal') =>
    selectionThreshold(key, { selection: cfg.selection[key], walk: cfg.jev[key], model: cfg.jev.model });
  const relevance = of('relevanceThreshold');
  const signal = of('minSignal');
  return {
    ...cfg,
    selection: { relevanceThreshold: relevance.value, minSignal: signal.value },
    selectionFrom: { relevanceThreshold: relevance.from, minSignal: signal.from },
  };
});

export type AppConfig = z.infer<typeof configSchema>;

/** Settings of a config.yaml that have no effect since 0.6.0: every selected post is read, and none is cut. */
const IGNORED = ['llm.filterStage', 'llm.autoSkipFilterMaxChars', 'llm.filterBatchPosts', 'digest.maxItemsForWriter', 'digest.writerPostChars'];

/** Where a written `null` or `~` means "send nothing". */
const NULL_MEANS_NOTHING = [
  'scopeCheck.readerEffort',
  'llm.reasoningEffort',
  'llm.plannerReasoningEffort',
  'llm.readerReasoningEffort',
  'llm.reconcilerReasoningEffort',
];

/**
 * The file's values without the empty ones, so that each takes its default: nothing after the colon,
 * blanks only (also from a `${VAR}` that isn't set), and `null` except where it means something.
 * Items of lists stay as they are.
 */
function withoutEmpty(text: string): unknown {
  const doc = YAML.parseDocument(text);
  // An alias of a single value becomes a copy of it: it is judged where it stands, and no alias is
  // left that points at a value taken out.
  YAML.visit(doc, {
    Alias: (_key, alias) => {
      const target = alias.resolve(doc);
      return YAML.isScalar(target) ? (target.clone() as YAML.Scalar) : undefined;
    },
  });
  const isEmpty = (value: unknown, at: string): boolean => {
    if (value === null) return true; // `{ port, host: x }`: a key without even a colon
    if (!YAML.isScalar(value)) return false;
    if (value.value === null) return value.source === '' || !NULL_MEANS_NOTHING.includes(at);
    return typeof value.value === 'string' && value.value.trim() === '';
  };
  const clear = (node: unknown, at: string): void => {
    if (!YAML.isMap(node)) return;
    node.items = node.items.filter(({ key, value }) => !isEmpty(value, at + String(key)));
    for (const { key, value } of node.items) clear(value, `${at}${String(key)}.`);
  };
  clear(doc.contents, '');
  return doc.toJS() ?? {};
}

let cached: AppConfig | null = null;
let ignored: string[] = [];

/** Those of them that the loaded config.yaml names. */
export const ignoredSettings = (): string[] => ignored;

/** What the server says about them when it starts; null when there is nothing to say. */
export const ignoredSettingsLine = (named: string[]): string | null =>
  named.length === 0
    ? null
    : `These settings of config.yaml have no effect any more and are ignored: ${named.join(', ')}. Every selected post is read now, and llm.writerMaxInputChars is the writer’s budget.`;

export function configPath(): string {
  return process.env.CONFIG_PATH
    ? path.resolve(process.env.CONFIG_PATH)
    : path.join(projectRoot, 'config', 'config.yaml');
}

/** The line of the start that names the config file that was read. */
export function configLine(): string {
  const file = configPath();
  if (!process.env.CONFIG_PATH) return `  config   : ${path.relative(process.cwd(), file)}`;
  return `  config   : ${file}${fs.existsSync(file) ? '' : ' (not found, defaults are used)'}`;
}

export function loadConfig(): AppConfig {
  const file = configPath();
  let raw: unknown = {};
  let settings: unknown = {};
  if (fs.existsSync(file)) {
    const text = fs.readFileSync(file, 'utf8');
    const interpolated = interpolate(text);
    raw = YAML.parse(interpolated) ?? {};
    settings = withoutEmpty(interpolated);
  } else {
    console.warn(`[config] ${file} not found — using defaults`);
  }
  const names = (path: string): boolean => {
    const [section, key] = path.split('.') as [string, string];
    const of = (raw as Record<string, unknown>)[section];
    return typeof of === 'object' && of !== null && Object.hasOwn(of, key);
  };
  ignored = IGNORED.filter(names);
  const parsed = configSchema.safeParse(settings);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n  ');
    throw new Error(`Invalid configuration in ${file}:\n  ${issues}`);
  }
  cached = parsed.data;
  return cached;
}

export function getConfig(): AppConfig {
  return cached ?? loadConfig();
}

export function absolutePath(p: string): string {
  return path.isAbsolute(p) ? p : path.resolve(projectRoot, p);
}

/** Configuration safe to send to the browser: no secrets, no file paths. */
export function publicConfig(cfg: AppConfig = getConfig()): PublicConfig {
  return {
    crawl: {
      maxDepth: cfg.crawl.maxDepth,
      maxSimilarPerChannel: cfg.crawl.maxSimilarPerChannel,
      maxChannelsTotal: cfg.crawl.maxChannelsTotal,
      postsPerChannel: cfg.crawl.postsPerChannel,
      lookbackHours: cfg.crawl.lookbackHours,
      expandMinKeptPosts: cfg.crawl.expandMinKeptPosts,
      expandMinChannelScore: cfg.crawl.expandMinChannelScore,
    },
    prefilter: {
      minTextLength: cfg.prefilter.minTextLength,
      minViews: cfg.prefilter.minViews,
      dropForwards: cfg.prefilter.dropForwards,
      dropAdPatterns: cfg.prefilter.dropAdPatterns,
      nearDuplicateThreshold: cfg.prefilter.nearDuplicateThreshold,
      languages: cfg.prefilter.languages,
    },
    jev: {
      enabled: cfg.jev.enabled,
      model: cfg.jev.model,
      relevanceThreshold: cfg.jev.relevanceThreshold,
      minSignal: cfg.jev.minSignal,
      maxPostsPerRequest: cfg.jev.maxPostsPerRequest,
    },
    scopeCheck: { readerModel: cfg.scopeCheck.readerModel },
    selection: {
      relevanceThreshold: cfg.selection.relevanceThreshold,
      minSignal: cfg.selection.minSignal,
      from: cfg.selectionFrom,
    },
    llm: {
      plannerModel: cfg.llm.plannerModel,
      filterModel: cfg.llm.filterModel,
      proofreadModel: cfg.llm.proofreadModel,
      readerModel: cfg.llm.readerModel,
      reconcilerModel: cfg.llm.reconcilerModel,
      writerModel: cfg.llm.writerModel,
      writerMaxTokens: cfg.llm.writerMaxTokens,
      filterStage: cfg.llm.filterStage,
      autoSkipFilterMaxChars: cfg.llm.autoSkipFilterMaxChars,
      temperature: cfg.llm.temperature,
      reasoningEffort: cfg.llm.reasoningEffort,
      plannerReasoningEffort: cfg.llm.plannerReasoningEffort,
      readerReasoningEffort: cfg.llm.readerReasoningEffort,
      reconcilerReasoningEffort: cfg.llm.reconcilerReasoningEffort,
    },
    digest: {
      language: cfg.digest.language,
      maxItemsForWriter: cfg.digest.maxItemsForWriter,
      sections: cfg.digest.sections,
    },
    telegram: {
      joinPublicChannels: cfg.telegram.joinPublicChannels,
      maxJoinsPerRun: cfg.telegram.maxJoinsPerRun,
    },
  };
}
