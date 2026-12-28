import { beforeEach, describe, expect, it, vi } from 'vitest';
import { answer, emptyAnswer, expectGolden, httpError, matrix, runCase, type MatrixCase, type Reply } from './helpers/structuredChatOracle.js';
import type { QuestionTarget } from '../src/shared/types.js';

/**
 * The structured chat golden oracle (spec #21): the call sites that ask a model for JSON, each
 * called through its public function against the real gateway and a stubbed fetch. The suites:
 * lookup (`lookupBubble`); round, round-followup and round-localized (`runInterviewRound`, action
 * next); summary, summary-correction and summary-fallback (`runInterviewRound`, actions
 * good_enough and correct, and the planner-less fallback); seeds (`suggestSeeds`); reader (a
 * digest's reader, one part, `readParts`); writer (`writeDigest`). Per case: the ordered requests, what the
 * site returned or threw, and the console lines.
 */

/** The day the recorded runs take place: the date of a channel's last post is part of them. */
const NOW = vi.hoisted(() => Date.UTC(2026, 11, 28, 12));

// The seed ranking's Telegram search, with a fixed set of channels.
vi.mock('../src/server/telegram.js', () => {
  // Days since the last post, by title: today unless named here. None is silent.
  const quiet: Record<string, number> = { 'ML Daily': 1, Papers: 3 };
  const channel = (n: number, username: string, title: string, participants: number) => ({
    tgId: String(n),
    username,
    title,
    participants,
    verified: false,
    about: null,
    entity: null,
  });
  const found: Record<string, ReturnType<typeof channel>[]> = {
    'ai news': [channel(1, 'ai_hub', 'AI Hub', 90000), channel(2, 'ml_daily', 'ML Daily', 40000), channel(3, 'memes_ai', 'AI Memes', 120000)],
    'machine learning': [channel(2, 'ml_daily', 'ML Daily', 40000), channel(4, 'papers_ru', 'Papers', 15000), channel(5, 'tiny_lab', 'Tiny Lab', 900), channel(6, 'no_name', 'Private', 5000)],
  };
  return {
    searchChannels: vi.fn(async (query: string) => found[query] ?? []),
    status: vi.fn(async () => ({ hasCredentials: true, authorized: true, user: null, pendingAuth: false })),
    fetchPosts: vi.fn(async (ch: { title: string }) =>
      Object.assign([{ text: `Latest post of ${ch.title}`, date: NOW / 1000 - (quiet[ch.title] ?? 0) * 86400 }], { reach: 'cut' as const }),
    ),
    describeChannel: vi.fn(async (ch: { title: string }) => ({ ...ch, about: `About ${ch.title}` })),
    toCandidate: (ch: { tgId: string; username: string | null; title: string; participants: number | null; verified: boolean; about: string | null }) => ({
      tgId: ch.tgId,
      username: ch.username,
      title: ch.title,
      participants: ch.participants,
      verified: ch.verified,
      about: ch.about,
    }),
  };
});

const { loadConfig } = await import('../src/server/config.js');
const planner = await import('../src/server/planner.js');
const interview = await import('../src/server/interview.js');
const { readParts } = await import('../src/server/readers/read.js');
const { DIGEST_INSTRUCTIONS, digestTask } = await import('../src/server/pipeline/digestTask.js');
const { writeDigest, normalizeDoc } = await import('../src/server/pipeline/writer.js');

beforeEach(() => {
  // Only the date: the repeated requests to the model wait on real timers.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  loadConfig();
});

function suite(site: string, cases: MatrixCase[], call: () => Promise<unknown>) {
  describe(site, () => {
    for (const c of cases) {
      it(c.name, async () => {
        expectGolden(site, c.name, await runCase(c.replies, call));
      });
    }
  });
}

// ------------------------------------------------------------------ lookup

suite(
  'lookup',
  matrix({
    valid: JSON.stringify({ keywords: ['ai news', 'machine learning'], factSheet: 'AI news channels cover model releases and research.' }),
    schemaBreak: JSON.stringify({ keywords: 'nope', factSheet: 7 }),
  }),
  () => planner.lookupBubble('A bubble of AI and machine learning news channels in Russian'),
);

// ------------------------------------------------------------------ round

