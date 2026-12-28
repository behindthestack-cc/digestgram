// Making a selection from another one: a job, and so a run. It needs no Telegram. It judges the
// stored answers, and asks Jev about the posts that none answers for the new question.

import { setImmediate } from 'node:timers/promises';
import * as db from '../db.js';
import { classifyWithJev, JEV_WORDING, judgeAgain } from '../filter/jev.js';
import { runJob, type RunLedger } from '../runs.js';
import { recorded, unknown, type SelectionSnapshot, type Value } from '../snapshot.js';
import { appVersion } from '../version.js';
import type { StartedSelection } from '../../shared/newSelection.js';
import { sameRule, sameSetting, type SelectionSettings, type SettingKey } from '../../shared/selectionSettings.js';
import { RULE_KEYS } from '../../shared/prefilterSettings.js';
import type { PrefilterRules } from '../filter/prefilter.js';
import type { Id, JevVerdict } from '../../shared/types.js';
import { estimateAsk, blocker, type Price } from './estimate.js';
import { isChanged, nameFor, type JudgedPost } from './judge.js';
import { planSelection, type Plan } from './plan.js';
import { selectionReady } from './ready.js';
import { readSource, type Source } from './source.js';
import { heldAtStop } from '../stop.js';

/** How many posts are written before the server gets to answer other requests. */
const BATCH = 500;

/** What a new selection is shaped by when it asks nothing: what it was started from, with the values that were applied. */
function copiedSnapshot(source: Source, settings: SelectionSettings, rules: PrefilterRules | null): SelectionSnapshot | undefined {
  const { snapshot } = source;
  if (!snapshot) return undefined;
  const changed = isChanged(source, settings);
  /** A value that wasn't touched keeps where it came from; one that nobody knew is recorded once it is applied. */
  const applied = <T>(key: SettingKey, stored: Value<T>, now: T): Value<T> => {
    if (!changed) return stored;
    return stored.origin !== 'unknown' && sameSetting(key, source.start.settings, settings) ? stored : recorded(now);
  };
  return {
    ...snapshot,
    version: 2,
    startedFrom: recorded(source.selectionId || null),
    thresholds: {
      relevanceThreshold: applied('relevanceThreshold', snapshot.thresholds.relevanceThreshold, settings.relevanceThreshold),
      minSignal: applied('minSignal', snapshot.thresholds.minSignal, settings.minSignal),
    },
    dropKinds: applied<string[]>('dropKinds', snapshot.dropKinds, settings.dropKinds),
    prefilter: rules ? appliedSnapshot(source, settings, rules) : snapshot.prefilter,
  };
}

const UNKNOWN_PREFILTER: SelectionSnapshot['prefilter'] = {
  minTextLength: unknown,
  minViews: unknown,
  dropForwards: unknown,
  dropLinkOnly: unknown,
  dropAdPatterns: unknown,
  adPatterns: unknown,
  nearDuplicateThreshold: unknown,
  languages: unknown,
  linkOnlyMinLetters: unknown,
  scriptMinLetters: unknown,
  scriptMinShare: unknown,
  simhashBits: unknown,
  shingles: unknown,
  languageScripts: unknown,
};

/**
 * The rules that were applied to every post. A value that the source only reconstructed and that
 * wasn't touched keeps where it came from.
 */
function appliedSnapshot(source: Source, settings: SelectionSettings, rules: PrefilterRules): SelectionSnapshot['prefilter'] {
  const stored = source.snapshot?.prefilter;
  return Object.fromEntries(
    (Object.keys(UNKNOWN_PREFILTER) as (keyof SelectionSnapshot['prefilter'])[]).map((key) => {
      const was = stored?.[key] as Value<unknown> | undefined;
      const rule = RULE_KEYS.find((k) => k === key);
      const untouched = rule
        ? sameRule(rule, source.start.settings.prefilter, settings.prefilter)
        : JSON.stringify(was?.origin === 'reconstructed' ? was.reconstructed : null) === JSON.stringify(rules[key]);
      return [key, was?.origin === 'reconstructed' && untouched ? was : recorded(rules[key])];
    }),
  ) as SelectionSnapshot['prefilter'];
}

