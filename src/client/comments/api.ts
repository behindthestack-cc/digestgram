// The calls of the pages of the comments.

import { request } from '../api';
import type { CommentCandidate, CommentEstimate, CommentChoice, CommentPage, CommentSetsOfSelection, CommentSetView, CommentView } from '../../shared/comments';
import type { Id } from '../../shared/types';

/** Reads page after page from `next` on until the comment is there: an answered comment is older than its answer. */
export async function readUntil(msgId: number, comments: CommentView[], next: number | null, read: (before: number) => Promise<CommentPage>): Promise<CommentPage> {
  let page: CommentPage = { comments, next };
  while (page.next !== null && !page.comments.some((c) => c.msgId === msgId)) {
    const older = await read(page.next);
    page = { comments: [...page.comments, ...older.comments], next: older.next };
  }
  return page;
}

export const commentsApi = {
  sets: (selectionId: Id) => request<CommentSetsOfSelection>(`/api/selections/${selectionId}/comments`),
  candidates: (selectionId: Id) => request<{ posts: CommentCandidate[] }>(`/api/selections/${selectionId}/comments/posts`),
  start: (selectionId: Id, choice: CommentChoice) =>
    request<{ runId: Id; commentSetId: Id }>(`/api/selections/${selectionId}/comments`, { method: 'POST', body: JSON.stringify(choice) }),
  estimate: (selectionId: Id, choice: CommentChoice) =>
    request<CommentEstimate>(`/api/selections/${selectionId}/comments/estimate`, { method: 'POST', body: JSON.stringify(choice) }),
  set: (id: Id) => request<{ set: CommentSetView }>(`/api/comments/${id}`),
  page: (id: Id, postId: number, before: number | null) =>
    request<CommentPage>(`/api/comments/${id}/posts/${postId}${before === null ? '' : `?before=${before}`}`),
};
