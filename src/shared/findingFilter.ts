// Which findings a filter means, and in which order they are. One module without a database or a
// browser: the page shows with it, and what makes a selection or an export from a filter (#113,
// #115) asks it on the server, so that the two can't differ.

import { SIDES, type Side } from './commentSide.js';
import type { UnifiedName } from './answers.js';
import { isDayMarked } from './dayMark.js';
import { dayOf } from './findingCounts.js';
import { normalise } from './normalise.js';
import { hasOrigin, NO_ORIGIN, originValue } from './origin.js';
import { UNCLEAR, type Column, type FindingView } from './questions.js';
import { matches, readQuery } from './searchQuery.js';

export interface FindingFilter {
  /** A search in quote and translation, with the rules of the posts' search. */
  q: string;
  /** A channel's id; null means all. */
  channel: string | null;
  /** Days in UTC, `YYYY-MM-DD`, both included. */
  from: string | null;
  to: string | null;
  verified: boolean | null;
  excluded: boolean | null;
  /** Whether a day of it was marked as not fitting its post (#150). */
  day: boolean | null;
  /** Findings of posts or of comments (#125); absent means both. */
  kind?: 'post' | 'comment';
  /** Comments of this side towards their post (#125); absent means all. */
  side?: Side | 'unrecorded';
  /** The place of an origin (#162): findings of posts that have it. */
  origin?: string;
  /** By the number of the column: the value it has (for a free column, the unified name or the value). */
  values: Record<number, string>;
  /** By the number of the column: a search in its value, for a free text column. */
  texts: Record<number, string>;
}

export const NO_FILTER: FindingFilter = { q: '', channel: null, from: null, to: null, verified: null, excluded: null, day: null, values: {}, texts: {} };

export type SortKey = 'number' | 'date' | 'channel' | 'quote' | 'translation' | 'verified' | 'excluded' | `c${number}`;

export interface FindingSort {
  key: SortKey;
  desc: boolean;
}

export const NO_SORT: FindingSort = { key: 'number', desc: false };

export const isFiltered = (f: FindingFilter): boolean =>
  f.q.trim() !== '' ||
  f.channel !== null ||
  f.from !== null ||
  f.to !== null ||
  f.verified !== null ||
  f.excluded !== null ||
  f.day !== null ||
  f.kind !== undefined ||
  f.side !== undefined ||
  f.origin !== undefined ||
  Object.keys(f.values).length > 0 ||
  Object.values(f.texts).some((t) => t.trim() !== '');

/** Normalising thousands of quotes takes a moment, and a search is typed a letter at a time. */
const searched = new WeakMap<FindingView, string>();
function searchText(f: FindingView): string {
  let text = searched.get(f);
  if (text === undefined) {
    text = `${normalise(f.quote)}\n${normalise(f.translation)}`;
    searched.set(f, text);
  }
  return text;
}

const kindOf = (f: FindingView): 'post' | 'comment' => (f.comment ? 'comment' : 'post');
/** Undefined for a finding of a post, which has no side. */
const sideOf = (f: FindingView): Side | 'unrecorded' | undefined => (f.comment ? (f.commentSide ?? 'unrecorded') : undefined);

type ShownAs = (column: number, value: string) => string;

function shownAsOf(columns: Column[], names: UnifiedName[]): ShownAs {
  const maps = columns.map((c) => new Map(c.type === 'text' ? names.filter((n) => n.column === c.name).map((n) => [n.value, n.shownAs]) : []));
  return (column, value) => maps[column]?.get(value) ?? value;
}

/** The parts of a filter; a finding passes if it passes all of them. */
type Test = { dimension: string; passes: (f: FindingView) => boolean };

