// The calls of the pages of the comments.

import { answerOf, request } from '../api';
import type {
  CommentCandidate,
  CommentChoice,
  CommentEstimate,
  CommentedPosts,
  CommentExamples,
  CommentPage,
  CommentSetsOfSelection,
  CommentSetView,
  CommentView,
  JudgingCost,
  ShownBy,
} from '../../shared/comments';
import type { Id } from '../../shared/types';
import type { QuestionDraft } from '../../shared/commentQuestions';

/** Reads page after page from `next` on until the comment is there: an answered comment is older than its answer. */
export async function readUntil(msgId: number, comments: CommentView[], next: number | null, read: (before: number) => Promise<CommentPage>): Promise<CommentPage> {
  let page: CommentPage = { comments, next };
  while (page.next !== null && !page.comments.some((c) => c.msgId === msgId)) {
    const older = await read(page.next);
    page = { comments: [...page.comments, ...older.comments], next: older.next };
  }
  return page;
}

/** A set as the page holds it, with the tag to ask by whether it still stands. */
export interface HeldSet {
  set: CommentSetView;
  tag: string | null;
}

/** The set, or `held` where nothing changed since. The page holds it, because the browser may store no answer. */
async function askForSet(id: Id, held: HeldSet | null): Promise<HeldSet> {
  const path = `/api/comments/${id}`;
  const res = await fetch(path, held?.tag ? { headers: { 'If-None-Match': held.tag } } : undefined);
  if (res.status === 304 && held) return held;
  const { set } = await answerOf<{ set: CommentSetView }>(path, res);
  return { set, tag: res.headers.get('etag') };
}

export const commentsApi = {
  sets: (selectionId: Id) => request<CommentSetsOfSelection>(`/api/selections/${selectionId}/comments`),
  candidates: (selectionId: Id) => request<{ posts: CommentCandidate[] }>(`/api/selections/${selectionId}/comments/posts`),
  start: (selectionId: Id, choice: CommentChoice) =>
    request<{ runId: Id; commentSetId: Id }>(`/api/selections/${selectionId}/comments`, { method: 'POST', body: JSON.stringify(choice) }),
  estimate: (selectionId: Id, choice: CommentChoice) =>
    request<CommentEstimate>(`/api/selections/${selectionId}/comments/estimate`, { method: 'POST', body: JSON.stringify(choice) }),
  set: askForSet,
  page: (id: Id, postId: number, before: number | null, show: ShownBy | null = null) => {
    const query = new URLSearchParams({ ...(before === null ? {} : { before: String(before) }), ...(show ? { show } : {}) }).toString();
    return request<CommentPage>(`/api/comments/${id}/posts/${postId}${query ? `?${query}` : ''}`);
  },
  examples: (id: Id, postId: number | null) => request<CommentExamples>(`/api/comments/${id}/examples${postId === null ? '' : `?post=${postId}`}`),
  commentedPosts: (selectionId: Id) => request<CommentedPosts>(`/api/selections/${selectionId}/comments/read`),
  fetchCost: (selectionId: Id, choice: CommentChoice) =>
    request<JudgingCost>(`/api/selections/${selectionId}/comments/cost`, { method: 'POST', body: JSON.stringify(choice) }),
  judgingCost: (id: Id) => request<JudgingCost>(`/api/comments/${id}/judgement`),
  questionCost: (id: Id, question: QuestionDraft) =>
    request<JudgingCost>(`/api/comments/${id}/questions/cost`, { method: 'POST', body: JSON.stringify(question) }),
  addQuestion: (id: Id, question: QuestionDraft) => request<{ runId: Id }>(`/api/comments/${id}/questions`, { method: 'POST', body: JSON.stringify(question) }),
  judge: (id: Id) => request<{ runId: Id }>(`/api/comments/${id}/judgement`, { method: 'POST' }),
};
