import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WalkCountsNote } from '../src/client/WalkCountsNote.js';

/** The Run page's channels are counted by the walk's thresholds, its funnel by the selection's (#82). */

const note = (channelCounts: number[], surviving: number) =>
  renderToStaticMarkup(<WalkCountsNote channels={channelCounts.map((postsAfterJev) => ({ stats: { postsAfterJev } }))} surviving={surviving} />);

describe('the note on the channel counts', () => {
  it('says which thresholds each count goes by when the two differ', () => {
    expect(note([2, 0], 5)).toContain('the walk’s thresholds');
    expect(note([2, 0], 5)).toContain('the selection’s');
  });

  it('is left out when the counts agree', () => {
    expect(note([2, 3], 5)).toBe('');
  });
});
