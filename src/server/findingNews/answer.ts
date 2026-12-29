// Writing what changed (#164): a job that checks which new findings only repeat a known claim and
// asks once for the answer, from the stored findings of both analyses. No reader is asked.

import { insertRun } from '../db/newRun.js';
import { getConfig } from '../config.js';
import { getDb, nowIso, type Row } from '../sqlite.js';
import { inTransaction } from '../db/parts.js';
import { changeAnswers, saveChangeAnswer } from '../db/changeAnswers.js';
import { evidenceOf } from '../questions/view.js';
import { collectionCalled as nameOfCollection } from '../combined/sides.js';
import { runJob, type RunLedger } from '../runs.js';
import { mostOutputOf } from '../models/mostOutput.js';
import { openRouterKey } from '../secrets.js';
import { chatJson, repairFor } from '../structuredChat.js';
import { chatJsonWithWriterLimit } from '../writerLimit.js';
import { stopsAll } from '../failureWords.js';
import { refusedStart } from '../models/usageStop.js';
import { paidUsage, type Usage } from '../usage.js';
import { errorMessage } from '../util.js';
import { checkSchema, checkSections, writeSchema } from '../reconciler/check.js';
import { CHECK_TEMPERATURE } from '../reconciler/prompt.js';
import { CHECK_MAX_TOKENS, voiceOf } from '../reconciler/requests.js';
import { pricesOf, requestsCost } from '../questions/estimate.js';
import { toWriteWith } from '../questions/job.js';
import { reconcilerSettings } from '../questions/task.js';
import { namesTold } from '../snapshotOrigins.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { normalise } from '../../shared/normalise.js';
import { countWords } from '../../shared/words.js';
import { isGone, isNew, type ChangeAnswer, type ChangeAnswerView, type Counted, type LeftOut, type NewsUsed } from '../../shared/findingNews.js';
import type { Id, RunStats } from '../../shared/types.js';
import { amountsOf, newsOf, readOn, type Loaded, type News } from './compare.js';
import { candidates, checksOf, writeRequest, type Input, type Sent, type Written } from './request.js';
import { addSpent, modelName, type Spent } from '../../shared/subscription.js';

/** The verified, not excluded findings of both analyses, with what code found of each. */
export function inputOf(news: News): Input {
  const { now, before, view } = news;
  const { comments } = now.view.comments ? now.view : before.view;
  const { snapshot } = toWriteWith(now.view.id);
  const settings = reconcilerSettings(snapshot);
  const labels = (of: Loaded) => {
    // Hidden origins stay hidden here too.
    if (namesTold(of.snapshot.origins).length === 0) return new Map<number, string[]>();
    const names = of.view.origins!.names;
    return new Map(of.findings.map((f) => [f.number, (f.origins ?? []).map((i) => names[i]!)]));
  };
  const side = (of: Loaded) => ({
    date: readOn(of.view.collectionId),
    ...amountsOf(of),
  });
  const sent = (of: Loaded, when: 'before' | 'now', group: (n: number) => Sent['group'], same: (n: number) => number | undefined): Omit<Sent, 'number'>[] => {
    const own = labels(of);
    return evidenceOf(of.view.id).map(({ number, ...f }) => ({ ...f, when, own: number, group: group(number), same: same(number), labels: own.get(number) }));
  };
  const pairs = new Map(Object.entries(view.marks).flatMap(([n, m]) => (m.same === undefined ? [] : [[m.same, Number(n)] as const])));
  const earlier = sent(before, 'before', (n) => news.earlierMarks.get(n)!.group, (n) => pairs.get(n));
  // Only of a finding that may be sent itself: an excluded one's quote stays out.
  const quoted = new Map(earlier.map((f) => [f.own, f.quote]));
  const later = sent(now, 'now', (n) => view.marks[n]!.group, (n) => view.marks[n]!.same).map((f) => {
    const was = f.group === 'known_edited' && f.same !== undefined ? quoted.get(f.same) : undefined;
    return was !== undefined && normalise(was) !== normalise(f.quote) ? { ...f, quoteBefore: was } : f;
  });
  const findings = [...earlier, ...later].map((f, i): Sent => ({ ...f, number: i + 1 }));
  return {
    ...(comments ? { comments } : {}),
    instructions: settings.instructions,
    inputChars: settings.inputChars,
    nearDistance: settings.nearDistance,
    question: now.view.question,
    language: now.view.language,
    columns: now.view.columns,
    before: side(before),
    now: side(now),
    ...(view.oneReading ? { oneReading: true as const } : {}),
    findings,
  };
}

/** How many new and gone findings it may rest on. */
const usedOf = ({ findings }: Input): NewsUsed => ({ new: findings.filter((f) => isNew(f.group)).length, gone: findings.filter((f) => isGone(f.group)).length });
const NOTHING_TO_WRITE = 'Nothing is new or gone among the verified findings that aren’t excluded, so there is nothing to write.';

