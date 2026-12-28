import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PostRow } from '../src/client/posts/PostRow.js';
import { PostFilters, filterOfDays } from '../src/client/posts/PostFilters.js';
import { originInAddress, searchInAddress, addressWithSearch } from '../src/client/posts/searchAddress.js';
import type { FilterCounts } from '../src/shared/postPages.js';
import { AnswerCard } from '../src/client/questions/Answer.js';
import { OriginTable } from '../src/client/questions/OriginTable.js';
import { Findings } from '../src/client/questions/Findings.js';
import { facetsOf, filterFindings, filterToParams, paramsToFilter, NO_FILTER, NO_SORT } from '../src/shared/findingFilter.js';
import { filterWords } from '../src/shared/findingChoice.js';
import { OriginSamplesNote } from '../src/client/scopeCheck/OriginSamplesNote.js';
import { shareWords } from '../src/shared/origin.js';
import { OriginChoice } from '../src/client/questions/OriginChoice.js';
import { bodyOf, startingState, trialKey } from '../src/client/questions/draft.js';
import type { QuestionFormData } from '../src/shared/questionForm.js';
import type { AnalysisView, FindingView } from '../src/shared/questions.js';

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
    expect(html).toContain('A post of several origins counts under each, so these can add up to more than the whole.');
  });

  it('says under the filter what the removal of repeats took from each part, where it took something', () => {
    const with_ = (originRepeats: FilterCounts['originRepeats']) => renderToStaticMarkup(<PostFilters filter={{}} counts={{ ...counts, originRepeats }} onChange={() => {}} />);
    expect(with_({ taken: [0, 2], unknown: 0 })).toContain('<bdi>&lt;b&gt;South&lt;/b&gt;</bdi>: 2 of its posts were left out as repeats of a post that only another origin has.');
    expect(with_({ taken: [0, 0], unknown: 1 })).toContain('For 1 post left out as a repeat, the post it repeats can’t be found again');
    expect(with_({ taken: [0, 0], unknown: 0 })).not.toContain('repeats');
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

const finding = (number: number, postId: number, channelId: string, origins: number[], more: Partial<FindingView> = {}): FindingView => ({
  id: number, number, part: 1, excluded: false, excludedReason: null, channelId, postId, quote: `q${number}`, readerQuote: null, quoteStart: null, quoteEnd: null,
  translation: `t${number}`, verified: true, reason: null, values: [], dayMarks: undefined, channel: `C${channelId}`, date: 1_770_000_000, url: null, origins, ...more,
});

const findings = [
  finding(1, 1, '1', [0]),
  finding(2, 2, '1', [0, 1]),
  finding(3, 3, '2', [1]),
  finding(4, 4, '2', [1], { excluded: true }),
  finding(5, 5, '2', [1], { verified: false }),
];

const analysis = {
  id: 'ana_1',
  columns: [],
  origins: { of: 'sides', names: ['شمال', '<i>South</i>'], hidden: false, asked: [{ posts: 40, channels: 3, shared: 1 }, { posts: 8, channels: 2, shared: 1 }], read: [40, 8] },
  answer: { model: 'm', groups: [], names: [], sections: [{ title: '', statements: [{ text: 'A.', findings: [1, 2, 3, 4] }] }] },
} as unknown as AnalysisView;

const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

describe('an answer on posts with origins', () => {
  it('names the findings of each origin where a part of a statement rests on one side only (#162)', () => {
    const page = (cited: number[]) => {
      const one = { ...analysis, answer: { ...analysis.answer!, groups: [], sections: [{ title: '', statements: [{ text: 'A.', findings: cited, takenOut: 0 }] }] } };
      return text(renderToStaticMarkup(<AnswerCard analysis={one} findings={findings} />));
    };
    // Finding 1 is of the first origin alone, finding 2 of both.
    expect(page([1, 2])).toContain('of 40 posts read · [1] [2]');
    expect(page([1, 2])).toContain('of 8 posts read · [2]');
    // All of the same origins: the lines say it already.
    expect(page([2])).not.toContain('read ·');
    // Findings that don't count aren't named, and make no difference.
    expect(page([1, 2, 4, 5])).toContain('of 8 posts read · [2] ');
    expect(page([3, 4, 5])).not.toContain('read ·');
  });

  it('leads from there to every finding, also where there are many, and to those of comments (#162)', () => {
    const many = Array.from({ length: 30 }, (_, i) => finding(i + 1, i + 1, '1', [i % 2], i > 27 ? { comment: { msgId: i, by: 'commenter', commenter: 7 } } as Partial<FindingView> : {}));
    const one = { ...analysis, answer: { ...analysis.answer!, sections: [{ title: '', statements: [{ text: 'A.', findings: many.map((f) => f.number), takenOut: 0 }] }] } };
    const html = renderToStaticMarkup(<AnswerCard analysis={one} findings={many} />);
    const [, first, second] = html.split('<li>');
    const linked = (line: string) => [...line.matchAll(/href="#\/analysis\/ana_1\/(\d+)"/g)].map((m) => Number(m[1]));
    expect(linked(first!)).toEqual(many.filter((f) => f.number % 2 === 1).map((f) => f.number));
    expect(linked(second!)).toEqual(many.filter((f) => f.number % 2 === 0).map((f) => f.number));
    expect(first).toContain('and 3 more');
    expect(html).not.toMatch(/commenter/i);
  });

  it('puts under each statement its numbers for each origin, of verified findings that aren’t excluded', () => {
    const html = renderToStaticMarkup(<AnswerCard analysis={analysis} findings={findings} />);
    expect(text(html)).toContain('شمال : 2 findings in 2 posts of 1 channel, of 40 posts read');
    expect(text(html)).toContain('&lt;i&gt;South&lt;/i&gt; : 2 findings in 2 posts of 2 channels, of 8 posts read');
    // Excluding a finding changes them at once.
    const without = findings.map((f) => (f.number === 1 ? { ...f, excluded: true } : f));
    expect(text(renderToStaticMarkup(<AnswerCard analysis={analysis} findings={without} />))).toContain('شمال : 1 finding in 1 post of 1 channel, of 40 posts read');
  });

  it('counts comments as comments under posts', () => {
    const commented = [finding(1, 1, '1', [0], { comment: { msgId: 7, by: null } }), finding(2, 1, '1', [0], { comment: { msgId: 8, by: null } })];
    const html = renderToStaticMarkup(<AnswerCard analysis={analysis} findings={commented} />);
    expect(text(html)).toContain('شمال : 2 comments under 1 post, of 40 posts read');
  });

  it('has a table of the origins with a share only from 20 posts on', () => {
    const html = text(renderToStaticMarkup(<OriginTable analysis={analysis} findings={findings} />));
    expect(html).toContain('40 posts asked · 3 channels · 2 posts with findings · share 5 %');
    expect(html).toContain('8 posts asked · 2 channels · 2 posts with findings · too few to compare');
    expect(html).toContain('A post of several origins counts under each, so these can add up to more than the whole.');
  });

  it('keeps what was asked and found where the number read isn’t known, and says so (#210)', () => {
    const { read: _, ...unknown } = analysis.origins!;
    const one = { ...analysis, origins: unknown };
    const table = text(renderToStaticMarkup(<OriginTable analysis={one} findings={findings} />));
    expect(table).toContain('40 posts asked · 3 channels · 2 posts with findings ');
    expect(table).toContain('8 posts asked · 2 channels · 2 posts with findings ');
    expect(table).toContain('How many posts of each origin were read isn’t known any more.');
    expect(table).not.toMatch(/share|\bread,|\d read|too few/i);
    expect(table).toContain('A post of several origins counts under each');
    const answer = text(renderToStaticMarkup(<AnswerCard analysis={one} findings={findings} />));
    expect(answer).toContain('شمال : 2 findings in 2 posts of 1 channel ');
    expect(answer).not.toMatch(/ read/);
  });

  it('writes a share as none or all only where it is', () => {
    expect([[0, 300], [1, 300], [6, 300], [299, 300], [300, 300], [3, 19]].map(([part, whole]) => shareWords(part!, whole!))).toEqual(['0 %', 'under 1 %', '2 %', 'over 99 %', '100 %', 'too few to compare']);
  });

  it('compares nothing with an origin that no asked post has, and says which posts are of none', () => {
    const one = { ...analysis, origins: { ...analysis.origins!, asked: [{ posts: 40, channels: 3, shared: 0 }, { posts: 0, channels: 0, shared: 0 }], read: [40, 0], none: 3 } };
    const table = text(renderToStaticMarkup(<OriginTable analysis={one} findings={findings} />));
    expect(table).toContain('&lt;i&gt;South&lt;/i&gt; none of the posts asked');
    expect(table).toContain('3 posts asked are of neither: the origin is “none”.');
    expect(table.split('too few to compare')).toHaveLength(1);
    expect(renderToStaticMarkup(<AnswerCard analysis={one} findings={findings} />)).not.toContain('South');
  });

  it('names an incomplete one beside its numbers, and says where the time can’t be compared', () => {
    const lacking = { ...analysis, origins: { ...analysis.origins!, incomplete: [1], sharedTime: null, uneven: false } };
    const html = text(renderToStaticMarkup(<OriginTable analysis={lacking} findings={findings} />));
    expect(html).toContain('too few to compare · incomplete, so some of its posts may be missing');
    expect(html.split('incomplete')).toHaveLength(2);
    expect(html).toContain('whether they cover the same time can’t be checked');
  });

  it('has a value for findings of posts without an origin, in the column, the filter and the address', () => {
    const some = [...findings, finding(6, 6, '3', []), finding(7, 7, '3', [], { postId: null, origins: undefined })];
    const filter = { ...NO_FILTER, origin: 'none' };
    expect(filterFindings(some, filter, []).map((f) => f.number)).toEqual([6]);
    expect(facetsOf(some, filter, []).origins).toEqual([{ value: '0', count: 2 }, { value: '1', count: 4 }, { value: 'none', count: 1 }]);
    expect(paramsToFilter(filterToParams(filter, NO_SORT)).filter.origin).toBe('none');
    expect(filterWords(filter, [], some, analysis.origins!.names)).toBe('origin: none');
    expect(text(renderToStaticMarkup(<Findings columns={[]} findings={some} origins={analysis.origins!.names} />))).toMatch(/Origin\s+none/);
  });

  it('says what a side that covers less time isn’t, and that the models weren’t told', () => {
    const uneven = { ...analysis, origins: { ...analysis.origins!, of: 'parts' as const, hidden: true, sharedTime: 0.4, uneven: true, read: [30, 8] } };
    const html = text(renderToStaticMarkup(<OriginTable analysis={uneven} findings={findings} />));
    expect(html).toContain('only 40 %');
    expect(html).toContain('One that covers less time has fewer posts for that reason alone.');
    expect(html).toContain('The models weren’t told where the posts came from.');
    expect(html).toContain('40 posts asked, 30 read');
    expect(html).toContain('share 7 %');
  });

  it('has a column in the findings, told apart from a column of the user’s own, and a filter', () => {
    const table = renderToStaticMarkup(<Findings columns={[{ name: 'origin', description: '', type: 'text', values: [] }]} findings={findings} origins={analysis.origins!.names} />);
    expect(text(table)).toContain('Origin (added by the app)');
    expect(table).toContain('<bdi>شمال</bdi>, <bdi>&lt;i&gt;South&lt;/i&gt;</bdi>');
    const filter = { ...NO_FILTER, origin: '1' };
    expect(filterFindings(findings, filter, []).map((f) => f.number)).toEqual([2, 3, 4, 5]);
    expect(facetsOf(findings, filter, []).origins).toEqual([{ value: '0', count: 2 }, { value: '1', count: 4 }]);
    const params = filterToParams(filter, NO_SORT);
    expect(paramsToFilter(params).filter.origin).toBe('1');
    expect(filterWords(filter, [], findings, analysis.origins!.names)).toBe('origin: <i>South</i>');
  });
});

describe('the form of a question on posts with origins', () => {
  const data = {
    defaults: { instructions: { reader: 'r', reconciler: 'w' }, fixed: {} as never, models: { reader: 'a', reconciler: 'b' }, partChars: 1000, projectLanguage: 'en' },
    from: null,
    origins: ['شمال', 'South'],
  } as unknown as QuestionFormData;

  it('offers to hide the origins from the models, off at first, and says what that can’t do', () => {
    const state = startingState(data);
    expect(bodyOf(state, data).hideOrigin).toBeUndefined();
    expect(bodyOf({ ...state, hideOrigin: true }, data).hideOrigin).toBe(true);
    expect(trialKey({ ...state, hideOrigin: true })).not.toBe(trialKey(state));
    const html = text(renderToStaticMarkup(<OriginChoice names={data.origins!} hidden={false} onChange={() => {}} />));
    expect(html).toContain('Channel names are still sent, so a model may still know which side a post is from.');
  });

  it('takes the choice of an earlier question, and sends nothing of it where posts have no origin', () => {
    const state = startingState({ ...data, from: { columns: [], instructions: data.defaults.instructions, models: data.defaults.models, partChars: 1000, question: 'q', hideOrigin: true } as never });
    expect(state.hideOrigin).toBe(true);
    expect(bodyOf(state, { ...data, origins: undefined }).hideOrigin).toBeUndefined();
  });
});

describe('the page of a check of a combined selection', () => {
  it('says how many posts of each sample are of which origin', () => {
    const html = text(renderToStaticMarkup(<OriginSamplesNote origins={{ names: ['شمال', 'South'], selected: [8, 4], both: 2, leftOut: 5 }} />));
    expect(html).toContain('Of the selected posts that were asked: شمال 8, South 4. 2 of them are of several origins and count under each.');
    expect(html).toContain('The 5 left-out posts that were asked have the origin none: only posts that the combination holds have one.');
    expect(renderToStaticMarkup(<OriginSamplesNote origins={undefined} />)).toBe('');
  });
});
