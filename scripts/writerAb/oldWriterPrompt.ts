import { getConfig } from '../../src/server/config.js';
import { detectScript } from '../../src/server/pipeline/prefilter.js';
import { truncate } from '../../src/server/util.js';

/**
 * The old writer prompt, frozen (spec #38, ticket T0 / #39): a verbatim copy of the writer's system and
 * user prompts as they were at a8112c2, before the brief fields, the language sentence and the writer
 * rules changed them. The writer A/B script (#56, T14) runs it against the new prompt.
 * Never edit this file: later tickets change src/server/pipeline/writer.ts, not this copy.
 */

export interface OldWriterInput {
  projectName: string;
  description: string;
  topic: string;
  exclusions: string;
  language: string;
  windowFrom: string;
  windowTo: string;
  channels: { title: string; username: string | null; participants: number | null }[];
  posts: {
    key: string;
    channel: string;
    date: number;
    views: number;
    importance: number;
    gist: string;
    text: string;
  }[];
}

function oldResolveLanguage(input: OldWriterInput): string {
  if (input.language && input.language !== 'auto') return input.language;
  const sample = input.posts
    .slice(0, 20)
    .map((p) => p.text)
    .join(' ');
  return detectScript(sample) === 'cyrillic' ? 'ru' : 'en';
}

export function oldSystemPrompt(language: string): string {
  return [
    'You are the editor-in-chief of a digest about one specific Telegram "bubble" — a cluster of channels that talk to each other and share an audience.',
    'You receive the posts that survived strict filtering, each with an id. Write a digest that reads like a well-edited briefing: dense, factual, no hype, no filler.',
    'Hard rules:',
    '- Use only the supplied posts. Never invent facts, numbers, names or quotes. If sources disagree, say so.',
    '- Attribute claims to channels by name when it matters.',
    '- Quote only with the `quote` block and set `postId` to the id of the post you quote.',
    `- Write every string in ${language}.`,
    '- Prefer specifics (numbers, dates, names) over generalities.',
    '- Stay within a length budget: the whole digest is at most ~900 words. At most 5 blocks per section, paragraphs of 2-4 sentences, one line per bullet or numbered item, at most 5 entries in `notable`.',
    '- Do not repeat the same fact in more than one section; a fact belongs where it matters most.',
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
    '        { "type": "quote", "text": "verbatim excerpt", "postId": "q3" },',
    '        { "type": "callout", "title": "short label", "text": "..." }',
    '    ] }',
    '  ],',
    '  "notable": [ { "postId": "q3", "why": "one sentence" } ]',
    '}',
    'Inline emphasis may use **bold** and *italic*.',
  ].join('\n');
}

export function oldUserPrompt(input: OldWriterInput, ids: Map<string, string>): string {
  const cfg = getConfig();
  const sections = cfg.digest.sections.length
    ? cfg.digest.sections
    : ['what_happened', 'signals', 'notable_posts'];
  const posts = input.posts.map((p) => ({
    id: ids.get(p.key),
    channel: p.channel,
    when: new Date(p.date * 1000).toISOString().slice(0, 16).replace('T', ' '),
    views: p.views,
    importance: p.importance,
    gist: p.gist,
    text: truncate(p.text, cfg.digest.writerPostChars),
  }));
  return [
    `Bubble: ${input.projectName}`,
    `What the reader wants: ${input.topic}`,
    input.description ? `Reader's description: ${input.description}` : '',
    input.exclusions ? `Explicitly exclude: ${input.exclusions}` : '',
    `Window: ${input.windowFrom} → ${input.windowTo}`,
    `Channels in the bubble (${input.channels.length}): ${input.channels
      .slice(0, 40)
      .map((c) => c.title)
      .join(', ')}`,
    '',
    `Requested sections, in this order (use these ids): ${sections.join(', ')}`,
    'Omit a section only if the posts contain nothing for it. Add at most one extra section if the material clearly demands it.',
    '',
    `Posts (${posts.length}):`,
    JSON.stringify(posts, null, 1),
  ]
    .filter(Boolean)
    .join('\n');
}

/** The old writer's system and user prompt for one input, ids assigned as the old writer did (q0, q1, ...). */
export function oldWriterPrompts(input: OldWriterInput): { system: string; user: string } {
  const ids = new Map<string, string>();
  input.posts.forEach((p, i) => ids.set(p.key, `q${i}`));
  return { system: oldSystemPrompt(oldResolveLanguage(input)), user: oldUserPrompt(input, ids) };
}

/**
 * The old topic/exclusions pair, frozen: what `topicForProject` (src/server/pipeline/jev.ts) returned at
 * a8112c2 and fed to the old writer prompt. #56 (T14) uses it to feed the old prompt after the live
 * helper changes.
 */
export function oldTopicPair(project: {
  name: string;
  brief: { topicStatement?: string; description?: string; exclusions?: string[] };
}): { topic: string; exclusions: string } {
  return {
    topic:
      project.brief.topicStatement?.trim() ||
      project.brief.description?.trim() ||
      `Posts from the Telegram bubble "${project.name}"`,
    exclusions: (project.brief.exclusions ?? []).filter(Boolean).join('; '),
  };
}
