/**
 * The writer's prompts of release 0.5.0, frozen for the digest A/B script (scripts/digest-ab.ts). A
 * verbatim copy of `systemPrompt` and `userPrompt` of src/server/pipeline/writer.ts at v0.5.0, with
 * the post cut of 0.5.0's config (OLD_SETTINGS). Never edit it: later tickets change the app's.
 */
import { getConfig } from '../../../src/server/config.js';
import { truncate } from '../../../src/server/util.js';
import { instructionSentenceFor, type LanguageCode } from '../../../src/shared/languages.js';
import { rankedCoverageLine } from '../../../src/server/pipeline/brief.js';
import type { WriterInput } from '../../../src/server/pipeline/writer.js';
import { OLD_SETTINGS } from './settings.js';

/**
 * The writer's hard rules, shared by the digest and the sample paragraph. The rules about
 * the digest's shape (coverage of 5-7 stories, quotes, length budget, repeated facts) are left out of the sample.
 */
export function writerRules(language: LanguageCode | string, forDigest = true): string[] {
  return [
    '- Use only the supplied posts. Never invent facts, numbers, names or quotes. If sources disagree, say so.',
    "- State facts directly. Name a source in the text only for an allegation, a contested claim or one outlet's exclusive, at most once per paragraph, and never chained (no \"X, citing Y, said Z reported\").",
    '- One fact per sentence, under ~25 words, at most two numbers per sentence.',
    '- Use plain words. No stock phrases or filler openers (such as the dominant event of the week, gained relevance, to put this in context).',
    '- Never reuse the wording of the brief (what the reader wants, coverage or source note); say it in your own words. The digest must never adopt the stance of the sources: report what a channel claims as its claim, not as fact.',
    ...(forDigest
      ? [
          '- Cover the 5-7 most important stories rather than cramming everything in. Choose them by the importance of their posts and the number of channels carrying them.',
          '- Quote only with the `quote` block and set `postId` to the id of the post you quote.',
        ]
      : []),
    `- ${instructionSentenceFor(language)}`,
    ...(forDigest
      ? [
          '- Stay within a length budget: the whole digest is at most ~900 words. At most 5 blocks per section, paragraphs of 2-4 sentences, one line per bullet or numbered item, at most 5 entries in `notable`.',
          '- Do not repeat the same fact in more than one section; a fact belongs where it matters most.',
        ]
      : []),
  ];
}

export function systemPrompt(language: LanguageCode | string): string {
  return [
    'You are the editor-in-chief of a digest about one specific Telegram "bubble" — a cluster of channels that talk to each other and share an audience.',
    'You receive the posts that survived strict filtering, each with an id. Write a digest that reads like a well-edited briefing: clear, plain and factual, no hype, no filler.',
    'Hard rules:',
    ...writerRules(language),
    'When the request names section ids instead of headings, each id means:',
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
    '        { "type": "quote", "text": "verbatim excerpt", "postId": "q3" },',
    '        { "type": "callout", "title": "short label", "text": "..." }',
    '    ] }',
    '  ],',
    '  "notable": [ { "postId": "q3", "why": "one sentence" } ]',
    '}',
    'Inline emphasis may use **bold** and *italic*.',
  ].join('\n');
}

/** The writer's prompt names at most this many channels. */
const WRITER_MAX_CHANNELS = 40;

const sectionIdsOrDefault = (ids: string[]): string[] => (ids.length ? ids : ['what_happened', 'signals', 'notable_posts']);

export function userPrompt(input: WriterInput, ids: Map<string, string>): string {
  const configSections = sectionIdsOrDefault(input.sectionIds ?? getConfig().digest.sections);
  const posts = input.posts.map((p) => ({
    id: ids.get(p.key),
    channel: p.channel,
    when: new Date(p.date * 1000).toISOString().slice(0, 16).replace('T', ' '),
    views: p.views,
    importance: p.importance,
    gist: p.gist,
    text: truncate(p.text, OLD_SETTINGS.writerPostChars),
  }));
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
    `Posts (${posts.length}):`,
    JSON.stringify(posts, null, 1),
  ]
    .filter(Boolean)
    .join('\n');
}

