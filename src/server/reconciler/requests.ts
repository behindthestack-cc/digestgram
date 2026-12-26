// Which requests the reconciler sends for some findings. Everything here is made from what is given
// and from answers already checked, so that requests can be built again (#106) and estimated (#107).

import type { SentValue } from '../days/findings.js';
import { UNCLEAR, type Column } from '../../shared/questions.js';
import type { UnifiedName } from '../../shared/answers.js';
import { countFindings, countNames, dayOf, type Countable } from '../../shared/findingCounts.js';
import type { Grouped } from './check.js';
import {
  checkEntry,
  checkUser,
  groupUser,
  mergeUser,
  namesUser,
  saidIn,
  shortEntry,
  systemPrompt,
  writeUser,
  type Asking,
  type SentFinding,
  type Spelling,
  type Stage,
  type CommentWriteEntry,
  type WriteEntry,
} from './prompt.js';
import { COMMENT_STAGES, IN_WORDS, NO_COUNTS_OF_POSTS, OF_ONE_COMMENTER, ONLY_WITH_COMMENTS } from './commentPrompt.js';
import { beforeLastLine } from '../readers/beforeLastLine.js';
import { commentFindings, countCommentColumns, countCommentDays, countCommentNames, postFindings, tallyComments } from '../../shared/commentFindingCounts.js';
import { countSides, SIDES, type Side, type SideCounts } from '../../shared/commentSide.js';
import { sourcesOf, type Sourced } from './sources.js';
import { toldOfOrigins, type OriginMaterial } from './origins.js';
import { atOnce, each, type Turns } from '../readers/turns.js';

/** A finding that the answer may rest on: verified, not excluded. */
export interface Evidence extends Countable, SentFinding, Sourced {
  values: Countable['values'];
}

/** What the requests are made from. */
export interface Material {
  asking: Asking;
  findings: Evidence[];
  /** How many posts were read. */
  read: number;
  /** Where comments were read too (#125): how many of how many. */
  comments?: { read: number; exist: number; existOpen: boolean; onlyOf?: number; sides?: SideCounts };
  /** Where the posts have an origin (#162). */
  origins?: OriginMaterial;
  settings: {
    instructions: string;
    /** The most characters of a request whose answer grows with it. */
    inputChars: number;
    /** How different the hashes of two posts may be and still be one text. */
    nearDistance: number;
  };
}

export interface Request {
  stage: Stage;
  system: string;
  user: string;
}

/**
 * How many times `inputChars` the requests may hold that put groups together and that write from them:
 * their answers stay short however much they are given, and each of them has to see all groups.
 */
const WIDE = 4;
/** What a group's sentence is cut to in the last request when the groups still don't fit. */
const CUT_TEXT = 100;
/**
 * A longer value of a free text column is a sentence, not a name. Readers write a name with its
 * spelling in the post beside it, "Name (as written there)", which makes it longer.
 */
const LONGEST_NAME = 100;
/**
 * A text column whose different values are, by their median, longer than this holds sentences, not
 * names, and none of its values is asked about: a real column "what happened" (medians of 95 and 116
 * letters) had four events shown as one person, and a column of whole arguments (median 59) was put
 * together under single words. Over five real questions and two trials, columns of names have medians
 * of 21 to 46 letters and columns of sentences 59 to 95. Of an even number of values the longer of the
 * two in the middle counts: a name not asked about is only shown in two spellings.
 */
const SENTENCES_MEDIAN = 50;
/** A value that begins with a digit, in any script, is a day or a number, and no name. */
const NO_NAME = /^\p{Nd}/u;
/** The most values of one column that the last request gives with a group. */
const VALUES_PER_GROUP = 5;

function request({ settings, comments }: Material, stage: Stage, user: string, ...more: string[]): Request {
  const system = systemPrompt(stage, settings.instructions);
  const besides = stage === 'write' && comments?.onlyOf !== undefined ? [ONLY_WITH_COMMENTS, ...more] : more;
  const told = comments && [COMMENT_STAGES[stage], ...besides].join('\n');
  return { stage, system: told ? beforeLastLine(system, told) : system, user };
}

