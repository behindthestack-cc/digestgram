// Before the start: what a refresh would do, step by step, with time, Telegram and price, and the
// steps that are stored when it is started. The preview and the start both plan here.

import * as db from '../db.js';
import { questionsOfSet } from '../db/commentQuestions.js';
import { commentSetsOfSelection } from '../db/comments.js';
import { analysesOf, oldRun, refreshIdsOf, selectionAsOf, type OldAnalysis } from '../db/refresh.js';
import { lineBefore } from '../db/refreshLine.js';
import { hasJudged } from '../db/scopeJudged.js';
import { collectionRow } from '../combine/read.js';
import { seedsOfCollection } from '../db/seedsOfCollection.js';
import { costOfFetch } from '../comments/cost.js';
import { digestCheckTokens, digestCheckUsd } from '../scopeCheck/ofCriteria.js';
import { defaultsFor } from '../selections/source.js';
import { onClaude } from '../models/roles.js';
import { refusedStart } from '../models/usageStop.js';
import { requestSettings } from '../selections/question.js';
import { parseAnalysisSnapshot, parseQuestionSnapshot, type SelectionSnapshot } from '../snapshot.js';
import { changesOf, combinationOf, fromFindingsOf } from '../../shared/madeFrom.js';
import { RULE_KEYS } from '../../shared/prefilterSettings.js';
import type { Assumed, Cost, PlanAnalysis, PlanLine, PlanSelection, RefreshChoice, RefreshOf, RefreshPreview, RefreshSources } from '../../shared/refresh.js';
import { settingsOfSnapshot, type SelectionSettings } from '../../shared/selectionSettings.js';
import type { Seed } from '../../shared/seeds.js';
import { SELECTION_FIELDS, selectionValue } from '../../shared/snapshotWords.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { modelName } from '../../shared/subscription.js';
import type { Id } from '../../shared/types.js';
import { readRefresh, stateOf } from './chain.js';
import { setRecordOf } from './commentChoice.js';
import { digestFor } from './digestAgain.js';
import { analysisSteps, numbered, ticksOf } from './labels.js';
import { costFor, jevCosts, plus, tokenCost } from './prices.js';
import { questionCost } from './questionAgain.js';
import { about, assumedOf, FROM } from './recordedOr.js';
import { digestAsked, ofOtherSource, questionAsked, recordedIds, unusable } from './sources.js';
import { newStep, type StepSpec, type StoredStep } from './types.js';
import { collectionSteps } from './walks.js';

interface Plan {
  ok: true;
  projectId: Id;
  preview: RefreshPreview;
  steps: StoredStep[];
  of: RefreshOf;
}
interface NoPlan {
  ok: false;
  error: string;
  status: number;
}
export type Planned = Plan | NoPlan;

const nameOf = ({ name, createdAt }: RefreshOf) => name ?? `Selection of ${createdAt.slice(0, 10)}`;

const NOT_JUDGED_AGAIN = 'Your answers in scope checks (“Matters” or “Doesn’t matter”) aren’t taken over: they stay with the old selection.';

function analysisOf(a: OldAnalysis): PlanAnalysis | null {
  if (a.kind === 'question' && a.snapshot) {
    const s = parseQuestionSnapshot(a.snapshot);
    return {
      id: a.id,
      kind: 'question',
      label: valueOf(s.prompt)?.name ?? valueOf(s.question) ?? 'Question',
      why: s.only ? 'It asks about only the posts that one result cites.' : null,
      needsComments: s.comments !== undefined,
    };
  }
  if (a.kind === 'digest' && a.digestTitle !== null) return { id: a.id, kind: 'digest', label: a.digestTitle, why: null, needsComments: false };
  return null;
}

/** Why a selection has no criteria that could be applied again; null when it has. */
function whyNot(snapshot: SelectionSnapshot | null): string | null {
  if (fromFindingsOf(snapshot)) return 'It holds posts chosen from findings, so there are no criteria to apply again.';
  if (changesOf(snapshot)) return 'It holds a group of a comparison of two collections, so there are no criteria to apply again.';
  return combinationOf(snapshot) ? 'It was combined from other selections, so there are no criteria to apply again. Combine the refreshed ones by hand.' : null;
}

/** The settings of a selection that aren't recorded, with what `used` has in their place. */
function assumedSettings(label: string, snapshot: SelectionSnapshot | null, used: SelectionSettings): Assumed[] {
  const { criteria, relevanceThreshold, minSignal, dropKinds, model, prefilter } = used;
  const values: Record<string, unknown> = {
    ...Object.fromEntries(Object.entries(criteria).map(([k, v]) => [`criteria.${k}`, v])),
    'thresholds.relevanceThreshold': relevanceThreshold,
    'thresholds.minSignal': minSignal,
    dropKinds,
    'jev.model': model,
    ...Object.fromEntries(RULE_KEYS.map((k) => [`prefilter.${k}`, prefilter[k]])),
  };
  return assumedOf(
    Object.entries(values).map(([key, standIn]) => {
      const was = snapshot && selectionValue(snapshot, key);
      const from = key.startsWith('criteria') ? FROM.project : key === 'dropKinds' ? FROM.app : FROM.file;
      return { ...SELECTION_FIELDS[key]!, value: was && was.origin !== 'unknown' ? was : { origin: 'reconstructed', reconstructed: standIn, from } };
    }),
    about(label),
  );
}

