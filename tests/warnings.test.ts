import { describe, expect, it } from 'vitest';
import { isQuiet, shifted, trialWarning, unverifiedWarning, warningsFor, type WarningInput } from '../src/shared/warnings.js';
import { incompleteWarning } from '../src/shared/selectionWarnings.js';

/** Which warnings hold for a selection, and at which limits (#93). */

const usual: WarningInput = { read: 10_000, droppedByPrefilter: 2_000, withoutAnswer: 0, kept: 2_000, brokeOff: false, collectionIncomplete: false };
const kinds = (more: Partial<WarningInput>) => warningsFor({ ...usual, ...more }).map((w) => w.kind);

describe('a selection that keeps almost nothing', () => {
  it('is warned about under 1% of the posts read', () => {
    expect(kinds({ kept: 100 })).toEqual([]);
    expect(kinds({ kept: 99 })).toEqual(['keeps_few']);
  });

  it('is warned about under 10 posts, however few were read', () => {
    expect(kinds({ read: 20, droppedByPrefilter: 0, kept: 10 })).toEqual([]);
    expect(kinds({ read: 20, droppedByPrefilter: 0, kept: 9 })).toEqual(['keeps_few']);
  });

  it('is not said of a small collection that is kept whole', () => {
    expect(kinds({ read: 8, droppedByPrefilter: 0, kept: 8 })).toEqual(['keeps_many']);
  });

  it('doesn’t suggest a lower threshold where it is 0 already', () => {
    const [w] = warningsFor({ ...usual, kept: 1, relevanceThreshold: 0 });
    expect(w!.kind).toBe('keeps_few');
    expect(w!.step).toBe('new_selection');
    expect(w!.tryThis).not.toContain('Lower the relevance');
    expect(warningsFor({ ...usual, kept: 1, relevanceThreshold: 0.1 })[0]!.step).toBe('looser');
  });

  it('is not warned about while there is nothing read', () => {
    expect(kinds({ read: 0, droppedByPrefilter: 0, kept: 0 })).toEqual([]);
  });
});

describe('a selection that keeps almost everything', () => {
  it('is warned about over 60% of the posts read', () => {
    expect(kinds({ kept: 6_000 })).toEqual([]);
    expect(kinds({ kept: 6_001 })).toEqual(['keeps_many']);
  });
});

describe('many posts without an answer', () => {
  it('is warned about over 5% of the posts that got past the prefilter', () => {
    expect(kinds({ withoutAnswer: 400 })).toEqual([]);
    expect(kinds({ withoutAnswer: 401 })).toEqual(['no_answer']);
  });

  it('chooses 5% and says why', () => {
    const [w] = warningsFor({ ...usual, withoutAnswer: 401 });
    expect(`${w!.unusual} ${w!.meaning}`).toContain('5%');
  });

  it('does not also say that the selection keeps almost nothing', () => {
    expect(kinds({ withoutAnswer: 7_999, kept: 1 })).toEqual(['no_answer']);
  });
});

describe('a filtering that broke off', () => {
  it('offers nothing to ask again when the walk read no post', () => {
    expect(kinds({ read: 0, droppedByPrefilter: 0, kept: 0, brokeOff: true, collectionIncomplete: true })).toEqual(['incomplete_collection']);
  });

  it('offers nothing to ask again when every post read was judged', () => {
    const [w] = warningsFor({ ...usual, brokeOff: true });
    expect(w!.kind).toBe('broke_off');
    expect(w!.step).toBe('new_selection');
    expect(w!.meaning).not.toContain('without an answer');
    expect(kinds({ brokeOff: true, collectionIncomplete: true })).toEqual(['incomplete_collection']);
  });

  it('is said, whatever the share without an answer', () => {
    expect(kinds({ brokeOff: true, withoutAnswer: 24 })).toEqual(['broke_off']);
  });
});

describe('an incomplete collection', () => {
  it('is warned about, with a walk as the thing to try', () => {
    const [w] = warningsFor({ ...usual, collectionIncomplete: true });
    expect(w!.kind).toBe('incomplete_collection');
    expect(w!.step).toBe('walk_again');
  });
});

describe('every warning', () => {
  const all = [
    ...warningsFor({ ...usual, kept: 1, collectionIncomplete: true }),
    ...warningsFor({ ...usual, kept: 7_000, withoutAnswer: 0 }),
    ...warningsFor({ ...usual, withoutAnswer: 4_000 }),
    ...warningsFor({ ...usual, brokeOff: true }),
  ];

  it('says what is unusual, what it may mean, what to try, and names its button', () => {
    for (const w of all) for (const text of [w.title, w.unusual, w.meaning, w.tryThis, w.button]) expect(text).toBeTruthy();
    expect(new Set(all.map((w) => w.kind)).size).toBe(5);
  });
});

describe('a few posts without an answer', () => {
  it('is said quietly when the filtering ran to its end', () => {
    expect(isQuiet({ ...usual, withoutAnswer: 24 })).toBe(true);
    expect(isQuiet({ ...usual, withoutAnswer: 24, brokeOff: true })).toBe(false);
    expect(isQuiet({ ...usual, withoutAnswer: 401 })).toBe(false);
    expect(isQuiet({ ...usual })).toBe(false);
  });
});

