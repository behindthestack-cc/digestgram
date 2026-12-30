import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ScopeCheckCard } from '../src/client/scopeCheck/ScopeCheckCard.js';
import { ScopeCheckDetails } from '../src/client/scopeCheck/ScopeCheckPage.js';
import { wantsAgain } from '../src/client/scopeCheck/words.js';
import { StartButton } from '../src/client/scopeCheck/ScopeCheckSection.js';
import type { ScopeCheckView, ScopeMeasurement, ScopeResult } from '../src/shared/scopeCheck.js';

/** The pages of a scope check (#145). */

const group = (posts: number, asked: number, matching: number, low: number, high: number) => ({ posts, asked, answered: asked, matching, refused: 0, point: (posts * matching) / asked, low, high });

function view(results: ScopeResult[], extra: Partial<ScopeCheckView> = {}, m: Partial<ScopeMeasurement> = {}): ScopeCheckView {
  return {
    id: 'chk_1', runId: 'run_1', selectionId: 'sel_1', status: 'done', about: 'question', error: null, question: 'Who speaks about the wall?', columns: [],
    postQuestion: 'Would this post help to answer the question “Who speaks about the wall?”?', ownQuestion: false, seed: 7, model: 'jev-x', wording: 1,
    limits: { fitsShare: 0.8, mayMissShare: 0.5, tooLittle: 20 }, costUsd: 0.012, createdAt: '2026-12-24T10:00:00Z',
    notSampled: { total: 12, nearDuplicates: 8, noText: 1, other: 3 }, smaller: false, asked: 1200, answered: 1200, larger: null, search: null, examples: [], reading: null,
    measurement: { state: 'measured', selected: group(360, 300, 180, 200, 230), leftOut: group(5000, 1200, 50, 160, 260), share: { low: 0.44, high: 0.59, point: 0.5 }, results, ...m },
    ...extra,
  };
}

const card = (check: ScopeCheckView, matches = true) => renderToStaticMarkup(<ScopeCheckCard check={check} matches={matches} cancelling={false} onCancel={() => {}} />);
const details = (check: ScopeCheckView) =>
  renderToStaticMarkup(<ScopeCheckDetails check={check} busy={false} error={null} cancelling={false} onStart={() => {}} onCancel={() => {}} posts={false} />);

describe('the card on the form', () => {
  it.each([
    ['fits', 'The question fits this selection.'],
    ['may_miss', 'may miss some posts that matter'],
    ['other', 'made for something else'],
    ['too_little', 'The collection has too little on this'],
  ] as const)('says %s in one sentence, with one sentence of numbers and a link', (result, words) => {
    const html = card(view([result]));
    expect(html).toContain(words);
    expect(html).toContain('posts that matter were left out');
    expect(html).toContain('href="#/scope-check/chk_1"');
  });

  it('leads with the range when it does not know', () => {
    expect(card(view(['fits', 'may_miss']))).toContain('Between 44% and 59% of the posts that matter are in the selection. So either');
    expect(card(view(['may_miss', 'other']))).toContain('This selection misses posts that matter. Between 44% and 59% of them are in it.');
  });

  it('says one line while it runs, a note when it failed, and when the question changed', () => {
    expect(card(view(['fits'], { status: 'running', answered: 40 }))).toContain('40 of 1,200 posts answered');
    expect(card(view([], { status: 'failed', error: 'Jev couldn’t be asked.' }))).toContain('The check failed: Jev couldn’t be asked.');
    expect(card(view(['fits']), false)).toContain('The last check was of an earlier question.');
    expect(card(view(['fits']), false)).not.toContain('fits');
    expect(card(view([], { status: 'running' }), false)).toContain('Checking your earlier question');
  });

  it('says what the check cost, as a digest and an answer do, also when it failed', () => {
    expect(card(view(['fits']))).toContain('The check cost $0.01.');
    expect(card(view([], { status: 'failed', error: 'The server stopped during this run.' }))).toContain('The check cost $0.01.');
    expect(card(view([], { status: 'cancelled', costUsd: 0 }))).not.toContain('The check cost');
    // On the Claude subscription alone it cost no dollar, and is said all the same.
    expect(card(view([], { status: 'cancelled', costUsd: 0, subscriptionTokens: 1500 }))).toContain('The check cost 1,500 tokens on your Claude subscription.');
  });

  it('says so when each post was asked a sentence of the user’s own', () => {
    const own = 'Is this post about the sea?';
    expect(card(view(['fits'], { ownQuestion: true, postQuestion: own }))).toContain(`a sentence you wrote: <bdi>${own}</bdi>`);
    expect(card(view(['fits']))).not.toContain('a sentence you wrote');
  });

  it('stays short when all is well, and says of a model’s counts only what isn’t in the range', () => {
    const examples = [{ postId: 'p1', channel: 'Alpha', date: 1_700_000_000, url: null, parts: [{ text: 'An example.', mark: false }], cutBefore: false, cutAfter: false, second: true }] as never;
    const reading = { model: 'm', read: 40, planned: 40, note: null, limited: false, costKnown: true, underPosts: 0, underRead: 0 };
    expect(card(view(['fits'], { examples, reading }))).not.toContain('An example.');
    expect(card(view(['may_miss'], { examples, reading }))).toContain('An example.');
    expect(card(view(['may_miss'], { reading }))).not.toContain('a third too high');
  });

  it('promises a larger sample only where one is offered', () => {
    expect(card(view(['fits', 'may_miss'], { larger: { selected: 360, leftOut: 3000, all: false, costUsd: 0.06 } }))).toContain('and a larger sample');
    expect(card(view([], {}, { state: 'not_measured', share: null }))).not.toContain('larger sample');
  });
});

