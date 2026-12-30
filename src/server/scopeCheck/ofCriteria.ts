// The check of a selection's own criteria (#148), which a digest has. Jev answered them for every
// post past the prefilter when the selection was made, so nothing is asked of Jev and there is no
// sample of the first stage: both groups are there whole, and the second model reads some of each
// (#147), with the question Jev was asked and the criteria of the selection's snapshot.

import { COMBINED_NO_CHECK } from '../../shared/combine.js';
import { combinationOf } from '../../shared/madeFrom.js';
import { createHash } from 'node:crypto';
import { setImmediate as turn } from 'node:timers/promises';
import * as db from '../db.js';
import { checkPosts, checkRecord, checksOf, createCheckRun, readerAnswersOfPair, REFUSED, saveResult, stands, type CheckRecord, type GroupablePost } from '../db/scopeChecks.js';
import { digestRuns, insertRunCheck, runCheckOfDigest, selectionOfDigest, setRunCheck, wantsCheck } from '../db/runChecks.js';
import { runCheckJob } from './runCheck.js';
import type { RunLedger } from '../runs.js';
import { questionFromBrief, type ReaderQuestion } from '../filter/secondReader.js';
import type { FilterBrief } from '../filter/brief.js';
import { openRouterKey } from '../secrets.js';
import { priceOf, tokenPrice, type Price } from '../selections/estimate.js';
import { onSubscription } from '../../shared/subscription.js';
import type { DigestOffer } from '../../shared/linkedCheck.js';
import type { ReaderSettings } from '../filter/secondReader.js';
import { heldAtStop } from '../stop.js';
import { appVersion } from '../version.js';
import type { valueOf } from '../../shared/snapshotValue.js';
import { countWords } from '../../shared/words.js';
import { isWithoutAnswer } from '../../shared/verdicts.js';
import type { Id } from '../../shared/types.js';
import { beside, OFF, use } from './attach.js';
import { drawOrder } from './draw.js';
import { factsOf, warm } from './facts.js';
import { unfit, type Refusal } from './job.js';
import { SCOPE_WORDING } from './question.js';
import { leftOf, leftPostsOf, mostPosts, readingUsd, readUnclear, unread } from './reading.js';
import { digestStartsByItself, switchedOff } from './switches.js';
import { scopeValues, type ScopeValues } from './values.js';
import { unjudgedMeasurement } from './view.js';

const UNKNOWN_CRITERIA = 'This selection doesn’t say by which criteria Jev judged it, so there is nothing to check it against.';
const NO_SELECTION = 'The selection of this digest isn’t there any more, so there is nothing to check.';
const NO_KEY = 'No OpenRouter key is set, so the second model can’t be asked. Add one in Setup.';
const NOT_BY_ITSELF = 'A digest’s check is started by hand, and none was started.';
const WITHOUT_JEV = 'Jev was switched off when this selection was made, so no criteria decided what it keeps.';

/** What the snapshot itself says, not what stands in for it. */
const recordedValue = <T>(v: Parameters<typeof valueOf<T>>[0]): T | undefined => (v?.origin === 'recorded' ? v.recorded : undefined);

interface Criteria {
  brief: FilterBrief;
  /** The model that judged by them, or its kind where the snapshot doesn't say which. */
  model: string;
}

/** The criteria a selection was made by, or why there is no check of them. */
function criteriaOf(selectionId: Id): Criteria | string {
  const made = unfit(selectionId);
  if (made) return made.error;
  const snapshot = db.selectionSnapshot(selectionId);
  if (combinationOf(snapshot)) return COMBINED_NO_CHECK;
  if (!snapshot) return UNKNOWN_CRITERIA;
  if (recordedValue(snapshot.jev.enabled) === false) return WITHOUT_JEV;
  const topicStatement = recordedValue(snapshot.criteria.topicStatement);
  const coverage = recordedValue(snapshot.criteria.coverage);
  const filterRules = recordedValue(snapshot.criteria.filterRules);
  const model = recordedValue(snapshot.jev.model) ?? 'Jev';
  if (topicStatement === undefined || coverage === undefined || filterRules === undefined) return UNKNOWN_CRITERIA;
  return { brief: { topicStatement, coverage, filterRules }, model };
}

