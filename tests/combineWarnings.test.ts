/** The warnings of combining and refreshing, each at its limit (#165). */
import { describe, expect, it } from 'vitest';
import { incompleteChanges, incompleteOld, nearlySame, unevenSize, unevenTime } from '../src/shared/combineWarnings.js';
import type { CombineOperation } from '../src/shared/combine.js';
import { LIMITS } from '../src/shared/warnings.js';

describe('parts that cover different time', () => {
  it('warns under four fifths of shared time, and not at them or over', () => {
    expect(LIMITS.sharedTimeShare).toBe(0.8);
    expect(unevenTime(0.799, 'p')?.unusual).toContain('79 %');
    expect(unevenTime(0.8, 'p')).toBeNull();
    expect(unevenTime(0.801, 'p')).toBeNull();
    expect(unevenTime(1, 'p')).toBeNull();
  });
  it('says nothing where a window is unknown, warns where they share no time, and links to the project', () => {
    expect(unevenTime(null, 'p')).toBeNull();
    expect(unevenTime(0, 'p')?.link).toEqual({ href: '#/project/p', label: 'Open the project' });
  });
});

describe('sides of very different size', () => {
  const sides = (a: number, b: number) => [
    { name: 'harbour', posts: a },
    { name: 'station', posts: b },
  ];
  it('warns from more than ten times on, either way round', () => {
    expect(unevenSize(sides(99, 10))).toBeNull();
    expect(unevenSize(sides(100, 10))).toBeNull();
    expect(unevenSize(sides(101, 10))?.unusual).toBe('“harbour” has 101 posts and “station” 10: more than ten times as many.');
    expect(unevenSize(sides(10, 101))?.unusual).toContain('“station” has 101');
    expect(unevenSize(sides(101, 10))?.tryThis).toContain('shares');
  });
  it('compares nothing with a side without a post, and takes one post as any number', () => {
    expect(unevenSize(sides(0, 0))).toBeNull();
    expect(unevenSize(sides(50, 0))).toBeNull();
    expect(unevenSize(sides(1, 1))).toBeNull();
    expect(unevenSize(sides(10, 1))).toBeNull();
    expect(unevenSize(sides(11, 1))?.unusual).toContain('“station” 1:');
    expect(unevenSize([{ name: 'a', posts: 3 }])).toBeNull();
  });
  it('takes the largest and the smallest of several', () => {
    expect(unevenSize([...sides(40, 4), { name: 'school', posts: 41 }])?.unusual).toContain('“school” has 41 posts and “station” 4');
  });
});

describe('a combination that is nearly one of its originals', () => {
  const original = (name: string, kept: number, exists = true) => ({ id: name, name, kept, exists });
  const of = (operation: CombineOperation, size: number, a: number, b: number) => nearlySame(operation, size, [original('a', a), original('b', b)]);

  it('warns from 95 % of the posts of both, for a result that is inside an original', () => {
    expect(of('both', 94, 100, 500)).toBeNull();
    expect(of('both', 95, 100, 500)?.unusual).toContain('“a”');
    expect(of('both', 96, 100, 500)).not.toBeNull();
    expect(of('first_not_second', 95, 100, 500)).not.toBeNull();
    expect(of('first_not_second', 95, 500, 100)).toBeNull();
    expect(of('only_first', 95, 100, 7)).not.toBeNull();
    expect(of('only_second', 95, 7, 100)?.unusual).toContain('“b”');
  });
  it('and for one that holds an original', () => {
    expect(of('either', 105, 100, 6)).not.toBeNull();
    expect(of('either', 106, 100, 6)).toBeNull();
    expect(of('either', 100, 100, 100)?.unusual).toContain('“a” and “b”');
  });
  it('has nothing to say of an empty result or original, of one post in two, or of groups no original holds', () => {
    expect(of('both', 0, 0, 0)).toBeNull();
    expect(of('either', 1, 0, 0)).toBeNull();
    expect(of('either', 1, 1, 0)).not.toBeNull();
    expect(of('both', 1, 2, 9)).toBeNull();
    expect(of('neither', 100, 100, 100)).toBeNull();
    expect(of('no_answer', 100, 100, 100)).toBeNull();
  });
  it('links to the original, and says nothing where it was deleted and nothing can be done', () => {
    expect(of('both', 100, 100, 500)?.link).toEqual({ href: '#/selection/a', label: 'Open “a”' });
    expect(nearlySame('both', 100, [original('a', 100, false), original('b', 500)])).toBeNull();
  });
});

describe('an incomplete collection', () => {
  it('is said before a refresh, with what to do', () => {
    expect(incompleteOld('finished', 'p')).toBeNull();
    expect(incompleteOld('incomplete', 'p')?.link?.href).toBe('#/project/p');
  });
  it('is said of a comparison, by which of the two it is', () => {
    const side = (id: string, incomplete: boolean) => ({ id, incomplete });
    expect(incompleteChanges(side('e', false), side('l', false), 'p')).toEqual([]);
    const later = incompleteChanges(side('e', false), side('l', true), 'p');
    expect(later.map((n) => n.title)).toEqual(['The later collection is incomplete']);
    expect(later[0]!.link).toEqual({ href: '#/collection/e/refresh', label: 'Refresh the earlier one again' });
    const both = incompleteChanges(side('e', true), side('l', true), 'p');
    expect(both).toHaveLength(1);
    expect(both[0]!.title).toBe('Both collections are incomplete');
    expect(incompleteChanges(side('e', true), side('l', false), 'p')[0]!.link?.href).toBe('#/project/p');
  });
});