describe('the page of a check', () => {
  it('says each group’s number once, and shows no counts of a search that didn’t finish', () => {
    const all = { selected: group(360, 360, 180, 160, 200), leftOut: group(100, 100, 5, 4, 8) };
    const html = details(view(['fits'], {}, all));
    expect(html).not.toContain('of them match');
    const search = { words: [], commonToo: [], found: 32, answered: 0, note: null } as never;
    expect(details(view([], { status: 'failed', search }, { state: 'not_measured' }))).not.toContain('hold a word');
  });
});

describe('a larger sample on the Claude subscription', () => {
  it('says before the start its tokens and how many posts the second model reads at most', () => {
    const html = details(view(['fits', 'may_miss'], { larger: { selected: 360, leftOut: 3000, all: false, costUsd: 0.06, tokens: 912_000, readsUpTo: 300 } }));
    expect(html).toContain('at most $0.06 · about 910,000 tokens on your Claude subscription');
    expect(html).toContain('The second model reads at most 300 posts.');
  });
});

describe('a check that a larger sample wouldn’t settle', () => {
  const sentence = 'A larger sample wouldn’t settle it: the second model is too often wrong about posts like these.';
  const reading = { model: 'm', read: 40, planned: 40, note: null, limited: false, costKnown: true, underPosts: 0, underRead: 0 };

  it('says so on its page, and offers none', () => {
    const html = details(view(['fits', 'may_miss', 'other'], { reading, moreWontSettle: true }, { read: 40 }));
    expect(html).toContain(sentence);
    expect(html).not.toContain('A larger sample would probably');
    expect(details(view(['fits', 'may_miss', 'other'], { reading }))).not.toContain(sentence);
  });
});

describe('a check that can’t tell', () => {
  const sentence = 'This left-out post looks as if it matters; read it yourself';
  const reading = { model: 'm', read: 40, planned: 40, note: null, limited: false, costKnown: true, underPosts: 0, underRead: 0 };
  const post = { postId: 'p1', channel: 'Alpha', date: 1_700_000_000, url: null, parts: [{ text: 'An example.', mark: false }], cutBefore: false, cutAfter: false };
  const nothing = { share: { low: 0, high: 1, point: null } };

  for (const [name, show, about] of [
    ['the form of a question', card, 'question'],
    ['the page of a question’s check', details, 'question'],
    ['the page of a digest’s check', details, 'criteria'],
  ] as const) {
    it(`gives no share on ${name}, and leads from the result to the posts`, () => {
      const open = (examples: unknown[]) => show(view(['fits', 'may_miss', 'other'], { about, reading, examples: examples as never }, { ...nothing, read: 40 }));
      const html = open([{ ...post, second: true }]);
      expect(html).toContain('This check can’t tell whether');
      expect(html).not.toMatch(/\d+% (and|of)|somewhere between/);
      // Once, right above the posts, and nothing of how it was worked out before them.
      expect(html.split(sentence)).toHaveLength(2);
      expect(html.indexOf('This check can’t tell')).toBeLessThan(html.indexOf(sentence));
      expect(html.indexOf('posts that matter were left out')).toBeLessThan(html.indexOf(sentence));
      expect(html.indexOf('An example.')).toBeGreaterThan(html.indexOf(sentence));
      for (const later of ['about 9 of 10 checks', 'A second model read 40']) if (html.includes(later)) expect(html.indexOf(later)).toBeGreaterThan(html.indexOf('An example.'));
      expect(html).not.toContain('confirmed');
      expect(open([])).not.toContain(sentence);
      expect(open([post])).not.toContain(sentence);
    });
  }
});