function testsOf(filter: FindingFilter, shownAs: ShownAs): Test[] {
  const tests: Test[] = [];
  const add = (dimension: string, passes: Test['passes']) => tests.push({ dimension, passes });
  const query = readQuery(filter.q);
  if (query.terms.length > 0) add('q', (f) => matches(searchText(f), query));
  if (filter.channel !== null) add('channel', (f) => f.channelId === filter.channel);
  if (filter.from !== null) add('from', (f) => f.date !== null && dayOf(f.date) >= filter.from!);
  if (filter.to !== null) add('to', (f) => f.date !== null && dayOf(f.date) <= filter.to!);
  if (filter.verified !== null) add('verified', (f) => f.verified === filter.verified);
  if (filter.excluded !== null) add('excluded', (f) => f.excluded === filter.excluded);
  if (filter.day !== null) add('day', (f) => isDayMarked(f) === filter.day);
  if (filter.kind) add('kind', (f) => kindOf(f) === filter.kind);
  if (filter.side) add('side', (f) => sideOf(f) === filter.side);
  if (filter.origin !== undefined) add('origin', (f) => f.origins !== undefined && hasOrigin(f.origins, filter.origin!));
  for (const [key, value] of Object.entries(filter.values)) {
    const i = Number(key);
    add(`c${i}`, (f) => shownAs(i, f.values[i]?.value ?? '') === value);
  }
  for (const [key, text] of Object.entries(filter.texts)) {
    const i = Number(key);
    const terms = readQuery(text);
    if (terms.terms.length === 0) continue;
    const known = new Map<string, boolean>();
    add(`t${i}`, (f) => {
      const value = f.values[i]?.value ?? '';
      let found = known.get(value);
      if (found === undefined) {
        // A name that was put together is found under either spelling.
        const shown = shownAs(i, value);
        found = matches(normalise(shown === value ? value : `${value}\n${shown}`), terms);
        known.set(value, found);
      }
      return found;
    });
  }
  return tests;
}

export function filterFindings(findings: FindingView[], filter: FindingFilter, columns: Column[], names: UnifiedName[] = []): FindingView[] {
  const tests = testsOf(filter, shownAsOf(columns, names));
  return tests.length === 0 ? findings : findings.filter((f) => tests.every((t) => t.passes(f)));
}

export interface ValueCount {
  value: string;
  count: number;
}

export interface Facets {
  /**
   * By column: every value of a fixed list; the names of a free column where the answer unified some;
   * else null. The value that is filtered by is always there, also with nothing left to count.
   */
  columns: (ValueCount[] | null)[];
  channels: (ValueCount & { label: string })[];
  verified: { yes: number; no: number };
  excluded: { yes: number; no: number };
  day: { marked: number; unmarked: number };
  /** Only where some findings are of comments. */
  kinds?: { post: number; comment: number };
  /** Only where posts have an origin (#162): by the origin's place. */
  origins?: ValueCount[];
  /** Only where some findings are of comments: the sides that occur. */
  sides?: (ValueCount & { value: Side | 'unrecorded' })[];
}

