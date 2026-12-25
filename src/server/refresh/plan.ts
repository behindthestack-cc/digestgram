// Before the start: what a refresh would do, step by step, with time, Telegram and price, and the
// steps that are stored when it is started. The preview and the start both plan here.

import * as db from '../db.js';
import { partsOf, type StoredPart } from '../db/merged.js';
import { analysesOf, nameAndTime, oldRun, partWalk, refreshIdsOf, type OldAnalysis } from '../db/refresh.js';
import { commentSetsOfSelection } from '../db/comments.js';
import { questionsOfSet } from '../db/commentQuestions.js';
import { setRecordOf } from './commentChoice.js';
import { collectionRow, type CollectionRow } from '../combine/read.js';
import { parseAnalysisSnapshot, parseCollectionSnapshot, parseQuestionSnapshot, type DigestSnapshot } from '../snapshot.js';
import { defaultsFor } from '../selections/source.js';
import { postsAsked } from '../questions/posts.js';
import { estimateOf, keptAnswerSizes, pricesOf } from '../questions/estimate.js';
import { scopePrices } from '../scopeCheck/prices.js';
import { estimateScopeCheck } from '../scopeCheck/job.js';
import { switchedOff } from '../scopeCheck/switches.js';
import { warm } from '../scopeCheck/facts.js';
import { fromFindingsOf } from '../../shared/madeFrom.js';
import { settingsOfSnapshot } from '../../shared/selectionSettings.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Assumed, Cost, PlanAnalysis, PlanLine, PlanSelection, RefreshChoice, RefreshOf, RefreshPreview } from '../../shared/refresh.js';
import type { ChannelRecord, Id, Project } from '../../shared/types.js';
import { endedMsOf, planWalk, type OldWalk } from './walkPlan.js';
import { digestFor } from './steps.js';
import { readRefresh, stateOf } from './chain.js';
import type { StoredStep } from './types.js';
import type { OldChannel } from './sameChannels.js';

export type Planned = { ok: true; projectId: Id; preview: RefreshPreview; steps: StoredStep[]; of: RefreshOf } | { ok: false; error: string; status: number };

const step = (label: string, spec: StoredStep['spec'], shown: Cost = { most: null, expected: null }): StoredStep => ({
  kind: spec.kind,
  label,
  state: 'waiting',
  spec,
  runId: null,
  result: null,
  made: {},
  error: null,
  notes: [],
  shownHighUsd: shown.most,
  shownUsd: shown.expected,
  asked: null,
  approved: null,
});

const nameOf = (name: string | null, createdAt: string, what: string) => name ?? `${what} of ${createdAt.slice(0, 10)}`;

const READ = new Set(['fetched', 'expanded', 'gated_out']);

/** The walk of a collection as it is stored: its two selections, where it has any. */
function walkSelections(collectionId: Id): { walk: Id | null; criteria: Id | null } {
  const run = oldRun('collection_id', collectionId, 'walk');
  const own = run ? (JSON.parse(run.statsJson) as { walkTopic?: { selectionId: Id } }).walkTopic?.selectionId : undefined;
  const walk = db.walkOfCollection(collectionId)?.selectionId ?? db.selectionIdsOfCollection(collectionId)[0] ?? null;
  return { walk, criteria: own && run!.selectionId !== own ? run!.selectionId : null };
}

/** One walk to repeat: of the collection itself, or of a part of a merged one. */
interface OneWalk {
  of: RefreshOf;
  label: string;
  old: OldWalk;
  channels: OldChannel[];
  edges: { from: string; to: string }[];
  walkSelectionId: Id | null;
  criteriaSelectionId: Id | null;
  collectionId: Id | null;
  assumed: Assumed[];
}

const channelsOf = (list: ChannelRecord[]): OldChannel[] =>
  list
    .filter((c) => READ.has(c.status))
    .map(({ tgId, username, title, about, participants, depth, discoveredVia }) => ({ tgId, username, title, about, participants, depth, discoveredVia }));