const pairKey = ({ brief, model }: Criteria): string =>
  createHash('sha256').update(JSON.stringify(['criteria', brief.topicStatement, brief.coverage, brief.filterRules, model, SCOPE_WORDING])).digest('hex');

/** The criteria in words, as the page and the method note say what each post was judged by. */
const inWords = ({ topicStatement, coverage, filterRules }: FilterBrief): string =>
  [topicStatement && !/[.!?؟。]$/.test(topicStatement) ? `${topicStatement}.` : topicStatement, coverage.length > 0 ? `Covered: ${coverage.join('; ')}.` : '', filterRules.length > 0 ? `Rules: ${filterRules.join('; ')}.` : '']
    .filter(Boolean)
    .join(' ');

/** Takes the check of the selection's criteria or starts one beside the digest. Nothing here is waited for. */
export const checkForDigest = (runId: Id, selectionId: Id): void => beside(runId, () => link(runId, selectionId));

/** What earlier attempts left of the limit of a check of these criteria; undefined where none stopped. */
const leftFor = (selectionId: Id, criteria: Criteria, of = leftOf): number | undefined =>
  checksOf(selectionId, pairKey(criteria))
    .map(of)
    .find((left) => left !== undefined);

/** The check there is of these criteria that a digest of the selection shows; `again`: one the page would make anew doesn't count. */
function standing(selectionId: Id, criteria: Criteria, again: boolean): CheckRecord | undefined {
  const has = checksOf(selectionId, pairKey(criteria)).filter(stands);
  return has.find((c) => c.status === 'running') ?? has.find((c) => c.status === 'done' && !(again && unread(c)));
}

/** What decides whether a digest of a selection gets a check, and the one it has. */
function situation(selectionId: Id) {
  const project = db.getProject(db.selectionRecord(selectionId)!.projectId)!;
  const off = switchedOff(project);
  const byItself = digestStartsByItself(project);
  const values = scopeValues(project.id);
  const criteria = criteriaOf(selectionId);
  const existing = () => {
    if (typeof criteria === 'string') return undefined;
    // Where the next digest starts one, a check that failed or whose second model couldn't be asked is
    // made again. One the user cancelled stays.
    const has = standing(selectionId, criteria, byItself && values.reader !== null);
    return has ?? (off || !byItself ? undefined : checksOf(selectionId, pairKey(criteria)).filter(stands).find((c) => c.status === 'cancelled'));
  };
  return { off, byItself, values, criteria, existing };
}

/**
 * The check that starts beside a digest of this selection, or null. `anew` is for a digest of its
 * refresh (#161), which has no check yet and always says by which criteria it was made. None starts
 * where a digest's check waits for its button (#151).
 */
function startingBeside(selectionId: Id, anew: boolean) {
  const { byItself, values, criteria, existing } = situation(selectionId);
  if (!byItself || !values.reader || !openRouterKey() || criteria === WITHOUT_JEV) return null;
  if (!anew && (typeof criteria === 'string' || existing())) return null;
  return { values, reader: values.reader, criteria };
}

/** The most that this check costs in dollars; nothing on the subscription. Null when the price of its model is unknown. */
export async function digestCheckUsd(selectionId: Id, anew = false): Promise<number | null> {
  const check = startingBeside(selectionId, anew);
  if (!check || onSubscription(check.reader.model)) return 0;
  // The selection of a refresh is a new one, so nothing of its limit is spent.
  const left = anew || typeof check.criteria === 'string' ? undefined : leftFor(selectionId, check.criteria);
  return (await priceOf(check.reader.model, 'chat')) && (left ?? check.values.limitUsd);
}

/** The most that this check takes of the subscription. */
export async function digestCheckTokens(selectionId: Id, anew = false): Promise<number> {
  const check = startingBeside(selectionId, anew);
  if (!check || !onSubscription(check.reader.model)) return 0;
  const { criteria, reader } = check;
  const left = anew || typeof criteria === 'string' ? undefined : leftFor(selectionId, criteria, leftPostsOf);
  return (await readingTokens(selectionId, typeof criteria === 'string' ? '' : inWords(criteria.brief), reader, left)).tokens;
}