/** The requests with every candidate taken for a repeat, which makes the writing request the longest. */
function plan(input: Input) {
  const first = writeRequest(input);
  const sets = candidates(input, first.named);
  const assumed = new Map(sets.flatMap((s) => s.findings.slice(1).map((n) => [n, s.findings[0]!] as const)));
  return { checks: checksOf(input, sets), longest: writeRequest(input, assumed) };
}

type Refused = { ok: false; error: string; status: number; /** There is something to compare, but nothing to write about it. */ nothing?: true };
export type CostResult = { ok: true; costUsd: number | null; costHighUsd: number | null; used: NewsUsed; left?: LeftOut } | Refused;

async function loaded(analysisId: Id, since: Id | undefined): Promise<{ ok: true; news: News; input: Input; at: string } | Refused> {
  const at = nowIso();
  const result = await newsOf(analysisId, since);
  if (!result.ok) return result;
  const news = result.news;
  if (!news) return { ok: false, error: 'There is no earlier analysis of its line to compare it with.', status: 400 };
  if (news.view.notCompared) return { ok: false, error: news.view.notCompared, status: 400 };
  const input = inputOf(news);
  const used = usedOf(input);
  return used.new + used.gone === 0 ? { ok: false, error: NOTHING_TO_WRITE, status: 400, nothing: true } : { ok: true, news, input, at };
}

export async function changeCost(analysisId: Id, since?: Id): Promise<CostResult> {
  const from = await loaded(analysisId, since);
  if (!from.ok) return from;
  const { snapshot } = toWriteWith(analysisId);
  const { reconciler } = await pricesOf({ reconciler: valueOf(snapshot.models.reconciler) });
  const { checks, longest } = plan(from.input);
  const { low, high } = requestsCost(snapshot, [...checks.map((c) => c.request), longest.request], longest.named.size, reconciler);
  return { ok: true, costUsd: low, costHighUsd: high, used: usedOf(from.input), ...(longest.left ? { left: longest.left } : {}) };
}

export type StartResult = { ok: true; runId: Id } | { ok: false; error: string; status: number };

/** A run of the analysis, unless one is working on it. */
function createRun(analysisId: Id, stats: RunStats): Id | null {
  return inTransaction(() => {
    const d = getDb();
    const job = d
      .prepare(
        `SELECT s.collection_id, c.project_id, a.selection_id FROM analyses a
         JOIN selections s ON s.id = a.selection_id JOIN collections c ON c.id = s.collection_id
         WHERE a.id = ? AND NOT EXISTS (SELECT 1 FROM runs r WHERE r.analysis_id = a.id AND r.status = 'running')`,
      )
      .get(analysisId) as Row | undefined;
    if (!job) return null;
    const projectId = job.project_id as string;
    const collectionId = job.collection_id as string;
    const selectionId = job.selection_id as string;
    return insertRun({ projectId, kind: 'question', stats, collectionId, selectionId, analysisId }, nowIso());
  });
}

export async function startChangeAnswer(analysisId: Id, since?: Id): Promise<StartResult> {
  const from = await loaded(analysisId, since);
  if (!from.ok) return from;
  if (!openRouterKey()) return { ok: false, error: 'No OpenRouter key is set, so no model can be asked. Add one on the Setup page.', status: 400 };
  const { stats, snapshot } = toWriteWith(analysisId);
  const held = refusedStart(valueOf(snapshot.models.reconciler));
  if (held) return { ok: false, error: held, status: 400 };
  stats.changeAnswer = true;
  const runId = createRun(analysisId, stats);
  if (!runId) return { ok: false, error: 'This question is being worked on right now.', status: 409 };
  runJob(runId, (ledger) => write(ledger, analysisId, from));
  return { ok: true, runId };
}

type Settings = ReturnType<typeof reconcilerSettings>;

/** Which new findings say what a known one says: only what the check confirms. */
async function repeats(ledger: RunLedger, input: Input, asked: Written, settings: Settings, charge: (u: Usage) => void) {
  const sameAs = new Map<number, number>();
  let unchecked = false;
  const { writerMaxTokens, writerTimeoutMs: timeoutMs } = getConfig().llm;
  const maxTokens = Math.min(CHECK_MAX_TOKENS, writerMaxTokens, (await mostOutputOf(settings.model)) ?? Infinity);
  for (const { request, sets } of checksOf(input, candidates(input, asked.named))) {
    if (ledger.cancelRequested()) break;
    try {
      const res = await chatJson(
        { model: settings.model, system: request.system, user: request.user, temperature: CHECK_TEMPERATURE, reasoningEffort: settings.reasoningEffort, maxTokens, timeoutMs },
        checkSchema,
        { repair: repairFor(request.user), oneTry: true },
      );
      charge(res.usage);
      if (!res.ok) {
        unchecked = true;
        continue;
      }
      sets.forEach(({ findings }, i) => {
        const [measure, ...others] = findings as [number, ...number[]];
        const said = res.data.sets.filter((s) => s.set === i + 1);
        if (said.length === 0) unchecked = true;
        else for (const n of others) if (said.every((s) => s.same.includes(n))) sameAs.set(n, measure);
      });
    } catch (err) {
      const paid = paidUsage(err);
      if (paid) charge(paid);
      if (stopsAll(err)) throw err;
      unchecked = true;
      ledger.event('llm', 'warn', `A check of new findings against known ones got no usable answer: ${errorMessage(err)}`);
    }
  }
  return { sameAs, unchecked };
}

