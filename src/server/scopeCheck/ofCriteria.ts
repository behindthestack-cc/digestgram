// The check of a selection's own criteria (#148), which a digest has. Jev answered them for every
// post past the prefilter when the selection was made, so nothing is asked of Jev and there is no
// sample of the first stage: both groups are there whole, and the stronger model reads some of each
// (#147), with the question Jev was asked and the criteria of the selection's snapshot.

import { createHash } from 'node:crypto';
import { setImmediate as turn } from 'node:timers/promises';
import * as db from '../db.js';
import { checkPosts, checkRecord, checksOf, createCheckRun, REFUSED, saveResult, type CheckRecord, type GroupablePost } from '../db/scopeChecks.js';
import { insertRunCheck, setRunCheck } from '../db/runChecks.js';
import { getConfig } from '../config.js';
import { jevSettings } from '../pipeline/jev.js';
import { runJob } from '../pipeline/runJob.js';
import type { RunLedger } from '../pipeline/runLedger.js';
import { questionFromBrief, type ReaderQuestion } from '../pipeline/secondReader.js';
import type { FilterBrief } from '../pipeline/brief.js';
import { openRouterKey } from '../secrets.js';
import { priceOf, type Price } from '../selections/estimate.js';
import { appVersion } from '../version.js';
import { errorMessage } from '../util.js';
import type { valueOf } from '../../shared/snapshotValue.js';
import { countWords } from '../../shared/words.js';
import type { Id } from '../../shared/types.js';
import { OFF, use } from './attach.js';
import { drawOrder } from './draw.js';
import { factsOf, warm } from './facts.js';
import { unfit, NO_KEY } from './job.js';
import { SCOPE_WORDING } from './question.js';
import { readUnclear, type StoredReading } from './reading.js';
import { switchedOff } from './switches.js';
import { scopeValues, type ScopeValues } from './values.js';
import { measurementOf } from './view.js';

export const UNKNOWN_CRITERIA = 'This selection doesn’t say by which criteria Jev judged it, so there is nothing to check it against.';
export const WITHOUT_JEV = 'Jev was switched off when this selection was made, so no criteria decided what it keeps.';

/** What the snapshot itself says, not what stands in for it. */
const recordedValue = <T>(v: Parameters<typeof valueOf<T>>[0]): T | undefined => (v?.origin === 'recorded' ? v.recorded : undefined);

interface Criteria {
  brief: FilterBrief;
  /** The model that judged by them. */
  model: string;
}

/** The criteria a selection was made by, or why nobody can say. */
function criteriaOf(selectionId: Id): Criteria | string {
  const snapshot = db.selectionSnapshot(selectionId);
  if (!snapshot) return UNKNOWN_CRITERIA;
  if (recordedValue(snapshot.jev.enabled) === false) return WITHOUT_JEV;
  const topicStatement = recordedValue(snapshot.criteria.topicStatement);
  const coverage = recordedValue(snapshot.criteria.coverage);
  const filterRules = recordedValue(snapshot.criteria.filterRules);
  const model = recordedValue(snapshot.jev.model) ?? jevSettings(getConfig()).model;
  if (topicStatement === undefined || coverage === undefined || filterRules === undefined) return UNKNOWN_CRITERIA;
  return { brief: { topicStatement, coverage, filterRules }, model };
}

const pairKey = ({ brief, model }: Criteria): string =>
  createHash('sha256').update(JSON.stringify(['criteria', brief.topicStatement, brief.coverage, brief.filterRules, model, SCOPE_WORDING])).digest('hex');

/** The criteria in words, as the page and the method note say what each post was judged by. */
const inWords = ({ topicStatement, coverage, filterRules }: FilterBrief): string =>
  [topicStatement, coverage.length > 0 ? `Covered: ${coverage.join('; ')}.` : '', filterRules.length > 0 ? `Rules: ${filterRules.join('; ')}.` : '']
    .filter(Boolean)
    .join(' ');

/** Takes the check of the selection's criteria or starts one beside the digest. Nothing here is waited for. */
export function checkForDigest(runId: Id, selectionId: Id): void {
  try {
    link(runId, selectionId);
  } catch (err) {
    console.error(`[run ${runId}] its scope check:`, errorMessage(err));
  }
}

