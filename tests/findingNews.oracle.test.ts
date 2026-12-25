import { describe, expect, it } from 'vitest';
import { groupFindings, placeOf, type Fate, type Mark, type NewsFinding, type SideFacts } from '../src/server/findingNews/group.js';
import { isGone, isNew } from '../src/shared/findingNews.js';

/**
 * Seeded pairs of analyses and refreshes of refreshes (#164). The world knows what happened to every
 * post, the readers find more and less each time, and every claim of the groups is checked against it.
 */

function random(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return (s >>> 8) % n;
  };
}

/** The third says otherwise in each version, the fourth is the same but for its number, in the digits of either script. */
const digits = (n: number, version: number) => (version % 2 ? String(n).replace(/\d/g, (d) => String.fromCharCode(0x06f0 + Number(d))) : String(n));
const boats = (version: number) => 1000 + Math.floor(version / 2) * 7;
const sentences = (post: number, version: number) => [
  `Claim ${post} 0 stays about quay 0.`,
  `Claim ${post} 1 stays about quay 1.`,
  `Claim ${post} 2 version ${version} closes gate ${version}.`,
  `In the harbour of the old town there were ${digits(boats(version), version)} boats that day.`,
];

interface Post {
  version: number;
  /** Telegram returns it, and it is in the window. */
  state: 'there' | 'deleted' | 'window';
  comments: string[];
}

interface Analysis {
  facts: SideFacts;
  findings: NewsFinding[];
  world: Map<string, Post>;
}

/** One reading of the world: which posts are kept and read, and what a reader finds in each. */
function analyse(world: Map<string, Post>, next: (n: number) => number, asBefore?: Analysis): Analysis {
  const facts: SideFacts = { read: new Set(), kept: new Set(), unanswered: new Set(), posts: new Map(), comments: new Map() };
  const findings: NewsFinding[] = [];
  const add = (post: string, comment: number | null, quote: string, excluded: boolean) =>
    findings.push({ number: findings.length + 1, post, comment, place: placeOf(post, comment), fixed: '[]', quote, excluded });
  for (const [key, post] of world) {
    if (post.state !== 'there') continue;
    const text = sentences(Number(key.slice(2)), post.version).join(' ');
    facts.posts.set(key, text);
    const kept = next(10) > 0 || asBefore !== undefined && asBefore.facts.kept.has(key);
    if (kept) facts.kept.add(key);
    post.comments.forEach((c, i) => {
      if (next(3) > 0) facts.comments.set(placeOf(key, i + 1)!, c);
    });
    if (!kept || next(10) === 0) continue;
    facts.read.add(key);
    sentences(Number(key.slice(2)), post.version).forEach((quote) => {
      if (next(3) > 0) add(key, null, quote, next(10) === 0);
    });
    post.comments.forEach((c, i) => {
      if (facts.comments.has(placeOf(key, i + 1)!) && next(2) === 0) add(key, i + 1, c, false);
    });
  }
  return { facts, findings, world };
}

function change(world: Map<string, Post>, next: (n: number) => number): Map<string, Post> {
  const made = new Map<string, Post>();
  for (const [key, post] of world) {
    const what = next(10);
    made.set(key, { ...post, version: post.version + (what === 0 ? 1 + next(2) : 0), state: post.state !== 'there' || what === 1 ? (post.state === 'there' ? 'deleted' : post.state) : what === 2 ? 'window' : 'there' });
  }
  const size = world.size;
  for (let i = 0; i < 1 + next(5); i++) made.set(`c:${size + i}`, { version: 0, state: 'there', comments: [] });
  return made;
}

function fatesOf(a: Analysis, b: Analysis): Map<string, Fate> {
  const fates = new Map<string, Fate>();
  for (const [key, text] of b.facts.posts) fates.set(key, !a.facts.posts.has(key) ? 'new' : a.facts.posts.get(key) === text ? 'same' : 'edited');
  for (const key of a.facts.posts.keys()) if (!b.facts.posts.has(key)) fates.set(key, b.world.get(key)!.state === 'window' ? 'window' : 'gone');
  return fates;
}

