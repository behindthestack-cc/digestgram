// The steps that make the new collection: one walk, or for a merged collection the walk of each part
// and the merges, from the inside out. Each walk is planned from what is stored of the old one.

import * as db from '../db.js';
import { collectionsWhoseAnswersCount, partsOf, type StoredPart } from '../db/merged.js';
import { inReadingOrder, oldRun, partWalk, selectionAsOf, type WalkedChannel } from '../db/refresh.js';
import { lineBefore } from '../db/refreshLine.js';
import { collectionRow, type CollectionRow } from '../combine/read.js';
import { parseCollectionSnapshot } from '../snapshot.js';
import type { Assumed, Cost, PlanLine, RefreshChoice, RefreshOf } from '../../shared/refresh.js';
import type { Id, Project } from '../../shared/types.js';
import { countWords } from '../../shared/words.js';
import { costFor, plus, type jevCosts, type NewPosts } from './prices.js';
import { about } from './recordedOr.js';
import type { OldChannel } from './sameChannels.js';
import { newStep, type StoredStep } from './types.js';
import { planWalk, type OldWalk } from './walkPlan.js';

const READ = new Set<WalkedChannel['status']>(['fetched', 'expanded', 'gated_out']);

const channelsOf = (list: WalkedChannel[]): OldChannel[] =>
  list
    .filter((c) => READ.has(c.status))
    .map(({ tgId, username, title, about, participants, depth, discoveredVia }) => ({ tgId, username, title, about, participants, depth, discoveredVia }));

/** One walk to repeat: of the collection itself, or of a part of a merged one. */
interface OneWalk {
  of: RefreshOf;
  label: string;
  /** Before what is said of one of several walks. */
  prefix: string;
  old: OldWalk;
  channels: OldChannel[];
  edges: { from: string; to: string }[];
  walkSelection: RefreshOf | null;
  criteriaSelection: RefreshOf | null;
  /** The collection is still there. */
  there: boolean;
}

/** The selections that the walk of a collection made, as far as they are still there; no other one stands in for them. */
function walkSelections(collectionId: Id): Pick<OneWalk, 'walkSelection' | 'criteriaSelection'> {
  const run = oldRun('collection_id', collectionId, 'walk');
  const own = run?.walkSelectionId ?? null;
  const made = run?.selectionId && run.selectionId !== own ? selectionAsOf(run.selectionId) : null;
  return own ? { walkSelection: selectionAsOf(own), criteriaSelection: made } : { walkSelection: made, criteriaSelection: null };
}

const snapshotOf = (of: RefreshOf | null) => (of ? db.selectionSnapshot(of.id) : null);

function walkOf(of: RefreshOf, snapshot: string | null, part: StoredPart | null): OneWalk {
  const there = collectionRow(of.id) !== null;
  const selections = there ? walkSelections(of.id) : { walkSelection: null, criteriaSelection: null };
  const stored = part ? partWalk(part.id) : { channels: db.listChannels(of.id), edges: db.listEdges(of.id) };
  return {
    of,
    label: part ? `Walk for “${part.shortName}”` : 'Walk',
    prefix: part ? about(part.shortName) : '',
    old: {
      snapshot: snapshot ? parseCollectionSnapshot(snapshot) : null,
      walkSelection: snapshotOf(selections.walkSelection),
      criteriaSelection: snapshotOf(selections.criteriaSelection),
      startedMs: Date.parse(of.createdAt),
    },
    channels: inReadingOrder(channelsOf(stored.channels), there || !part ? { collectionId: of.id } : { partId: part.id }),
    edges: stored.edges,
    ...selections,
    there,
  };
}

/** What will be missing for a reason that is known before the start, in sentences. */
function missingOf(one: OneWalk, choice: RefreshChoice, plan: { seeds: { username: string | null }[] }): string[] {
  const unnamed = (choice.channels === 'same' ? one.channels : plan.seeds).filter((c) => !c.username).length;
  const what = choice.channels === 'same' ? 'channel' : 'seed channel';
  return [
    ...(one.there ? [] : [`${one.prefix}its collection was deleted. Its channels and settings are kept, but not Jev’s answers, so Jev is asked about all its posts again.`]),
    ...(unnamed
      ? [`${one.prefix}${countWords(unnamed, `${what} has`, `${what}s have`)} no public name, so Telegram can’t be asked for ${unnamed === 1 ? 'it' : 'them'} again. ${unnamed === 1 ? 'Its' : 'Their'} posts will be missing.`]
      : []),
  ];
}

export interface CollectionSteps {
  steps: StoredStep[];
  lines: PlanLine[];
  assumed: Assumed[];
  missing: string[];
  /** The earliest start of a window, in ms. */
  from: number;
  /** Of the walk where they are the most. */
  expected: NewPosts;
  /** What the prices reckon with, in a sentence. */
  basis: string;
  /** The most posts of a channel that are read, of any walk. */
  perChannel: number;
  /** The selections that a step makes in any case, because it walks. */
  byWalk: Id[];
}

