import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PostRow } from '../src/client/posts/PostRow.js';
import { PostFilters, filterOfDays } from '../src/client/posts/PostFilters.js';
import { originInAddress, searchInAddress, addressWithSearch } from '../src/client/posts/searchAddress.js';
import type { FilterCounts } from '../src/shared/postPages.js';

/** What the pages show of the origin of a post (#162). */

const post = { channelTitle: 'Rock pools', url: 'https://t.me/x/1', date: 1_770_000_000, views: 3, isForward: false, comments: 'unknown' as const, reactions: 'unknown' as const, text: 'A crab.' };

const counts: FilterCounts = {
  stages: null,
  reasons: [],
  channels: [],
  matching: null,
  origins: [
    { value: '0', name: 'شمال', count: 3 },
    { value: '1', name: '<b>South</b>', count: 2 },
    { value: 'none', name: 'none', count: 1 },
  ],
};

describe('the list of posts', () => {
  it('offers a filter by origin with its counts, and says that a post of several counts under each', () => {
    const html = renderToStaticMarkup(<PostFilters filter={{}} counts={counts} onChange={() => {}} />);
    expect(html).toContain('Origin');
    expect(html).toContain('⁨شمال⁩ (3)');
    expect(html).toContain('&lt;b&gt;South&lt;/b&gt;');
    expect(html).toContain('none (1)');
    expect(html).toContain('A post of several origins counts under each, so these add up to more than the whole.');
  });

  it('has no such filter where posts have no origin', () => {
    const html = renderToStaticMarkup(<PostFilters filter={{}} counts={{ ...counts, origins: undefined }} onChange={() => {}} />);
    expect(html).not.toContain('Origin');
  });

  it('keeps each name of a post’s origins to its own direction', () => {
    const html = renderToStaticMarkup(<PostRow post={{ ...post, origins: ['شمال', 'South'] }} />);
    expect(html).toContain('<bdi>شمال</bdi>, <bdi>South</bdi>');
  });

  it('keeps the filter in the address beside the search, and asks the server with it', () => {
    const address = addressWithSearch('#/selection/sel_1', 'crab', '1');
    expect(address).toBe('#/selection/sel_1?q=crab&origin=1');
    expect([searchInAddress(address), originInAddress(address)]).toEqual(['crab', '1']);
    expect(originInAddress('#/selection/sel_1')).toBe('');
    expect(addressWithSearch('#/selection/sel_1?q=a&origin=1', '', 'none')).toBe('#/selection/sel_1?origin=none');
    expect(filterOfDays({ origin: '1' }).origin).toBe('1');
  });
});
