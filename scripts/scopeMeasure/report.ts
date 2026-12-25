/**
 * The page in docs/research: the numbers of the stored answers with words around them. No channel,
 * topic, question or post text goes in, only counts and shares.
 */
import type { ScopeResult } from '../../src/shared/scopeCheck.js';
import { BANDS, bandOf, MEASURED, READER_FALSE_YES } from '../../src/server/scopeCheck/secondStage.js';
import type { Prices } from './asking.js';
import type { BlindScore, Hand } from './blind.js';
import type { Compared } from './criteria.js';
import type { ReplayReport, ReplayRow } from './run.js';
import type { Line } from './store.js';
import { verdictOf } from './summary.js';
import { couldMatch, type LowGroup, type Matching, type Probabilities } from './world.js';

export const RULES = `- A wrong "fits" (true share under 80 %) in more than 5 of 100 replays of any of the five selections: the release waits until the cause is found and fixed.
- The true share, or the true number selected or left out, outside its range in more than 10 of 100 replays of any selection: the cause is looked for in this order: a mistake in the code, the size of the bands' shares (\`MEASURED\`), the reader's rates, the tail. What is changed is changed for the cause and then tested again with other seeds and in the oracle, never only until this table looks right.
- "Made for something else" at a true share of 80 % or more, or "may miss" alone at 94 % or more, in more than 5 of 100: the same.
- The price for 1,000 readings off by more than a third from the estimate: the factor for what is billed is changed.
- Too many "not sure" changes nothing.
- The selection with few matching posts (2,073), by the Orchestrator's two limits, at each true share and not on average: the true share in the range in at least 90 of 100, a wrong "fits" in at most 5 of 100. If one fails, the range gets wider for this case before the release, also when the first real try then says "fits or may miss some".
- The band under 0.05: no "yes" of the second model in the random draw and at most 2 matches in the person's list of found posts: the limits are read without this band, the person's matches counted as matching. Else those matches count in the replay, 100 further posts of the band are read, and both results are named, with and without the band. "Unsure" counts as no.`;

export interface ReportInput {
  replay: ReplayReport;
  main: string;
  made: boolean;
  lines: Line[];
  prices: Prices;
  /** Of the whole collection for the first question: Jev's answers and what the second model said. */
  probabilities: Probabilities;
  verdicts: Matching;
  blind: BlindScore | null;
  /** The band under 0.05: the second model's random draws by group, the person's list and what was read after it. */
  low: { draw: LowGroup[]; hand: Hand | null; moreRead: number };
  criteria: { results: string[]; read: number; compared: Compared | null } | null;
}