export async function collectionSteps(row: CollectionRow, project: Project, choice: RefreshChoice, now: number, jevCost: ReturnType<typeof jevCosts>): Promise<CollectionSteps> {
  const made: CollectionSteps = { steps: [], lines: [], assumed: [], missing: [], from: now, expected: { times: 0, share: 0 }, basis: '', perChannel: 0, byWalk: [] };
  const parts = partsOf(row.id);
  // What was answered for the old collection counts for each walk of the new one. All are named here,
  // because one in between may be deleted later, and the way to those before it with it.
  const known = collectionsWhoseAnswersCount(row.id);
  /** The step that walks or merges a collection: one that is in several parts is made once. */
  const stepOf = new Map<Id, number>();

  const add = async (one: OneWalk): Promise<number> => {
    const { plan, assumed, hours } = planWalk(one.old, project, choice.window, now);
    // How much of the old window's length has passed since it was read.
    const passed = Math.max(0, now - one.old.startedMs) / (hours * 3600_000);
    const [times, share] = choice.window === 'since' ? [passed, passed] : [1, Math.min(1, passed)];
    let usd: number | null = null;
    if (one.there) {
      usd = await jevCost(one.of.id, one.walkSelection?.id ?? null, plan.walkQuestion.brief, plan.jev);
      if (one.criteriaSelection) usd = plus(usd, await jevCost(one.of.id, one.criteriaSelection.id, plan.brief, plan.jev));
    }
    const cost = costFor(usd, { times, share });
    const same = choice.channels === 'same';
    const also = known.filter((id) => id !== one.of.id);
    made.assumed.push(...assumed.map((a) => ({ ...a, what: `${one.prefix}${a.what}` })));
    made.missing.push(...missingOf(one, choice, plan));
    made.expected = { times: Math.max(made.expected.times, times), share: Math.max(made.expected.share, share) };
    made.from = Math.min(made.from, plan.walk.sinceUnix * 1000);
    made.perChannel = Math.max(made.perChannel, plan.walk.postsPerChannel);
    if (!parts.length) made.byWalk.push(...[one.walkSelection, one.criteriaSelection].flatMap((s) => (s ? [s.id] : [])));
    const read = countWords(one.channels.length, 'channel');
    made.lines.push({
      kind: 'walk',
      label: one.label,
      cost,
      seconds: one.there ? (oldRun('collection_id', one.of.id, 'walk')?.seconds ?? null) : null,
      telegram: same ? `reads ${read}` : `walks again; the old walk read ${read}`,
    });
    made.steps.push(
      newStep(
        one.label,
        {
          kind: 'walk',
          of: { ...one.of, ...(same ? { sameChannels: true } : {}), ...(also.length ? { also } : {}) },
          plan,
          channels: same ? { list: one.channels, edges: one.edges } : null,
          walkSelection: one.walkSelection,
          criteriaSelection: one.criteriaSelection,
        },
        cost,
      ),
    );
    return made.steps.length;
  };

  const of: RefreshOf = { id: row.id, name: row.name, createdAt: row.createdAt, ...lineBefore('collection', row.id) };
  const ofPart = (p: StoredPart): RefreshOf => ({ id: p.sourceId, name: p.sourceName || null, createdAt: p.sourceCreatedAt, ...lineBefore('collection', p.sourceId) });
  const emit = async (part: StoredPart): Promise<number> => {
    const before = stepOf.get(part.sourceId);
    if (before) return before;
    const inner = parts.filter((p) => p.parentId === part.id);
    const number = inner.length ? await merge(inner, ofPart(part), `Merge “${part.shortName}”`) : await add(walkOf(ofPart(part), part.snapshot, part));
    stepOf.set(part.sourceId, number);
    return number;
  };
  const merge = async (inner: StoredPart[], mergeOf: RefreshOf, label: string): Promise<number> => {
    const sources: { step: number; shortName: string }[] = [];
    for (const p of inner) sources.push({ step: await emit(p), shortName: p.shortName });
    const cost: Cost = { most: 0, expected: 0 };
    made.steps.push(newStep(label, { kind: 'merge', of: mergeOf, sources }, cost));
    made.lines.push({ kind: 'merge', label, cost, seconds: oldRun('collection_id', mergeOf.id, 'merge')?.seconds ?? null, telegram: '' });
    return made.steps.length;
  };

  if (parts.length === 0) await add(walkOf(of, row.snapshot, null));
  else await merge(parts.filter((p) => p.parentId === null), of, 'Merge');
  const { share } = made.expected;
  const percent = share > 0 && share < 0.01 ? 'under 1' : String(Math.round(share * 100));
  made.basis =
    choice.window === 'since'
      ? 'The most: as many posts as last time, or more where more time has passed than it covered. Expected: as many a day as last time.'
      : `The most: as many posts as last time, all of them new. Expected: ${percent} % of them are new, because that much of the window has passed since the last reading.`;
  return made;
}