function link(runId: Id, selectionId: Id): void {
  const selection = db.selectionRecord(selectionId);
  const project = selection && db.getProject(selection.projectId);
  if (!project) return;
  const none = (why: string) => insertRunCheck(runId, { why });
  const by = switchedOff(project);
  if (by) return none(OFF[by]);
  const made = unfit(selectionId);
  if (made) return none(made.error);
  const criteria = criteriaOf(selectionId);
  if (typeof criteria === 'string') return none(criteria);
  const has = checksOf(selectionId, pairKey(criteria));
  const values = scopeValues(project.id);
  // One that failed, or whose second model couldn't be asked, is made again: the page has no other way
  // to. One the user cancelled stays.
  const unread = (c: CheckRecord) => !!values.reader && !!c.reading && (JSON.parse(c.reading) as StoredReading).note === 'failed';
  const check =
    has.find((c) => c.status === 'running') ?? has.find((c) => c.status === 'done' && !unread(c)) ?? has.find((c) => c.status === 'cancelled');
  if (check) return use(runId, check.id);
  if (!openRouterKey()) return none(NO_KEY);
  insertRunCheck(runId, {});
  void Promise.all([values.reader ? priceOf(values.reader.model, 'chat') : null, warm(selectionId)])
    .then(([price]) => {
      // The run can be gone by now, with its selection or its project.
      if (!db.getRun(runId)) return;
      // Another digest of the selection can have started it in between.
      const now = checksOf(selectionId, pairKey(criteria)).find((c) => c.status === 'running');
      use(runId, now?.id ?? start(selectionId, criteria, values, price));
    })
    .catch((err) => {
      console.error(`[run ${runId}] its scope check:`, errorMessage(err));
      setRunCheck(runId, { why: 'The check couldn’t be started.' });
    });
}

function start(selectionId: Id, criteria: Criteria, values: ScopeValues, price: Price | null): Id {
  const selection = db.selectionRecord(selectionId)!;
  const { groups, seed } = factsOf(selectionId);
  const rows = (posts: GroupablePost[], stratum: 'selected' | 'left_out') =>
    drawOrder(posts, seed, stratum).map((post, place) => ({
      postId: post.postId,
      stratum,
      place,
      probability: post.jev?.relevance ?? null,
      failure: post.jev ? null : REFUSED,
      reader: null,
    }));
  const posts = [...rows(groups.selected, 'selected'), ...rows(groups.leftOut, 'left_out')];
  const readerModel = values.reader?.model ?? '';
  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models = { planner: '', filter: '', writer: '', jev: criteria.model, ...(readerModel ? { reader: readerModel } : {}) };
  stats.funnel.postsFetched = groups.selected.length + groups.leftOut.length + groups.notSampled.total;
  stats.scopeCheckAbout = 'criteria';
  stats.estimate = { posts: posts.length, requests: 0, reused: posts.length, costUsd: values.limitUsd };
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
      pairKey: pairKey(criteria),
      seed,
      selectedSize: groups.selected.length,
      leftOutSize: groups.leftOut.length,
      smaller: false,
      model: criteria.model,
      wording: SCOPE_WORDING,
      readerModel,
      limits: values.limits,
      groups: { selected: groups.selected.length, leftOut: groups.leftOut.length, notSampled: groups.notSampled },
      auto: true,
    },
    posts,
  });
  const question = questionFromBrief(criteria.brief);
  runJob(runId, (ledger) => read(ledger, checkId, [...groups.selected, ...groups.leftOut], question, values, price));
  return checkId;
}

async function read(ledger: RunLedger, checkId: Id, posts: GroupablePost[], question: ReaderQuestion, values: ScopeValues, price: Price | null): Promise<void> {
  ledger.phase('jev');
  ledger.event('log', 'info', `Jev’s stored answers on ${countWords(checkPosts(checkId).length, 'post')} are used; it isn’t asked again.`);
  await turn();
  // Nobody asked for it, so it takes half of the app's requests at once.
  const reader = values.reader && { ...values.reader, concurrency: Math.max(1, Math.floor(values.reader.concurrency / 2)) };
  await readUnclear(ledger, { checkId, posts, question, price, spentUsd: 0, limited: true, limitUsd: values.limitUsd, settings: reader, searched: new Map() });
  if (ledger.cancelRequested()) return ledger.cancelled();
  const check = checkRecord(checkId);
  if (!check) return ledger.fail('The selection was deleted while it was checked.');
  await turn();
  saveResult(checkId, measurementOf({ ...check, result: null }));
  await turn();
  ledger.done(null);
}