/** By the channels' ids alone: neither their order nor a new title or username makes others of them. */
function otherSeeds(began: Seed[] | undefined, today: Seed[]): RefreshPreview['otherSeeds'] {
  if (!began) return undefined;
  const ids = new Set(today.map((s) => s.tgId));
  const notToday = began.filter((s) => !ids.has(s.tgId)).length;
  return notToday || began.length !== ids.size ? { began: began.length, today: ids.size, notToday } : undefined;
}

/** The plan with its numbers, and where the recorded models are of another source than today's, those of both choices. */
export async function planRefresh(collectionId: Id, choice: RefreshChoice): Promise<Planned> {
  const planned = await planWith(collectionId, choice);
  if (!planned.ok || !ofOtherSource(planned.recorded)) return planned;
  const original = choice.models === 'original';
  const other = await planWith(collectionId, { ...choice, models: original ? 'current' : 'original' });
  if (!other.ok) return other;
  const [asCurrent, asOriginal] = original ? [other, planned] : [planned, other];
  const sources: RefreshSources = {
    current: { total: asCurrent.preview.total, otherReader: asCurrent.otherReader },
    original: { models: [...new Set(planned.recorded.map(modelName))], total: asOriginal.preview.total, why: await unusable(planned.recorded) },
  };
  return { ...planned, preview: { ...planned.preview, sources } };
}