/** Every value of the question is recorded, because it is what is sent now; the posts it came from are those of the source. */
export function askedSnapshot(source: Source, settings: SelectionSettings, plan: Plan): SelectionSnapshot {
  const { jev } = plan;
  return {
    version: 2,
    criteria: {
      topicStatement: recorded(settings.criteria.topicStatement),
      coverage: recorded(settings.criteria.coverage),
      filterRules: recorded(settings.criteria.filterRules),
    },
    thresholds: { relevanceThreshold: recorded(settings.relevanceThreshold), minSignal: recorded(settings.minSignal) },
    dropKinds: recorded([...settings.dropKinds]),
    wording: recorded(JEV_WORDING),
    startedFrom: recorded(source.selectionId || null),
    prefilter: plan.rules ? appliedSnapshot(source, settings, plan.rules) : (source.snapshot?.prefilter ?? UNKNOWN_PREFILTER),
    jev: {
      enabled: recorded(jev.enabled),
      model: recorded(jev.model),
      maxCharsPerPost: recorded(jev.maxCharsPerPost),
      maxPostsPerRequest: recorded(jev.maxPostsPerRequest),
      maxCharsPerRequest: recorded(jev.maxCharsPerRequest),
      askKind: recorded(jev.askKind),
    },
  };
}

export type StartResult = ({ ok: true } & StartedSelection) | { ok: false; error: string; /** Than was shown. */ costsMore?: true };

export function startSelectionJob(
  sourceId: Id,
  settings: SelectionSettings,
  options: { name?: string; askAgain?: boolean; price?: Price | null; /** How many posts the user was told would be asked. */ shownPosts?: number; /** See Source. */ apply?: boolean } = {},
): StartResult {
  const source = readSource(sourceId);
  if (!source) return { ok: false, error: 'Selection not found.' };
  return startSelection(source, settings, options);
}

/** Starts the job from a source that was read already, or from a merged collection's template (#159). */
export function startSelection(
  source: Source,
  settings: SelectionSettings,
  options: Parameters<typeof startSelectionJob>[2] & object = {},
): StartResult {
  if (options.apply) source.apply = true;
  if (source.status === 'being_made') return { ok: false, error: 'This selection is still being made. Try again when it is done.' };
  const plan = planSelection(source, settings, options.askAgain);
  // Such as after another selection was deleted, whose answers would have been used again.
  if (options.shownPosts !== undefined && plan.toAsk.length > options.shownPosts) {
    return {
      ok: false,
      costsMore: true,
      error: `Jev would have to be asked about more posts than you were shown (${plan.toAsk.length} instead of ${options.shownPosts}), because fewer stored answers are left. Nothing was started; look at the cost again.`,
    };
  }
  const blocked = blocker(plan);
  if (blocked) return { ok: false, error: blocked };

  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models.jev = plan.asks ? settings.model : (source.model ?? '');
  if (plan.asks) {
    const { posts, requests, reused, costUsd } = estimateAsk(source, plan, options.price ?? null);
    stats.estimate = { posts, requests, reused, costUsd };
  }
  const madeName = nameFor(source, settings, plan.asks);
  const { runId, selectionId } = db.createSelectionRun({
    projectId: source.projectId,
    collectionId: source.collectionId,
    stats,
    snapshot: plan.asks ? askedSnapshot(source, settings, plan) : copiedSnapshot(source, settings, plan.rules),
    name: options.name?.trim() || madeName,
    madeName,
    fromSelectionId: source.selectionId || null,
  });
  runJob(runId, (ledger) => makeSelection(ledger, selectionId, settings, plan));
  return { ok: true, runId, selectionId };
}

async function makeSelection(ledger: RunLedger, selectionId: Id, settings: SelectionSettings, plan: Plan): Promise<void> {
  const made = await fillSelection(ledger, selectionId, settings, plan);
  if (made.outcome === 'cancelled') return ledger.cancelled();
  if (made.outcome === 'failed') return ledger.fail(made.why);
  ledger.count((stats) => {
    stats.funnel.postsFetched = made.counts.read;
    stats.funnel.postsAfterPrefilter = made.counts.afterPrefilter;
    stats.funnel.postsAfterJev = made.counts.kept;
  });
  await heldAtStop();
  db.finishSelection(selectionId);
  ledger.done(selectionReady(ledger.stats));
}

