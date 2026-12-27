import { beforeEach, describe, expect, it } from 'vitest';
import { getConfig } from '../src/server/config.js';
import { Prefilter, detectScript, prefilterRules } from '../src/server/filter/prefilter.js';
import { hamming, normalizeText, simhash } from '../src/shared/sameText.js';
import type { NewPost } from '../src/server/db.js';

function post(over: Partial<NewPost> = {}): NewPost {
  return {
    channelTgId: '1',
    msgId: 1,
    date: Math.floor(Date.now() / 1000),
    text: '',
    views: 100,
    forwards: 0,
    isForward: false,
    hasMedia: false,
    links: [],
    ...over,
  };
}

describe('normalizeText', () => {
  it('lowercases, strips urls and punctuation', () => {
    expect(normalizeText('Hello, WORLD! https://t.me/x —  test')).toBe('hello world test');
  });
});

describe('detectScript', () => {
  it('detects cyrillic and latin', () => {
    expect(detectScript('Центробанк повысил ставку до 21 процента')).toBe('cyrillic');
    expect(detectScript('The central bank raised the rate to 21 percent')).toBe('latin');
  });

  it('returns other for mixed or tiny input', () => {
    expect(detectScript('21%')).toBe('other');
  });
});

describe('simhash', () => {
  it('is stable for identical text and close for near-duplicates', () => {
    const a = simhash(normalizeText('Telegram announced a new paid feature for channel owners today'));
    const b = simhash(normalizeText('Telegram announced a new paid feature for channel owners today'));
    const c = simhash(normalizeText('Telegram announced a new paid feature for channel owners this week'));
    const d = simhash(normalizeText('A completely unrelated post about cooking pasta in the oven'));
    expect(hamming(a, b)).toBe(0);
    // 13 of 64 bits differ: similarity 0.80, above the configured 0.78 threshold
    expect(hamming(a, c)).toBeLessThanOrEqual(14);
    expect(hamming(a, d)).toBeGreaterThan(14);
  });
});

describe('Prefilter', () => {
  let pf: Prefilter;
  beforeEach(() => {
    pf = new Prefilter();
  });

  const long = 'The central bank raised the key rate to 21 percent and signalled a pause in tightening.';

  it('keeps a substantive post', () => {
    const [result] = pf.apply([post({ text: long })]);
    expect(result?.verdict).toEqual({ keep: true, reason: null });
  });

  it('drops short, link-only and emoji-only posts', () => {
    const results = pf.apply([
      post({ msgId: 1, text: 'ok' }),
      post({ msgId: 2, text: 'https://example.com/very-long-link-only-post' }),
      post({ msgId: 3, text: '🔥🔥🔥🔥🔥🔥🔥🔥' }),
      post({ msgId: 4, text: 'Read this https://example.com/x' }),
      post({ msgId: 5, text: '   ' }),
    ]);
    expect(results.map((r) => r.verdict.reason)).toEqual([
      'too_short',
      'link_only',
      'emoji_or_punctuation_only',
      'link_only',
      'no_text',
    ]);
  });

  it('drops posts matching an ad pattern', () => {
    const [result] = pf.apply([
      post({ text: 'Розыгрыш среди подписчиков! Подпишись на канал и получи приз, розыгрыш уже сегодня.' }),
    ]);
    expect(result?.verdict).toEqual({ keep: false, reason: 'ad_pattern' });
  });

  it('drops forwards only when configured to', () => {
    const forward = post({ text: long, isForward: true });
    const verdict = (dropForwards: boolean) => new Prefilter({ ...prefilterRules(getConfig()), dropForwards }).apply([forward])[0]?.verdict;
    expect(verdict(true)).toEqual({ keep: false, reason: 'forward' });
    expect(verdict(false)).toEqual({ keep: true, reason: null });
  });

  it('drops exact and near duplicates, preferring the original over the forward', () => {
    const base = 'Telegram announced a new paid feature for channel owners today';
    const original = post({ msgId: 10, text: base, views: 900 });
    const forward = post({ msgId: 11, text: base, views: 900, isForward: true });
    const near = post({ msgId: 12, text: 'Telegram announced a new paid feature for channel owners this week', views: 50 });
    const results = pf.apply([forward, original, near]);
    const byId = new Map(results.map((r) => [r.post.msgId, r.verdict]));
    expect(byId.get(10)).toEqual({ keep: true, reason: null });
    expect(byId.get(11)?.reason).toBe('duplicate');
    expect(byId.get(12)?.reason).toBe('near_duplicate');
  });

  it('keeps a post that adds real content to the same story', () => {
    const base = 'Telegram announced a new paid feature for channel owners today';
    const original = post({ msgId: 10, text: base });
    const extended = post({
      msgId: 11,
      text: `${base}. Update: the feature rolls out to channels above 10 000 subscribers and costs 4.99 per month.`,
    });
    const byId = new Map(pf.apply([original, extended]).map((r) => [r.post.msgId, r.verdict]));
    expect(byId.get(10)?.keep).toBe(true);
    expect(byId.get(11)?.keep).toBe(true);
  });

  it('learns duplicates across calls within a run', () => {
    expect(pf.apply([post({ msgId: 1, text: long })])[0]?.verdict.keep).toBe(true);
    expect(pf.apply([post({ msgId: 2, text: long })])[0]?.verdict.reason).toBe('duplicate');
  });
});
