import { parseArgs } from 'node:util';
import type { Usage } from '../../src/server/llm.js';
import type { DigestDoc } from '../../src/shared/types.js';
import { briefFilterRules } from '../../src/shared/brief.js';
import type { ProjectBrief } from '../../src/shared/types.js';
import { oldTopicPair, type OldWriterInput } from './oldWriterPrompt.js';
import { blockStrings, digestProse, measureDigest, spellingErrors, type DigestMetrics, type SpellChecker } from './metrics.js';

/**
 * The writer A/B script's core (spec #38, ticket #56): arguments, the variants (old and new
 * prompt, each model), the proofreading pass on each, and the Markdown report. The writer and the
 * proofreading pass are ports, so tests run it without a model.
 */

export const DEFAULT_MODELS = ['minimax/minimax-m4', 'deepseek/deepseek-v4.1-flash'];

export const HELP = `Usage: npx tsx scripts/writer-ab.ts --db <path> [--run <id>] [--models a,b] [--out <file>]

Runs one stored run's writer selection through the frozen old writer prompt and the new one, with
two writer models, proofreads each digest and writes a Markdown report. It makes live OpenRouter
calls and prints the total cost.

  --db <path>      the Digestgram database (required). It is opened read-only: point it at a COPY
                   of your database, never the live file.
  --run <id>       the stored run to replay (default: the latest run that has surviving posts)
  --models a,b     the writer models (default: ${DEFAULT_MODELS.join(',')})
  --out <file>     where to write the report (default: stdout)
`;

export interface AbArgs {
  db: string;
  run: string | undefined;
  models: string[];
  out: string | undefined;
}

export function parseAbArgs(argv: string[]): { ok: true; args: AbArgs } | { ok: false; error: string } {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: { db: { type: 'string' }, run: { type: 'string' }, models: { type: 'string' }, out: { type: 'string' } },
      strict: true,
    }));
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  if (!values.db) return { ok: false, error: '--db <path> is required (point it at a copy of the database).' };
  const models = values.models === undefined ? DEFAULT_MODELS : values.models.split(',').map((m) => m.trim()).filter(Boolean);
  if (models.length === 0) return { ok: false, error: '--models needs at least one model id, e.g. --models a/x,b/y.' };
  return { ok: true, args: { db: values.db, run: values.run, models, out: values.out } };
}

export type PromptKind = 'old' | 'new';

export interface Measured {
  doc: DigestDoc;
  metrics: DigestMetrics;
  /** Null when no dictionary exists for the digest language: not measured. */
  spellingErrors: number | null;
}

export interface Variant {
  prompt: PromptKind;
  model: string;
  /** The writer's digest; null when the writer call failed. */
  before: Measured | null;
  /** The proofread digest; null when the writer or the proofreading call failed. */
  after: Measured | null;
  error?: string;
  proofreadError?: string;
  costUsd: number;
}

export interface AbResult {
  variants: Variant[];
  /** False when there is no dictionary for the digest language. */
  spellingMeasured: boolean;
  totalCostUsd: number;
}

export interface AbPorts {
  models: string[];
  language: string;
  write(prompt: PromptKind, model: string): Promise<{ doc: DigestDoc; usage: Usage }>;
  proofread(doc: DigestDoc): Promise<{ doc: DigestDoc; usage: Usage; model: string }>;
  spellChecker: SpellChecker | null;
}

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The cost an `UnusableAnswer` (or any error carrying a usage) already paid; zero for other errors. */
const paidUsage = (err: unknown): number => (err as { usage?: Usage }).usage?.costUsd ?? 0;

export async function runWriterAb(ports: AbPorts): Promise<AbResult> {
  const measure = (doc: DigestDoc): Measured => ({
    doc,
    metrics: measureDigest(doc, ports.language),
    spellingErrors: ports.spellChecker ? spellingErrors(digestProse(doc).strings, ports.spellChecker) : null,
  });
  const variants: Variant[] = [];
  for (const model of ports.models) {
    for (const prompt of ['old', 'new'] as const) {
      const variant: Variant = { prompt, model, before: null, after: null, costUsd: 0 };
      variants.push(variant);
      let written;
      try {
        written = await ports.write(prompt, model);
      } catch (err) {
        variant.error = message(err);
        // A call that failed after its repair round was still paid for: its usage travels on the error.
        variant.costUsd += paidUsage(err);
        continue;
      }
      variant.costUsd += written.usage.costUsd;
      variant.before = measure(written.doc);
      try {
        const proofread = await ports.proofread(written.doc);
        variant.costUsd += proofread.usage.costUsd;
        variant.after = measure(proofread.doc);
      } catch (err) {
        variant.proofreadError = message(err);
        variant.costUsd += paidUsage(err);
      }
    }
  }
  return { variants, spellingMeasured: ports.spellChecker !== null, totalCostUsd: variants.reduce((sum, v) => sum + v.costUsd, 0) };
}

const fixed = (n: number, digits = 1): string => n.toFixed(digits);