export interface Filled {
  outcome: 'made' | 'cancelled' | 'failed';
  /** Why it failed. */
  why: string;
  /** The posts it holds, those past the prefilter, and those kept of the answers that are there. */
  counts: { read: number; afterPrefilter: number; kept: number };
}

/**
 * Writes a selection that is being made: the posts with their verdicts, then Jev's answers to those
 * still to be asked. It neither ends the run nor finishes the selection. `onAnswers` is told how many
 * posts are kept after each batch of answers.
 */
export async function fillSelection(
  ledger: RunLedger,
  selectionId: Id,
  settings: SelectionSettings,
  plan: Plan,
  onAnswers: (kept: number) => void = () => {},
): Promise<Filled> {
  ledger.phase('select');
  const { posts } = plan;
  for (let at = 0; at < posts.length; at += BATCH) {
    db.insertSelectionPosts(selectionId, posts.slice(at, at + BATCH));
    await setImmediate();
  }
  const answered = new Map<number, JevVerdict>();
  const kept = () => posts.filter((p) => isKept(p, answered)).length;
  const result = (outcome: Filled['outcome'], why = ''): Filled => ({
    outcome,
    why,
    counts: {
      read: posts.length,
      afterPrefilter: posts.filter((p) => p.prefilter !== 'drop').length,
      kept: kept(),
    },
  });
  // Not before every post is written: without the prefilter's verdicts, nobody could ask again from this selection.
  if (ledger.cancelRequested()) return result('cancelled');

  if (plan.toAsk.length > 0) {
    const failure = await ask(ledger, selectionId, settings, plan, answered, () => onAnswers(kept()));
    if (ledger.cancelRequested()) return result('cancelled');
    if (failure) return result('failed', failure);
  }
  return result('made');
}

const isKept = (post: JudgedPost, answered: Map<number, JevVerdict>) =>
  post.kept || (post.prefilter !== 'drop' && answered.get(post.postId)?.keep === true);

/** Asks Jev and stores each batch as it comes. Returns why the run has failed when no request got an answer. */
async function ask(
  ledger: RunLedger,
  selectionId: Id,
  settings: SelectionSettings,
  plan: Plan,
  answered: Map<number, JevVerdict>,
  onAnswers: () => void,
): Promise<string | null> {
  ledger.phase('jev');
  ledger.event('log', 'info', `Asking Jev about ${plan.toAsk.length} posts; ${plan.reused} stored answers are used again.`);
  const store = (verdicts: Map<string, JevVerdict>) => {
    const judged = [...verdicts].map(([key, v]) => ({ postId: Number(key), verdict: judgeAgain(v, settings) }));
    for (const j of judged) answered.set(j.postId, j.verdict);
    db.setJevVerdictsOfPosts(selectionId, judged);
    onAnswers();
    ledger.checkpoint();
  };
  let reason = '';
  const outcome = await classifyWithJev(
    plan.toAsk,
    plan.brief,
    {
      stopped: () => ledger.cancelRequested(),
      onBatch: ({ batch, total, posts, verdicts, usage }) => {
        ledger.chargeJev(1, usage);
        store(verdicts);
        ledger.event('jev', 'info', `Jev batch ${batch}/${total}: ${posts} posts classified`, { batch, total, posts });
      },
      onBatchError: ({ batch, total, error, verdicts }) => {
        reason = error;
        store(verdicts);
        ledger.event('jev', 'warn', `Jev batch ${batch}/${total} failed: ${reason}. Its posts are without an answer.`, { batch, total });
      },
    },
    plan.jev,
  );
  if (outcome.calls === 0 && outcome.failures > 0) {
    return `Jev couldn't be asked: every request failed, because ${reason}. The selection is incomplete. Check the key and the credit in Setup and the model you chose, then use “Ask again”.`;
  }
  return null;
}