const charsOf = ({ system, user }: Request): number => system.length + user.length;

/**
 * The most findings or groups that one request puts together. Its thinking grows with what it
 * is given and takes the room of the answer: with more, a real grouping request filled all 16,000 tokens.
 */
export const MOST_PUT_TOGETHER = 100;
/**
 * The most values that one request about names holds, all of one column: names that are cut apart can
 * never be put together. Its answer lists only those with another spelling, so it stays short.
 */
export const NAMES_AT_ONCE = 200;

/** The items in runs of at most `room` characters and `most` items, each run with at least one item. */
function* packed<T>(items: T[], size: (item: T) => number, room: number, most: number): Turns<T[][]> {
  const runs: T[][] = [];
  let left = 0;
  for (const item of items) {
    const length = size(item);
    if (runs.length === 0 || length > left || runs.at(-1)!.length >= most) {
      runs.push([]);
      left = room;
    }
    runs.at(-1)!.push(item);
    left -= length;
    yield;
  }
  return runs;
}

/** What a run of findings, spellings or groups is asked for. */
export interface Run<T> {
  request: Request;
  items: T[];
  /** The same request for other items, such as half of them. */
  of(items: T[]): Request;
  /** Whether there is anything for it to put together among these items. Nothing is sent where there isn't. */
  worth(items: T[]): boolean;
}

function* runsOf<T>(from: Material, stage: Stage, items: T[], size: (item: T) => number, userOf: (run: T[]) => string, limit: number, worth: (items: T[]) => boolean, most = MOST_PUT_TOGETHER): Turns<Run<T>[]> {
  const room = limit - charsOf(request(from, stage, userOf([])));
  const runs = yield* packed(items, size, room, most);
  const made = yield* each(runs, (run): Run<T>[] => {
    if (!worth(run)) return [];
    const of = (some: T[]) => request(from, stage, userOf(some));
    return [{ request: of(run), items: run, of, worth }];
  });
  return made.flat();
}

/** What a finding comes from: its post, or its comment. Two findings of one never say the same. */
export const voiceOf = (f: Evidence): string => (f.comment ? `${f.postId}:${f.comment.msgId}` : `${f.postId}`);

/** Whether two of these findings may be in one group: of two posts or comments, on the same side. */
function twoMayJoin(findings: Evidence[], columns: Column[]): boolean {
  const voices = new Map<string, string>();
  return findings.some((f) => {
    const side = sideOf(columns, f);
    const other = voices.get(side);
    voices.set(side, other ?? voiceOf(f));
    return other !== undefined && other !== voiceOf(f);
  });
}

/** The same of groups: with the same values of the fixed lists, and no post in both. */
function twoGroupsMayJoin(groups: Grouped[], byNumber: ReadonlyMap<number, Evidence>, columns: Column[]): boolean {
  const all = groups.map((g) => ({ side: sideOf(columns, byNumber.get(g.findings[0]!)!), posts: g.findings.map((n) => voiceOf(byNumber.get(n)!)) }));
  return all.some((a, i) => all.slice(i + 1).some((b) => a.side === b.side && !a.posts.some((p) => b.posts.includes(p))));
}

/**
 * The values in an order that keeps near each other what shares a word, where a column is too large for
 * one request: by the word of each that the fewest other values have too, so that a name finds itself
 * with a title before it.
 */
function* byShared(values: string[]): Turns<string[]> {
  const words = new Map(yield* each(values, (v) => [v, [...new Set(v.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu))]] as const));
  const held = new Map<string, number>();
  for (const word of [...words.values()].flat()) held.set(word, (held.get(word) ?? 0) + 1);
  const rarer = (a: string, b: string) => held.get(a)! - held.get(b)! || (a < b ? -1 : 1);
  const key = new Map(yield* each(values, (v) => [v, words.get(v)!.filter((w) => held.get(w)! > 1).sort(rarer)[0] ?? v.toLowerCase()] as const));
  return [...values].sort((a, b) => (key.get(a)! < key.get(b)! ? -1 : key.get(a)! > key.get(b)! ? 1 : a < b ? -1 : 1));
}

