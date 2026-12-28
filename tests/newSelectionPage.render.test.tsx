// @vitest-environment happy-dom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { NewSelectionPage } from '../src/client/pages/NewSelection.js';
import { mounted } from './helpers/mounted.js';
import { NewSelectionForm } from '../src/client/selection/NewSelectionForm.js';
import { ModelSelect } from '../src/client/selection/ModelField.js';
import { latestOnly } from '../src/client/selection/latestOnly.js';
import { SelectionRun } from '../src/client/runs/SelectionRun.js';
import { SelectionView } from '../src/client/pages/Selection.js';
import { emptyStats } from '../src/server/db/runs.js';
import { recorded } from '../src/server/snapshot.js';
import type { SelectionPreview } from '../src/shared/newSelection.js';
import type { SelectionDetail } from '../src/shared/collections.js';
import type { RunSummary } from '../src/shared/types.js';
import { RuleFields } from '../src/client/selection/RuleFields.js';
import { DEFAULT_RULES, refusedPatterns, RULE_KEYS, type RuleKey } from '../src/shared/prefilterSettings.js';
import type { SettingOrigin } from '../src/shared/selectionSettings.js';

/** The form for a new selection, the page of the job that makes it, and where it is offered (#85). */

const example = (text: string, relevance: number, keep: boolean) => ({
  channel: 'Rock pool diary', date: 1_772_000_000, url: 'https://t.me/invented/1', text, relevance, signal: 0.7, kind: 'news', keep,
  reason: keep ? null : 'jev_off_topic',
});

const asked = { criteria: { topicStatement: 'Rock pool news', coverage: [], filterRules: [] }, model: 'typesafe/jev-1.16', prefilter: DEFAULT_RULES };
const ruleOrigins = (origin: SettingOrigin) => Object.fromEntries(RULE_KEYS.map((k) => [k, origin])) as Record<RuleKey, SettingOrigin>;

const preview: SelectionPreview = {
  settings: { ...asked, relevanceThreshold: 0.4, minSignal: 0.35, dropKinds: ['promotion', 'off_topic'] },
  start: { ...asked, relevanceThreshold: 0.55, minSignal: 0.35, dropKinds: ['promotion', 'off_topic'] },
  origins: { relevanceThreshold: 'recorded', minSignal: 'recorded', dropKinds: 'recorded', criteria: 'recorded', model: 'recorded', prefilter: 'recorded' },
  known: { relevanceThreshold: true, minSignal: true, dropKinds: true, criteria: true, model: true, prefilter: true },
  ruleOrigins: ruleOrigins('recorded'),
  ruleNotes: [],
  rules: null,
  ask: null,
  differences: ['Relevance from 0.40 (was 0.55)'],
  jevOff: false,
  kindsAsked: true,
  collectionStatus: 'finished',
  walkTopic: null,
  posts: { total: 120, kept: 42, withoutAnswer: 3 },
  channels: { total: 2, kept: 2, perChannel: [{ tgId: '-1001', title: 'Rock pool diary', kept: 40, before: 30 }, { tgId: '-1002', title: 'Harbour talk', kept: 2, before: 1 }] },
  before: { posts: 31, channels: 2 },
  added: 12,
  removed: 1,
  madeName: 'Relevance from 0.40 (was 0.55)',
  examples: { above: [example('Crabs moult in spring', 0.41, true)], below: [example('Ferry times change', 0.39, false)] },
};

const form = (p: SelectionPreview, more: Partial<React.ComponentProps<typeof NewSelectionForm>> = {}) =>
  renderToStaticMarkup(
    <NewSelectionForm preview={p} settings={p.settings} moved="relevanceThreshold" name="" busy={false} fromName="Selection made by the run"
      onChange={() => {}} onName={() => {}} onMake={() => {}} {...more} />,
  );

