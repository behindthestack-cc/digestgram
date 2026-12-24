import { describe, expect, it } from 'vitest';
import { finder } from './helpers/privacyOracle.js';

/** The search of the oracle for privacy, against looking for each pattern by itself. */

const named = (patterns: Buffer[]) => patterns.map((bytes, i) => ({ bytes, what: String(i) }));
const plainly = (patterns: Buffer[], text: Buffer) => named(patterns).filter((p) => text.includes(p.bytes)).map((p) => p.what);
const found = (patterns: Buffer[], text: Buffer, anyCase = false) => [...finder(named(patterns), anyCase)(text)].sort((a, b) => Number(a) - Number(b));

describe('the search for many patterns at once', () => {
  it('finds overlapping patterns, one in another, and the same one twice', () => {
    const patterns = ['he', 'she', 'his', 'hers', 'ushers', 'e', 'he', 'rst'].map((p) => Buffer.from(p));
    expect(found(patterns, Buffer.from('ushers'))).toEqual(['0', '1', '3', '4', '5', '6']);
    expect(found(patterns, Buffer.from('hhis'))).toEqual(['2']);
    expect(found(patterns, Buffer.from(''))).toEqual([]);
    expect(found([], Buffer.from('ushers'))).toEqual([]);
  });

  it('finds every byte, at the beginning and at the end', () => {
    const patterns = Array.from({ length: 256 }, (_, byte) => Buffer.from([byte, 255 - byte]));
    const search = finder(named(patterns));
    for (const [i, pattern] of patterns.entries()) {
      expect([...search(pattern)]).toEqual([String(i)]);
      const text = Buffer.concat([Buffer.from([i]), pattern]);
      expect(new Set(search(text))).toEqual(new Set(plainly(patterns, text)));
    }
  });

  it('takes ASCII capitals for small letters only where it is asked to, and no other byte', () => {
    const patterns = [Buffer.from('anna'), Buffer.from('é'), Buffer.from('[x')];
    expect(found(patterns, Buffer.from('ANNA {X É'), true)).toEqual(['0']);
    expect(found(patterns, Buffer.from('ANNA'))).toEqual([]);
  });

  it('finds what a plain search finds, for made-up patterns and texts', () => {
    let seed = 5;
    const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
    let hits = 0;
    for (let round = 0; round < 3000; round++) {
      const letters = [2, 3, 5, 256][random(4)]!;
      const some = (length: number) => Buffer.from(Array.from({ length }, () => (letters === 256 ? random(256) : 97 + random(letters))));
      const patterns: Buffer[] = [];
      for (let n = random(10); n > 0; n--) {
        const other = patterns.length ? patterns[random(patterns.length)]! : some(3);
        // By itself, or the beginning, the end or a longer form of another one.
        const forms = [() => some(1 + random(6)), () => other.subarray(0, 1 + random(other.length)), () => other.subarray(random(other.length)), () => Buffer.concat([other, some(1 + random(3))])];
        patterns.push(forms[random(4)]!());
      }
      const text = Buffer.concat([some(random(40)), ...(patterns.length ? [patterns[random(patterns.length)]!] : []), some(random(5))]);
      const expected = plainly(patterns, text);
      hits += expected.length;
      const said = found(patterns, text);
      if (said.join() !== expected.join()) expect(said, `round ${round}`).toEqual(expected);
    }
    expect(hits).toBeGreaterThan(3000);
  });
});
