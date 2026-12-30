import { request } from '../api';
import type { CollectionLine, RefreshChoice, RefreshPreview, RefreshView } from '../../shared/refresh';
import type { ModelSource } from '../../shared/types';

const post = (body: object): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

export const refreshApi = {
  preview: (collectionId: string, choice: RefreshChoice) => request<RefreshPreview>(`/api/collections/${collectionId}/refresh/preview`, post(choice)),
  start: (collectionId: string, choice: RefreshChoice, source: ModelSource) => request<{ refreshId: string }>(`/api/collections/${collectionId}/refresh`, post({ ...choice, source })),
  view: (id: string) => request<RefreshView>(`/api/refreshes/${id}`),
  cancel: (id: string) => request<{ ok: true }>(`/api/refreshes/${id}/cancel`, post({})),
  goOn: (id: string, walk?: 'again' | 'incomplete') => request<{ ok: true }>(`/api/refreshes/${id}/go-on`, post(walk ? { walk } : {})),
  line: (collectionId: string) => request<CollectionLine>(`/api/collections/${collectionId}/line`),
};