/** How often each value occurs under the other filters: one pass, however many filters there are. */
export function facetsOf(findings: FindingView[], filter: FindingFilter, columns: Column[], names: UnifiedName[] = []): Facets {
  const shownAs = shownAsOf(columns, names);
  const tests = testsOf(filter, shownAs);
  const counted = columns.map((c, i) => c.type === 'list' || filter.values[i] !== undefined || names.some((n) => n.column === c.name));
  const perColumn = columns.map((c) => new Map<string, number>(c.type === 'list' ? c.values.map((v) => [v, 0]) : []));
  const channels = new Map<string, { label: string; count: number }>();
  const verified = { yes: 0, no: 0 };
  const excluded = { yes: 0, no: 0 };
  const day = { marked: 0, unmarked: 0 };
  const kinds = filter.kind || findings.some((f) => f.comment) ? { post: 0, comment: 0 } : undefined;
  const sides = new Map<string, number>();
  const origins = new Map<string, number>();
  const count = (map: Map<string, number>, value: string) => map.set(value, (map.get(value) ?? 0) + 1);

  for (const f of findings) {
    // Passing all: it counts everywhere. Failing one dimension only: it counts for that one.
    let failed: string | null = null;
    let failures = 0;
    for (const t of tests) {
      if (t.passes(f)) continue;
      failed = t.dimension;
      if (++failures > 1) break;
    }
    if (failures > 1) continue;
    const counts = (dimension: string) => failed === null || failed === dimension;
    if (counts('channel') && f.channelId !== null) {
      const known = channels.get(f.channelId);
      if (known) known.count++;
      else channels.set(f.channelId, { label: f.channel ?? f.channelId, count: 1 });
    }
    if (counts('verified')) verified[f.verified ? 'yes' : 'no']++;
    if (counts('excluded')) excluded[f.excluded ? 'yes' : 'no']++;
    if (counts('day')) day[isDayMarked(f) ? 'marked' : 'unmarked']++;
    if (kinds && counts('kind')) kinds[kindOf(f)]++;
    for (const value of f.origins?.length === 0 ? [NO_ORIGIN] : (f.origins ?? []).map(originValue)) origins.set(value, (origins.get(value) ?? 0) + (counts('origin') ? 1 : 0));
    const side = sideOf(f);
    if (side && counts('side')) count(sides, side);
    for (let i = 0; i < columns.length; i++) {
      if (!counted[i] || !counts(`c${i}`)) continue;
      const value = shownAs(i, f.values[i]?.value ?? '');
      // A free column's empty cells are no name.
      if (value !== '' || filter.values[i] === '') count(perColumn[i]!, value);
    }
  }
  for (const [key, value] of Object.entries(filter.values)) {
    const values = perColumn[Number(key)];
    if (values && !values.has(value)) values.set(value, 0);
  }
  if (filter.origin !== undefined && !origins.has(filter.origin)) origins.set(filter.origin, 0);
  if (filter.channel !== null && !channels.has(filter.channel)) {
    const label = findings.find((f) => f.channelId === filter.channel)?.channel ?? filter.channel;
    channels.set(filter.channel, { label, count: 0 });
  }

  const collator = new Intl.Collator('en', { numeric: true });
  const byCount = (a: ValueCount, b: ValueCount) => b.count - a.count || collator.compare(a.value, b.value);
  return {
    columns: columns.map((c, i) => {
      if (!counted[i]) return null;
      const counts = [...perColumn[i]!].map(([value, n]) => ({ value, count: n }));
      // A list in the order it was given; names by how often they are there.
      return c.type === 'list' ? counts : counts.sort(byCount);
    }),
    channels: [...channels].map(([value, c]) => ({ value, ...c })).sort(byCount),
    verified,
    excluded,
    day,
    ...(origins.size > 0 ? { origins: [...origins].sort(([a], [b]) => (a === NO_ORIGIN ? 1 : b === NO_ORIGIN ? -1 : Number(a) - Number(b))).map(([value, count]) => ({ value, count })) } : {}),
    ...(kinds && { kinds }),
    ...(kinds && { sides: [...SIDES, 'unrecorded' as const].filter((s) => sides.has(s) || filter.side === s).map((value) => ({ value, count: sides.get(value) ?? 0 })) }),
  };
}

/** The rules of the language that the values are mostly in; other scripts keep their usual order. */
function collatorFor(values: string[]): Intl.Collator {
  const sample = values.slice(0, 500).join('');
  const locale = /[پچژگ]/.test(sample)
    ? 'fa'
    : /\p{Script=Arabic}/u.test(sample)
      ? 'ar'
      : /[єіїґ]/i.test(sample)
        ? 'uk'
        : /\p{Script=Cyrillic}/u.test(sample)
          ? 'ru'
          : 'en';
  return new Intl.Collator(locale, { numeric: true });
}

/** A finding's sort value; null where there is none, which goes last. */
function sortValue(f: FindingView, key: SortKey): string | number | null {
  switch (key) {
    case 'number':
      return f.number;
    case 'date':
      return f.date;
    case 'channel':
      return f.channel;
    case 'quote':
      return f.quote || null;
    case 'translation':
      return f.translation || null;
    case 'verified':
      return f.verified ? 0 : 1;
    case 'excluded':
      return f.excluded ? 1 : 0;
    default: {
      const value = f.values[Number(key.slice(1))]?.value;
      return value && value !== UNCLEAR ? value : null;
    }
  }
}

