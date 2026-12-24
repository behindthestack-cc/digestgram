import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WalkTopicFields } from '../src/client/walkTopic/WalkTopicFields.js';
import { WalkTopicCostNote } from '../src/client/walkTopic/WalkTopicCostNote.js';
import { WalkTopicOffer } from '../src/client/walkTopic/WalkTopicOffer.js';
import { WalkTopicBeside } from '../src/client/walkTopic/WalkTopicBeside.js';
import { WalkTopicFunnelNote, funnelRows } from '../src/client/walkTopic/runWords.js';
import { emptyStats } from '../src/server/db/runs.js';

/** The walk topic on the pages (#92). */

const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const topic = { topicStatement: 'Life in the harbours', coverage: ['Ports'] };

describe('the walk topic fields', () => {
  it('are closed under a line that says when they help, each topic in a sentence', () => {
    const out = html(<WalkTopicFields value={{ topicStatement: '', coverage: [] }} onChange={() => {}} />);
    expect(out).toContain('<details');
    expect(out).not.toMatch(/<details[^>]* open/);
    expect(out).toContain('Walk a broader topic than you keep posts by');
    expect(out).toContain('decides which channels the walk goes to');
    expect(out).toContain('decide which posts are kept');
    expect(out).toContain('without your filter rules');
  });

  it('name the walk topic in the closed line once there is one', () => {
    const out = html(<WalkTopicFields value={topic} onChange={() => {}} />);
    expect(out).toMatch(/<summary[^>]*>.*Life in the harbours/);
  });

  it('say so when there is coverage without a topic', () => {
    expect(html(<WalkTopicFields value={{ topicStatement: '', coverage: ['Ports'] }} onChange={() => {}} />)).toContain('Say what the walk topic is');
  });
});

describe('what Run now adds', () => {
  const base = { model: 'typesafe/jev-1.16', posts: 1234, costUsd: 0.0421 };

  it('rests on the last run when there is one', () => {
    const out = html(<WalkTopicCostNote cost={{ ...base, basis: 'last_run', runAt: '2026-12-01T10:00:00.000Z' }} />);
    expect(out).toContain('asks Jev twice');
    expect(out).toContain('1,234 posts');
    expect(out).toContain('0.04 USD');
    expect(out).toContain('last run');
    expect(out).toContain('reads other posts');
  });

  it('is told per 1,000 of the longest posts before there is a run', () => {
    const out = html(<WalkTopicCostNote cost={{ ...base, posts: 1000, basis: 'longest_posts', charsPerPost: 900 }} />);
    expect(out).toContain('1,000 posts');
    expect(out).toContain('900 characters');
    expect(out).toContain('Cyrillic or Arabic');
  });

  it('says that the price isn’t known', () => {
    const out = html(<WalkTopicCostNote cost={{ ...base, costUsd: null, basis: 'last_run', runAt: '2026-12-01T10:00:00.000Z' }} />);
    expect(out).toContain('price isn’t known');
  });
});

describe('the offer of the interview', () => {
  it('shows the offered topic with one button to take it and one to refuse it', () => {
    const out = html(<WalkTopicOffer offer={topic} onUse={() => {}} onRefuse={() => {}} />);
    expect(out).toContain('Life in the harbours');
    expect(out).toContain('Ports');
    expect(out).toContain('Walk broader');
    expect(out).toContain('Keep one topic');
  });
});

describe('beside the criteria of a new selection', () => {
  it('shows the walk topic of the collection with one sentence, and blocks nothing', () => {
    const out = html(<WalkTopicBeside topic={topic} />);
    expect(out).toContain('Life in the harbours');
    expect(out).toContain('posts about other subjects are in this collection only by chance');
    expect(out).not.toContain('<button');
  });
});

describe('the funnel of a run with a walk topic of its own', () => {
  const stats = () => {
    const s = emptyStats();
    s.funnel.postsAfterJev = 5;
    s.walkTopic = { selectionId: 'sel_walk', asked: { kept: 8, jevCalls: 3, jevInputTokens: 300, jevCostUsd: 0.0003 } };
    s.cost.jevCostUsd = 0.0006;
    return s;
  };

  it('counts each topic in a row of its own', () => {
    expect(funnelRows(stats())).toEqual([
      { label: 'Jev, by the walk topic', value: 8 },
      { label: 'Jev, by your criteria', value: 5 },
    ]);
  });

  it('says whose the number is while only the walk topic has been asked', () => {
    const s = stats();
    delete s.walkTopic!.asked;
    expect(funnelRows(s)).toEqual([{ label: 'Jev, by the walk topic', value: 5 }]);
    expect(html(<WalkTopicFunnelNote stats={s} />)).toContain('criteria were not asked');
  });

  it('is as before without one', () => {
    expect(funnelRows(emptyStats())).toEqual([{ label: 'After Jev classifier', value: 0 }]);
  });

  it('says that the second count isn’t part of the first, and what the second question cost', () => {
    const out = html(<WalkTopicFunnelNote stats={stats()} />);
    expect(out).toContain('channels');
    expect(out).toContain('not a part of');
    expect(out).toContain('under 0.01 USD');
  });
});
