import { z } from 'zod';
import { modelOf } from '../models/roles.js';
import { getConfig } from '../config.js';
import { type Usage } from '../llm.js';
import { UnusableAnswer, type ParseFailure } from '../structuredChat.js';
import { chatJsonWithWriterLimit } from '../writerLimit.js';
import { detectLanguage, instructionSentenceFor, type LanguageCode } from '../../shared/languages.js';
import { checkQuotes, type QuoteCounts, type WriterQuote } from './quotes.js';
import { rankedCoverageLine, topicForProject, type BriefFields } from '../filter/brief.js';
import { EXPLAINED, GROUP_SECTIONS, INTRO, KEEP_MEANING, NOT_TWICE, ONE_FACT, PLAIN_WORDS, STATE_FACTS, lengthRule, ownInstructions, storiesRule } from './digestPrompt.js';
import { DEFAULT_LENGTH, type DigestLength } from '../../shared/digestLength.js';
import { leaveOutUnexplained } from './worthReading.js';
import { fullEntry, gistEntry, type WriterGist, type WriterPost } from './writerEntries.js';
import type { DigestBlock, DigestDoc, DigestSection, Project } from '../../shared/types.js';

/**
 * Stage 4: the writer model. It receives only the surviving posts, each with a stable
 * short id, and must return a typed document. The document is validated and, if invalid,
 * the model gets one repair round with the validation error.
 */

export type { WriterGist, WriterPost };

export interface WriterInput {
  /** Overrides llm.reasoningEffort for this digest (per project). */
  reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high' | null;
  projectName: string;
  /** The brief fields the writer may see (ADR 0002): never the description, answers, keywords or filter rules. */
  topic: string;
  coverage: string[];
  sections: string[];
  sourceNote: string;
  language: string;
  windowFrom: string;
  windowTo: string;
  channels: { title: string; username: string | null; participants: number | null }[];
  posts: WriterPost[];
  /** Further posts, which the writer gets as gists alone. */
  gists?: WriterGist[];
  /** The config's value, when a caller has it from a snapshot and not from the config file as it is. */
  sectionIds?: string[];
  length?: DigestLength;
  /** The project's own instructions; absent for the app's. */
  instructions?: string;
  /** The tokens of the answer, where the length has a room of its own. */
  maxTokens?: number;
  /** The most tokens the model writes, where that is known. */
  modelMaxOutput?: number;
}

/** The one place a writer input is built, so a run and a replay give the writer the same input. */
export function buildWriterInput(args: {
  project: Pick<Project, 'name' | 'brief'>;
  reasoningEffort?: WriterInput['reasoningEffort'];
  language: string;
  windowFrom: string;
  windowTo: string;
  channels: WriterInput['channels'];
  posts: WriterPost[];
  gists?: WriterGist[];
  /** The brief fields to write with, when they aren't the project's own: a selection has its own criteria. */
  fields?: BriefFields;
  length?: DigestLength;
  /** Null for the app's. */
  instructions?: string | null;
  maxTokens?: number;
  modelMaxOutput?: number;
  /** The sections where the project names none; the config's when absent. */
  sectionIds?: string[];
}): WriterInput {
  const { project, ...rest } = args;
  const fields = args.fields ?? topicForProject(project);
  return {
    reasoningEffort: rest.reasoningEffort,
    projectName: project.name,
    topic: fields.topicStatement,
    coverage: fields.coverage,
    sections: fields.sections,
    sourceNote: fields.sourceNote,
    language: rest.language,
    windowFrom: rest.windowFrom,
    windowTo: rest.windowTo,
    channels: rest.channels,
    posts: rest.posts,
    ...(rest.gists?.length ? { gists: rest.gists } : {}),
    ...(rest.length ? { length: rest.length } : {}),
    ...(rest.instructions == null ? {} : { instructions: rest.instructions }),
    ...(rest.maxTokens ? { maxTokens: rest.maxTokens } : {}),
    ...(rest.modelMaxOutput ? { modelMaxOutput: rest.modelMaxOutput } : {}),
    ...(rest.sectionIds ? { sectionIds: rest.sectionIds } : {}),
  };
}