const roundDescription = 'A bubble of AI and machine learning news channels in Russian';
const roundLookup = {
  keywords: ['ai news', 'machine learning'],
  factSheet: 'AI news channels cover model releases and research.',
  sources: [],
  channels: [{ tgId: '1', username: 'ai_hub', title: 'AI Hub', participants: 90000, verified: false, about: null, excerpts: ['A new model was released today.'], lastPost: null, silent: false }],
  searchCount: 0,
  costUsd: 0,
  warnings: [],
  model: 'oracle/model-a',
};
const roundQuestion = (id: string, target: QuestionTarget, recommended: string) => ({ id, question: `Question ${id}?`, kind: 'text' as const, recommended, target });

suite(
  'round',
  matrix({
    valid: JSON.stringify({
      questions: [roundQuestion('lang', 'settings.language', 'en'), roundQuestion('cov', 'brief.coverage', 'releases; research')],
    }),
    schemaBreak: JSON.stringify({ questions: [{ id: 'depth', question: 'How deep?', recommended: '1', target: 'settings.depth' }] }),
  }),
  () => interview.runInterviewRound({ description: roundDescription, lookup: roundLookup, rounds: [], action: 'next' }),
);

// ------------------------------------------------------------------ summary

suite(
  'summary',
  matrix({
    valid: JSON.stringify({
      language: 'en',
      topicStatement: 'Releases and research in applied AI.',
      coverage: ['Model releases', 'Research'],
      sections: ['What happened', 'Research', 'Outlook'],
      filterRules: ['Drop posts that are advertising.'],
      sourceNote: 'The channels are independent analysts.',
      keywords: ['ai news'],
    }),
    schemaBreak: JSON.stringify({ language: 'klingon', topicStatement: '', sections: [] }),
  }),
  () =>
    interview.runInterviewRound({
      description: roundDescription,
      lookup: roundLookup,
      rounds: [
        {
          questions: [roundQuestion('cov', 'brief.coverage', 'releases; research')],
          answers: [{ questionId: 'cov', question: 'Question cov?', answer: 'releases; research', round: 1, how: 'recommended', target: 'brief.coverage' }],
          note: 'No crypto.',
        },
      ],
      action: 'good_enough',
    }),
);

// A non-English description: the request tells the planner to phrase the language question in it.
const spanishLookup = { ...roundLookup, factSheet: 'Canales de noticias sobre inteligencia artificial.', channels: [{ ...roundLookup.channels[0]!, excerpts: ['Hoy se lanzó un nuevo modelo de lenguaje para el mercado.'] }] };
suite(
  'round-localized',
  matrix({
    valid: JSON.stringify({
      questions: [{ ...roundQuestion('lang', 'settings.language', 'es'), question: '¿En qué idioma debe escribirse el resumen?', kind: 'choice' }, roundQuestion('cov', 'brief.coverage', 'modelos; investigación')],
    }),
    schemaBreak: JSON.stringify({ questions: [{ id: 'depth', question: '¿Cuán profundo?', recommended: '1', target: 'settings.depth' }] }),
  }).filter((c) => ['valid-json', 'schema-break'].includes(c.name)),
  () => interview.runInterviewRound({ description: 'Canales de noticias sobre inteligencia artificial y aprendizaje automático', lookup: spanishLookup, rounds: [], action: 'next' }),
);

// A correction sent with the user's edited summary starts from it.
suite(
  'summary-correction',
  matrix({
    valid: JSON.stringify({
      language: 'en',
      topicStatement: 'My edited statement.',
      coverage: ['Chips', 'Models'],
      sections: ['Chips', 'Models', 'Outlook'],
      filterRules: ['Drop posts that are advertising.'],
      sourceNote: 'My note.',
      keywords: ['ai news'],
    }),
    schemaBreak: JSON.stringify({ language: 'klingon' }),
  }).filter((c) => ['valid-json', 'schema-break'].includes(c.name)),
  () =>
    interview.runInterviewRound({
      description: roundDescription,
      lookup: roundLookup,
      rounds: [],
      action: 'correct',
      correction: 'Add models.',
      summary: {
        language: 'en',
        topicStatement: 'My edited statement.',
        coverage: ['Chips'],
        sections: ['Chips', 'Models', 'Outlook'],
        filterRules: ['Drop posts that are advertising.'],
        sourceNote: 'My note.',
        keywords: ['ai news'],
      },
    }),
);