describe('the form for a new selection', () => {
  const html = form(preview);

  it('shows the thresholds as a slider with a number field, and the kinds as switches', () => {
    expect(html.match(/type="range"/g)).toHaveLength(2);
    expect(html.match(/inputMode="decimal"/g)).toHaveLength(2);
    expect(html.match(/role="switch"/g)).toHaveLength(2);
    expect(html).toContain('up to half');
  });

  it('says once what a new run would use and where that comes from, and what lower values mean (#114)', () => {
    const newRun = { relevanceThreshold: 0.3, minSignal: 0.15, from: { relevanceThreshold: 'default', minSignal: 'default' } } as const;
    const html = form(preview, { newRun });
    expect(html).toContain('A new run would use relevance 0.30 and signal 0.15 (the default)');
    expect(html.match(/Lower values keep more/g)).toHaveLength(1);
    expect(form(preview, { newRun: { ...newRun, relevanceThreshold: 0.7, from: { relevanceThreshold: 'walk', minSignal: 'default' } } })).toContain(
      'relevance 0.70 (the walk’s value, which you changed) and signal 0.15 (the default)',
    );
  });

  it('shows what is kept, the difference, the posts on both sides of the line and each channel', () => {
    for (const text of ['42', '12 more', '1 fewer', '3 posts have no answer', 'Crabs moult in spring', 'Ferry times change', '0.39', 'Harbour talk']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('placeholder="Relevance from 0.40 (was 0.55)"');
    expect(html).not.toContain('disabled=""');
  });

  it('says once that posts have no answer, in the warning when they are many (#93)', () => {
    const many = form({ ...preview, posts: { total: 120, kept: 42, withoutAnswer: 30 } }, { onAskAgain: () => {} });
    expect(many).toContain('Many posts without an answer');
    expect(many).not.toContain('30 posts have no answer from Jev');
    expect(many.match(/>Ask again</g)).toHaveLength(1);
  });

  it('says that old values are not known, and marks reconstructed ones', () => {
    const old = form({
      ...preview,
      origins: { relevanceThreshold: 'unknown', minSignal: 'reconstructed', dropKinds: 'recorded', criteria: 'recorded', model: 'recorded', prefilter: 'recorded' },
      known: { relevanceThreshold: false, minSignal: true, dropKinds: true, criteria: true, model: true, prefilter: true },
    });
    expect(old).toContain('Some old values aren’t known');
    expect(old).toContain('reconstructed');
  });

  const unknownAre = (...keys: (keyof SelectionPreview['known'])[]) =>
    ({ ...preview, known: Object.fromEntries(Object.keys(preview.known).map((k) => [k, !keys.includes(k as never)])) as unknown as SelectionPreview['known'] });
  const applied = 'Relevance, signal and the two switches below are applied and recorded.';
  const alsoUnknown = 'The topic and the model are only once Jev is asked, a rule only once you change it.';
  const BUTTON = '>Apply these values<';

  it.each(['relevanceThreshold', 'minSignal', 'dropKinds'] as const)('offers to apply the values shown where %s isn’t known (#260)', (key) => {
    expect(form(unknownAre(key), { onApply: () => {} })).toContain(BUTTON);
  });

  it('offers no button where only the topic, the model or the rules aren’t known, or Jev is off (#260)', () => {
    expect(form(unknownAre('criteria', 'model', 'prefilter'), { onApply: () => {} })).not.toContain(BUTTON);
    expect(form({ ...unknownAre('minSignal'), jevOff: true }, { onApply: () => {} })).not.toContain(BUTTON);
  });

  it('says after the button that the values are applied, and what isn’t yet only where it isn’t known (#260)', () => {
    const html = form(unknownAre('minSignal'), { onApply: () => {}, applied: 'button' });
    expect(html).toContain(applied);
    expect(html).not.toContain(alsoUnknown);
    expect(html).not.toContain(BUTTON);
    for (const key of ['criteria', 'model', 'prefilter'] as const) {
      expect(form(unknownAre('minSignal', key), { applied: 'button' })).toContain(alsoUnknown);
    }
  });

  it('shows no scores when Jev was switched off', () => {
    const off = form({ ...preview, jevOff: true, examples: { above: [], below: [] } });
    expect(off).toContain('Jev was switched off');
    expect(off).not.toContain('Just above the line');
  });

  it('says that the switches change nothing when Jev was not asked for the kinds', () => {
    expect(form({ ...preview, kindsAsked: false })).toContain('these two switches change nothing');
    expect(html).not.toContain('these two switches change nothing');
  });

  it('says once, with a count, that the rules of an old brief are worded differently', () => {
    const withRules = (filterRules: string[]) => form({ ...preview, settings: { ...preview.settings, criteria: { ...asked.criteria, filterRules } } });
    const many = withRules(['Ferry timetables', 'Boat sales', 'Drop posts that only greet']);
    expect(many).toMatch(/<summary[^>]*>2 filter rules don’t start with/);
    expect(many.match(/<details[^>]*><summary[^>]*>2 filter rules[\s\S]*?<\/details>/)?.[0]).toContain('Ferry timetables');
    expect(withRules(['Ferry timetables'])).toContain('<li>Filter rule should start with');
  });

  it('says when the collection is incomplete', () => {
    expect(form({ ...preview, collectionStatus: 'incomplete' })).toContain('incomplete');
  });
});

describe('the prefilter’s rules in the form', () => {
  const rulesHtml = (rules = DEFAULT_RULES, origin: SettingOrigin = 'recorded', startOpen = true, start = DEFAULT_RULES) =>
    renderToStaticMarkup(
      <RuleFields rules={rules} start={start} origins={ruleOrigins(origin)} notes={[]} error={null} onChange={() => {}} startOpen={startOpen} />,
    );

  it('are closed with one line that says what they do', () => {
    const html = form(preview);
    expect(html).toContain('at least 40 letters and digits');
    expect(html).not.toContain('Fewest views');
  });

  it('explain each rule in a sentence, and say when the old values are unknown', () => {
    const html = rulesHtml(DEFAULT_RULES, 'unknown');
    expect(html).toContain('Fewest views');
    expect(html).toContain('raise it to skip one-liners');
    expect(html).toContain('old value unknown');
    expect(html).toContain('only applied when you change one');
  });

  it('say when they are closed that the config’s stand in for unknown ones', () => {
    expect(rulesHtml(DEFAULT_RULES, 'unknown', false)).toContain('nobody recorded those of this selection');
    expect(rulesHtml(DEFAULT_RULES, 'recorded', false)).not.toContain('nobody recorded');
  });

  it('name a broken pattern with its line, also when they are closed', () => {
    const broken = { ...DEFAULT_RULES, adPatterns: ['ok', '(unclosed'] };
    expect(rulesHtml(broken)).toContain('Line 2: Unterminated group');
    expect(rulesHtml(broken)).toContain('wait until this is fixed');
    expect(rulesHtml(broken, 'recorded', false)).toContain('An advert pattern is broken');
  });

  it('don’t hold the preview up for a pattern that was broken in the walk already', () => {
    const broken = { ...DEFAULT_RULES, adPatterns: ['ok', '(unclosed'] };
    expect(rulesHtml(broken, 'recorded', true, broken)).toContain('skipped as it was then');
    expect(refusedPatterns({ ...broken, minViews: 5 }, broken)).toEqual([]);
    expect(refusedPatterns({ ...broken, adPatterns: ['', ...broken.adPatterns, 'more'] }, broken)).toMatchObject([{ line: 3 }]);
  });

  it('show what the rules let in and drop, rule by rule', () => {
    const html = form({
      ...preview,
      rules: {
        letIn: [{ reason: 'too_short', count: 2, examples: [{ channel: 'Rock pool diary', date: 1_772_000_000, url: 'https://t.me/invented/3', text: 'Tide in.' }] }],
        dropped: [{ reason: 'forward', count: 1, examples: [] }],
        wouldAsk: 2,
      },
    });
    for (const text of ['let in', 'Were dropped as', 'Too short', 'Tide in.', 'Forwarded from elsewhere', 'would be asked']) {
      expect(html).toContain(text);
    }
  });
});

describe('the latest answer', () => {
  it('waits for a pause, and a late answer never replaces a newer one', async () => {
    vi.useFakeTimers();
    const answers: ((v: string) => void)[] = [];
    const asked: string[] = [];
    const shown: string[] = [];
    const latest = latestOnly<string, string>((q) => {
      asked.push(q);
      return new Promise((resolve) => answers.push(resolve));
    }, (a) => shown.push(a), () => {}, 200);

    latest.ask('a');
    latest.ask('b');
    await vi.advanceTimersByTimeAsync(200);
    latest.ask('c');
    await vi.advanceTimersByTimeAsync(200);
    expect(asked).toEqual(['b', 'c']);
    answers[1]!('C');
    answers[0]!('B');
    await vi.advanceTimersByTimeAsync(0);
    expect(shown).toEqual(['C']);
    vi.useRealTimers();
  });
});

const run = (status: RunSummary['status']): RunSummary => {
  const stats = emptyStats();
  Object.assign(stats.funnel, { postsFetched: 120, postsAfterPrefilter: 90, postsAfterJev: 42 });
  return { id: 'run_2', projectId: 'prj_1', projectName: 'Rock pools', status, phase: status === 'done' ? 'done' : 'select', stats, error: null,
    digestId: null, createdAt: '2026-03-01T10:00:00.000Z', collectionId: 'col_1', selectionId: 'sel_2', analysisId: null, kind: 'selection' };
};

describe('the page of a job that makes a selection', () => {
  const render = (status: RunSummary['status']) => renderToStaticMarkup(<SelectionRun run={run(status)} events={[]} onCancel={() => {}} cancelling={false} madeFrom="sel_1" />);

  it('shows what was kept and links to the selection, without a walk’s empty numbers', () => {
    const html = render('done');
    expect(html).toContain('href="#/selection/sel_2"');
    expect(html).toContain('42');
    expect(html).toContain('$0.00');
    expect(html).toContain('href="#/compare/sel_1/sel_2"');
    for (const walk of ['gated out', 'depth reached', 'Seeds', 'Proofread']) expect(html).not.toContain(walk);
  });

  it('counts the posts without an answer apart from the kept ones, and offers to ask again', () => {
    const made = { id: 'sel_2', projectId: 'prj_1', status: 'incomplete', brokeOff: false, snapshot: null, collection: { status: 'finished' },
      stages: { read: 120, droppedByPrefilter: 30, withoutAnswer: 1, droppedByJev: 47, kept: 42 } } as unknown as SelectionDetail;
    const html = renderToStaticMarkup(<SelectionRun run={run('done')} events={[]} onCancel={() => {}} cancelling={false} madeFrom={null} selection={made} />);
    expect(html.replace(/<[^>]+>/g, '')).toContain('1 post has no answer. It is not a drop. Ask again');
    expect(html).toContain('href="#/selection/sel_2/new/ask-again"');
    expect(render('done')).not.toContain('ask-again');
  });

  it('can be cancelled while it runs', () => {
    expect(render('running')).not.toContain('#/compare/');
    expect(render('running')).toContain('Cancel');
  });
});

describe('the selection page', () => {
  const selection: SelectionDetail = {
    id: 'sel_1', name: 'Wide', status: 'finished', createdAt: '2026-03-01T10:00:00.000Z', runId: 'run_1', costUsd: 0.02, digests: [],
    stages: { read: 120, droppedByPrefilter: 30, withoutAnswer: 0, droppedByJev: 60, kept: 30 },
    projectId: 'prj_1', projectName: 'Rock pools',
    collection: { id: 'col_1', name: null, status: 'finished', createdAt: '2026-03-01T10:00:00.000Z', window: { hours: recorded(24), sinceUnix: recorded(1) } },
    snapshot: null,
    madeFromDeleted: false,
  };

  it('offers a new selection from it, under its name', () => {
    const html = renderToStaticMarkup(<SelectionView selection={selection} />);
    expect(html).toContain('href="#/selection/sel_1/new"');
    expect(html).toContain('Wide');
  });
});

describe('the form when Jev would be asked (#88)', () => {
  const ask = { posts: 80, requests: 3, reused: 40, refusedBefore: 2, costUsd: 0.004, seconds: 9, why: null, blocked: null };
  const asking = { ...preview, ask, differences: ['Topic changed'] };

  it('edits the criteria and the model, and shows the cost and the time instead of counts', () => {
    const html = form(asking);
    for (const text of ['Rock pool news', 'project’s brief is not changed', 'typesafe/jev-1.16', '80', '3 requests', 'under $0.01', 'Topic changed', 'refused 2', 'Ask Jev and make this selection']) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain('What it would keep');
    expect(html).not.toContain('Posts near the line');
  });

  it('never calls an unknown price 0, and says what is missing', () => {
    const html = form({ ...asking, ask: { ...ask, costUsd: null, blocked: 'No OpenRouter key is set.' } });
    expect(html).toContain('the price isn’t known');
    expect(html).toContain('No OpenRouter key is set.');
    expect(html).not.toContain('$0.00');
  });

  it('says that nothing is asked when the answers are there, and shows the counts', () => {
    const html = form({ ...preview, ask: { ...ask, posts: 0, requests: 0, costUsd: 0, refusedBefore: 0 } });
    expect(html).toContain('costs nothing');
    expect(html).toContain('What it would keep');
  });

  it('doesn’t start, or say that it costs nothing, while the cost shown is that of another question', () => {
    const typing = form(preview, { onShowCost: () => {}, stale: true });
    expect(typing).toContain('Show the cost first');
    expect(typing).not.toContain('Make this selection');
    expect(typing).not.toContain('It costs nothing');
    expect(typing).toContain('disabled=""');
    // Once the preview has failed, the button works again and asks for it anew.
    const failed = form(preview, { onShowCost: () => {}, error: 'Topic: Say what the posts should be about.' });
    expect(failed).toContain('Topic: Say what');
    expect(failed).not.toContain('disabled=""');
  });

  it('keeps the model that is chosen while the list loads, when it can’t be loaded, and when it isn’t in it', () => {
    const select = (models: React.ComponentProps<typeof ModelSelect>['models']) => renderToStaticMarkup(<ModelSelect value="typesafe/old" models={models} onChange={() => {}} />);
    for (const models of ['loading', null, [], [{ id: 'typesafe/new', name: 'New' }]] as const) expect(select(models as never)).toContain('typesafe/old');
    expect(select('loading')).not.toContain('couldn’t be loaded');
    expect(select(null)).toContain('couldn’t be loaded');
    expect(select([])).toContain('couldn’t be loaded');
  });
});

describe('the warnings in the preview (#93)', () => {
  const few = { ...preview, posts: { total: 8_239, kept: 4, withoutAnswer: 0, droppedByPrefilter: 2_743 } };

  it('says what is unusual and offers to move the threshold, without disabling anything', () => {
    const html = form(few);
    expect(html).toContain('Almost nothing is kept');
    expect(html).toContain('Lower the threshold');
    expect(html).not.toContain('disabled=""');
  });

  it('are not said while Jev still has to be asked, since there is nothing to count', () => {
    expect(form({ ...few, ask: { posts: 80, requests: 3, reused: 0, refusedBefore: 0, costUsd: 0.004, seconds: 9, why: null, blocked: null } })).not.toContain('Almost nothing');
  });
});

describe('the form’s fields and examples (#93)', () => {
  const long = Array.from({ length: 12 }, (_, i) => `Line ${i} about crabs`).join('\n');

  it('offers the whole text of a long example near the line', () => {
    const html = form({ ...preview, examples: { above: [example(long, 0.41, true)], below: [] } });
    expect(html).toContain('show the whole text');
  });

  it('writes numbers as the texts do, whatever the machine’s locale', () => {
    const html = form(preview);
    expect(html).not.toContain('type="number" min="0" max="1"');
    expect(html).toContain('value="0.40"');
  });

  it('folds the model at the end of what to look for, with its name in sight', () => {
    const html = form(preview);
    expect(html.indexOf('What to look for')).toBeLessThan(html.indexOf('Model: typesafe/jev-1.16'));
    expect(html.indexOf('Model: typesafe/jev-1.16')).toBeLessThan(html.indexOf('What a post needs to be kept'));
  });
});

describe('“Apply these values” on the page (#260)', () => {
  it('sends apply with the preview and with the start, and not before the click', async () => {
    const old = {
      ...preview,
      start: preview.settings,
      origins: { ...preview.origins, relevanceThreshold: 'unknown' },
      known: { ...preview.known, relevanceThreshold: false },
    };
    const sent: { url: string; apply?: boolean }[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const answer = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
      if (init?.method === 'POST') sent.push({ url, apply: JSON.parse(String(init.body)).apply });
      if (url.endsWith('/preview')) return answer({ preview: old });
      if (url.endsWith('/selections')) return answer({ runId: 'run_9', selectionId: 'sel_9' });
      if (url === '/api/selections/sel_1') return answer({ selection: { name: 'Old', projectId: 'prj_1', projectName: 'Rock pools', createdAt: '2026-03-01T10:00:00.000Z' } });
      return answer({ models: [], chat: [], decisions: [] });
    });
    const shown = await mounted(<NewSelectionPage id="sel_1" />);
    const pause = () => shown.act(() => new Promise((r) => setTimeout(r, 300)));
    await pause();
    await shown.click('Apply these values');
    await pause();
    await shown.click('Make this selection');
    expect(sent.map((r) => [r.url.split('/').pop(), r.apply])).toEqual([['preview', undefined], ['preview', true], ['selections', true]]);
    await shown.leave();
    vi.unstubAllGlobals();
    location.hash = '';
  });
});
