// What code adds to the statements of an answer to a question that read comments (#125): how many say
// what each rests on, counted from the findings, and whether a statement without findings rests on
// counts the writer was given. And it takes out numbers of commenters, as for the readers.

import { withoutCommenterNumbers } from '../commenterNumbers.js';
import type { AnswerSection, Statement } from '../../shared/answers.js';
import type { CommentAuthor } from '../../shared/questions.js';
import type { Sourced } from './sources.js';

const DIGIT = /\p{Nd}/u;

/** The value of a digit of any script: each script has ten of them in a row. */
function digitValue(digit: string): number {
  const at = digit.codePointAt(0)!;
  let start = at;
  while (DIGIT.test(String.fromCodePoint(start - 1))) start--;
  return (at - start) % 10;
}

const PERCENT = 'per\\s?cent|pro[cz]ent|процент|відсот|درصد|(?:بال|في\\s+ال)م(?:ئ|ائ)ة|por\\s?cien|por\\s?cent|pour\\s?cent';
/** A number that is part of something else: 2.5, 1/3, 5-7, 12:30, ½, 36 %, 36 percent, COVID-19, 3rd. */
const NO_COUNT = new RegExp(
  [
    '\\p{No}',
    '\\p{Nd}[^\\s\\p{L}\\p{Nd}]+\\p{Nd}',
    '[\\p{sc=Latin}\\p{sc=Cyrillic}][-‑]?\\p{Nd}|\\p{Nd}[-‑]?[\\p{sc=Latin}\\p{sc=Cyrillic}]',
    `\\p{Nd}\\s*(?:[%٪％]|${PERCENT})|(?:[%٪％]|yüzde)\\s*\\p{Nd}`,
  ].join('|'),
  'iu',
);

/**
 * The numbers a text holds in digits; null where one of them may be no count. A separator of thousands
 * belongs to its number.
 */
function numbersIn(text: string): number[] | null {
  const whole = text.replace(/(?<=\p{Nd})[,.'’٬\u00a0\u202f](?=\p{Nd}{3}(?!\p{Nd}))/gu, '');
  if (NO_COUNT.test(whole)) return null;
  return [...whole.matchAll(/\p{Nd}+/gu)].map(([digits]) => Number([...digits].map(digitValue).join('')));
}

/** The counts of the whole that a request holds. A statement with a number of one group has findings to name. */
export function countsIn(request: unknown, counts = new Set<number>()): Set<number> {
  if (typeof request === 'number') counts.add(request);
  else if (Array.isArray(request)) for (const item of request) countsIn(item, counts);
  else if (typeof request === 'object' && request !== null) {
    for (const [key, value] of Object.entries(request)) {
      if (key !== 'groups') countsIn(value, counts);
    }
  }
  return counts;
}

/** How many say what these findings say; nothing where no comment is among them. Every comment counts, once. */
function saidBy(findings: Sourced[]): Statement['said'] {
  const of = new Map(findings.flatMap((f) => (f.comment ? [[`${f.postId}:${f.comment.msgId}`, f] as const] : [])));
  if (of.size === 0) return undefined;
  const cited = [...of.values()];
  const posts = new Set(cited.map((f) => f.postId)).size;
  const byKind: Partial<Record<CommentAuthor, number>> = {};
  for (const f of cited) byKind[f.comment!.by ?? 'commenter'] = (byKind[f.comment!.by ?? 'commenter'] ?? 0) + 1;
  const { commenter, ...others } = byKind;
  // Commenters are counted under one post only, as for a group.
  const commenters = posts === 1 && commenter ? { commenters: new Set(cited.filter((f) => (f.comment!.by ?? 'commenter') === 'commenter').map((f) => f.comment!.commenter)).size } : {};
  const ofPosts = new Set(findings.filter((f) => !f.comment).map((f) => f.postId)).size;
  return { ...(ofPosts > 0 ? { posts: ofPosts } : {}), comments: { comments: cited.length, posts, ...commenters, ...others } };
}

export function withFacts(sections: AnswerSection[], byNumber: ReadonlyMap<number, Sourced>, counts: ReadonlySet<number>): AnswerSection[] {
  return sections.map((section) => ({
    title: withoutCommenterNumbers(section.title),
    statements: section.statements.map((s): Statement => {
      const text = withoutCommenterNumbers(s.text);
      // Where a number was taken out, the others say too little of the sentence.
      const numbers = s.findings.length === 0 && s.takenOut === 0 && text === s.text ? numbersIn(text) : null;
      const counted = numbers !== null && numbers.length > 0 && numbers.every((n) => counts.has(n));
      const said = saidBy(s.findings.map((n) => byNumber.get(n)!));
      return { ...s, text, ...(counted ? { counted: true as const } : {}), ...(said ? { said } : {}) };
    }),
  }));
}