function walkOf(row: { id: Id; name: string | null; createdAt: string; snapshot: string | null }, part: StoredPart | null): OneWalk {
  const there = collectionRow(row.id) !== null;
  const selections = there ? walkSelections(row.id) : { walk: null, criteria: null };
  const assumed: Assumed[] = [];
  let channels: OldChannel[];
  let edges: { from: string; to: string }[];
  if (part) {
    const stored = partWalk(part.id);
    channels = channelsOf(
      stored.channels.map((r) => ({
        tgId: r.tg_id as string,
        username: (r.username as string | null) ?? null,
        title: r.title as string,
        about: (r.about as string | null) ?? null,
        participants: (r.participants as number | null) ?? null,
        depth: Number(r.depth),
        discoveredVia: (r.discovered_via as string | null) ?? null,
        status: r.status as ChannelRecord['status'],
      })) as ChannelRecord[],
    );
    edges = stored.edges;
    if (!there) {
      assumed.push({ what: `“${part.shortName}” was deleted`, used: 'its stored channels and settings', from: 'its stored answers are gone, so Jev is asked about its posts again' });
    }
  } else {
    channels = channelsOf(db.listChannels(row.id));
    edges = db.listEdges(row.id);
  }
  return {
    of: { id: row.id, name: row.name, createdAt: row.createdAt },
    label: part ? `Walk for “${part.shortName}”` : 'Walk',
    old: {
      snapshot: row.snapshot ? parseCollectionSnapshot(row.snapshot) : null,
      walkSelection: selections.walk ? db.selectionSnapshot(selections.walk) : null,
      criteriaSelection: selections.criteria ? db.selectionSnapshot(selections.criteria) : null,
      endedMs: part ? new Date(part.readAt).getTime() : endedMsOf(row.id, row.createdAt),
    },
    channels,
    edges,
    walkSelectionId: selections.walk,
    criteriaSelectionId: selections.criteria,
    collectionId: there ? row.id : null,
    assumed,
  };
}

interface Built {
  steps: StoredStep[];
  lines: PlanLine[];
  assumed: Assumed[];
  from: number;
  /** The share of the old window that is new, where that says what to expect. */
  share: number;
  channels: number;
}

/** The walks, and for a merged collection the merges, from the inside out. */
function collectionSteps(row: CollectionRow, project: Project, choice: RefreshChoice, now: number): Built {
  const built: Built = { steps: [], lines: [], assumed: [], from: now, share: 1, channels: 0 };
  const parts = partsOf(row.id);
  const add = (one: OneWalk): number => {
    const { plan, assumed } = planWalk(one.old, project, choice.window, now);
    // What any part of a merged collection was told about a post is known for every part of its refresh.
    const also = parts.length ? [row.id] : [];
    built.assumed.push(...one.assumed, ...assumed.map((a) => (parts.length ? { ...a, what: `${one.label}: ${a.what}` } : a)));
    const length = (valueOf(one.old.snapshot?.window.hours) ?? plan.lookbackHours) * 3600_000;
    const share = choice.window === 'since' ? 1 : Math.min(1, Math.max(0, (now - one.old.endedMs) / length));
    built.share = share;
    built.from = Math.min(built.from, plan.walk.sinceUnix * 1000);
    built.channels += one.channels.length;
    const run = one.collectionId ? oldRun('collection_id', one.collectionId, 'walk') : null;
    const cost = { most: run?.costUsd ?? null, expected: run ? run.costUsd * share : null };
    built.lines.push({
      kind: 'walk',
      label: one.label,
      cost,
      seconds: run?.durationMs != null ? Math.ceil(run.durationMs / 1000) : null,
      telegram: choice.channels === 'same' ? `reads ${one.channels.length} channels` : `walks again; the old walk read ${one.channels.length} channels`,
    });
    built.steps.push(
      step(
        one.label,
        {
          kind: 'walk',
          of: { ...one.of, ...(choice.channels === 'same' ? { sameChannels: true } : {}), ...(also.length ? { also } : {}) },
          plan,
          channels: choice.channels === 'same' ? { list: one.channels, edges: one.edges } : null,
          walkSelectionId: one.walkSelectionId,
          criteriaSelectionId: one.criteriaSelectionId,
        },
        cost,
      ),
    );
    return built.steps.length;
  };

  if (parts.length === 0) {
    add(walkOf(row, null));
    return built;
  }
  const emit = (part: StoredPart): number => {
    const inner = parts.filter((p) => p.parentId === part.id);
    if (inner.length === 0) return add(walkOf({ id: part.sourceId, name: part.sourceName || null, createdAt: part.sourceCreatedAt, snapshot: part.snapshot }, part));
    return merge(inner, { id: part.sourceId, name: part.sourceName || null, createdAt: part.sourceCreatedAt }, `Merge “${part.shortName}”`);
  };
  const merge = (inner: StoredPart[], of: RefreshOf, label: string): number => {
    const sources = inner.map((p) => ({ step: emit(p), shortName: p.shortName }));
    built.steps.push(step(label, { kind: 'merge', of, sources }, { most: 0, expected: 0 }));
    built.lines.push({ kind: 'merge', label, cost: { most: 0, expected: 0 }, seconds: null, telegram: '' });
    return built.steps.length;
  };
  merge(
    parts.filter((p) => p.parentId === null),
    { id: row.id, name: row.name, createdAt: row.createdAt },
    'Merge',
  );
  return built;
}

