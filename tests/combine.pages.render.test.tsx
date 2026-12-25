import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CombineForm } from '../src/client/combine/CombinePage.js';
import { CombinedCard } from '../src/client/combine/CombinedCard.js';
import { PostRow } from '../src/client/posts/PostRow.js';
import { SideVerdicts } from '../src/client/combine/SideVerdicts.js';
import type { CombinationView } from '../src/shared/combine.js';
import type { CombinePreview } from '../src/shared/combinePreview.js';

/** What the pages of combining say (#160). */

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const side = (id: string, shortName: string) => ({
  id, name: `The ${shortName} selection`, shortName, collection: { id: `col_${id}`, name: `walk ${shortName}` }, posts: 100, kept: 40, unanswered: 0, incomplete: false, commentSets: 0,
});
const preview: CombinePreview = {
  sides: [{ ...side('a', 'fuel'), unanswered: 3, incomplete: true }, { ...side('b', 'ships'), commentSets: 1 }],
  sameCollection: false,
  merge: { needed: true, held: false, shortNames: ['north', 'south'], uneven: true, sharedTime: 0.4 },
  sizes: { either: 61, both: 0, first_not_second: 40, only_first: 0, only_second: 0, no_answer: 3, neither: 0 },
  overlap: { onlyFirst: 40, both: 0, onlySecond: 21 },
  unanswered: [3, 0],
  neverInOther: [21, 40],
  unansweredInOther: [0, 0],
  edited: 2,
};

describe('the page where two are combined', () => {
  const page = text(renderToStaticMarkup(<CombineForm preview={preview} />));

  it('says each choice as a sentence with its number and an example, and why one can’t be started', () => {
    for (const words of ['In at least one of them', '61', 'In both', 'This would hold no post', 'Only in “fuel”, not in “ships”', 'To read everything that either filter found']) {
      expect(page).toContain(words);
    }
    expect(page).toContain('Make a selection of 61 posts');
    expect(page).toContain('in the new selection');
  });

  it('says the merge, the uneven time, the unanswered, what one collection never had and what is incomplete', () => {
    for (const words of [
      'merged into a new one first',
      'only 40 %',
      '“fuel” has no answer for 3 posts',
      '21 posts that “ships” kept were never in the collection of “fuel”',
      '2 posts have another text',
      '“fuel” is incomplete',
      '1 comment set',
    ]) {
      expect(page).toContain(words);
    }
  });

  it('offers only the group it was opened with', () => {
    const group = text(renderToStaticMarkup(<CombineForm preview={preview} group="no_answer" />));
    expect(group).toContain('Without an answer in at least one');
    expect(group).not.toContain('In at least one of them');
  });
});

const record = (id: string, shortName: string, exists: boolean) => ({
  id, name: `The ${shortName} selection`, shortName, collection: { id: 'col_1', name: 'March walk' }, kept: 4, unanswered: 1, neverHad: 2, incomplete: false, exists, commentSets: 0,
  madeBy: {
    kind: 'criteria' as const,
    topicStatement: { origin: 'recorded' as const, recorded: `Posts about ${shortName}.` },
    coverage: { origin: 'recorded' as const, recorded: [] },
    filterRules: { origin: 'recorded' as const, recorded: ['No adverts.'] },
    relevanceThreshold: { origin: 'recorded' as const, recorded: 0.6 },
    minSignal: { origin: 'recorded' as const, recorded: 0.4 },
    jevEnabled: { origin: 'recorded' as const, recorded: true },
    jevModel: { origin: 'recorded' as const, recorded: 'jev' },
  },
});

describe('what a combined selection says of itself', () => {
  const c: CombinationView = { operation: 'first_not_second', sides: [record('a', 'fuel', true), record('b', 'ships', false)] };

  it('says what was combined and how, with each side’s numbers and criteria, also of a deleted one', () => {
    const page = text(renderToStaticMarkup(<CombinedCard combination={c} />));
    for (const words of ['“fuel”, but not “ships”', 'doesn’t count as kept', 'It kept 4 posts', '1 without an answer', 'Posts about ships.', 'No adverts.', '(deleted)', '0.60']) {
      expect(page).toContain(words);
    }
  });

  it('shows both sides’ verdicts of a post under their short names, and its origins and parts', () => {
    const verdicts = text(
      renderToStaticMarkup(
        <SideVerdicts
          sides={[
            { name: 'fuel', state: 'kept', reason: null, jev: { relevance: 0.9, signal: 0.7 } },
            { name: 'ships', state: 'left_out', reason: 'jev_off_topic', jev: null },
          ]}
        />,
      ),
    );
    expect(verdicts).toMatch(/fuel kept · jev 0\.90\/0\.70 .*ships left out: Off topic/);
    const row = text(
      renderToStaticMarkup(
        <PostRow post={{ channelTitle: 'c', url: 'u', date: 0, text: 'x', views: 0, isForward: false, comments: null as never, reactions: null as never, origins: ['fuel'], parts: ['north'] }} withoutCounts />,
      ),
    );
    expect(row).toContain('from fuel');
    expect(row).toContain('in the collection north');
  });
});