export interface WriterOutcome {
  doc: DigestDoc;
  usage: Usage;
  model: string;
  repaired: boolean;
  /** What became of the quotes; unset where they weren't checked (another prompt than today's). */
  quotes?: QuoteCounts;
  /** The posts worth reading that came without a sentence and are left out: where each stood. */
  leftOut?: string[];
  /** How often the answer named an id that no post has; unset when it never did. */
  unknownIds?: number;
}

const BlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('paragraph'), text: z.string().min(1) }),
  z.object({ type: z.literal('bullets'), items: z.array(z.string().min(1)).min(1) }),
  z.object({ type: z.literal('numbered'), items: z.array(z.string().min(1)).min(1) }),
  z.object({ type: z.literal('quote'), text: z.string(), translation: z.string().optional(), postId: z.string().optional() }),
  z.object({ type: z.literal('callout'), title: z.string(), text: z.string().min(1) }),
]);

const SectionSchema = z.object({
  id: z.string().min(1),
  heading: z.string().min(1),
  blocks: z.array(BlockSchema).min(1),
});

const DocSchema = z.object({
  title: z.string().min(3),
  subtitle: z.string().default(''),
  summary: z.string().min(10),
  themes: z.array(z.string()).default([]),
  sections: z.array(SectionSchema).min(1),
  notable: z.array(z.object({ postId: z.string(), why: z.string() })).default([]),
});

const BLOCK_ALIASES: Record<string, DigestBlock['type']> = {
  paragraph: 'paragraph',
  text: 'paragraph',
  prose: 'paragraph',
  bullets: 'bullets',
  bullet: 'bullets',
  list: 'bullets',
  unordered_list: 'bullets',
  numbered: 'numbered',
  ordered_list: 'numbered',
  steps: 'numbered',
  quote: 'quote',
  blockquote: 'quote',
  callout: 'callout',
  note: 'callout',
  highlight: 'callout',
};

function asString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => (typeof v === 'string' ? v : asString(v))).filter((v) => v.trim() !== '');
}

/** Accept the shapes models actually produce (snake_case, aliases, stray nesting). */
export function normalizeDoc(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const src = raw as Record<string, unknown>;
  const sectionsRaw = Array.isArray(src.sections) ? src.sections : [];
  const sections: DigestSection[] = sectionsRaw.map((s, i) => {
    const sec = (s ?? {}) as Record<string, unknown>;
    const blocksRaw = Array.isArray(sec.blocks) ? sec.blocks : [];
    const blocks: DigestBlock[] = blocksRaw
      .map((b): DigestBlock | null => {
        const blk = (b ?? {}) as Record<string, unknown>;
        const type = BLOCK_ALIASES[String(blk.type ?? '').toLowerCase()] ?? 'paragraph';
        const postId = asString(blk.postId ?? blk.post_id ?? blk.source ?? blk.sourcePostId) || undefined;
        if (type === 'bullets' || type === 'numbered') {
          const items = asStringArray(blk.items ?? blk.points ?? blk.list);
          return items.length > 0 ? { type, items } : null;
        }
        if (type === 'quote') {
          const text = asString(blk.original) || asString(blk.text ?? blk.quote ?? blk.content);
          const translation = asString(blk.translation) || undefined;
          // A translation alone goes on to the check, which leaves it out and counts it.
          return text || translation ? ({ type, text, translation, postId } as WriterQuote) : null;
        }
        if (type === 'callout') {
          const text = asString(blk.text ?? blk.body ?? blk.content);
          return text ? { type, title: asString(blk.title ?? blk.heading), text } : null;
        }
        const text = asString(blk.text ?? blk.content ?? blk.body);
        return text ? { type: 'paragraph', text } : null;
      })
      .filter((b): b is DigestBlock => b !== null);
    return {
      id: asString(sec.id) || `section_${i + 1}`,
      heading: asString(sec.heading ?? sec.title) || `Section ${i + 1}`,
      blocks,
    };
  });

  const notableRaw = Array.isArray(src.notable) ? src.notable : [];
  return {
    title: asString(src.title),
    subtitle: asString(src.subtitle ?? src.sub_title),
    summary: asString(src.summary ?? src.abstract ?? src.tldr),
    themes: asStringArray(src.themes ?? src.topics ?? src.tags),
    sections,
    notable: notableRaw
      .map((n) => {
        const item = (n ?? {}) as Record<string, unknown>;
        return {
          postId: asString(item.postId ?? item.post_id ?? item.id),
          why: asString(item.why ?? item.reason ?? item.note),
        };
      })
      .filter((n) => n.postId !== ''),
  };
}