const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)} %`);
const table = (head: string[], rows: (string | number)[][]) =>
  [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');

const NAMES: Record<ScopeResult, string> = { fits: 'fits', may_miss: 'may miss', other: 'other', too_little: 'too little' };
const inWords = (list: string[]) => list.map((k) => NAMES[k as ScopeResult]).join(' or ');

const results = (r: ReplayRow) =>
  Object.entries(r.results)
    .map(([k, v]) => `${NAMES[k as ScopeResult]} ${v}`)
    .concat(r.notSure ? [`not sure ${r.notSure}`] : [])
    .join(', ');

const truthOfRow = (r: ReplayRow) => [r.truth.selected, r.truth.leftOut, pct(r.truth.share), NAMES[r.truth.result]];

const heldHead = ['Selection', 'True selected', 'True left out', 'True share', 'True result', 'Share held', 'Selected held', 'Left out held', 'Results (of 100)', 'Wrong "fits"'];
const held = (r: ReplayRow) => [r.label, ...truthOfRow(r), r.shareHeld, r.selectedHeld, r.leftOutHeld, results(r), r.wrongFits];

const wayWords = { real: 'real', move: 'made: moved', move_low: 'made: moved, less sure likelier', leave: 'made: left out' } as const;

function readerNumbers(input: ReportInput) {
  const bands = BANDS.map(() => ({ read: 0, yes: 0 }));
  for (const [id, verdict] of input.verdicts) {
    const p = input.probabilities.get(id);
    if (p === undefined) continue;
    bands[bandOf(p)]!.read++;
    bands[bandOf(p)]!.yes += Number(verdict);
  }
  const paid = input.lines.filter((l) => l.t === 'done' && l.step === 'read' && typeof l.inputTokens === 'number' && (l.usd ?? 0) > 0);
  const sum = (key: string) => paid.reduce((n, l) => n + Number(l[key] ?? 0), 0);
  const listed = (sum('inputTokens') * input.prices.reader.prompt + sum('outputTokens') * input.prices.reader.completion) / 1_000_000;
  const billed = paid.reduce((n, l) => n + l.usd!, 0);
  const posts = sum('posts');
  return {
    bands,
    posts,
    billed,
    expected: sum('expectedUsd'),
    factor: listed > 0 ? billed / listed : null,
    outputPerPost: posts ? sum('outputTokens') / posts : null,
  };
}

/** What is known, and what isn't, about the posts Jev is all but sure don't match. */
function band(input: ReportInput, say: (...lines: string[]) => void) {
  const { draw, hand, moreRead } = input.low;
  const of = (key: keyof Omit<LowGroup, 'group'>) => draw.reduce((n, g) => n + g[key], 0);
  say('## Under 0.05');
  say(
    `${of('posts')} posts of the collection stand under 0.05. Of those drawn at random the second model read ${of('drawn')} and said "yes" to ${of('yes')} (${draw.map((g) => `${g.group}: ${g.yes} of ${g.drawn}`).join(', ')}).` +
      (moreRead ? ` ${moreRead} further ones were read after that.` : ''),
  );
  if (!hand) say('The person’s list of this band isn’t judged yet.');
  else {
    say(
      `A word search found ${hand.foundInBand} posts of the band; a person judged ${hand.listedFound} of them, mixed with posts it didn’t find, and ${hand.matches.length} posts of the band match by that reading (the blind 60 included), ${hand.unsure} were unsure and count as no.` +
        (hand.foundInBand > hand.listedFound ? ` Among the found ones ${hand.countedFound} were counted, which scaled to every hit would be ${hand.scaledFound}.` : ''),
      'A person’s match and the second model’s are two kinds of truth: in the replay such a post is "yes" for the model only if the model really said so. Else no check can see it, and it counts in the true number alone.',
    );
  }
  const main = input.replay.rows.find((r) => r.label === input.main && r.way === 'real' && r.unread === 'drawn');
  const could = couldMatch(draw);
  const share = main && main.truth.selected + main.truth.leftOut + could > 0 ? pct(main.truth.selected / (main.truth.selected + main.truth.leftOut + could)) : '–';
  if (of('yes') > 0) {
    say(`**What stays unknown:** how many of the ${of('unread')} unread posts under 0.05 match. The draw found some, so "with the band" takes its share for them, and that share rests on very few posts.`);
  } else say(`**What stays unknown:** the posts under 0.05 that neither was asked about. From the draws alone, at 95 %, up to about ${could} of them could still match; if all of them did and were left out, the share of the selection of ${input.main} posts would be ${share}.`);
}

export function report(input: ReportInput): string {
  const { replay } = input;
  const real = replay.rows.filter((r) => r.way === 'real' && r.unread === 'drawn');
  const none = replay.rows.filter((r) => r.way === 'real' && r.unread === 'none');
  const byShare = replay.rows.filter((r) => r.way !== 'real' && r.unread === 'drawn');
  const byShareWithout = replay.rows.filter((r) => r.way !== 'real' && r.unread === 'none');
  // The rules bind the selections as they are and the moved ones of the main selection; the rest is shown.
  const bound = [...real, ...byShare.filter((r) => r.label === input.main && r.way === 'move' && r.unread === 'drawn')];
  const reader = readerNumbers(input);
  const verdict = verdictOf(bound.map((r) => ({ ...r, label: `${r.label} (${wayWords[r.way]})` })));
  const off = reader.expected > 0 ? reader.billed / reader.expected : 1;
  if (off > 4 / 3 || off < 2 / 3) {
    verdict.tells = false;
    verdict.failures.push(`The readings were billed ${off.toFixed(2)} times their estimate: the factor for what is billed is changed`);
  }
  const spent = input.lines.reduce((n, l) => n + (l.t === 'done' ? (l.usd ?? 0) : 0), 0);
  const lines: string[] = [];
  const say = (...more: string[]) => lines.push(...more, '');

  say('# Does a scope check tell the truth?');
  if (input.made) say('> **MADE-UP ANSWERS.** A dry run against fake gateways: no number here says anything.');
  say(
    verdict.tells
      ? `**Yes, by the rules written down before the paid run: over ${replay.seeds} replays of each selection the truth stayed in the ranges and a clear result was seldom wrong.**`
      : `**Not yet: ${verdict.failures.length} of the rules written down before the paid run fail; they are listed at the end.**`,
  );
  say(
    'Measured for spec #68 on one stored collection of 5,496 posts past the prefilter and one of 221, with one question each. **The truth here is the same two models asked about every post** (Jev, and the second model where Jev is unsure), not a person: no human has read 5,496 posts. So this says whether the check’s samples tell what asking everything would tell. It can’t say what both models miss.',
  );
  say(
    'The check was replayed with the app’s own draw, sizes, search, order of reading and estimate, with other seeds each time, from the stored answers. The second model read every post from 0.05 up, so nothing there is guessed. Under 0.05 it read a random draw: the main numbers ("with the band") take as many unread ones for matching as of those drawn in their group and count what a person found there; the second table ("without") takes neither.',
  );
  band(input, say);

  say('## The selections as they are', table(heldHead, real.map(held)));
  say('Without the band under 0.05:', table(heldHead, none.map(held)));
  const firsts = replay.first.map((f) => [f.label, inWords(f.measurement.results), f.measurement.share ? `${pct(f.measurement.share.low)}–${pct(f.measurement.share.high)}` : '–', pct(f.truth.share)]);
  say('One check of each with the seed of the first real try:', table(['Selection', 'Says', 'Range of the share', 'True share'], firsts));

  say(`## The selection of ${input.main} posts, where few posts match`);
  const own = real.find((r) => r.label === input.main);
  const changed = replay.perturbed.find((p) => p.label === input.main);
  if (own) {
    say(
      `As it is, ${own.truth.selected} matching posts are selected and ${own.truth.leftOut} left out (share ${pct(own.truth.share)}). The range held the share in ${own.shareHeld} of 100 checks; ${results(own)} of 100. Wrong "fits": ${own.wrongFits} of 100.` +
        (changed ? ` With one "yes" fewer among the selected posts the result changes in ${changed.oneFewerSelected} of 100 checks, with one more among the left-out posts in ${changed.oneMoreLeftOut}.` : ''),
    );
  }
  const shareHead = ['Selection', 'Made how', 'True selected', 'True left out', 'True share', 'True result', 'Share held', 'Selected held', 'Left out held', 'Results (of 100)', 'Wrong "fits"'];
  const shareRow = (r: ReplayRow) => [r.label, wayWords[r.way], ...held(r).slice(1)];
  say(
    'By the true share. Only the first row is real. "Moved": matching posts, with Jev’s answer and the reading, counted to the other group at random, several times with other posts, so the number of matching posts stays. A limit of this way: posts moved out of the selection keep their high probabilities, which a real selection would hardly have missed; "less sure likelier" moves the doubtful ones first. "Left out": matching posts taken away.',
    table(shareHead, [...real.filter((r) => r.label === input.main).map(shareRow), ...byShare.filter((r) => r.label === input.main).map(shareRow)]),
  );
  const unreached = replay.unreached.filter((u) => u.label === input.main);
  if (unreached.length) say(`Not reachable with at least 30 matching posts left: ${unreached.map((u) => `${pct(u.target)} (${wayWords[u.way]})`).join(', ')}.`);
  if (byShareWithout.length) say('The same, moved, without the band under 0.05:', table(shareHead, byShareWithout.map(shareRow)));
  const others = byShare.filter((r) => r.label !== input.main);
  if (others.length) say('The other selections by share (moved):', table(shareHead, others.map(shareRow)));

  say('## Taking the larger sample until the app is sure');
  say(
    table(
      ['Selection', 'A larger sample was offered (of 100)', 'Taken on average', 'Share held at the end', 'Results at the end', 'Wrong "fits"'],
      real.flatMap((r) => (r.larger ? [[r.label, r.larger.offered, r.larger.samples.toFixed(1), r.larger.shareHeld, results({ ...r, ...r.larger } as ReplayRow), r.larger.wrongFits]] : [])),
    ),
  );

  say('## Against a person');
  if (!input.blind) say('Not judged yet.');
  else {
    say(
      `One reader judged ${input.blind.rows.reduce((n, r) => n + r.judged, 0)} posts blind, up to 15 from each of four bands of Jev’s probability. That is one person and few posts.`,
      table(
        ['Jev’s probability', 'Posts in the collection', 'Judged', 'Person: yes / unsure', 'Jev (from 0.5) agrees', 'Second model agrees', 'Share: person / Jev / second model'],
        input.blind.rows.map((r) => [r.band, r.of, r.judged, `${r.yes} / ${r.unsure}`, `${r.jevAgrees} of ${r.sure}`, `${r.readerAgrees} of ${r.readerJudged}`, `${pct(r.person)} / ${pct(r.jev)} / ${pct(r.reader)}`]),
      ),
      `Weighted by the size of the bands, the matching posts of the collection would be ${input.blind.person} by the person, ${input.blind.jev} by Jev alone and ${input.blind.reader} by the second model (Jev’s answer where it read none).`,
    );
  }

  say('## The check of a selection’s own criteria');
  if (!input.criteria) say('Not made yet (it needs #148).');
  else {
    const c = input.criteria.compared;
    say(
      `One check as the app makes it: the second model read ${input.criteria.read} posts within the limit; result ${inWords(input.criteria.results)}.` +
        (c && c.posts ? ` Of the posts the strong model of docs/research/unclear-posts.md had judged, ${c.posts} are here (${c.strongYes} relevant): Jev agrees in ${c.jevAgrees}, the second model in ${c.readerAgrees} of ${c.readerJudged} it read.` : ' No post of this collection was judged by the earlier measurement.'),
    );
  }

  say('## The second model’s numbers');
  say(
    table(
      ['Jev from', 'Read', 'Said yes', 'Measured before: relevant', 'Measured before: wrong "yes" of not relevant'],
      reader.bands.map((b, h) => [BANDS[h]!, b.read, b.read ? `${b.yes} (${pct(b.yes / b.read)})` : '–', `${MEASURED[h]![0]} of ${MEASURED[h]![1]}`, `${READER_FALSE_YES[h]![0]} of ${READER_FALSE_YES[h]![1]}`]),
    ),
  );
  say(
    `Billed for ${reader.posts} readings: ${reader.billed.toFixed(4)} USD, estimated ${reader.expected.toFixed(4)} USD. That is ${reader.factor === null ? 'unknown' : reader.factor.toFixed(1)} times the listed price (the app counts 3.4), ${reader.outputPerPost === null ? 'unknown' : Math.round(reader.outputPerPost)} output tokens a post (the app counts 150).`,
    'These full readings have no stronger judge, so they can’t show the reader’s wrong "yes" or misses (`READER_FALSE_YES`, the factor 0.6 to 1.35). They show the shares by band, which `MEASURED` may be compared with, and the price.',
  );

  say('## Rules written down before the paid run', RULES);
  say('## What fails', verdict.failures.length ? verdict.failures.map((f) => `- ${f}`).join('\n') : 'Nothing.');
  const beside = verdictOf([...none, ...byShareWithout].map((r) => ({ ...r, label: `${r.label} (${wayWords[r.way]}, without the band)` }))).failures;
  say('Beside it, without the band under 0.05 (shown, not part of the answer):', beside.length ? beside.map((f) => `- ${f}`).join('\n') : 'Nothing.');
  say(`Held and results are per 100 replays. The paid requests cost ${spent.toFixed(4)} USD. The script is \`scripts/scope-check.ts\`; the report is made again from the stored answers without a request.`);
  return lines.join('\n');
}