/**
 * Per column the values that may be spellings of one name: each column is asked about by itself. A
 * column of sentences has none.
 */
function* spellingsOf({ asking, findings }: Material): Turns<Spelling[][]> {
  const found: Spelling[][] = [];
  for (const [i, { name, type }] of asking.columns.entries()) {
    if (type !== 'text') continue;
    // The post's words for a day that was marked are a time, not a name.
    const all = [...new Set(findings.map((f) => ((f.values[i] as SentValue | undefined)?.postsWords ? '' : (f.values[i]?.value ?? ''))))].filter((v) => v !== '' && v !== UNCLEAR);
    const lengths = all.map((v) => v.length).sort((a, b) => a - b);
    yield;
    if ((lengths[Math.floor(lengths.length / 2)] ?? 0) > SENTENCES_MEDIAN) continue;
    const values = all.filter((v) => v.length <= LONGEST_NAME && !NO_NAME.test(v));
    found.push((yield* byShared(values)).map((value) => ({ column: name, value })));
  }
  return found;
}

const postsOf = ({ findings, read, comments }: Material) => ({
  read,
  withFindings: new Set(postFindings(findings).map((f) => f.postId)).size,
  ...(comments?.onlyOf === undefined ? {} : { of: comments.onlyOf }),
});

export interface FirstRuns {
  groups: Run<Evidence>[];
  /** Whether no groups of different requests are left to compare: one request holds all findings, or no two may be joined. */
  allInOne: boolean;
  names: Run<Spelling>[];
}

/** Everything that is asked before there are groups and names. */
export const firstRequests = (from: Material): FirstRuns => atOnce(firstSteps(from));

function* firstSteps(from: Material): Turns<FirstRuns> {
  const { asking, findings, settings } = from;
  const { columns } = asking;
  const groups = yield* runsOf(
    from,
    'group',
    findings,
    (f) => JSON.stringify(shortEntry(f)).length + 1,
    (run) => groupUser(asking, run),
    settings.inputChars,
    (run) => twoMayJoin(run, columns),
  );
  const names: Run<Spelling>[] = [];
  for (const values of yield* spellingsOf(from)) {
    // `"12345":` and a comma come on top of each value. A column with one value has nothing to put together.
    names.push(...(yield* runsOf(from, 'names', values, (s) => JSON.stringify(s.value).length + 9, (run) => namesUser(asking, run), settings.inputChars, (run) => run.length > 1, NAMES_AT_ONCE)));
  }
  return { groups, allInOne: groups[0]?.items.length === findings.length || !twoMayJoin(findings, columns), names };
}

/** The days of a group's findings, the first and the last. */
function daysOf(group: Grouped, byNumber: ReadonlyMap<number, Evidence>): string {
  const days = group.findings.map((n) => dayOf(byNumber.get(n)!.date)).sort();
  return days[0] === days.at(-1) ? days[0]! : `${days[0]} to ${days.at(-1)}`;
}

const byNumberOf = ({ findings }: Material) => new Map(findings.map((f) => [f.number, f]));

/**
 * What a finding says in the columns with a fixed list, and whether a post, a commenter, the channel
 * in the comments, an admin or a bot says it. Findings that differ in it are never in one group.
 */
export const sideOf = (columns: Column[], { values, comment }: Evidence): string =>
  JSON.stringify(columns.flatMap((c, i) => (c.type === 'list' ? [values[i]?.value ?? ''] : []))) + (comment ? `comment ${comment.by}` : '');

/**
 * The groups in an order that keeps near each other what may say the same, from whatever channels: the
 * same values of the fixed columns, then the days. Where the groups take several requests, only those
 * of one request are compared.
 */
function* likelyTogether(groups: Grouped[], byNumber: ReadonlyMap<number, Evidence>, columns: Column[]): Turns<Grouped[]> {
  const placed = yield* each(groups, (group) => {
    const findings = group.findings.map((n) => byNumber.get(n)!);
    return { group, side: sideOf(columns, findings[0]!), since: Math.min(...findings.map((f) => f.date)) };
  });
  return placed.sort((a, b) => (a.side < b.side ? -1 : a.side > b.side ? 1 : a.since - b.since)).map((p) => p.group);
}