/** How many findings, posts and channels of each analysis the named ones are. A known one stands on both sides. */
function named(input: Input, numbers: number[]) {
  const given = numbers.map((n) => input.findings[n - 1]!);
  const of = (when: 'before' | 'now') => {
    const other = when === 'now' ? 'before' : 'now';
    const own = new Set([
      ...given.filter((f) => f.when === when).map((f) => f.own),
      ...given.filter((f) => f.when === other && f.same !== undefined).map((f) => f.same!),
    ]);
    const found = input.findings.filter((f) => f.when === when && own.has(f.own));
    const posts = found.filter((f) => !f.comment);
    const comments = found.filter((f) => f.comment);
    const counted: Counted = {
      findings: posts.length,
      posts: new Set(posts.map((f) => f.postId)).size,
      channels: new Set(posts.map((f) => f.channelId)).size,
      ...(comments.length ? { comments: { comments: new Set(comments.map(voiceOf)).size, underPosts: new Set(comments.map((f) => f.postId)).size } } : {}),
    };
    return { numbers: [...own].sort((a, b) => a - b), counted };
  };
  return { now: of('now'), before: of('before') };
}

async function write(ledger: RunLedger, analysisId: Id, { news, input, at }: { news: News; input: Input; at: string }): Promise<void> {
  const settings = reconcilerSettings(toWriteWith(analysisId).snapshot);
  let spent: Spent = { costUsd: 0 };
  const charge = (usage: Usage) => {
    spent = addSpent(spent, usage);
    ledger.chargeChat(1, usage);
    ledger.checkpoint();
  };
  ledger.phase('reconcile');
  ledger.event('llm', 'info', `Writing what changed from ${countWords(input.findings.length, 'finding')} of two analyses with ${modelName(settings.model)}`);
  const { sameAs, unchecked } = await repeats(ledger, input, writeRequest(input), settings, charge);
  if (ledger.cancelRequested()) return ledger.cancelled();
  const asked = writeRequest(input, sameAs);
  const { system, user } = asked.request;
  const res = await chatJsonWithWriterLimit(
    { model: settings.model, system, user, temperature: settings.temperature, reasoningEffort: settings.reasoningEffort },
    writeSchema,
    { who: 'The reconciler’s', after: 'The findings are kept, and no post has to be read again.', repair: repairFor(user) },
  ).catch((err: unknown) => {
    const paid = paidUsage(err);
    if (paid) charge(paid);
    throw err;
  });
  charge(res.usage);
  // What it cost is counted, but nobody wants it any more.
  if (ledger.cancelRequested()) return ledger.cancelled();
  if (!res.ok) return ledger.fail('What changed couldn’t be written: the model’s answer couldn’t be read, also after asking again.');
  const sections = checkSections(res.data.sections, asked.named).map((section) => ({
    title: section.title,
    statements: section.statements.map((s) => {
      const { now, before } = named(input, s.findings);
      return { text: s.text, takenOut: s.takenOut, now: now.numbers, before: before.numbers, counts: { now: now.counted, before: before.counted } };
    }),
  }));
  const { view } = news;
  saveChangeAnswer(analysisId, {
    since: view.since,
    now: { id: analysisId, createdAt: news.now.view.createdAt, collection: nameOfCollection(news.now.view.collectionId), readOn: input.now.date },
    ...(input.oneReading ? { oneReading: true as const } : {}),
    writtenAt: nowIso(),
    findingsAt: at,
    model: settings.model,
    ...spent,
    sections,
    counts: view.counts,
    ...(asked.left ? { left: asked.left } : {}),
    ...(unchecked ? { unchecked: true as const } : {}),
  });
  ledger.done('The answer is written');
}

/** The newest answer about each earlier analysis, with what has happened since it was written. */
export function storedChangeAnswers(analysisId: Id): ChangeAnswerView[] {
  const exists = getDb().prepare('SELECT 1 FROM analyses WHERE id = ?');
  const excluded = getDb().prepare('SELECT count(*) AS n FROM findings WHERE analysis_id IN (?, ?) AND excluded = 1 AND verified = 1 AND excluded_at > ?');
  return changeAnswers(analysisId).map((a: ChangeAnswer) => ({
    ...a,
    sinceDeleted: exists.get(a.since.id) === undefined,
    excludedSince: Number((excluded.get(analysisId, a.since.id, a.findingsAt) as Row).n),
  }));
}
