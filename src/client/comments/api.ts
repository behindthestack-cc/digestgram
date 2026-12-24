// The calls of the pages of the comments.

import { request } from '../api';
import type { CommentCandidate, CommentChoice, CommentPage, CommentSetsOfSelection, CommentSetView } from '../../shared/comments';
import type { Id } from '../../shared/types';

export const commentsApi = {
  sets: (selectionId: Id) => request<CommentSetsOfSelection>(`/api/selections/${selectionId}/comments`),
  candidates: (selectionId: Id) => request<{ posts: CommentCandidate[] }>(`/api/selections/${selectionId}/comments/posts`),
  start: (selectionId: Id, choice: CommentChoice) =>
    request<{ runId: Id; commentSetId: Id }>(`/api/selections/${selectionId}/comments`, { method: 'POST', body: JSON.stringify(choice) }),
  set: (id: Id) => request<{ set: CommentSetView }>(`/api/comments/${id}`),
  page: (id: Id, postId: number, before: number | null) =>
    request<CommentPage>(`/api/comments/${id}/posts/${postId}${before === null ? '' : `?before=${before}`}`),
};