// The follow-up paths (#52): an unclear own language answer and an over-long coverage lead the next round.
suite(
  'round-followup',
  matrix({
    valid: JSON.stringify({ questions: [roundQuestion('sections', 'brief.sections', 'releases; research')] }),
    schemaBreak: JSON.stringify({ questions: [{ id: 'depth', question: 'How deep?', recommended: '1', target: 'settings.depth' }] }),
  }),
  () =>
    interview.runInterviewRound({
      description: roundDescription,
      lookup: roundLookup,
      rounds: [
        {
          questions: [roundQuestion('lang', 'settings.language', 'ru'), roundQuestion('cov', 'brief.coverage', 'a')],
          answers: [
            { questionId: 'lang', question: 'Question lang?', answer: 'Spanish and French', round: 1, how: 'own', target: 'settings.language' },
            { questionId: 'cov', question: 'Question cov?', answer: 'a\nb\nc\nd\ne\nf', round: 1, how: 'own', target: 'brief.coverage' },
          ],
          note: '',
        },
      ],
      action: 'next',
    }),
);

// The summary's fallback: the planner breaks, the summary is built from the answers (all coverage kept).
suite(
  'summary-fallback',
  [
    { name: 'schema-break', replies: [answer(JSON.stringify({ language: 'klingon', topicStatement: '', sections: [] }))] },
    { name: 'http-400', replies: [httpError(400, 'bad request from oracle')] },
  ],
  () =>
    interview.runInterviewRound({
      description: roundDescription,
      lookup: roundLookup,
      rounds: [
        {
          questions: [roundQuestion('cov', 'brief.coverage', 'a'), roundQuestion('f', 'brief.filterRules', 'ads')],
          answers: [
            { questionId: 'cov', question: 'Question cov?', answer: 'a\nb\nc\nd\ne\nf', round: 1, how: 'own', target: 'brief.coverage' },
            { questionId: 'f', question: 'Question f?', answer: 'ads\nmemes', round: 1, how: 'own', target: 'brief.filterRules' },
          ],
          note: '',
        },
      ],
      action: 'good_enough',
    }),
);

// ------------------------------------------------------------------ seed ranking

suite(
  'seeds',
  matrix({
    valid: JSON.stringify({
      picks: [
        { username: '@ai_hub', recommended: true, reason: 'Large hub.' },
        { username: 'ml_daily', recommended: true, reason: 'Active.' },
        { username: 'papers_ru', recommended: true, reason: 'Research.' },
        { username: 'tiny_lab', recommended: true, reason: 'Niche.' },
        { username: 'memes_ai', recommended: false, reason: 'Off-topic.' },
      ],
    }),
    schemaBreak: JSON.stringify({ picks: 'nope' }),
  }),
  () =>
    planner.suggestSeeds({
      description: 'AI and machine learning news',
      topicStatement: 'Releases and research in applied AI.',
      keywords: ['ai news', 'machine learning'],
    }),
);

// ------------------------------------------------------------------ reader of a digest

const readerPosts = [0, 1, 2].map((i) => ({
  postId: i + 1,
  channelTgId: '1',
  msgId: i + 1,
  channel: `Channel ${i}`,
  date: 1741953600 + i * 60,
  text: `Post number ${i} about a model release with some detail.`,
}));

const readerTask = digestTask({
  model: 'oracle/model-a',
  temperature: 0.1,
  reasoningEffort: null,
  instructions: DIGEST_INSTRUCTIONS,
  topicStatement: 'Applied AI',
  coverage: [],
  filterRules: ['memes'],
});

suite(
  'reader',
  matrix({
    valid: JSON.stringify({
      items: [
        { post: 1, gist: 'A release.', topic: 'release', importance: 4 },
        { post: 2, gist: 'Banter.', topic: 'chat', importance: 1 },
      ],
    }),
    // A bare scalar: there is no list of items in it.
    schemaBreak: '42',
  }),
  async () => {
    const charged: unknown[] = [];
    const parts: unknown[] = [];
    const out = await readParts([readerPosts], readerTask, 1, {
      cancelled: () => false,
      charge: (usage) => charged.push(usage),
      sentAgain: () => {},
      done: (result) => parts.push(result),
    });
    return { ...out, parts, charged };
  },
);

// ------------------------------------------------------------------ writer