const compare = (a: Analysis, b: Analysis) => groupFindings(a.findings, b.findings, { before: a.facts, now: b.facts }, fatesOf(a, b));

function check(a: Analysis, b: Analysis) {
  const marks = compare(a, b);
  // Every finding in exactly one group, and the numbers add up.
  expect(marks.before.size).toBe(a.findings.length);
  expect(marks.now.size).toBe(b.findings.length);
  const known = (m: Map<number, Mark>) => [...m.values()].filter((x) => x.same !== undefined).length;
  expect(known(marks.before)).toBe(known(marks.now));
  expect(new Set([...marks.now.values()].flatMap((m) => m.same ?? [])).size).toBe(known(marks.now));

  // The fourth sentence is the same finding exactly where its number is, in whatever digits.
  const boatsOf = (side: Analysis) => side.findings.filter((f) => f.comment === null && f.quote.startsWith('In the harbour'));
  for (const f of boatsOf(b)) {
    const other = boatsOf(a).find((x) => x.post === f.post);
    if (!other) continue;
    const [was, is] = [a.world.get(f.post!)!.version, b.world.get(f.post!)!.version];
    const expected = was === is ? ['known', 'known'] : boats(was) === boats(is) ? ['known_edited', 'known_edited'] : ['gone_edited', 'new_edited'];
    expect([marks.before.get(other.number)!.group, marks.now.get(f.number)!.group]).toEqual(expected);
  }
  for (const [side, of] of [[marks.before, a], [marks.now, b]] as const)
    for (const f of of.findings) {
      const { group } = side.get(f.number)!;
      if (group === 'known_edited') expect(unchanged(f.post!)).toBe(false);
      if (group === 'known' && f.comment === null) expect(unchanged(f.post!)).toBe(true);
    }

  function unchanged(key: string) {
    return a.facts.posts.get(key) === b.facts.posts.get(key);
  }
  for (const f of b.findings) {
    const { group } = marks.now.get(f.number)!;
    expect(isGone(group)).toBe(false);
    if (group === 'new_post') expect(a.facts.posts.has(f.post!)).toBe(false);
    if (group === 'new_edited') expect(a.facts.posts.get(f.post!)).not.toContain(f.quote);
    if (group === 'new_kept') expect(a.facts.kept.has(f.post!)).toBe(false);
    // A post read twice with the same text never gives news.
    if (unchanged(f.post!) && a.facts.read.has(f.post!)) expect(isNew(group)).toBe(false);
  }
  for (const f of a.findings) {
    const { group } = marks.before.get(f.number)!;
    expect(isNew(group)).toBe(false);
    if (group === 'gone_not_returned') expect(b.world.get(f.post!)!.state).toBe('deleted');
    if (group === 'gone_window') expect(b.world.get(f.post!)!.state).toBe('window');
    if (group === 'gone_not_kept') expect(b.facts.kept.has(f.post!)).toBe(false);
    if (group === 'gone_edited') expect(b.facts.posts.get(f.post!)).not.toContain(f.quote);
    if (unchanged(f.post!) && b.facts.read.has(f.post!)) expect(isGone(group)).toBe(false);
  }
}

describe('the groups of seeded pairs', () => {
  it.each(Array.from({ length: 30 }, (_, i) => i + 1))('seed %i', (seed) => {
    const next = random(seed);
    let world = new Map<string, Post>(Array.from({ length: 20 }, (_, i) => [`c:${i}`, { version: 0, state: 'there' as const, comments: i % 4 === 0 ? [`Comment one of ${i}`, `Comment two of ${i}`] : [] }]));
    const chain = [analyse(world, next)];
    for (let i = 0; i < 2; i++) {
      world = change(world, next);
      chain.push(analyse(world, next, chain[0]));
    }
    check(chain[0]!, chain[1]!);
    check(chain[1]!, chain[2]!);
    // A refresh of a refresh against the first one.
    check(chain[0]!, chain[2]!);

    // The same posts and the same answers: nothing is new.
    const same = compare(chain[2]!, chain[2]!);
    expect([...same.now.values()].every((m) => m.group === 'known')).toBe(true);
  });
});