export const mergeRequests = (from: Material, groups: Grouped[]): Run<Grouped>[] => atOnce(mergeSteps(from, groups));

function* mergeSteps(from: Material, groups: Grouped[]): Turns<Run<Grouped>[]> {
  const byNumber = byNumberOf(from);
  const { columns } = from.asking;
  // With its values, for a quote often doesn't say who speaks or when.
  const entry = (g: Grouped, i: number) => ({
    group: i + 1,
    text: g.text,
    days: daysOf(g, byNumber),
    values: valuesOf(g, byNumber, columns, new Map()),
  });
  return yield* runsOf(
    from,
    'merge',
    yield* likelyTogether(groups, byNumber, columns),
    (g) => JSON.stringify(entry(g, 99_999)).length + 1,
    (run) => mergeUser(from.asking, run.map(entry)),
    WIDE * from.settings.inputChars,
    (run) => twoGroupsMayJoin(run, byNumber, columns),
  );
}

/**
 * The most tokens a check is given to write, thinking included (seen: up to 3,300). Less where the
 * setting or the model allows less.
 */
export const CHECK_MAX_TOKENS = 8_000;

/** The most sets that one request checks. */
export const MOST_CHECKED_SETS = 40;

/** A set as it is checked: of which group, and its findings, the measure first. */
export interface CheckedSet {
  group: number;
  findings: number[];
}

/**
 * The requests that check every group of several findings (#130). The measure of a set is the finding
 * whose words the group has. A request has at most `MOST_CHECKED_SETS` sets and `MOST_PUT_TOGETHER`
 * findings and keeps to the usual characters; a set that is too large for one is checked in pieces,
 * each with the measure again. No finding is left out.
 */
export const checkRequests = (from: Material, groups: Grouped[]): { request: Request; sets: CheckedSet[] }[] => atOnce(checkSteps(from, groups));

export function* checkSteps(from: Material, groups: Grouped[]): Turns<{ request: Request; sets: CheckedSet[] }[]> {
  const byNumber = byNumberOf(from);
  const { asking, settings } = from;
  const found = (numbers: number[]) => numbers.map((n) => byNumber.get(n)!);
  const room = settings.inputChars - charsOf(request(from, 'check', checkUser(asking, [])));
  const size = (numbers: number[]) => JSON.stringify(checkEntry(99_999, found(numbers))).length + 1;
  const pieces = (yield* each(groups, (g, group): CheckedSet[] => {
    if (g.findings.length < 2) return [];
    const best = g.findings.find((n) => saidIn(byNumber.get(n)!) === g.text) ?? g.findings[0]!;
    const sets: CheckedSet[] = [];
    for (const n of g.findings.filter((m) => m !== best)) {
      const last = sets.at(-1)?.findings;
      if (last && last.length < MOST_PUT_TOGETHER && size([...last, n]) <= room) last.push(n);
      else sets.push({ group, findings: [best, n] });
    }
    return sets;
  })).flat();
  const runs: CheckedSet[][] = [];
  let left = 0;
  let findings = 0;
  for (const piece of pieces) {
    const length = size(piece.findings);
    if (runs.length === 0 || length > left || runs.at(-1)!.length >= MOST_CHECKED_SETS || findings + piece.findings.length > MOST_PUT_TOGETHER) {
      runs.push([]);
      left = room;
      findings = 0;
    }
    runs.at(-1)!.push(piece);
    left -= length;
    findings += piece.findings.length;
    yield;
  }
  return yield* each(runs, (sets) => ({ request: request(from, 'check', checkUser(asking, sets.map((s) => found(s.findings)))), sets }));
}

/** Never half of a character that takes two places. */
const cut = (text: string, length: number) => (text.length > length ? `${text.slice(0, length).replace(/[\ud800-\udbff]$/, '')}…` : text);

