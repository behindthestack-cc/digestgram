/**
 * What the measurement keeps: answers.json. It names a comment by its post's place in the file and
 * its `n`, and holds no text, no date and nothing about a person, so the report can still be made
 * when the texts are deleted. What the report needs to know of a comment are a few plain features,
 * none of which could bring a text back.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Stance } from '../../src/shared/commentNumbers.js';
import type { SampleComment } from './input.js';

export const LENGTHS = ['up to 20 characters', '21 to 80', '81 to 300', 'over 300'] as const;

export interface Features {
  length: (typeof LENGTHS)[number];
  /** Whether it answers a comment of the file. If not, it answers the post or a comment that isn't there. */
  answersComment: boolean;
  emojiOnly: boolean;
  question: boolean;
}

export function featuresOf({ text, answers }: Pick<SampleComment, 'text' | 'answers'>): Features {
  const chars = [...text.trim()].length;
  return {
    length: LENGTHS[chars <= 20 ? 0 : chars <= 80 ? 1 : chars <= 300 ? 2 : 3],
    answersComment: answers !== null,
    emojiOnly: /\p{Extended_Pictographic}/u.test(text) && !/[\p{L}\p{N}]/u.test(text),
    question: /[?？؟]/u.test(text),
  };
}

export interface JevVerdictOfComment {
  stance?: Stance;
  confidence?: number;
  probabilities?: Partial<Record<Stance, number>>;
  /** The probability that it is hostile. */
  hostile?: number;
}

export interface JudgeVerdictOfComment {
  stance?: Stance;
  hostile?: boolean;
}

export interface RequestRecord {
  at: string;
  model: string;
  role: 'jev' | 'judge';
  comments: number;
  tokensIn: number;
  tokensOut: number;
  /** What was charged. With `costUnknown` it is the most the request can have cost. */
  costUsd: number;
  costUnknown?: boolean;
  ms: number;
  /** "ok", or what went wrong in the app's own words. */
  outcome: string;
  cutOff: number;
  empty: number;
  refused: number;
  missing: number;
  outside: number;
}

export interface Stored {
  format: 1;
  wording: number;
  jevModel: string;
  judgeModel: string;
  /** From which probability on Jev's answer counts as hostile. */
  hostileFrom: number;
  posts: { post: number; lang: string }[];
  comments: { n: number; post: number; lang: string; features: Features; hasText: boolean; postHasText: boolean }[];
  jev: Record<string, JevVerdictOfComment>;
  judge: Record<string, JudgeVerdictOfComment>;
  requests: RequestRecord[];
}

export const ANSWERS_FILE = 'answers.json';

export const spent = (stored: Stored): number => stored.requests.reduce((sum, r) => sum + r.costUsd, 0);

export function readStored(out: string): Stored | null {
  const file = path.join(out, ANSWERS_FILE);
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Stored) : null;
}

/** Written aside and renamed, so a run that is stopped leaves the file whole. */
export function writeStored(out: string, stored: Stored): void {
  const file = path.join(out, ANSWERS_FILE);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(stored, null, 1));
  fs.renameSync(`${file}.tmp`, file);
}
