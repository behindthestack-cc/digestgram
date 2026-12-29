import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WayOutView } from '../src/client/scopeCheck/WayOut.js';
import { FromCheckView } from '../src/client/scopeCheck/FromCheck.js';
import { MadeForView } from '../src/client/scopeCheck/MadeFor.js';
import { SeedsFromCheck } from '../src/client/scopeCheck/SeedsFromCheck.js';
import type { SelectionPrefill, WayOut } from '../src/shared/wayOut.js';

/** The pages of the way out of a scope check (#149). */

const way = (extra: Partial<WayOut>): string =>
  renderToStaticMarkup(<WayOutView checkId="chk_1" wayOut={{ selectionId: 'sel_1', way: null, quiet: false, sentence: null, ...extra }} />);

describe('the way out beside a result', () => {
  it('is nothing where there is none', () => {
    expect(way({})).toBe('');
  });

  it.each([
    ['thresholds', 'Lower the thresholds', '#/selection/sel_1/new?check=chk_1'],
    ['wider', 'Make a wider selection', '#/selection/sel_1/new?check=chk_1'],
    ['narrower', 'Make a narrower selection', '#/selection/sel_1/new?check=chk_1'],
    ['collection', 'Collect new posts', '#/new?check=chk_1'],
  ] as const)('for %s is one link “%s” that carries only the check’s id', (kind, label, href) => {
    const html = way({ way: kind });
    expect(html).toContain(label);
    expect(html).toContain(`href="${href}"`);
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).not.toContain('disabled');
  });

  it('says its sentence, and is a quiet link where the check isn’t sure', () => {
    expect(way({ way: 'narrower', sentence: 'It fits, but only about 70 of its 2,000 posts seem to be about your question. A narrower selection would cost less.' })).toContain('only about 70');
    const quiet = way({ way: 'wider', quiet: true });
    expect(quiet).toContain('underline');
    expect(quiet).not.toContain('bg-accent');
  });

  it('says what pressing the button does and costs', () => {
    expect(way({ way: 'wider' })).toContain('Pressing this makes nothing and costs nothing.');
  });

  it('doesn’t promise lower thresholds where they can’t do it', () => {
    const html = way({ way: 'thresholds', sentence: 'Thresholds alone can’t let in 80% of the 40 left-out posts that seem to match.' });
    expect(html).not.toContain('Lower the thresholds');
    expect(html).toContain('Change what the selection keeps');
  });
});

const filled = (extra: Partial<SelectionPrefill>): SelectionPrefill => ({
  way: 'wider', selectionId: 'sel_1', question: 'Who speaks about the wall?', apply: false, added: ['Who speaks about the wall?'], note: null, suggest: { costUsd: 0.0012 },
  settings: {} as SelectionPrefill['settings'],
  ...extra,
});
const from = (prefill: SelectionPrefill, props: Partial<React.ComponentProps<typeof FromCheckView>> = {}) =>
  renderToStaticMarkup(<FromCheckView prefill={prefill} added={prefill.added} note={prefill.note} spent={null} busy={false} onSuggest={() => {}} {...props} />);

describe('the form of a new selection filled in from a check', () => {
  it('shows what was added and the button that asks a model, with its cost', () => {
    const html = from(filled({}));
    expect(html).toContain('Who speaks about the wall?');
    expect(html).toContain('Suggest criteria from the question · under $0.01');
    expect(html).toContain('Nothing was asked, made or saved yet.');
  });

  it('no longer says that nothing was asked once a suggestion was paid for', () => {
    const html = from(filled({}), { spent: { costUsd: 0.0004 } });
    expect(html).not.toContain('Nothing was asked');
    expect(html).toContain('The selection is not made yet.');
  });
  it('says that the cost isn’t known where it isn’t', () => {
    expect(from(filled({ suggest: { costUsd: null } }))).toContain('Suggest criteria from the question · cost unknown');
  });
  it('says what was paid once it was asked', () => {
    expect(from(filled({}), { spent: { costUsd: 0.0004 } })).toContain('cost under $0.01 so far');
    expect(from(filled({}), { spent: { costUsd: 0, subscriptionTokens: 700 } })).toContain('Suggestions cost 700 tokens on your Claude subscription so far.');
  });
  it('has no model’s button for thresholds', () => {
    const html = from(filled({ way: 'thresholds', added: [], suggest: null, note: 'These thresholds let in 8 of the 10 left-out posts that seem to match.' }));
    expect(html).toContain('These thresholds let in 8');
    expect(html).not.toContain('Suggest criteria');
  });
});

describe('a selection made for a question', () => {
  it('offers to ask the same question', () => {
    const html = renderToStaticMarkup(<MadeForView selectionId="sel_2" question="<b>wall</b>" ready />);
    expect(html).toContain('href="#/selection/sel_2/ask?made=1"');
    expect(html).toContain('Ask the same question');
    expect(html).toContain('&lt;b&gt;wall');
  });
  it('waits until the selection is ready', () => {
    expect(renderToStaticMarkup(<MadeForView selectionId="sel_2" question="wall" ready={false} />)).not.toContain('href');
  });
});

describe('the seeds of a new walk from a check', () => {
  it('names each channel with its number of matching posts', () => {
    const html = renderToStaticMarkup(
      <SeedsFromCheck seeds={[{ tgId: '1', username: 'alpha', title: 'Alpha', participants: null, matching: 3 }]} />,
    );
    expect(html).toContain('Alpha');
    expect(html).toContain('(@alpha): 3 posts');
    expect(html).toContain('Nothing is saved until you create the project');
  });
});
