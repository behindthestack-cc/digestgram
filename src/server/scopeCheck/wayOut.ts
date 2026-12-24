// The way out of a bad result (#149): which one stands beside a check, and how the form it opens is
// filled in. Everything here reads what is stored; nothing is asked, made or saved.

import * as db from '../db.js';
import { checkRecord, postsOfSelection, checkPosts, type CheckRecord } from '../db/scopeChecks.js';
import { foundByEach } from '../db/postSearch.js';
import { getConfig } from '../config.js';
import { estimateAsk, jevPrice, priceOf } from '../selections/estimate.js';
import { planSelection } from '../selections/plan.js';
import { readSource, type Source } from '../selections/source.js';
import { estimateQuestion, pricesOf } from '../questions/estimate.js';
import { parseEstimated } from '../questions/request.js';
import { defaultReader, snapshotFor } from '../questions/snapshotFor.js';
import { isMatch } from '../../shared/scopeCheck.js';
import { chooseWay, mayNarrow, type NewCollectionPrefill, type SelectionPrefill, type Way, type WayChoice, type WayOut } from '../../shared/wayOut.js';
import { MAX_NAME_LENGTH } from '../../shared/names.js';
import { countWords } from '../../shared/words.js';
import { formatNumber } from '../../shared/format.js';
import { SWITCHABLE_KINDS } from '../../shared/selectionSettings.js';
import type { Criteria, SelectionSettings } from '../../shared/selectionSettings.js';
import type { Id, JevVerdict } from '../../shared/types.js';
import { measurementOf } from './view.js';
import { foundLeftOut } from './found.js';
import { storedSearch } from './search.js';
import { searchTerm } from './words.js';
import { codeCriteria, criteriaRequest, criteriaUsd, type CriteriaWay } from './criteria.js';
import { suggestThresholds, type Suggested } from './thresholds.js';

interface Looked {
  check: CheckRecord;
  choice: WayChoice;
  /** Whether a narrower selection may be offered, as far as the numbers say; its cost is compared apart. */
  narrow: boolean;
  matching: { posts: number; point: number; exact: boolean };
}

/** Null when there is no such check. */
function look(checkId: Id): Looked | null {
  const check = checkRecord(checkId);
  if (!check) return null;
  const none = { check, choice: { way: null, quiet: false }, narrow: false, matching: { posts: 0, point: 0, exact: true } };
  const selection = db.selectionRecord(check.selectionId);
  if (check.status !== 'done' || !selection || selection.status === 'being_made') return none;
  const m = measurementOf(check);
  const { selected } = m;
  return {
    check,
    choice: chooseWay(m, check.about),
    narrow: mayNarrow(m, check.about),
    matching: { posts: selected.posts, point: Math.round(selected.point ?? selected.low), exact: selected.low === selected.high },
  };
}

/** Whether asking Jev about the collection again would cost less than asking the question of the whole selection. */
async function savesMoney(check: CheckRecord): Promise<boolean> {
  const source = readSource(check.selectionId);
  const parsed = parseEstimated({ question: check.question, columns: check.columns });
  const selection = db.selectionRecord(check.selectionId);
  const project = selection && db.getProject(selection.projectId);
  if (!source || !parsed.ok || !project) return false;
  const settings = { ...source.start.settings, criteria: codeCriteria('narrower', source.start.settings.criteria, check.question).criteria };
  const [asking, again] = await Promise.all([pricesOf(parsed.question.models), jevPrice(settings.model)]);
  const analysis = estimateQuestion(check.selectionId, snapshotFor(parsed.question, project, check.selectionId), asking, parsed.question.draw).costUsd;
  const jev = estimateAsk(source, planSelection(source, settings), again).costUsd;
  return analysis !== null && jev !== null && analysis > jev;
}

export async function wayOutOf(checkId: Id): Promise<WayOut | null> {
  const found = look(checkId);
  if (!found) return null;
  const { check, choice, matching } = found;
  const base = { selectionId: check.selectionId, ...choice, sentence: null };
  if (choice.way === 'thresholds') {
    const made = thresholdsFor(check, readSource(check.selectionId)!);
    return { ...base, sentence: made.suggested.reaches ? null : made.note };
  }
  if (choice.way || !found.narrow || !(await savesMoney(check))) return base;
  const about = matching.exact ? formatNumber(matching.point) : `about ${formatNumber(matching.point)}`;
  return {
    ...base,
    way: 'narrower',
    sentence: `It fits, but only ${about} of its ${formatNumber(matching.posts)} posts seem to be about your question. A narrower selection would cost less.`,
  };
}

/** The lowest relevance and signal of a kept post: what stands in for thresholds nobody knows, never below the true ones. */
function lowestKept(verdicts: JevVerdict[], key: 'relevance' | 'signal', otherwise: number): number {
  const values = verdicts.filter((v) => v.keep).map((v) => v[key]);
  return values.length === 0 ? otherwise : Math.min(otherwise > 0 ? 1 : 0, Math.floor(values.reduce((a, b) => Math.min(a, b)) * 20 + 1e-9) / 20);
}