describe('the button', () => {
  it('names the cost before anything is asked', () => {
    const html = renderToStaticMarkup(<StartButton estimate={{ costUsd: 0.012 } as never} again={false} busy={false} onStart={() => {}} />);
    expect(html).toContain('Check whether this question fits the selection · about $0.01');
  });
});

describe('the details page', () => {
  it('offers the check again where the second model couldn’t be asked, as a digest’s does, and not after a reading', () => {
    const reading = { model: 'test/reader', read: 0, planned: 90, note: 'failed' as const, why: 'the OpenRouter account has no credit', limited: false, costKnown: true, underPosts: 0, underRead: 0 };
    const larger = { selected: 360, leftOut: 3000, all: false, costUsd: 0.06 };
    expect(details(view(['fits', 'may_miss'], { reading }))).toContain('Check again');
    expect(details(view(['fits', 'may_miss'], { reading, larger }))).toContain('Check again');
    expect(wantsAgain(view(['fits', 'may_miss'], { reading }))).toBe(true);
    // Stopped halfway: again while the check's limit leaves something to spend.
    const stopped = { ...reading, read: 30, note: 'stopped' as const };
    expect(details(view(['fits', 'may_miss'], { reading: { ...stopped, leftUsd: 0.02 } }))).toContain('Check again');
    expect(details(view(['fits', 'may_miss'], { reading: { ...stopped, leftUsd: 0 } }))).not.toContain('Check again');
    expect(details(view(['fits', 'may_miss'], { reading: { ...reading, read: 90, note: null } }))).not.toContain('Check again');
    expect(details(view(['fits', 'may_miss'], { about: 'criteria', reading }))).not.toContain('Check again');
  });

  it('gives no estimate for a check that was not measured', () => {
    expect(details(view([], {}, { state: 'not_measured', share: null }))).not.toContain('Posts that matter');
  });

  it('shows both groups, what was not sampled, the range once, the question and the larger sample with its cost', () => {
    const html = details(view(['may_miss', 'other'], { larger: { selected: 360, leftOut: 3000, all: false, costUsd: 0.06 } }));
    for (const words of ['Selected posts', 'Left-out posts', '8 near-duplicates', '1 post without text', 'about 9 of 10 checks', 'Ask 360 selected and 3,000 left-out posts', 'Seed 7']) {
      expect(html).toContain(words);
    }
    expect(html.match(/about 9 of 10 checks/g)).toHaveLength(1);
    expect(html).not.toMatch(/hypergeometric|confidence interval/i);
  });

  it('says when only asking all would tell, and when the samples were smaller', () => {
    const html = details(view(['fits', 'may_miss'], { smaller: true, larger: { selected: 360, leftOut: 5000, all: true, costUsd: null } }));
    expect(html).toContain('Only asking every left-out post would tell');
    expect(html).toContain('cost unknown');
    expect(html).toContain('The samples are smaller than usual');
  });
});

