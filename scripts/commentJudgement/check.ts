/**
 * The file to read by hand: the one output with texts in it. Every text stands in a code block, so
 * nothing in it is shown as Markdown or HTML, loaded or followed.
 */
import type { Sample, SampleComment } from './input.js';
import { keyOf } from './input.js';
import { spent, type Stored } from './store.js';

export const CHECK_FILE = 'check-WITH-TEXTS-delete-with-the-texts.md';

const block = (text: string): string => {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}text\n${text}\n${fence}`;
};

const pct = (p: number) => p.toFixed(2);

/** Whether the two differ about a comment that both answered. */
export function disagree(stored: Stored, key: string): boolean {
  const jev = stored.jev[key];
  const judge = stored.judge[key];
  if (!jev || !judge) return false;
  const stance = jev.stance !== undefined && judge.stance !== undefined && jev.stance !== judge.stance;
  const hostile = jev.hostile !== undefined && judge.hostile !== undefined && jev.hostile >= stored.hostileFrom !== judge.hostile;
  return stance || hostile;
}

function verdicts(stored: Stored, key: string): string {
  const jev = stored.jev[key];
  const judge = stored.judge[key];
  const all = jev?.probabilities ? Object.entries(jev.probabilities).map(([s, p]) => `${s} ${pct(p)}`).join(', ') : '';
  const jevStance = jev?.stance ? `${jev.stance}${jev.confidence !== undefined ? `, confidence ${pct(jev.confidence)}` : ''}${all ? ` (${all})` : ''}` : 'no verdict';
  const jevHostile = jev?.hostile !== undefined ? `${jev.hostile >= stored.hostileFrom ? 'hostile' : 'not hostile'} (probability ${pct(jev.hostile)})` : 'no verdict';
  const judgeHostile = judge?.hostile === undefined ? 'no verdict' : judge.hostile ? 'hostile' : 'not hostile';
  return `| | stance | hostile |\n|---|---|---|\n| Jev | ${jevStance} | ${jevHostile} |\n| strong model | ${judge?.stance ?? 'no verdict'} | ${judgeHostile} |`;
}

export function checkFile(sample: Sample, stored: Stored): string {
  const sum = (key: 'cutOff' | 'empty' | 'refused' | 'missing' | 'outside' | 'tokensIn' | 'tokensOut' | 'ms') => stored.requests.reduce((n, r) => n + r[key], 0);
  const failed = stored.requests.filter((r) => r.outcome !== 'ok').length;
  const byKey = new Map(sample.comments.map((c) => [keyOf(c), c]));
  const asked = sample.comments.filter((c) => stored.jev[keyOf(c)] || stored.judge[keyOf(c)]);
  const first = asked.filter((c) => disagree(stored, keyOf(c)));
  const rest = asked.filter((c) => !disagree(stored, keyOf(c)));

  const entry = (c: SampleComment): string => {
    const answered = c.answers === null ? null : byKey.get(keyOf({ post: c.post, n: c.answers }))!;
    return [
      `## Comment ${c.n}, post ${c.post}, ${c.lang}${disagree(stored, keyOf(c)) ? ': they disagree' : ''}`,
      `Post:\n\n${block(sample.posts[c.post - 1]!.text)}`,
      answered ? `It answers comment ${answered.n}:\n\n${block(answered.text)}` : 'It answers the post, or a comment that isn’t in the file.',
      `Comment:\n\n${block(c.text)}`,
      verdicts(stored, keyOf(c)),
    ].join('\n\n');
  };

  const head = `# Check file: WITH TEXTS

**This file holds the texts of the sample. It must be deleted with the texts.** It is not needed for the report.

${asked.length} of ${sample.comments.length} comments have a verdict. They disagree on ${first.length}, which come first.

Over ${stored.requests.length} requests: cut off: ${sum('cutOff')}, empty: ${sum('empty')}, refused: ${sum('refused')}, outside the list: ${sum('outside')}, without a verdict: ${sum('missing')}, failed: ${failed}.
Tokens: ${sum('tokensIn')} in, ${sum('tokensOut')} out. Time: ${(sum('ms') / 1000).toFixed(1)} s. Charged: $${spent(stored).toFixed(4)}.`;

  const requests = `## Requests

| # | when | model | comments | tokens in | tokens out | USD | seconds | how it ended | cut off | empty | refused | outside the list | without a verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
${stored.requests
  .map((r, i) => `| ${i + 1} | ${r.at} | ${r.model} | ${r.comments} | ${r.tokensIn} | ${r.tokensOut} | ${r.costUsd.toFixed(5)}${r.costUnknown ? ' (at most; not known)' : ''} | ${(r.ms / 1000).toFixed(1)} | ${r.outcome} | ${r.cutOff} | ${r.empty} | ${r.refused} | ${r.outside} | ${r.missing} |`)
  .join('\n')}`;

  return `${[head, ...first.map(entry), ...rest.map(entry), requests].join('\n\n')}\n`;
}
