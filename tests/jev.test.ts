import { describe, expect, it } from 'vitest';
import { applyThresholds, DROPPED_KINDS, judgeAgain, buildBatches, buildRequest, parseAnswers, type JevInput } from '../src/server/pipeline/jev.js';
import { topicForProject } from '../src/server/pipeline/brief.js';
import { extractJson } from '../src/server/llm.js';

const topic = { topicStatement: 'Russian central bank policy and the rouble', coverage: [], filterRules: ['memes'] };

function inputs(n: number, chars = 100): JevInput[] {
  return Array.from({ length: n }, (_, i) => ({
    key: `chan:${i + 1}`,
    channel: 'Channel',
    text: 'x'.repeat(chars),
  }));
}

describe('buildBatches', () => {
  it('splits on the post-count limit', () => {
    const batches = buildBatches(inputs(65));
    expect(batches.length).toBe(3);
    expect(batches[0]?.length).toBe(30);
    expect(batches[2]?.length).toBe(5);
  });

  it('splits on the character budget', () => {
    // Posts are capped at maxCharsPerPost (900), so 25 posts are 22 500 chars of text.
    const batches = buildBatches(inputs(25, 8000));
    expect(batches.every((b) => b.reduce((s, p) => s + Math.min(p.text.length, 900), 0) <= 18000)).toBe(true);
    expect(batches.length).toBe(2);
  });

  it('never produces an empty batch', () => {
    expect(buildBatches([])).toEqual([]);
    expect(buildBatches(inputs(1)).length).toBe(1);
  });
});

describe('buildRequest', () => {
  it('creates one question per post per dimension, keyed to the post', () => {
    const req = buildRequest(inputs(3), topic);
    expect(Object.keys(req.questions).sort()).toEqual([
      'kind_p0',
      'kind_p1',
      'kind_p2',
      'rel_p0',
      'rel_p1',
      'rel_p2',
      'sig_p0',
      'sig_p1',
      'sig_p2',
    ]);
    expect(req.index.get('p1')).toBe('chan:2');
    const state = req.state as { digest_topic: string; posts: { id: string }[] };
    expect(state.digest_topic).toBe(topic.topicStatement);
    expect(state.posts.map((p) => p.id)).toEqual(['p0', 'p1', 'p2']);
  });

  it('truncates long posts', () => {
    const req = buildRequest([{ key: 'a:1', channel: 'c', text: 'y'.repeat(5000) }], topic);
    const state = req.state as { posts: { text: string }[] };
    expect(state.posts[0]?.text.length).toBeLessThanOrEqual(900);
  });
});

describe('parseAnswers', () => {
  const req = buildRequest(inputs(4), topic);

  it('keeps relevant, high-signal posts', () => {
    const verdicts = parseAnswers(
      {
        rel_p0: { type: 'noul', noul: 0.9 },
        sig_p0: { type: 'score', score: 2.6 },
        kind_p0: { type: 'choice', choice: 'news' },
      },
      req,
    );
    expect(verdicts.get('chan:1')).toMatchObject({ keep: true, kind: 'news', reason: null });
    expect(verdicts.get('chan:1')?.signal).toBeCloseTo(2.6 / 3, 5);
  });

  it('drops off-topic, low-signal, promotional and refused posts', () => {
    const verdicts = parseAnswers(
      {
        rel_p0: { type: 'noul', noul: 0.2 },
        sig_p0: { type: 'score', score: 3 },
        rel_p1: { type: 'noul', noul: 0.95 },
        sig_p1: { type: 'score', score: 0.2 },
        rel_p2: { type: 'noul', noul: 0.95 },
        sig_p2: { type: 'score', score: 3 },
        kind_p2: { type: 'choice', choice: 'promotion' },
        rel_p3: { type: 'refusal' },
      },
      req,
    );
    expect(verdicts.get('chan:1')?.reason).toBe('jev_off_topic');
    expect(verdicts.get('chan:2')?.reason).toBe('jev_low_signal');
    expect(verdicts.get('chan:3')?.reason).toBe('jev_promotion');
    expect(verdicts.get('chan:4')?.reason).toBe('jev_refusal');
    expect([...verdicts.values()].every((v) => v.keep === false)).toBe(true);
  });
});

