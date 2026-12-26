// A stored analysis with everything a page, a file or a request needs of it: the database gives what is
// stored, and here the origins are named, the days checked and the commenters numbered (docs/adr/0011).

import { setComments } from '../db/commentEntries.js';
import { analysisSnapshotJson, selectionOfAnalysis, storedAnalysis, storedEvidence, storedFindings, type StoredEvidence, type StoredFinding, type TextsOf } from '../db/questions.js';
import { numbersInPost } from '../db/setComment.js';
import { checkedForRequest, dayMarks, daysSource, type DaysSource } from '../days/findings.js';
import type { Evidence } from '../reconciler/reconcile.js';
import { parseQuestionSnapshot, type QuestionSnapshot } from '../snapshot.js';
import type { AnalysisView, FindingView, UnverifiedReason } from '../../shared/questions.js';
import type { Id } from '../../shared/types.js';
import { findingOrigins, originsView } from './origins.js';

export function analysisView(analysisId: Id): AnalysisView | null {
  const stored = storedAnalysis(analysisId);
  if (!stored) return null;
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  return { ...stored, origins: originsView(analysisId, snapshot, { complete: stored.status === 'finished', posts: stored.posts }) };
}

const sourceOf = (reason: UnverifiedReason | null, { post, comment, answered }: TextsOf): DaysSource => daysSource(reason, post, comment, answered);

/** Findings of a question asked of this selection, stored ones or a trial's, with the marks of their days and their origins. */
export function completeFindings(selectionId: Id, snapshot: QuestionSnapshot, findings: StoredFinding[]): FindingView[] {
  const originsOf = findingOrigins(selectionId, snapshot, findings.flatMap(({ finding }) => finding.postId ?? []));
  return findings.map(({ finding, texts }) => {
    const marks = dayMarks(finding.values, { source: sourceOf(finding.reason, texts), quote: finding.quote, verified: finding.verified });
    return { ...finding, dayMarks: marks.length > 0 ? marks : undefined, origins: originsOf(finding.postId) };
  });
}

/** The findings of an analysis, in their order: by part, and in it by post and place in the answer. */
export function findingsOf(analysisId: Id): FindingView[] {
  const findings = storedFindings(analysisId);
  return findings.length > 0 ? completeFindings(selectionOfAnalysis(analysisId), parseQuestionSnapshot(analysisSnapshotJson(analysisId)), findings) : [];
}

/** The findings an answer may rest on: verified and not excluded, with what counting and comparing them needs. */
export function evidenceOf(analysisId: Id): Evidence[] {
  const voices = new Map<number, Map<number, number>>();
  /** The numbers within a post, as the reader of it had them. */
  const voice = (setId: Id, postId: number, commenter: number): number | undefined => {
    let known = voices.get(postId);
    if (!known) voices.set(postId, (known = numbersInPost(setComments(setId, postId).get(postId) ?? [])));
    return known.get(commenter);
  };
  const inRequest = ({ setId, ...of }: NonNullable<StoredEvidence['comment']>, postId: number) => ({
    ...of,
    ...(of.commenter === null ? {} : { voice: voice(setId, postId, of.commenter) }),
  });
  return storedEvidence(analysisId).map(({ corrected, texts, comment, values, translation, ...f }): Evidence => ({
    ...f,
    // A day that doesn't fit its post never reaches the written answer (#150). The translation of a
    // corrected quote is of what the reader wrote; the post's own words stand for themselves.
    ...checkedForRequest(values, corrected ? '' : translation, { quote: f.quote, verified: true, source: sourceOf(null, texts) }),
    ...(comment ? { comment: inRequest(comment, f.postId) } : {}),
  }));
}