/** What the second model takes where it reads as many posts of the selection as a check ever does. */
async function readingTokens(selectionId: Id, postQuestion: string, reader: ReaderSettings, left?: number): Promise<{ tokens: number; posts: number }> {
  await warm(selectionId);
  const { selected, leftOut } = factsOf(selectionId).groups;
  const all = [...selected, ...leftOut];
  const posts = all.slice(0, mostPosts(reader.model, true, left));
  return { tokens: Math.round(readingUsd(posts, postQuestion, tokenPrice(reader.model), reader.postsPerRequest, reader.effort)), posts: posts.length };
}

async function link(runId: Id, selectionId: Id): Promise<void> {
  const none = (why: string) => setRunCheck(runId, { why });
  const { off, byItself, values, criteria, existing } = situation(selectionId);
  const before = existing();
  if (before) return use(runId, before.id);
  if (off) return none(OFF[off]);
  if (typeof criteria === 'string') return none(criteria);
  if (!byItself) return none(NOT_BY_ITSELF);
  if (!openRouterKey()) return none(NO_KEY);
  const price = await readerPrice(selectionId, values);
  await heldAtStop();
  if (!wantsCheck(runId)) return;
  // Another digest of the selection can have started one in between.
  use(runId, existing()?.id ?? start(selectionId, criteria, values, price, true));
}

async function readerPrice(selectionId: Id, values: ScopeValues): Promise<Price | null> {
  const [price] = await Promise.all([values.reader ? priceOf(values.reader.model, 'chat') : null, warm(selectionId)]);
  // Not in one go with what the digest does.
  await turn();
  return price;
}

/** What a digest’s check is made from, or why none can be. */
function checkable(digestId: Id): { ok: true; selectionId: Id; projectId: Id; criteria: Criteria } | Refusal {
  const selectionId = selectionOfDigest(digestId);
  const selection = selectionId && db.selectionRecord(selectionId);
  if (!selection) return { ok: false, error: NO_SELECTION, status: 404 };
  const criteria = criteriaOf(selectionId);
  if (typeof criteria === 'string') return { ok: false, error: criteria, status: 400 };
  if (!openRouterKey()) return { ok: false, error: NO_KEY, status: 400 };
  return { ok: true, selectionId, projectId: selection.projectId, criteria };
}

/** Whether a check is running or done, so that the digest has no button for one; a second model that couldn’t be asked leaves it. */
const hasCheck = (shown: CheckRecord | null, reads: boolean): boolean => shown?.status === 'running' || (shown?.status === 'done' && !(reads && unread(shown)));

/**
 * The button of a digest’s check: with what limit it is there, or why no check can be made. Neither
 * where one is running or done; one whose second model couldn’t be asked can be made again.
 */
export async function buttonOfDigest(digestId: Id): Promise<{ offer?: DigestOffer; why?: string }> {
  const linked = runCheckOfDigest(digestId);
  // One is about to start by itself.
  if (linked && !linked.checkId && !linked.why) return {};
  const shown = linked?.checkId ? checkRecord(linked.checkId) : null;
  const of = checkable(digestId);
  if (!of.ok) return linked?.checkId ? {} : { why: of.error };
  const { reader, limitUsd } = scopeValues(of.projectId);
  if (hasCheck(shown, !!reader)) return {};
  if (!reader) return { offer: { limitUsd: 0 } };
  if (!onSubscription(reader.model)) return { offer: { limitUsd: leftFor(of.selectionId, of.criteria) ?? limitUsd } };
  const { tokens, posts } = await readingTokens(of.selectionId, inWords(of.criteria.brief), reader, leftFor(of.selectionId, of.criteria, leftPostsOf));
  return { offer: { limitUsd: 0, tokens, readsUpTo: posts } };
}

/** The button of a digest: the check of its selection, which every digest of the selection then shows. */
export async function startForDigest(digestId: Id): Promise<{ ok: true; checkId: Id } | Refusal> {
  const of = checkable(digestId);
  if (!of.ok) return of;
  const { selectionId, criteria } = of;
  const values = scopeValues(of.projectId);
  const price = await readerPrice(selectionId, values);
  // Pressed twice, or from two digests, it is one check.
  const checkId = standing(selectionId, criteria, values.reader !== null)?.id ?? start(selectionId, criteria, values, price, false);
  for (const runId of digestRuns(selectionId)) {
    insertRunCheck(runId);
    use(runId, checkId);
  }
  return { ok: true, checkId };
}