/** `recorded` are the models that the results of the plan recorded; `otherReader` says that a question gets another one. */
async function planWith(collectionId: Id, choice: RefreshChoice): Promise<(Plan & { recorded: string[]; otherReader: boolean }) | NoPlan> {
  const row = collectionRow(collectionId);
  if (!row) return { ok: false, error: 'Collection not found.', status: 404 };
  if (row.status === 'being_made') return { ok: false, error: 'This collection is still being made. Refresh it when it is done.', status: 400 };
  const project = db.getProject(row.projectId);
  if (!project) return { ok: false, error: 'Project not found.', status: 404 };
  const now = Date.now();
  const jevCost = jevCosts();
  const { steps, lines, assumed, missing, byWalk: walked, ...built } = await collectionSteps(row, project, choice, now, jevCost);
  const of: RefreshOf = { id: row.id, name: row.name, createdAt: row.createdAt };
  const add = (spec: StepSpec, label: string, cost: Cost, line: Omit<PlanLine, 'kind' | 'label' | 'cost'> | null) => {
    steps.push(newStep(label, spec, cost));
    if (line) lines.push({ kind: spec.kind, label, cost, ...line });
  };
  /** Of what is made anew for every post, new or not. */
  const forAll = (usd: number | null): number | null => costFor(usd, built.expected).most;

  const isTicked = (id: Id) => choice.ticked === undefined || choice.ticked.includes(id);
  const defaults = defaultsFor(row.projectId);
  const selections: PlanSelection[] = [];
  // From the first made on, so that a selection comes after the one it was made from.
  const ids = db.selectionIdsOfCollection(collectionId).reverse();
  const labels = numbered(ids.map((id) => nameOf(selectionAsOf(id)!)));
  const old = ids.map((id, i) => {
    const analyses = analysesOf(id).flatMap((a) => {
      const planned = analysisOf(a);
      return planned ? [{ a, planned }] : [];
    });
    return { id, label: labels[i]!, analyses };
  });
  const stepOf = analysisSteps(old.map(({ label, analyses }) => ({ label, analyses: analyses.map((a) => a.planned) })));
  let judged = false;
  const recorded: string[] = [];
  let otherReader = false;
  /** The first model of each question and digest, whose start is refused where it is held back. */
  const asked: (string | undefined)[] = [];
  for (const { id, label, analyses } of old) {
    const snapshot = db.selectionSnapshot(id);
    const source = selectionAsOf(id)!;
    const byWalk = walked.includes(id);
    const why = whyNot(snapshot);
    const set = commentSetsOfSelection(id)[0];
    const last = set ? setRecordOf(set.id) : null;
    selections.push({ id, label, byWalk, why, analyses: ticksOf(analyses.map((a) => a.planned)), comments: last ? { words: last.words } : null });
    if (why || !(byWalk || isTicked(id))) continue;
    judged ||= hasJudged(id);

    const { settings } = settingsOfSnapshot(snapshot, defaults);
    const startedFrom = valueOf(snapshot?.startedFrom);
    const usd = byWalk ? 0 : await jevCost(collectionId, id, settings.criteria, requestSettings(snapshot, settings));
    add(
      { kind: 'selection', of: source, fromOldId: typeof startedFrom === 'string' ? startedFrom : null, settings, name: source.name },
      source.name === null ? label : `Selection “${label}”`,
      costFor(usd, built.expected),
      byWalk ? null : { seconds: oldRun('selection_id', id, 'selection')?.seconds ?? null, telegram: '' },
    );
    if (!byWalk) assumed.push(...assumedSettings(label, snapshot, settings));

    const withComments = Boolean(last && choice.comments?.includes(id));
    if (withComments) {
      const again = { ...last!.choice, questions: questionsOfSet(set!.id).map(({ kind, words, options }) => ({ kind, words, options })) };
      const { costUsd } = await costOfFetch(id, { ...again, marked: last!.marked });
      add(
        { kind: 'comments', oldSelectionId: id, choice: again, markedMessages: last!.markedMessages },
        `Comments for “${label}”`,
        { most: forAll(costUsd), expected: forAll(costUsd) },
        { seconds: oldRun('comment_set_id', set!.id, 'comments')?.seconds ?? null, telegram: 'reads comments' },
      );
    }

    for (const { a, planned } of analyses) {
      if (planned.why || !isTicked(a.id) || (planned.needsComments && !withComments)) continue;
      const step = stepOf.get(a.id)!;
      const ofAnalysis = { id: a.id, name: planned.label, createdAt: a.createdAt, ...lineBefore('analysis', a.id) };
      if (planned.kind === 'question') {
        const old = parseQuestionSnapshot(a.snapshot!);
        const s = questionAsked(old, choice.models);
        const sameReader = valueOf(s.models.reader) === valueOf(old.models.reader);
        asked.push(valueOf(s.models.reader));
        recorded.push(...recordedIds(old));
        otherReader ||= !sameReader;
        const { check, ...cost } = await questionCost(a.id, s, id, row.projectId, built.expected, choice.window === 'same' && sameReader);
        add({ kind: 'question', of: ofAnalysis, oldSelectionId: id, snapshot: s }, step, cost, {
          seconds: oldRun('analysis_id', a.id, 'question')?.seconds ?? null,
          telegram: '',
          ...(check ? { checkUsd: check } : {}),
        });
        continue;
      }
      const s = a.snapshot ? parseAnalysisSnapshot(a.snapshot) : null;
      recorded.push(...recordedIds(s));
      const models = digestAsked(s, choice.models);
      asked.push(models.writer);
      const again = await digestFor(id, s, row.projectId, models);
      const { costUsd, costHighUsd, tokens = 0, tokensHigh = 0 } = again.range(db.listPosts(id, { stage: 'jev' }));
      const check = await digestCheckUsd(id, true);
      const checkTokens = await digestCheckTokens(id, true);
      const times = Math.max(1, built.expected.times);
      const cost = { most: plus(forAll(costHighUsd), check), expected: plus(forAll(costUsd), check), ...tokenCost(tokensHigh * times + checkTokens, tokens * times + checkTokens) };
      add({ kind: 'digest', of: ofAnalysis, oldSelectionId: id, snapshot: s, models }, step, cost, {
        seconds: (oldRun('analysis_id', a.id, 'walk') ?? oldRun('analysis_id', a.id, 'digest'))?.seconds ?? null,
        telegram: '',
        ...(check ? { checkUsd: check } : {}),
      });
      assumed.push(...again.assumed.map((x) => ({ ...x, what: `${step}: ${x.what}` })));
    }
  }

  const sum = (get: (c: Cost) => number | null) => lines.reduce<number | null>((n, l) => plus(n, get(l.cost)), 0);
  const tokens = (get: (c: Cost) => number | undefined) => lines.reduce((n, l) => n + (get(l.cost) ?? 0), 0);
  const seeds = otherSeeds(seedsOfCollection(collectionId), project.seeds);
  const going = refreshIdsOf(collectionId).some((id) => {
    const refresh = readRefresh(id);
    return refresh && ['running', 'asking'].includes(stateOf(refresh));
  });
  const held = asked.map(refusedStart).find((words) => words !== null);
  return {
    ok: true,
    recorded,
    otherReader,
    projectId: row.projectId,
    of,
    steps,
    preview: {
      choice,
      source: onClaude() ? 'claude' : 'openrouter',
      selections,
      lines,
      total: { most: sum((c) => c.most), expected: sum((c) => c.expected), ...tokenCost(tokens((c) => c.mostTokens), tokens((c) => c.expectedTokens)), seconds: lines.reduce((n, l) => n + (l.seconds ?? 0), 0), untimed: lines.filter((l) => l.seconds === null).length },
      basis: built.basis,
      window: { fromMs: built.from, untilMs: now, perChannel: built.perChannel },
      missing: judged ? [...missing, NOT_JUDGED_AGAIN] : missing,
      assumed,
      blocked: going ? 'This collection is being refreshed already.' : null,
      ...(held ? { held } : {}),
      ...(seeds ? { otherSeeds: seeds } : {}),
      ...(row.status === 'incomplete' ? { incompleteOf: row.projectId } : {}),
    },
  };
}
