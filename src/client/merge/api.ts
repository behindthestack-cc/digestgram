// The calls of the pages of merging.

import { request } from '../api';
import type { MergePreview } from '../../shared/merge';
import type { Movable, SelectionPreview, StartedSelection } from '../../shared/newSelection';
import type { SelectionSettings } from '../../shared/selectionSettings';
import type { Id } from '../../shared/types';

const post = <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) });

export const mergeApi = {
  preview: (projectId: Id, collections: Id[]) => post<{ preview: MergePreview }>(`/api/projects/${projectId}/merge/preview`, { collections }),
  start: (projectId: Id, collections: { id: Id; name: string }[]) => post<{ runId: Id }>(`/api/projects/${projectId}/merge`, { collections }),
  /** The form of a merged collection's first selection; `from` is the selection whose settings it starts with. */
  previewFirst: (collectionId: Id, body: Partial<SelectionSettings> & { from?: Id; moved?: Movable; askAgain?: boolean }) =>
    post<{ preview: SelectionPreview }>(`/api/collections/${collectionId}/preview`, body),
  makeFirst: (collectionId: Id, body: SelectionSettings & { from?: Id; name?: string; askAgain?: boolean; shownPosts?: number }) =>
    post<StartedSelection>(`/api/collections/${collectionId}/selections`, body),
};
