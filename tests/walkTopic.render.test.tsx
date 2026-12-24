import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ProjectWalkTopic } from '../src/client/walkTopic/ProjectWalkTopic.js';
import { NO_WALK_TOPIC, WalkTopicFields } from '../src/client/walkTopic/WalkTopicFields.js';
import { WalkTopicLater } from '../src/client/walkTopic/WalkTopicLater.js';
import { WalkTopicCostNote } from '../src/client/walkTopic/WalkTopicCostNote.js';
import { WalkTopicOffer } from '../src/client/walkTopic/WalkTopicOffer.js';
import { WalkTopicBeside } from '../src/client/walkTopic/WalkTopicBeside.js';
import { WalkTopicFunnelNote, funnelRows } from '../src/client/walkTopic/runWords.js';
import { deletedSentence } from '../src/client/runs/RunResults.js';
import type { RunSummary } from '../src/shared/types.js';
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
    expect(out).toContain('$0.04');
    expect(out).toContain('last run');
    expect(out).toContain('reads other posts');
    // One sentence with the cost; what it rests on opens on request.
    const [shown, onRequest] = out.split('<details');
    expect(shown).toContain('$0.04');
    expect(shown).not.toContain('reads other posts');
    expect(onRequest).toContain('typesafe/jev-1.16');
  });

  it('is told per 1,000 of the longest posts before there is a run', () => {
    const out = html(<WalkTopicCostNote cost={{ ...base, posts: 1000, basis: 'longest_posts', charsPerPost: 900 }} />);
    // The figure is for 1,000 posts, not for the run: that stays in sight.
    expect(out.split('<details')[0]).toContain('for 1,000 posts');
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

describe('the wizard after the interview', () => {
  const walk = { walkTopic: NO_WALK_TOPIC, offer: null, setWalkTopic: () => {}, use: () => {}, refuse: () => {} };

  it('still shows an offer nobody has answered, then the topic, and nothing without either', () => {
    expect(html(<WalkTopicLater walk={{ ...walk, offer: topic }} />)).toContain('Keep one topic');
    expect(html(<WalkTopicLater walk={{ ...walk, walkTopic: topic }} />)).toContain('Life in the harbours');
    expect(html(<WalkTopicLater walk={walk} />)).toBe('');
  });
});

describe('the walk topic on the project page', () => {
  const page = (jevOff: boolean) => html(<ProjectWalkTopic saved={topic} same jevOff={jevOff} saving={false} onSave={() => {}} />);

  it('says why it changes nothing', () => {
    expect(page(false)).toContain('the same as your criteria');
    expect(page(true)).toContain('Jev is switched off');
    expect(page(true)).not.toContain('the same as your criteria');
  });
});

describe('beside the criteria of a new selection', () => {
  it('shows the walk topic of the collection with one sentence, and blocks nothing', () => {
    const out = html(<WalkTopicBeside topic={topic} />);
    expect(out).toContain('Life in the harbours');
    expect(out).toContain('posts about other subjects are in this collection only by chance');
    expect(out).not.toContain('<button');
    expect(out).not.toContain('Reconstructed');
  });

  it('says so when the walk topic wasn’t recorded', () => {
    expect(html(<WalkTopicBeside topic={{ ...topic, reconstructed: true }} />)).toContain('Reconstructed');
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

  it('says whose the number is while only the walk topic has been asked, and after a walk that ended there', () => {
    const s = stats();
    delete s.walkTopic!.asked;
    expect(funnelRows(s)).toEqual([{ label: 'Jev, by the walk topic', value: 5 }]);
    expect(html(<WalkTopicFunnelNote stats={s} status="running" phase="crawl" />)).toContain('asked when the walk is done');
    expect(html(<WalkTopicFunnelNote stats={s} status="cancelled" phase="cancelled" />)).toContain('criteria were not asked');
  });

  it('is as before without one', () => {
    expect(funnelRows(emptyStats())).toEqual([{ label: 'After Jev classifier', value: 0 }]);
  });

  it('says that the second count isn’t part of the first, and what the second question cost', () => {
    const out = html(<WalkTopicFunnelNote stats={stats()} status="done" phase="done" />);
    expect(out).toContain('digest is written from the second');
    expect(out).toContain('channels');
    expect(out).toContain('not a part of');
    expect(out).toContain('under $0.01');
  });

  it('links to no selection that was deleted, and offers nothing about it', () => {
    const note = (deleted: ('selection' | 'walk_selection')[]) =>
      html(<WalkTopicFunnelNote stats={stats()} status="cancelled" phase="cancelled" deleted={deleted} />);
    expect(note([])).toContain('#/selection/sel_walk');
    expect(note(['walk_selection'])).not.toContain('#/selection/');
    expect(note(['walk_selection'])).toContain('Ask again');
    expect(note(['selection'])).not.toContain('Ask again');
    expect(note(['selection'])).toContain('#/selection/sel_walk');
    expect(deletedSentence({ kind: 'walk', deleted: ['walk_selection'] } as RunSummary)).toContain('Its walk topic’s selection was deleted');
  });

  it('speaks of no digest while the second question is asked, or once that was cancelled or has failed', () => {
    const note = (status: 'running' | 'cancelled' | 'failed', phase: 'jev' | 'cancelled' | 'failed') =>
      html(<WalkTopicFunnelNote stats={stats()} status={status} phase={phase} />);
    expect(note('running', 'jev')).toContain('still grows');
    expect(note('cancelled', 'cancelled')).toContain('Ask again');
    for (const out of [note('running', 'jev'), note('cancelled', 'cancelled'), note('failed', 'failed')]) {
      expect(out).not.toContain('digest is written');
    }
  });
});