describe('the button of a warning about how much is kept', () => {
  const settings = { relevanceThreshold: 0.55, minSignal: 0.35 };

  it('moves the relevance threshold by 0.15, within 0 and 1', () => {
    expect(shifted(settings, 'looser')).toEqual({ relevanceThreshold: 0.4, minSignal: 0.35 });
    expect(shifted(settings, 'stricter')).toEqual({ relevanceThreshold: 0.7, minSignal: 0.35 });
    expect(shifted({ ...settings, relevanceThreshold: 0.1 }, 'looser').relevanceThreshold).toBe(0);
    expect(shifted({ ...settings, relevanceThreshold: 0.95 }, 'stricter').relevanceThreshold).toBe(1);
  });
});

describe('many unverified findings', () => {
  it('is warned about over one in five, and never under five of them', () => {
    expect(unverifiedWarning({ findings: 100, unverified: 20 })).toBeNull();
    expect(unverifiedWarning({ findings: 100, unverified: 21 })?.kind).toBe('many_unverified');
    expect(unverifiedWarning({ findings: 8, unverified: 4 })).toBeNull();
    expect(unverifiedWarning({ findings: 20, unverified: 5 })?.kind).toBe('many_unverified');
    expect(unverifiedWarning({ findings: 0, unverified: 0 })).toBeNull();
  });

  it('says how many and what to try', () => {
    const w = unverifiedWarning({ findings: 40, unverified: 12 })!;
    expect(w.unusual).toContain('12 of 40');
    expect(w.tryThis).toContain('Ask again with changes');
    // A trial stands in the form: there is no such link, the model is right below.
    expect(unverifiedWarning({ findings: 40, unverified: 12 }, true)!.tryThis).toContain('choose one under “More” and try again');
    expect(unverifiedWarning({ findings: 40, unverified: 12 }, true)!.tryThis).not.toContain('Ask again');
  });
});

describe('a trial', () => {
  const trial = (postsRead: number, postsWithFindings: number, running = false) => trialWarning({ postsRead, postsWithFindings, running })?.kind ?? null;

  it('that finds nothing is warned about from 10 posts read on', () => {
    expect(trial(9, 0)).toBeNull();
    expect(trial(10, 0)).toBe('trial_nothing');
    expect(trial(20, 1)).toBeNull();
  });

  it('where 95 of 100 posts give a finding is warned about, from 10 posts read on', () => {
    expect(trial(20, 18)).toBeNull();
    expect(trial(20, 19)).toBe('trial_all');
    expect(trial(10, 10)).toBe('trial_all');
    expect(trial(9, 9)).toBeNull();
  });

  it('with comments says nothing where every post gives a finding, and names the comments where nothing does', () => {
    expect(trialWarning({ postsRead: 20, postsWithFindings: 20, running: false, comments: {} })).toBeNull();
    expect(trialWarning({ postsRead: 20, postsWithFindings: 0, running: false, comments: {} })!.unusual).toBe('None of the 20 posts read gave a finding, nor did a comment under them.');
  });

  it('is not judged while it is still reading', () => {
    expect(trial(20, 20, true)).toBeNull();
  });
});

describe('a result made from an incomplete selection or collection', () => {
  const stages = { read: 1_000, droppedByPrefilter: 100, withoutAnswer: 0, kept: 100, droppedByJev: 800 };
  const gap = (status: 'finished' | 'incomplete', more: Partial<typeof stages> = {}, collection: 'finished' | 'incomplete' = 'finished', brokeOff?: boolean) =>
    incompleteWarning({ status, brokeOff, stages: { ...stages, ...more } }, collection);

  it('says nothing where both are complete, or only a few posts got no answer', () => {
    expect(gap('finished')).toBeNull();
    expect(gap('incomplete', { withoutAnswer: 45 }, 'finished', false)).toBeNull();
  });

  it('says once what is missing, whatever is incomplete', () => {
    for (const w of [
      gap('finished', {}, 'incomplete'),
      gap('incomplete', { withoutAnswer: 1 }, 'finished', true),
      gap('incomplete', { withoutAnswer: 46 }, 'finished', false),
      gap('incomplete', { withoutAnswer: 1 }, 'incomplete', true),
    ]) {
      expect(w?.kind).toBe('incomplete_input');
      expect(w?.step).toBe('open_selection');
    }
    expect(gap('finished', {}, 'incomplete')!.unusual).toContain('walk');
    expect(gap('incomplete', { withoutAnswer: 1 }, 'finished', true)!.unusual).toContain('filtering');
    expect(gap('incomplete', { withoutAnswer: 46 }, 'finished', false)!.unusual).toContain('no answer');
  });

  it('says nothing where the filtering broke off after every post was judged: nothing is missing', () => {
    expect(gap('incomplete', {}, 'finished', true)).toBeNull();
  });

  it('says nothing while the selection is being made', () => {
    expect(incompleteWarning({ status: 'being_made', stages }, 'incomplete')).toBeNull();
  });
});