describe('applyThresholds', () => {
  const limits = { relevanceThreshold: 0.4, minSignal: 0.3, dropKinds: DROPPED_KINDS };
  const scores = { relevance: 0.4, signal: 0.3, kind: 'news' };

  it('keeps a post on both lines and names the first test a post fails', () => {
    expect(applyThresholds(scores, limits)).toEqual({ keep: true, reason: null });
    expect(applyThresholds({ relevance: 0.39, signal: 0, kind: 'promotion' }, limits)).toEqual({ keep: false, reason: 'jev_off_topic' });
    expect(applyThresholds({ ...scores, signal: 0.29, kind: 'promotion' }, limits)).toEqual({ keep: false, reason: 'jev_low_signal' });
    expect(applyThresholds({ ...scores, kind: 'promotion' }, limits)).toEqual({ keep: false, reason: 'jev_promotion' });
    expect(applyThresholds({ ...scores, kind: null }, limits)).toEqual({ keep: true, reason: null });
  });

  it('drops the kinds the limits name, and no others', () => {
    const promotion = { ...scores, kind: 'promotion' };
    expect(applyThresholds(promotion, { ...limits, dropKinds: [] })).toEqual({ keep: true, reason: null });
    expect(applyThresholds({ ...scores, kind: 'opinion' }, { ...limits, dropKinds: ['opinion'] })).toEqual({ keep: false, reason: 'jev_opinion' });
  });
});

describe('judgeAgain', () => {
  const limits = { relevanceThreshold: 0.3, minSignal: 0.3, dropKinds: DROPPED_KINDS };
  const verdict = { relevance: 0.35, signal: 0.5, kind: 'news', keep: false, reason: 'jev_off_topic' };

  it('judges a stored answer by other limits', () => {
    expect(judgeAgain(verdict, limits)).toEqual({ ...verdict, keep: true, reason: null });
    expect(judgeAgain(verdict, { ...limits, relevanceThreshold: 0.5 })).toEqual(verdict);
  });

  it('leaves a post without an answer as it is, whatever the limits', () => {
    for (const reason of ['jev_error', 'jev_refusal']) {
      const none = { relevance: 0, signal: 0, kind: null, keep: false, reason };
      expect(judgeAgain(none, { relevanceThreshold: 0, minSignal: 0, dropKinds: [] })).toEqual(none);
    }
  });
});

describe('extractJson', () => {
  it('parses fenced, prose-wrapped and plain JSON', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Sure! Here you go: {"a":[1,2]} — hope that helps')).toEqual({ a: [1, 2] });
    expect(extractJson('[{"id":"p0"}]')).toEqual([{ id: 'p0' }]);
  });

  it('is not confused by braces inside strings', () => {
    expect(extractJson('prefix {"text":"a } brace","n":1} suffix')).toEqual({ text: 'a } brace', n: 1 });
  });

  it('throws when there is no JSON at all', () => {
    expect(() => extractJson('no json here')).toThrow();
  });
});

describe('topicForProject', () => {
  it('prefers the trimmed topic statement, then the description, then a name fallback', () => {
    const brief = (b: object) => ({ name: 'Bub', brief: b as never });
    expect(topicForProject(brief({ topicStatement: ' TS ', description: 'D', exclusions: ['a', '', 'b'] }))).toEqual({
      topicStatement: 'TS',
      coverage: [],
      sections: [],
      filterRules: ['a', 'b'],
      sourceNote: '',
    });
    expect(topicForProject(brief({ topicStatement: ' ', description: ' D ' })).topicStatement).toBe('D');
    expect(topicForProject(brief({ description: '' })).topicStatement).toBe('Posts from the Telegram bubble "Bub"');
  });
});