function start(selectionId: Id, criteria: Criteria, values: ScopeValues, price: Price | null, auto: boolean): Id {
  const selection = db.selectionRecord(selectionId)!;
  const { groups, seed: fresh } = factsOf(selectionId);
  const key = pairKey(criteria);
  // Made again, it draws and reads as before: no second look with other posts, and nothing paid twice.
  const seed = checksOf(selectionId, key)[0]?.seed ?? fresh;
  const said = readerAnswersOfPair(selectionId, key, values.reader?.model ?? '').drawn;
  const rows = (posts: GroupablePost[], stratum: 'selected' | 'left_out') =>
    drawOrder(posts, seed, stratum).map((post, place) => {
      // A post without an answer has a verdict all the same, with a probability of 0.
      const lost = post.jev ? isWithoutAnswer(post.jev.reason) : true;
      return {
        postId: post.postId,
        stratum,
        place,
        probability: lost ? null : post.jev!.relevance,
        failure: lost ? (post.jev?.reason ?? REFUSED) : null,
        reader: said.get(post.postId) ?? null,
      };
    });
  const posts = [...rows(groups.selected, 'selected'), ...rows(groups.leftOut, 'left_out')];
  const readerModel = values.reader?.model ?? '';
  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models = { planner: '', filter: '', writer: '', jev: criteria.model, ...(readerModel ? { reader: readerModel } : {}) };
  stats.funnel.postsFetched = groups.selected.length + groups.leftOut.length + groups.notSampled.total;
  stats.scopeCheckAbout = 'criteria';
  const leftUsd = leftFor(selectionId, criteria);
  const leftPosts = leftFor(selectionId, criteria, leftPostsOf);
  stats.estimate = { posts: posts.length, requests: 0, reused: posts.length, costUsd: leftUsd ?? values.limitUsd };
  const words = inWords(criteria.brief);
  const { runId, checkId } = createCheckRun({
    projectId: selection.projectId,
    collectionId: selection.collectionId,
    selectionId,
    stats,
    check: {
      about: 'criteria',
      question: criteria.brief.topicStatement,
      columns: [],
      madeQuestion: words,
      postQuestion: words,
      pairKey: key,
      seed,
      selectedSize: groups.selected.length,
      leftOutSize: groups.leftOut.length,
      smaller: false,
      model: criteria.model,
      wording: SCOPE_WORDING,
      readerModel,
      limits: values.limits,
      groups: { selected: groups.selected.length, leftOut: groups.leftOut.length, notSampled: groups.notSampled },
      auto,
    },
    posts,
  });
  const question = questionFromBrief(criteria.brief);
  runCheckJob(runId, (ledger) => read(ledger, checkId, [...groups.selected, ...groups.leftOut], question, values, price, { leftUsd, leftPosts }));
  return checkId;
}

async function read(ledger: RunLedger, checkId: Id, posts: GroupablePost[], question: ReaderQuestion, values: ScopeValues, price: Price | null, left: { leftUsd?: number; leftPosts?: number }): Promise<void> {
  ledger.phase('jev');
  ledger.event('log', 'info', `Jev’s stored answers on ${countWords(checkPosts(checkId).length, 'post')} are used; it isn’t asked again.`);
  await turn();
  // Beside a digest it takes half of the app's requests at once, so that the next one isn't slowed.
  const reader = values.reader && { ...values.reader, concurrency: Math.max(1, Math.floor(values.reader.concurrency / 2)) };
  await readUnclear(ledger, { checkId, posts, question, price, spentUsd: 0, limited: true, limitUsd: values.limitUsd, ...left, settings: reader, searched: new Map() });
  if (ledger.cancelRequested()) return ledger.cancelled();
  const check = checkRecord(checkId);
  if (!check) return ledger.fail('The selection was deleted while it was checked.');
  await turn();
  saveResult(checkId, unjudgedMeasurement(check));
  await turn();
  ledger.done('The scope check is done');
}