const writerPosts = [0, 1].map((i) => ({
  key: `wpost-${i}`,
  channel: `Channel ${i}`,
  username: `chan${i}`,
  date: 1741953600 + i * 60,
  views: 500 * (i + 1),
  importance: 4,
  gist: `Gist ${i}`,
  text: `The full text of post ${i}.`,
}));

const writerInput = {
  projectName: 'AI bubble',
  topic: 'Applied AI',
  coverage: ['Model releases', 'Research'],
  sections: ['What happened', 'Outlook'],
  sourceNote: 'The channels are independent analysts.',
  language: 'en',
  windowFrom: '2025-03-13 12:00 UTC',
  windowTo: '2025-03-14 12:00 UTC',
  channels: [{ title: 'Channel 0', username: 'chan0', participants: 1000 }],
  posts: writerPosts,
};

const validDoc = {
  title: 'AI this week',
  subtitle: 'A short briefing',
  summary: 'A model was released and a paper appeared.',
  themes: ['releases'],
  sections: [
    {
      id: 'what_happened',
      heading: 'What happened',
      blocks: [
        { type: 'paragraph', text: 'A model shipped.' },
        { type: 'bullets', items: ['one', 'two'] },
        { type: 'quote', text: 'verbatim', postId: 'q0' },
      ],
    },
  ],
  notable: [{ postId: 'q1', why: 'It matters.' }],
};

// Survives normalizeDoc (it only reshapes) and is rejected by the document schema: title and
// summary too short, and eight sections whose blocks normalise to nothing (ten issues).
const unrescuable = {
  title: 'x',
  summary: 'short',
  sections: Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, heading: `H${i}`, blocks: [{ type: 'paragraph', text: '' }] })),
};

const callWriter = () => writeDigest(writerInput);
const invalidJson = answer('{"title": [broken');
const validAnswer = (usage = { prompt: 700, completion: 90, cost: 0.01 }, model = 'oracle/model-b') => answer(JSON.stringify(validDoc), usage, model);

suite('writer', matrix({ valid: JSON.stringify(validDoc), schemaBreak: JSON.stringify(unrescuable) }), callWriter);

const sequences: { name: string; replies: Reply[] }[] = [
  {
    name: 'seq-invalid-then-valid',
    replies: [answer('{"title": [broken', { prompt: 600, completion: 20, cost: 0.003 }, 'oracle/model-a'), validAnswer()],
  },
  { name: 'seq-invalid-then-invalid', replies: [invalidJson, answer('not json at all')] },
  { name: 'seq-invalid-then-http-400', replies: [invalidJson, httpError(400, 'bad request from oracle')] },
  { name: 'seq-schema-then-schema', replies: [answer(JSON.stringify(unrescuable)), answer(JSON.stringify(unrescuable))] },
  { name: 'seq-empty-three-times', replies: [emptyAnswer(), emptyAnswer(), emptyAnswer()] },
];

describe('writer sequences', () => {
  for (const s of sequences) {
    it(s.name, async () => {
      expectGolden('writer', s.name, await runCase(s.replies, callWriter));
    });
  }

  it('the invalid-then-valid sequence is repaired, with two requests and the correction prompt', async () => {
    const run = await runCase(sequences[0]!.replies, callWriter);
    expect(run.requests).toHaveLength(2);
    const second = (run.requests[1]!.body as { messages: { role: string; content: string }[] }).messages.at(-1)!.content;
    expect(second.endsWith('Return corrected JSON only.')).toBe(true);
    expect(run.outcome).toMatchObject({ returned: { repaired: true, model: 'oracle/model-b' } });
  });

  it('the schema-breaking reply survives normalizeDoc and is still rejected by the schema', async () => {
    const normalised = normalizeDoc(unrescuable) as { title: string; summary: string; sections: { blocks: unknown[] }[] };
    // Normalisation keeps the shape: the short strings stay, and every section loses its empty block.
    expect(normalised.title).toBe('x');
    expect(normalised.summary).toBe('short');
    expect(normalised.sections).toHaveLength(8);
    expect(normalised.sections.every((s) => s.blocks.length === 0)).toBe(true);
    // The schema (not exported) then rejects it: writeDigest, which normalises first, throws.
    const run = await runCase([answer(JSON.stringify(unrescuable))], callWriter);
    expect(run.outcome).toMatchObject({ threw: expect.stringContaining('did not return a valid digest document (title:') });
    expect((run.outcome as { threw: string }).threw).toContain('sections.0.blocks');
  });
});