function row(v: Variant, stage: 'written' | 'proofread', m: Measured): string {
  const a = m.metrics.attributions;
  return [
    v.prompt,
    v.model,
    stage,
    a.supported ? fixed(a.average, 2) : 'n/a',
    fixed(m.metrics.sentenceLength.average),
    String(m.metrics.sentenceLength.p90),
    String(m.metrics.sentencesOverTwoNumbers),
    m.spellingErrors === null ? 'n/a' : String(m.spellingErrors),
  ].join(' | ');
}

function digestText(doc: DigestDoc): string {
  const lines = [`**${doc.title}**`, '', doc.summary];
  for (const s of doc.sections) {
    lines.push('', `*${s.heading}*`);
    for (const b of s.blocks) {
      const { kind, title, texts } = blockStrings(b);
      if (kind === 'list') lines.push('', ...texts.map((t) => `- ${t}`));
      else if (kind === 'callout') lines.push('', `${title}: ${texts[0]}`);
      else if (kind === 'quote') lines.push('', `> ${texts[0]}`);
      else lines.push('', texts[0]!);
    }
  }
  return lines.join('\n');
}

/** The language the frozen old prompt asked for, read from the prompt itself: it detects only ru and en when the setting is "auto". */
export function oldPromptLanguage(oldSystemPrompt: string): string | undefined {
  return oldSystemPrompt.match(/Write every string in (\S+?)\.(?:\n|$)/)?.[1];
}

/**
 * The input the frozen old prompt gets: what the old writer got. A brief saved in the new shape keeps
 * its filter rules as the old prompt's exclusions; an old-shape brief keeps its legacy exclusions.
 */
export function oldPromptInput(
  project: { name: string; brief: ProjectBrief },
  base: Omit<OldWriterInput, 'description' | 'topic' | 'exclusions'>,
): OldWriterInput {
  const pair = oldTopicPair({ name: project.name, brief: { ...project.brief, exclusions: briefFilterRules(project.brief) } });
  return { ...base, description: project.brief.description ?? '', topic: pair.topic, exclusions: pair.exclusions };
}

export function renderReport(args: {
  runId: string;
  models: string[];
  language: string;
  /** The language the old prompt asked for (`oldPromptLanguage`). The frozen old prompt detects only ru and en, so on "auto" it can differ from `language`. */
  oldLanguage?: string;
  result: AbResult;
}): string {
  const { result } = args;
  const out: string[] = [
    '# Writer A/B report',
    '',
    `Run: ${args.runId}. Digest language: ${args.language}. Writer models: ${args.models.join(', ')}.`,
    '',
    'Old prompt: the frozen writer prompt from before spec #38. New prompt: the live writer. Each digest is proofread by the proofreading pass (the same proofreader for every variant).',
    '',
    ...(args.oldLanguage !== undefined && args.oldLanguage !== args.language
      ? [`The old prompt detects only ru and en, so it asked for ${args.oldLanguage}; its figures are measured as ${args.language}.`, '']
      : []),
    '## Style metrics',
    '',
    '| Prompt | Model | Stage | Attributions per paragraph | Words per sentence (avg) | Words per sentence (p90) | Sentences with more than two numbers | Spelling errors |',
    '|---|---|---|---|---|---|---|---|',
  ];
  for (const v of result.variants) {
    if (v.before) out.push(`| ${row(v, 'written', v.before)} |`);
    if (v.after) out.push(`| ${row(v, 'proofread', v.after)} |`);
  }
  out.push('', '## Spelling errors before proofreading, and after', '');
  if (!result.spellingMeasured) {
    out.push(`Spelling errors are not measured: there is no hunspell dictionary for the digest language "${args.language}" (es, en and ru have one).`);
  } else {
    out.push('| Prompt | Model | Spelling errors before proofreading | After |', '|---|---|---|---|');
    for (const v of result.variants) {
      if (!v.before) continue;
      out.push(`| ${v.prompt} | ${v.model} | ${v.before.spellingErrors ?? 'n/a'} | ${v.after?.spellingErrors ?? 'n/a'} |`);
    }
  }
  out.push(
    '',
    'Counted with hunspell dictionaries (es, en, ru). Capitalised words, @handles, links and numbers are not counted. Agreement errors are not measured.',
    '',
  );
  const failures = result.variants.filter((v) => v.error || v.proofreadError);
  if (failures.length) {
    out.push('## Failures', '');
    for (const v of failures) {
      if (v.error) out.push(`- ${v.prompt} prompt, ${v.model}: the writer failed: ${v.error}`);
      if (v.proofreadError) out.push(`- ${v.prompt} prompt, ${v.model}: the proofreading pass failed, so the digest was not proofread: ${v.proofreadError}`);
    }
    out.push('');
  }
  out.push('## Digests', '');
  for (const v of result.variants) {
    const shown = v.after ?? v.before;
    if (!shown) continue;
    out.push(`<details><summary>${v.prompt} prompt, ${v.model}${v.after ? ' (proofread)' : ' (not proofread)'}</summary>`, '', digestText(shown.doc), '', '</details>', '');
  }
  out.push(`Total cost: $${result.totalCostUsd.toFixed(4)}`, '');
  return out.join('\n');
}
