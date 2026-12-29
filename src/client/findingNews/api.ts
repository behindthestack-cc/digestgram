import { request } from '../api';
import type { CostRange } from '../../shared/questionForm';
import type { ChangeAnswerView, ChangeRuns, LeftOut, NewsUsed, NewsView, TextVersions } from '../../shared/findingNews';

export interface NewsResponse {
  news: NewsView | null;
  answers: ChangeAnswerView[];
  runs: ChangeRuns | null;
}

export interface ChangePrice extends CostRange {
  used: NewsUsed;
  left?: LeftOut;
}

const newsAt = (id: string) => `/api/analyses/${id}/news`;
const query = (since?: string) => (since ? `?since=${encodeURIComponent(since)}` : '');

export const newsApi = {
  view: (id: string, since?: string) => request<NewsResponse>(`${newsAt(id)}${query(since)}`),
  versions: (id: string, since: string, of: 'now' | 'before', number: number) => request<TextVersions>(`${newsAt(id)}/versions${query(since)}&of=${of}&finding=${number}`),
  price: (id: string, since: string) => request<ChangePrice | { nothing: string }>(`${newsAt(id)}/answer${query(since)}`),
  digestChanges: (id: string) => request<{ changes: { before: string; now: string } | null }>(`/api/digests/${id}/changes`),
  write: (id: string, since: string) => request<{ runId: string }>(`${newsAt(id)}/answer`, { method: 'POST', body: JSON.stringify({ since }) }),
};