/**
 * A chosen language is used as is: a table code, or any other stored value (it then reaches the
 * writer as "Write every string in <value>."). "auto" or a blank value is detected from the first 20 posts.
 */
export function resolveLanguage(input: Pick<WriterInput, 'language'> & { posts: Pick<WriterPost, 'text'>[] }): LanguageCode | string {
  const chosen = input.language?.trim();
  if (chosen && chosen !== 'auto') return chosen;
  const sample = input.posts
    .slice(0, 20)
    .map((p) => p.text)
    .join(' ');
  return detectLanguage(sample);
}

/**
 * The writer's hard rules, shared by the digest and the sample paragraph. The rules about
 * the digest's shape (coverage of stories, quotes, length budget, repeated facts) are left out of the sample.
 * With `own`, a project's instructions say the style, and the rules of style are left out (#112).
 */
export function writerRules(language: LanguageCode | string, forDigest = true, length: DigestLength = DEFAULT_LENGTH, own = false): string[] {
  const style = (...lines: string[]) => (own ? [] : lines);
  return [
    '- Use only the supplied posts. Never invent facts, numbers, names or quotes. If sources disagree, say so.',
    ...style(STATE_FACTS, ONE_FACT, PLAIN_WORDS),
    '- Never reuse the wording of the brief (what the reader wants, coverage or source note); say it in your own words. The digest must never adopt the stance of the sources: report what a channel claims as its claim, not as fact.',
    ...(forDigest
      ? [
          storiesRule(length),
          '- Quote only with the `quote` block and set `postId` to the id of the post you quote. Its `original` is copied exactly from that post, in the post’s language.',
          KEEP_MEANING,
          GROUP_SECTIONS,
          EXPLAINED,
        ]
      : []),
    `- ${instructionSentenceFor(language)}`,
    ...(forDigest ? [lengthRule(length), ...style(NOT_TWICE)] : []),
  ];
}

/** The sample paragraph's system prompt: the writer's rules, asking for one paragraph. */
export function sampleSystemPrompt(language: LanguageCode | string): string {
  return [
    'You are the editor-in-chief of a digest about one specific Telegram "bubble" — a cluster of channels that talk to each other and share an audience.',
    'You receive a few posts that survived strict filtering. Write one paragraph that shows what a digest of this bubble reads like: clear, plain and factual, no hype, no filler.',
    'Hard rules:',
    ...writerRules(language, false),
    '- Write exactly one paragraph of 3-5 sentences, with no heading or list.',
    'Return JSON only: { "paragraph": "string" }',
  ].join('\n');
}

/** What a digest asks of the writer apart from the posts: its length and the project's own instructions. */
export interface WriterShape {
  length?: DigestLength;
  /** Null or absent for the app's own text. */
  instructions?: string | null;
}

const SECTION_IDS_LINE = 'When the request names section ids instead of headings, each id means:';

/** The parts of the system prompt that no instructions replace, as the pages show them beside the editable ones. */
export function writerFixed(language: LanguageCode | string): { citing: string; form: string } {
  const rules = writerRules(language, true, DEFAULT_LENGTH, true);
  const lines = systemPrompt(language).split('\n');
  return {
    // The rule of the length is shown where the length is chosen.
    citing: rules.filter((r) => r !== lengthRule(DEFAULT_LENGTH) && r !== storiesRule(DEFAULT_LENGTH)).join('\n'),
    form: lines.slice(lines.indexOf(SECTION_IDS_LINE)).join('\n'),
  };
}

