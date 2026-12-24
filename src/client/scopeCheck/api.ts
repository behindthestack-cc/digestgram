import { request } from '../api';
import type { Column } from '../../shared/questions';
import type { ScopeCheckView, ScopeEstimate, ScopeGroup, ScopePostPage } from '../../shared/scopeCheck';

export interface CheckBody {
  question: string;
  columns: Column[];
  postQuestion?: string;
  selected?: number;
  leftOut?: number;
  seed?: number;
}

const post = <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) });

export const scopeApi = {
  start: (selectionId: string, body: CheckBody) => post<{ runId: string; checkId: string }>(`/api/selections/${selectionId}/scope-checks`, body),
  estimate: (selectionId: string, body: CheckBody) => post<{ estimate: ScopeEstimate }>(`/api/selections/${selectionId}/scope-checks/estimate`, body),
  find: (selectionId: string, body: CheckBody) =>
    post<{ check: ScopeCheckView | null; matches: boolean }>(`/api/selections/${selectionId}/scope-checks/find`, body),
  byRun: (runId: string) => request<{ check: ScopeCheckView }>(`/api/runs/${runId}/scope-check`),
  check: (id: string) => request<{ check: ScopeCheckView }>(`/api/scope-checks/${id}`),
  posts: (id: string, filter: { group?: ScopeGroup; match?: 'yes' | 'no' | 'none'; page: number }) => {
    const query = new URLSearchParams({ page: String(filter.page), ...(filter.group ? { group: filter.group } : {}), ...(filter.match ? { match: filter.match } : {}) });
    return request<ScopePostPage>(`/api/scope-checks/${id}/posts?${query}`);
  },
};