/** A new list in the asked order: total, because the number decides between equals. */
export function sortFindings(findings: FindingView[], sort: FindingSort): FindingView[] {
  const sign = sort.desc ? -1 : 1;
  const keyed = findings.map((f) => ({ f, v: sortValue(f, sort.key) }));
  const texts = keyed.flatMap((k) => (typeof k.v === 'string' ? [k.v] : []));
  const collator = texts.length > 0 ? collatorFor(texts) : null;
  keyed.sort((a, b) => {
    if (a.v === null || b.v === null) {
      return a.v === b.v ? a.f.number - b.f.number : a.v === null ? 1 : -1;
    }
    const compared = typeof a.v === 'number' ? a.v - (b.v as number) : collator!.compare(a.v, b.v as string);
    return compared !== 0 ? sign * compared : (sort.key === 'number' ? sign : 1) * (a.f.number - b.f.number);
  });
  return keyed.map((k) => k.f);
}

// ---------------------------------------------------------------- the address

const YES_NO = { yes: true, no: false } as const;
const SORT_KEYS = /^(number|date|channel|quote|translation|verified|excluded|c\d{1,2})$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The parameters of a filter and a sorting; `prefix` keeps two tables of one address apart. */
export function filterToParams(filter: FindingFilter, sort: FindingSort, prefix = ''): URLSearchParams {
  const params = new URLSearchParams();
  const add = (name: string, value: string) => params.set(prefix + name, value);
  if (filter.q.trim() !== '') add('q', filter.q);
  if (filter.channel !== null) add('ch', filter.channel);
  if (filter.from !== null) add('from', filter.from);
  if (filter.to !== null) add('to', filter.to);
  if (filter.verified !== null) add('v', filter.verified ? 'yes' : 'no');
  if (filter.excluded !== null) add('x', filter.excluded ? 'yes' : 'no');
  if (filter.day !== null) add('d', filter.day ? 'yes' : 'no');
  if (filter.kind) add('in', filter.kind);
  if (filter.side) add('side', filter.side);
  if (filter.origin !== undefined) add('or', filter.origin);
  for (const [i, value] of Object.entries(filter.values)) add(`c${i}`, value);
  for (const [i, text] of Object.entries(filter.texts)) if (text.trim() !== '') add(`t${i}`, text);
  if (sort.key !== NO_SORT.key) add('sort', sort.key);
  if (sort.desc) add('dir', 'desc');
  return params;
}

export function paramsToFilter(params: URLSearchParams, prefix = ''): { filter: FindingFilter; sort: FindingSort } {
  const get = (name: string) => params.get(prefix + name);
  const yesNo = (name: string): boolean | null => {
    const value = get(name);
    return value === 'yes' || value === 'no' ? YES_NO[value] : null;
  };
  const day = (name: string) => {
    const value = get(name);
    return value !== null && DAY.test(value) ? value : null;
  };
  const values: Record<number, string> = {};
  const texts: Record<number, string> = {};
  for (const [name, value] of params) {
    if (!name.startsWith(prefix)) continue;
    const column = /^([ct])(\d{1,2})$/.exec(name.slice(prefix.length));
    if (column) (column[1] === 'c' ? values : texts)[Number(column[2])] = value;
  }
  const key = get('sort');
  const kind = get('in');
  const side = [...SIDES, 'unrecorded' as const].find((s) => s === get('side'));
  const origin = get('or');
  return {
    filter: { q: get('q') ?? '', channel: get('ch'), from: day('from'), to: day('to'), verified: yesNo('v'), excluded: yesNo('x'), day: yesNo('d'), ...(kind === 'post' || kind === 'comment' ? { kind } : {}), ...(side ? { side } : {}), ...(origin !== null && /^(none|\d{1,3})$/.test(origin) ? { origin } : {}), values, texts },
    sort: { key: key !== null && SORT_KEYS.test(key) ? (key as SortKey) : NO_SORT.key, desc: get('dir') === 'desc' },
  };
}