export function systemPrompt(language: LanguageCode | string, { length = DEFAULT_LENGTH, instructions }: WriterShape = {}): string {
  const own = ownInstructions(instructions);
  return [
    ...(own === null
      ? [...INTRO, 'Hard rules:']
      : [
          'You write a digest of a Telegram "bubble", a cluster of channels, from the posts you receive, each with an id.',
          ...(own ? [own] : []),
          'Hard rules, which stand whatever is written above:',
        ]),
    ...writerRules(language, true, length, own !== null),
    SECTION_IDS_LINE,
    '- what_happened: the main events of the window, stated as facts',
    '- signals: early signs of what comes next: plans, announcements, shifts in position',
    '- notable_posts: single posts worth reading in full',
    'Return JSON only, matching this shape exactly:',
    '{',
    '  "title": "string",',
    '  "subtitle": "string, one line",',
    '  "summary": "2-3 sentences: what mattered in this window",',
    '  "themes": ["3-6 short phrases"],',
    '  "sections": [',
    '    { "id": "one of the requested ids", "heading": "string", "blocks": [',
    '        { "type": "paragraph", "text": "..." },',
    '        { "type": "bullets", "items": ["...", "..."] },',
    '        { "type": "numbered", "items": ["...", "..."] },',
    '        { "type": "quote", "original": "copied exactly from the post", "translation": "the same in the digest\'s language", "postId": "q3" },',
    '        { "type": "callout", "title": "short label", "text": "..." }',
    '    ] }',
    '  ],',
    '  "notable": [ { "postId": "q3", "why": "one sentence" } ]',
    '}',
    'Inline emphasis may use **bold** and *italic*.',
  ].join('\n');
}

/** The writer's prompt names at most this many channels. */
export const WRITER_MAX_CHANNELS = 40;

/** The section ids for a project that names no section: the config's, or these where it has none either. */
export const sectionIdsOrDefault = (ids: string[]): string[] => (ids.length ? ids : ['what_happened', 'signals', 'notable_posts']);

export function userPrompt(input: WriterInput, ids: Map<string, string>): string {
  const cfg = getConfig();
  const configSections = sectionIdsOrDefault(input.sectionIds ?? cfg.digest.sections);
  const posts = input.posts.map((p) => fullEntry(p, ids.get(p.key)));
  const gists = (input.gists ?? []).map((g) => gistEntry(g, ids.get(g.key)));
  return [
    `Bubble: ${input.projectName}`,
    `What the reader wants: ${input.topic}`,
    input.coverage.length
      ? `${rankedCoverageLine(input)}\nCoverage rank breaks ties and sets the order. A story outside coverage gets in only when it dominates the window.`
      : '',
    input.sourceNote ? `Source note: ${input.sourceNote}` : '',
    `Window: ${input.windowFrom} → ${input.windowTo}`,
    `Channels in the bubble (${input.channels.length}): ${input.channels
      .slice(0, WRITER_MAX_CHANNELS)
      .map((c) => c.title)
      .join(', ')}`,
    '',
    input.sections.length
      ? `Requested sections, in this order: ${input.sections.join(' | ')}. Use each one word for word as the section's \`heading\`, and set \`id\` to a short lowercase slug of it.`
      : `Requested sections, in this order (use these ids): ${configSections.join(', ')}`,
    'Omit a section only if the posts contain nothing for it. Add at most one extra section if the material clearly demands it.',
    '',
    ...(gists.length ? [GIST_RULE, `Posts in full (${posts.length}):`] : [`Posts (${posts.length}):`]),
    JSON.stringify(posts, null, 1),
    ...(gists.length ? [`Further posts, as gists (${gists.length}):`, JSON.stringify(gists, null, 1)] : []),
  ]
    .filter(Boolean)
    .join('\n');
}

/** What the writer is told when the posts come in two lists. */
const GIST_RULE =
  'The posts come in two lists. The first holds posts in full, with their text. The second, “further posts”, holds only a one-line gist of each, made by another model: a further post supports only what its gist says, and you never quote it in a `quote` block.';

/**
 * Replace the model's short ids (q0, q1, …) with the real post keys. With `asWritten`, for another
 * prompt than today's, the quotes come out as release 0.5.0 took them; else they go to the check.
 */