/** The different values that a group's findings have in each column, as the names are unified; '' where one says nothing. */
const differentValues = (group: Grouped, byNumber: ReadonlyMap<number, Evidence>, columns: Column[], shownAs: ReadonlyMap<string, string>) =>
  columns.map(({ name }, i) => {
    const values = group.findings.map((n) => byNumber.get(n)!.values[i]?.value ?? '').map((v) => (v === UNCLEAR ? '' : v));
    return { column: name, values: [...new Set(values.map((v) => shownAs.get(JSON.stringify([name, v])) ?? v))] };
  });

/** Some of the values of a group's findings by column. */
const valuesOf = (...of: Parameters<typeof differentValues>) =>
  Object.fromEntries(
    differentValues(...of).flatMap(({ column, values }) => {
      const shown = values.filter((v) => v !== '').slice(0, VALUES_PER_GROUP).map((v) => cut(v, LONGEST_NAME));
      return shown.length > 0 ? [[column, shown]] : [];
    }),
  );

/** The values that all findings of a group have: the rest is in the table. */
export const sharedValues = (...of: Parameters<typeof differentValues>) =>
  differentValues(...of).flatMap(({ column, values }) => (values.length === 1 && values[0] !== '' ? [{ column, values: [cut(values[0]!, LONGEST_NAME)] }] : []));

/** The sides as a request names them. */
const SENT: Record<Side, string> = {
  support: 'forThePost',
  oppose: 'againstThePost',
  mixed: 'both',
  unrelated: 'noSide',
  unsure: 'unsure',
  none: 'notJudged',
};
const sidesSent = (counts: SideCounts) => Object.fromEntries(SIDES.map((s) => [SENT[s], counts[s]]));

/** A commenter under one post: the number counts within it. Null for a finding that has none. */
const voiceUnder = (f: Evidence): string | null => (f.comment?.voice === undefined ? null : `${f.postId}:${f.comment.voice}`);

/** The commenters who stand in more than one of these groups: only of them can the writer say “the same”. */
function inSeveral(groups: Grouped[], byNumber: ReadonlyMap<number, Evidence>): Set<string> {
  const found = new Map<string, number>();
  for (const g of groups) {
    for (const voice of new Set(g.findings.flatMap((n) => voiceUnder(byNumber.get(n)!) ?? []))) found.set(voice, (found.get(voice) ?? 0) + 1);
  }
  return new Set([...found].flatMap(([voice, n]) => (n > 1 ? [voice] : [])));
}

/** Of a group of comments: how they stand to their posts, and which of its commenters stand in other groups too. */
function whoAndSides(findings: Evidence[], underPost: Map<number, number>, several: ReadonlySet<string>): Pick<CommentWriteEntry, 'sides' | 'saidBy'> {
  const byComment = new Map(findings.map((f) => [voiceOf(f), f]));
  const counted = countSides([...byComment.values()].flatMap((f) => (f.comment!.side ? [f.comment!.side] : [])));
  const sides = Object.fromEntries(SIDES.flatMap((s) => (counted[s] > 0 ? [[SENT[s], counted[s]]] : [])));
  const voices = new Map<number, Set<number>>();
  for (const f of byComment.values()) {
    const voice = voiceUnder(f);
    if (voice === null || !several.has(voice)) continue;
    if (!underPost.has(f.postId)) underPost.set(f.postId, underPost.size + 1);
    const post = underPost.get(f.postId)!;
    voices.set(post, (voices.get(post) ?? new Set()).add(f.comment!.voice!));
  }
  const saidBy = [...voices].sort(([a], [b]) => a - b).map(([post, of]) => ({ underPost: post, numbers: [...of].sort((a, b) => a - b) }));
  return { ...(Object.keys(sides).length > 0 ? { sides } : {}), ...(saidBy.length > 0 ? { saidBy } : {}) };
}

/** The request that writes the answer from the groups, and whether it keeps to its size without cutting their sentences. */
export const lastRequest = (from: Material, groups: Grouped[], names: UnifiedName[]): { request: Request; fits: boolean } => atOnce(lastSteps(from, groups, names));