const lengthOf = (snapshot: DigestSnapshot | null) => valueOf(snapshot?.length) ?? 'medium';

const questionName = (a: OldAnalysis): string => {
  const s = parseQuestionSnapshot(a.snapshot!);
  return valueOf(s.prompt)?.name ?? valueOf(s.question) ?? 'Question';
};

function analysisOf(a: OldAnalysis): PlanAnalysis | null {
  if (a.kind === 'question' && a.snapshot) {
    const s = parseQuestionSnapshot(a.snapshot);
    return {
      id: a.id,
      kind: 'question',
      label: questionName(a),
      why: s.only ? 'It asks about only the posts that one result cites.' : null,
      needsComments: s.comments !== undefined,
    };
  }
  if (a.kind === 'digest' && a.digestTitle !== null) return { id: a.id, kind: 'digest', label: a.digestTitle, why: null, needsComments: false };
  return null;
}

export async function planRefresh(collectionId: Id, choice: RefreshChoice): Promise<Planned> {
  const row = collectionRow(collectionId);
  if (!row) return { ok: false, error: 'Collection not found.', status: 404 };
  if (row.status === 'being_made') return { ok: false, error: 'This collection is still being made. Refresh it when it is done.', status: 400 };
  const project = db.getProject(row.projectId);
  if (!project) return { ok: false, error: 'Project not found.', status: 404 };
  const now = Date.now();
  const built = collectionSteps(row, project, choice, now);
  const { steps, lines, assumed, share } = built;
  const of: RefreshOf = { id: row.id, name: row.name, createdAt: row.createdAt };

  const ticked = (id: Id) => choice.ticked === undefined || choice.ticked.includes(id);
  const walkIds = new Set(steps.flatMap((s) => (s.spec.kind === 'walk' && partsOf(collectionId).length === 0 ? [s.spec.walkSelectionId, s.spec.criteriaSelectionId] : [])));
  const selections: PlanSelection[] = [];
  for (const id of db.selectionIdsOfCollection(collectionId).sort((a, b) => createdOf(a).localeCompare(createdOf(b)))) {
    const snapshot = db.selectionSnapshot(id);
    const stored = nameAndTime(id);
    const startedFrom = valueOf(snapshot?.startedFrom);
    const byWalk = walkIds.has(id);
    const why = fromFindingsOf(snapshot)
      ? 'It holds posts chosen from findings, so there are no criteria to apply again.'
      : startedFrom !== null && typeof startedFrom === 'object'
        ? 'It was combined from other selections, so there are no criteria to apply again. Combine the refreshed ones by hand.'
        : null;
    const sets = commentSetsOfSelection(id);
    const last = sets[0] ? setRecordOf(sets[0].id) : null;
    const label = nameOf(stored.name, stored.createdAt, 'Selection');
    const view: PlanSelection = {
      id,
      label,
      byWalk,
      why,
      analyses: analysesOf(id).flatMap((a) => analysisOf(a) ?? []),
      comments: last ? { words: last.words } : null,
    };
    selections.push(view);
    if (why || !(byWalk || ticked(id))) continue;

    const defaults = defaultsFor(row.projectId);
    const settings = settingsOfSnapshot(snapshot, defaults).settings;
    const selectionRun = oldRun('selection_id', id, 'selection');
    const selectionCost = { most: selectionRun?.costUsd ?? (byWalk ? 0 : null), expected: selectionRun ? selectionRun.costUsd * share : byWalk ? 0 : null };
    steps.push(step(`Selection “${label}”`, { kind: 'selection', of: { id, name: stored.name, createdAt: stored.createdAt }, fromOldId: typeof startedFrom === 'string' ? startedFrom : null, settings, name: stored.name }, selectionCost));
    if (!byWalk) {
      lines.push({ kind: 'selection', label: `Selection “${label}”`, cost: selectionCost, seconds: selectionRun?.durationMs != null ? Math.ceil(selectionRun.durationMs / 1000) : null, telegram: '' });
    }

    const wantsComments = Boolean(last && choice.comments?.includes(id));
    if (wantsComments) {
      const set = sets[0]!;
      const run = oldRun('comment_set_id', set.id, 'comments');
      const cost = { most: run?.costUsd ?? null, expected: run ? run.costUsd * share : null };
      steps.push(step(`Comments for “${label}”`, { kind: 'comments', oldSelectionId: id, choice: { ...last!.choice, questions: questionsOfSet(set.id).map(({ kind, words, options }) => ({ kind, words, options })) }, markedMessages: last!.markedMessages }, cost));
      lines.push({ kind: 'comments', label: `Comments for “${label}”`, cost, seconds: run?.durationMs != null ? Math.ceil(run.durationMs / 1000) : null, telegram: 'reads comments' });
    }

    for (const a of analysesOf(id)) {
      const planned = analysisOf(a);
      if (!planned || planned.why || !ticked(a.id) || (planned.needsComments && !wantsComments)) continue;
      const source = { id: a.id, name: planned.label, createdAt: a.createdAt };
      const run = planned.kind === 'question' ? oldRun('analysis_id', a.id, 'question') : (oldRun('analysis_id', a.id, 'walk') ?? oldRun('analysis_id', a.id, 'digest'));
      let cost: Cost;
      let analysisStep: StoredStep;
      if (planned.kind === 'question') {
        const s = parseQuestionSnapshot(a.snapshot!);
        const posts = postsAsked(s, id);
        const prices = await pricesOf({ reader: valueOf(s.models.reader), reconciler: valueOf(s.models.reconciler) });
        const price = estimateOf(s, posts, prices, { answer: keptAnswerSizes(id, s) });
        let { costUsd, costHighUsd } = price;
        const question = valueOf(s.question)!;
        if (!s.comments && !switchedOff(project)) {
          await warm(id);
          const check = estimateScopeCheck(id, { question, columns: valueOf(s.columns)! }, ...(await scopePrices(id)));
          const extra = check.ok ? check.estimate.costUsd : 0;
          costUsd = costUsd === null || extra === null ? null : costUsd + extra;
          costHighUsd = costHighUsd === null || extra === null ? null : costHighUsd + extra;
        }
        cost = { most: costHighUsd, expected: costUsd === null ? null : costUsd * share };
        analysisStep = step(`Question “${planned.label}”`, { kind: 'question', of: source, oldSelectionId: id, snapshot: s }, cost);
      } else {
        const parsed = a.snapshot ? parseAnalysisSnapshot(a.snapshot) : null;
        const s = parsed?.version === 3 ? parsed : null;
        const made = await digestFor(id, s, row.projectId, lengthOf(s));
        const price = made.range(db.listPosts(id, { stage: 'jev' }));
        cost = { most: price.costHighUsd, expected: price.costUsd === null ? null : price.costUsd * share };
        analysisStep = step(`Digest “${planned.label}”`, { kind: 'digest', of: source, oldSelectionId: id, snapshot: s, length: lengthOf(s) }, cost);
        if (!s) assumed.push({ what: `Digest “${planned.label}”`, used: 'the project’s settings as they are now', from: 'its own weren’t recorded' });
      }
      steps.push(analysisStep);
      lines.push({ kind: planned.kind, label: analysisStep.label, cost, seconds: run?.durationMs != null ? Math.ceil(run.durationMs / 1000) : null, telegram: '' });
    }
  }

  const sum = (of: (c: Cost) => number | null) => lines.reduce<number | null>((n, l) => (n === null || of(l.cost) === null ? null : n + of(l.cost)!), 0);
  const going = refreshIdsOf(collectionId)
    .map(readRefresh)
    .find((r) => r && ['running', 'asking'].includes(stateOf(r)));
  return {
    ok: true,
    projectId: row.projectId,
    of,
    steps,
    preview: {
      choice,
      selections,
      lines,
      total: { most: sum((c) => c.most), expected: sum((c) => c.expected) },
      basis: `The most: every post is new, and there are as many as last time. Expected: ${choice.window === 'since' ? 'the same, since all of this time is new' : `${share > 0 && share < 0.01 ? 'under 1' : Math.round(share * 100)} % of it, the share of the window that has passed since the last reading`}. The old walk read ${built.channels} channels.`,
      window: { fromMs: built.from, untilMs: now },
      assumed,
      blocked: going ? 'This collection is being refreshed already.' : null,
    },
  };

  function createdOf(id: Id): string {
    return nameAndTime(id).createdAt;
  }
}

