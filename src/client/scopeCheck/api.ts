import { request } from '../api';
import type { CheckSwitch, LinkedCheck } from '../../shared/linkedCheck';
import type { Column } from '../../shared/questions';
import type { ScopeCheckView, ScopeEstimate, ScopeGroup, ScopePostPage } from '../../shared/scopeCheck';
import type { CriteriaSuggestion, MadeFor, NewCollectionPrefill, SelectionPrefill, WayOut } from '../../shared/wayOut';

export interface CheckBody {
  question: string;
  columns: Column[];
  postQuestion?: string;
  selected?: number;
  leftOut?: number;
  seed?: number;
  words?: string[];
  commonToo?: string[];
}

const post = <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) });

export const scopeApi = {
  start: (selectionId: string, body: CheckBody) => post<{ runId: string; checkId: string }>(`/api/selections/${selectionId}/scope-checks`, body),
  estimate: (selectionId: string, body: CheckBody) => post<{ estimate: ScopeEstimate }>(`/api/selections/${selectionId}/scope-checks/estimate`, body),
  find: (selectionId: string, body: CheckBody) =>
    post<{ check: ScopeCheckView | null; matches: boolean }>(`/api/selections/${selectionId}/scope-checks/find`, body),
  switch: (selectionId: string) => request<CheckSwitch>(`/api/selections/${selectionId}/scope-check-switch`),
  auto: (selectionId: string, body: CheckBody) => post<{ state: string; checkId: string | null }>(`/api/selections/${selectionId}/scope-checks/auto`, body),
  linked: (of: 'analyses' | 'digests', id: string) => request<LinkedCheck>(`/api/${of}/${id}/scope-check`),
  startDigest: (id: string) => post<{ checkId: string }>(`/api/digests/${id}/scope-check`, {}),
  check: (id: string) => request<{ check: ScopeCheckView }>(`/api/scope-checks/${id}`),
  answer: (checkId: string, postId: number, matters: boolean | null) => post<{ check: ScopeCheckView }>(`/api/scope-checks/${checkId}/posts/${postId}/answer`, { matters }),
  wayOut: (checkId: string) => request<{ wayOut: WayOut }>(`/api/scope-checks/${checkId}/way-out`),
  prefill: (checkId: string) => request<{ prefill: SelectionPrefill | NewCollectionPrefill }>(`/api/scope-checks/${checkId}/prefill`),
  criteria: (checkId: string) => request<{ suggestion: CriteriaSuggestion }>(`/api/scope-checks/${checkId}/criteria`, { method: 'POST' }),
  madeFor: (selectionId: string) => request<{ madeFor: MadeFor | null }>(`/api/selections/${selectionId}/made-for`),
  posts: (id: string, filter: { group?: ScopeGroup; match?: 'yes' | 'no' | 'none' | 'differ'; page: number }) => {
    const query = new URLSearchParams({ page: String(filter.page), ...(filter.group ? { group: filter.group } : {}), ...(filter.match ? { match: filter.match } : {}) });
    return request<ScopePostPage>(`/api/scope-checks/${id}/posts?${query}`);
  },
};