function translateIds(doc: DigestDoc, ids: Map<string, string>, gistOnly: Set<string>, asWritten: boolean): { doc: DigestDoc; unknownIds?: number } {
  const byShortId = new Map([...ids].map(([key, short]) => [short, key]));
  let unknownIds = 0;
  const real = (id: string | undefined): string | undefined => {
    if (!id) return undefined;
    const key = byShortId.get(id);
    if (key === undefined) unknownIds++;
    return key;
  };
  const translated = {
    ...doc,
    sections: doc.sections
      .map((s) => ({
        ...s,
        blocks: s.blocks.flatMap((b): DigestBlock[] => {
          if (b.type !== 'quote') return [b];
          const postId = real(b.postId);
          if (!asWritten) return [{ ...b, postId }];
          // The words of a post given as a gist were never given, so a quote of it is invented; and
          // among gists, a quote that names no post may be the words of one.
          const words = b.text !== '' && (gistOnly.size === 0 || (postId !== undefined && !gistOnly.has(postId)));
          const { translation: _, ...old } = b as WriterQuote;
          return words ? [{ ...old, postId }] : [];
        }),
      }))
      .filter((s) => s.blocks.length > 0),
    notable: doc.notable
      .map((n) => ({ postId: real(n.postId) ?? '', why: n.why }))
      .filter((n) => n.postId !== ''),
  };
  return { doc: translated, ...(unknownIds > 0 ? { unknownIds } : {}) };
}

/** What a caller may change for one call: the model, the temperature, and the prompt pair (the writer A/B script runs the frozen old prompt). */
export interface WriteDigestOptions {
  model?: string;
  temperature?: number;
  prompts?: { system: string; user: string };
}

export async function writeDigest(input: WriterInput, options: WriteDigestOptions = {}): Promise<WriterOutcome> {
  const cfg = getConfig();
  const language = resolveLanguage(input);
  const ids = new Map<string, string>();
  [...input.posts, ...(input.gists ?? [])].forEach((p, i) => ids.set(p.key, `q${i}`));

  const system = options.prompts?.system ?? systemPrompt(language, input);
  const user = options.prompts?.user ?? userPrompt(input, ids);

  const res = await chatJsonWithWriterLimit(
    {
      model: options.model ?? modelOf('writer', cfg),
      system,
      user,
      temperature: options.temperature ?? cfg.llm.temperature,
      reasoningEffort: input.reasoningEffort,
      ...(input.modelMaxOutput ? { modelMaxOutput: input.modelMaxOutput } : {}),
    },
    DocSchema,
    {
      maxTokens: input.maxTokens,
      who: "The writer's",
      after: 'No digest was written, but the posts and the selection are kept: open the selection and choose “Write digest”; nothing is walked again.',
      normalize: normalizeDoc,
      repair: { rounds: 1, prompt: (failure) => `${user}\n\nYour previous answer was rejected: ${(failure.kind === 'unparseable' && failure.detail) || failureReason(failure)}\nReturn corrected JSON only.` },
    },
  );
  if (!res.ok) {
    throw new UnusableAnswer(`The writer model did not return a valid digest document (${failureReason(res)}).`, res.usage);
  }
  const gistOnly = new Set((input.gists ?? []).map((g) => g.key));
  const asWritten = options.prompts !== undefined;
  const translated = translateIds(res.data as DigestDoc, ids, gistOnly, asWritten);
  // Before the check of the quotes, which may take one out and so change which text stands beside which.
  const explained = asWritten ? null : leaveOutUnexplained(translated.doc);
  const checked = explained && (await checkQuotes(explained.doc, { posts: input.posts, gistOnly, language }));
  return {
    ...translated,
    // The old prompt comes out as release 0.5.0 took it, which dropped an entry with no words at all.
    ...(asWritten ? { doc: { ...translated.doc, notable: translated.doc.notable.filter((n) => n.why !== '') } } : {}),
    ...(explained?.leftOut.length ? { leftOut: explained.leftOut } : {}),
    ...(checked ? { doc: checked.doc, quotes: checked.counts } : {}),
    usage: res.usage,
    model: res.model,
    repaired: res.repaired,
  };
}

function failureReason(failure: ParseFailure): string {
  if (failure.kind === 'unparseable') return failure.message;
  return failure.issues
    .slice(0, 6)
    .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
    .join('; ');
}
