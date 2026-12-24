import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { makeZip } from '../src/server/export/zip.js';

/** The ZIP of an export, written with node:zlib alone (#115). */

const files = [
  { name: 'findings.csv', data: Buffer.from('a,b\r\n'.repeat(2000)) },
  { name: 'method.md', data: Buffer.from('# Method — متن فارسی\n') },
  { name: 'empty.txt', data: Buffer.alloc(0) },
];
const WHEN = new Date('2026-03-04T05:06:08Z');

/** Reads the central directory, as an unzip tool does. */
function read(zip: Buffer) {
  const end = zip.length - 22;
  expect(zip.readUInt32LE(end)).toBe(0x06054b50);
  let at = zip.readUInt32LE(end + 16);
  return Array.from({ length: zip.readUInt16LE(end + 10) }, () => {
    expect(zip.readUInt32LE(at)).toBe(0x02014b50);
    const flags = zip.readUInt16LE(at + 8);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = inflateRawSync(zip.subarray(start, start + size));
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    return { name, flags, data };
  });
}

describe('makeZip', () => {
  it('holds every file with its bytes, names flagged as UTF-8', async () => {
    const zip = await makeZip(files, WHEN);
    const stored = read(zip);
    expect(stored.map((f) => [f.name, f.data.toString()])).toEqual(files.map((f) => [f.name, f.data.toString()]));
    expect(stored.every((f) => f.flags & 0x0800)).toBe(true);
  });

  it('gives the same bytes for the same files and date, and others for another date', async () => {
    const zip = await makeZip(files, WHEN);
    expect((await makeZip(files, WHEN)).equals(zip)).toBe(true);
    expect((await makeZip(files, new Date('2026-05-05T00:00:00Z'))).equals(zip)).toBe(false);
  });

  it('passes the system’s own test', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-'));
    try {
      const file = path.join(dir, 'x.zip');
      fs.writeFileSync(file, await makeZip(files, WHEN));
      execFileSync('unzip', ['-t', file]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