function thresholdsFor(check: CheckRecord, source: Source): { settings: SelectionSettings; suggested: Suggested; apply: boolean; note: string } {
  const rows = postsOfSelection(check.selectionId);
  const byId = new Map(rows.map((r) => [r.postId, r]));
  const verdicts = rows.flatMap((r) => (r.jev ? [r.jev] : []));
  const { settings, known } = source.start;
  const unknown = !known.relevanceThreshold || !known.minSignal;
  const kept = verdicts.filter((v) => v.keep);
  const now = {
    relevanceThreshold: known.relevanceThreshold ? settings.relevanceThreshold : lowestKept(verdicts, 'relevance', settings.relevanceThreshold),
    minSignal: known.minSignal ? settings.minSignal : lowestKept(verdicts, 'signal', settings.minSignal),
    // Where nobody knows what was dropped, a kind of which a post was kept isn't dropped now.
    dropKinds: known.dropKinds ? settings.dropKinds : SWITCHABLE_KINDS.filter((k) => !kept.some((v) => v.kind === k)),
  };
  const found = foundLeftOut(check).map((f) => ({ verdict: byId.get(f.postId)?.jev ?? null, stands: f.stands }));
  const leftOut = rows.flatMap((r) => (r.jev && !r.jev.keep ? [r.jev] : []));
  const suggested = suggestThresholds(found, now, leftOut);
  return {
    settings: { ...settings, relevanceThreshold: suggested.relevanceThreshold, minSignal: suggested.minSignal, dropKinds: now.dropKinds },
    suggested,
    apply: unknown && suggested.reaches,
    note: thresholdNote(suggested),
  };
}

function thresholdNote({ reaches, found, letIn, keptOut }: Suggested): string {
  if (found === 0) return 'No left-out post was found to match, so no thresholds can be worked out.';
  if (reaches) return `These thresholds let in ${formatNumber(letIn)} of the ${countWords(found, 'left-out post')} found to match. The preview shows how many posts come in.`;
  const why = [
    keptOut.promotion > 0 ? `${formatNumber(keptOut.promotion)} are kept out as promotions (switch “Drop promotions” off)` : '',
    keptOut.off_topic > 0 ? `${formatNumber(keptOut.off_topic)} are kept out as off topic (switch “Drop off-topic posts” off, or widen the criteria)` : '',
    keptOut.unanswered > 0 ? `${formatNumber(keptOut.unanswered)} got no answer from Jev (ask again for them)` : '',
  ].filter(Boolean);
  return `Thresholds alone can’t let in 80% of the ${countWords(found, 'left-out post')} found to match: ${why.join(', ') || 'their scores are too low'}.`;
}

/** The search words that found a matching post. */
function wordsThatFound(check: CheckRecord): string[] {
  const words = storedSearch(check)?.words ?? [];
  if (words.length === 0) return [];
  const matching = new Set(checkPosts(check.id).flatMap((r) => (r.probability !== null && isMatch(r.probability) ? [r.postId] : [])));
  const collection = db.selectionRecord(check.selectionId)!.collectionId;
  const found = foundByEach(collection, words.map(searchTerm));
  return words.filter((_, i) => found[i]!.some((id) => matching.has(id)));
}

/** What the model would be asked for the criteria of this way. */
export function criteriaAsk(checkId: Id): { way: CriteriaWay; base: SelectionSettings; question: string; columns: CheckRecord['columns']; words: string[] } | null {
  const found = look(checkId);
  const way = found && wayToOpen(found);
  if (way !== 'wider' && way !== 'narrower') return null;
  const source = readSource(found!.check.selectionId)!;
  const { question, columns } = found!.check;
  return { way, base: source.start.settings, question, columns, words: wordsThatFound(found!.check) };
}

/** The way out a form is opened for: a narrower selection also where its sentence wouldn't stand for its cost. */
const wayToOpen = ({ choice, narrow }: Looked): Way | null => choice.way ?? (narrow ? 'narrower' : null);

export async function selectionPrefill(checkId: Id): Promise<SelectionPrefill | null> {
  const found = look(checkId);
  const way = found && wayToOpen(found);
  if (!way || way === 'collection') return null;
  const { check } = found!;
  const source = readSource(check.selectionId)!;
  const same = { way, selectionId: check.selectionId, question: check.question };
  if (way === 'thresholds') {
    const { settings, apply, note } = thresholdsFor(check, source);
    return { ...same, way, settings, apply, added: [], note, suggestUsd: null };
  }
  const old: Criteria = source.start.settings.criteria;
  const { criteria, added } = codeCriteria(way, old, check.question);
  const price = await priceOf(defaultReader(), 'chat');
  const request = criteriaRequest(way, check.question, check.columns, old, wordsThatFound(check));
  return { ...same, way, settings: { ...source.start.settings, criteria, model: source.start.settings.model || getConfig().jev.model }, apply: false, added, note: null, suggestUsd: criteriaUsd(request, price) };
}

/** At most so many channels are suggested as seeds. */
const SEEDS = 10;

export function collectionPrefill(checkId: Id): NewCollectionPrefill | null {
  const found = look(checkId);
  if (!found || wayToOpen(found) !== 'collection') return null;
  const { check } = found;
  const collectionId = db.selectionRecord(check.selectionId)!.collectionId;
  const channelOf = new Map(postsOfSelection(check.selectionId).map((p) => [p.postId, p.channelTgId]));
  const matching = new Map<string, number>();
  for (const r of checkPosts(check.id)) {
    if (r.probability === null || !isMatch(r.probability)) continue;
    const channel = channelOf.get(r.postId)!;
    matching.set(channel, (matching.get(channel) ?? 0) + 1);
  }
  const seeds = db
    .listChannels(collectionId)
    .flatMap((c) =>
      c.username && matching.has(c.tgId)
        ? [{ tgId: c.tgId, username: c.username, title: c.title, participants: c.participants, matching: matching.get(c.tgId)! }]
        : [],
    )
    .sort((a, b) => b.matching - a.matching || a.title.localeCompare(b.title))
    .slice(0, SEEDS);
  const question = check.question.trim();
  return { way: 'collection', question, name: [...question].slice(0, MAX_NAME_LENGTH).join(''), topicStatement: question, seeds };
}
