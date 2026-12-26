// A new selection from findings (#113): the posts of the chosen findings, each once. No Jev, no
// model and no run, and so no cost. Every post of the collection gets a verdict like in any other
// selection, so that lists, counts, filters and the digest work with it.

import { inTransaction, close } from '../db/parts.js';
import { createSelection, insertSelectionPosts, selectionPostRows, selectionSnapshot } from '../db/selections.js';
import { analysisView, findingsOf } from '../questions/view.js';
import { recorded, reconstructed, unknown, type SelectionSnapshot, type Value } from '../snapshot.js';
import { filteredChoice, filterWords, markedChoice } from '../../shared/findingChoice.js';
import { paramsToFilter } from '../../shared/findingFilter.js';
import type { FromFindings } from '../../shared/madeFrom.js';
import { shortened } from '../../shared/words.js';
import type { Id } from '../../shared/types.js';

export interface ChoiceBody {
  /** The ids of the marked findings. */
  ids?: number[];
  /** All under this filter, as the page's address has it; `''` for all. */
  filter?: string;
  name?: string;
}

export type ChooseResult =
  | { ok: true; selectionId: Id; posts: number; withoutPost: number; excludedLeftOut: number }
  | { ok: false; error: string; status: number };

export function chooseFromFindings(analysisId: Id, request: ChoiceBody): ChooseResult {
  const refuse = (error: string, status = 400): ChooseResult => ({ ok: false, error, status });
  const view = analysisView(analysisId);
  if (!view) return refuse('Analysis not found.', 404);
  if (view.status === 'running') return refuse('This question is being worked on right now, and its findings can still change. Choose when it is done.', 409);

  const findings = findingsOf(analysisId);
  const filter = request.filter;
  const asked = paramsToFilter(new URLSearchParams(filter)).filter;
  const choice =
    request.ids !== undefined ? markedChoice(findings, new Set(request.ids)) : filteredChoice(findings, asked, view.columns, view.answer?.names);
  if (choice.postIds.length === 0) {
    return refuse(choice.withoutPost > 0 ? 'None of these findings names a post, so there is nothing to choose.' : 'No finding was chosen.');
  }

  const from: FromFindings = {
    selectionId: view.selectionId,
    analysisId,
    question: view.question,
    chosen: request.ids !== undefined ? 'marked' : 'filtered',
    filter: request.ids !== undefined ? '' : (filter ?? ''),
    filterWords: request.ids !== undefined ? '' : filterWords(asked, view.columns, findings, view.origins?.names),
    findings: choice.findings.length,
    posts: choice.postIds.length,
    withoutPost: choice.withoutPost,
    excludedLeftOut: choice.excludedLeftOut,
  };
  const chosen = new Set(choice.postIds);
  const name = request.name?.trim() || `From findings: ${shortened(view.question, 60)}`;
  const id = inTransaction(() => {
    const selectionId = createSelection(view.collectionId, snapshotOf(selectionSnapshot(view.selectionId), from), name, name);
    const rows = selectionPostRows(view.selectionId).map((row) => {
      const kept = chosen.has(row.postId);
      return {
        ...row,
        prefilter: 'keep' as const,
        prefilterReason: null,
        // As where Jev is off, a kept post has no score of its own: the reason says why it is there.
        verdict: { relevance: kept ? 1 : 0, signal: kept ? 1 : 0, kind: null, keep: kept, reason: kept ? 'from_findings' : 'not_in_findings' },
      };
    });
    insertSelectionPosts(selectionId, rows);
    close('selection', selectionId, 'finished');
    return selectionId;
  });
  return { ok: true, selectionId: id, posts: from.posts, withoutPost: from.withoutPost, excludedLeftOut: from.excludedLeftOut };
}

/**
 * Nothing was asked of these posts, so thresholds, rules and Jev's settings are unknown. The
 * criteria are those of the selection the findings came from, which a digest and a question of
 * this one speak of.
 */
function snapshotOf(source: SelectionSnapshot | null, from: FromFindings): SelectionSnapshot {
  const FROM = 'the selection the findings came from';
  const taken = <T>(v: Value<T> | undefined): Value<T> => {
    if (!v || v.origin === 'unknown') return unknown;
    return reconstructed(v.origin === 'recorded' ? v.recorded : v.reconstructed, FROM);
  };
  const nothing = <K extends object>(keys: (keyof K)[]) => Object.fromEntries(keys.map((k) => [k, unknown])) as unknown as K;
  return {
    version: 3,
    criteria: {
      topicStatement: taken(source?.criteria.topicStatement),
      coverage: taken(source?.criteria.coverage),
      filterRules: taken(source?.criteria.filterRules),
    },
    thresholds: { relevanceThreshold: unknown, minSignal: unknown },
    dropKinds: unknown,
    wording: unknown,
    startedFrom: recorded(from),
    prefilter: nothing<SelectionSnapshot['prefilter']>([
      'minTextLength', 'minViews', 'dropForwards', 'dropLinkOnly', 'dropAdPatterns', 'adPatterns', 'nearDuplicateThreshold',
      'languages', 'linkOnlyMinLetters', 'scriptMinLetters', 'scriptMinShare', 'simhashBits', 'shingles', 'languageScripts',
    ]),
    jev: nothing<SelectionSnapshot['jev']>(['enabled', 'model', 'maxCharsPerPost', 'maxPostsPerRequest', 'maxCharsPerRequest', 'askKind']),
  };
}