function* lastSteps(from: Material, groups: Grouped[], names: UnifiedName[]): Turns<{ request: Request; fits: boolean }> {
  const { asking, findings, settings } = from;
  const byNumber = byNumberOf(from);
  const shownAs = new Map(names.map((n) => [JSON.stringify([n.column, n.value]), n.shownAs]));
  /** The posts that groups of commenters stand under, by their number in this request. */
  const underPost = new Map<number, number>();
  const several = inSeveral(groups, byNumber);
  const origins = from.origins && toldOfOrigins(from.origins, findings, groups);
  yield;
  const bare = yield* each(groups, (g): WriteEntry | CommentWriteEntry => {
    const { channels, copying, texts = 0, by, comments, posts, commenters } = sourcesOf(g.findings.map((n) => byNumber.get(n)!), settings.nearDistance);
    if (by) {
      return {
        text: g.text,
        days: daysOf(g, byNumber),
        values: valuesOf(g, byNumber, asking.columns, shownAs),
        in: commenters === 1 && comments! > 1 ? OF_ONE_COMMENTER : IN_WORDS[by],
        comments: comments!,
        posts: posts!,
        ...whoAndSides(g.findings.map((n) => byNumber.get(n)!), underPost, several),
        findings: g.findings,
      };
    }
    return {
      text: g.text,
      days: daysOf(g, byNumber),
      values: valuesOf(g, byNumber, asking.columns, shownAs),
      in: [...new Set(g.findings.map((n) => byNumber.get(n)!.channel))].slice(0, 3),
      channels,
      ...(copying > 0 ? { texts } : {}),
      findings: g.findings,
    };
  });
  const entries = origins ? yield* each(bare, (e, i) => ({ ...e, ...origins.ofGroup(groups[i]!) })) : bare;
  // The counts of channels, days and names are of what posts say; comments are counted by themselves.
  const counts = countFindings(postFindings(findings), asking.columns);
  yield;
  const perName = countNames(postFindings(findings), asking.columns, names);
  yield;
  const said = commentFindings(findings);
  const comments = from.comments && {
    read: { read: from.comments.read, of: from.comments.exist, ...(from.comments.existOpen ? { atLeast: true } : {}), withFindings: tallyComments(said).comments },
    ...(from.comments.sides ? { sides: { read: from.comments.read, ...sidesSent(from.comments.sides) } } : {}),
    counts: {
      perColumn: countCommentColumns(said, asking.columns),
      perDay: countCommentDays(said),
      perName: countCommentNames(said, asking.columns, names),
    },
  };
  // Of comments alone the counts of posts are a list of zeros, so they aren't sent.
  const onlyComments = from.comments !== undefined && postFindings(findings).length === 0;
  const written = (of: typeof entries): Request => {
    const made = request(from, 'write', writeUser(asking, postsOf(from), onlyComments ? null : counts, perName, of, comments, origins?.whole), ...(onlyComments ? [NO_COUNTS_OF_POSTS] : []));
    return origins?.rules.length ? { ...made, system: beforeLastLine(made.system, origins.rules.join('\n')) } : made;
  };
  yield;
  const all = written(entries);
  yield;
  if (charsOf(all) <= WIDE * settings.inputChars) return { request: all, fits: true };
  return { request: written(entries.map((e) => ({ ...e, text: cut(e.text, CUT_TEXT) }))), fits: false };
}

/** A finding that no other says is a group of its own, in its own words. */
export const alone = (finding: Evidence): Grouped => ({ text: saidIn(finding), findings: [finding.number] });

/**
 * All requests for these findings if no two of them say the same and no names are unified. Then
 * nothing makes the later requests shorter: for estimating before there are answers (#107).
 */
export const requestsAtMost = (from: Material): Request[] => atOnce(atMostSteps(from));

export function* atMostSteps(from: Material): Turns<Request[]> {
  const first = yield* firstSteps(from);
  const groups = from.findings.map(alone);
  const merges = first.allInOne ? [] : yield* mergeSteps(from, groups);
  return [...first.groups, ...first.names, ...merges].map((run) => run.request).concat((yield* lastSteps(from, groups, [])).request);
}