describe('the search on the pages (#146)', () => {
  const example = (n: number) => ({ postId: n, channel: `Channel ${n}`, date: 1_766_000_000, url: `https://t.me/c/${n}`, probability: 0.9, second: false, parts: [{ text: 'وصلت ', mark: false }, { text: 'كشتي', mark: true }, { text: ' <b>', mark: false }], cutBefore: true, cutAfter: false });
  const search = {
    words: [
      { word: 'kestrel', suggested: true, selected: 0, leftOut: 6, dropped: 1, tooCommon: false },
      { word: 'Statement', suggested: false, selected: 20, leftOut: 58, dropped: 0, tooCommon: true },
    ],
    commonToo: [], note: null, found: 6, answered: 5,
  };
  const found = view(['may_miss'], { search, examples: [1, 2, 3, 4].map(example) });

  it('shows three examples on the card, with the word marked, the text escaped and in its own direction', () => {
    const html = card(found);
    expect(html.match(/<mark/g)).toHaveLength(3);
    expect(html).toContain('dir="auto"');
    expect(html).toContain('&lt;b&gt;');
    expect(html).toContain('href="https://t.me/c/1"');
    expect(html).not.toContain('Channel 4');
    expect(card(found, false)).not.toContain('<mark');
  });

  it('says of the matching posts whose word it is, also where a person answered (#167)', () => {
    expect(details(found)).toContain('In all, the models say that ');
    const judged = details({ ...found, measurement: { ...found.measurement, judged: 2 } });
    expect(judged).toContain('In all, by the models and the answers given by hand, ');
    expect(judged).not.toContain('the models say that');
  });

  it('shows all examples on the details page and each word with its counts, whose it is and whether it is too common', () => {
    const html = details(found);
    expect(html.match(/<mark/g)).toHaveLength(4);
    for (const words of ['kestrel', 'suggested', 'yours', '0 selected · 6 left out · 1 dropped', 'Too common', 'Search it anyway', 'one word or part of a word on each line', '6 left-out posts hold a word; Jev read 5 of them']) {
      expect(html).toContain(words);
    }
  });

  it('gives only the range in the group where the search knows of more than the sample gives', () => {
    const leftOut = { ...group(5500, 1200, 0, 2, 12), known: 6, missed: false };
    const html = details(view(['other'], { search, examples: [] }, { leftOut })).replace(/<!-- -->/g, '');
    expect(html).toContain('Jev says 0 of them match. Posts that matter: between 2 and 12.');
  });

  it('says in one sentence why there was no search', () => {
    const none = view(['fits'], { search: { words: [], commonToo: [], note: 'The model suggested no usable search words, so the check went without the search.', found: 0, answered: 0 } });
    expect(card(none)).toContain('went without the search');
    expect(details(none)).toContain('went without the search');
  });
});

describe('the page of a check of a selection’s criteria', () => {
  const criteria = { about: 'criteria' as const, question: 'harbour life', postQuestion: 'harbour life Covered: walls.' };

  it('speaks of the criteria and offers nothing that would ask them as a question', () => {
    const html = details(view(['may_miss'], criteria));
    expect(html).toContain('Did the filter keep what its criteria ask for?');
    expect(html).toContain('The filter may have left out some posts that its criteria ask for.');
    expect(html).toContain('harbour life Covered: walls.');
    expect(html).not.toContain('Back to the question');
    expect(html).not.toContain('The question each post was asked');
    expect(html).not.toContain('Does this question fit');
  });

  it('offers no other check where it failed', () => {
    expect(details(view([], { ...criteria, status: 'failed', error: 'no key' }))).not.toContain('Check again');
  });
});

describe('a question of only the posts with comments', () => {
  const SENTENCE = 'This is about all posts of the selection, also where a question reads only those with comments.';
  const onCard = (check: ScopeCheckView, matches = true) =>
    renderToStaticMarkup(<ScopeCheckCard check={check} matches={matches} cancelling={false} onCancel={() => {}} onlyCommented />);

  it('is told on the form that the check is about all posts, once and beside a result', () => {
    expect(onCard(view(['fits'])).split(SENTENCE)).toHaveLength(2);
    expect(card(view(['fits']))).not.toContain(SENTENCE);
    expect(onCard(view([], { status: 'failed', error: 'x' }))).not.toContain(SENTENCE);
    expect(onCard(view(['fits']), false)).not.toContain(SENTENCE);
  });

  it('is told the same on the check’s page, which many questions can lead to and so says it of any', () => {
    expect(details(view(['fits'])).split(SENTENCE)).toHaveLength(2);
    expect(details(view([], { status: 'failed', error: 'x' }))).not.toContain(SENTENCE);
    expect(onCard(view(['fits']))).toContain('href="#/scope-check/chk_1"');
  });
});
