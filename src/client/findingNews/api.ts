import { request } from '../api';
import type { ChangeAnswerView, LeftOut, NewsView } from '../../shared/findingNews';

export interface NewsResponse {
  news: NewsView | null;
  answers: ChangeAnswerView[];
}

export interface ChangePrice {
  costUsd: number | null;
  costHighUsd: number | null;
  left?: LeftOut;
}

const of = (id: string) => `/api/analyses/${id}/news`;
const query = (since?: string) => (since ? `?since=${encodeURIComponent(since)}` : '');

export const newsApi = {
  view: (id: string, since?: string) => request<NewsResponse>(`${of(id)}${query(since)}`),
  price: (id: string, since: string) => request<ChangePrice>(`${of(id)}/answer${query(since)}`),
  digestChanges: (id: string) => request<{ changes: { before: string; now: string } | null }>(`/api/digests/${id}/changes`),
  write: (id: string, since: string) => request<{ runId: string }>(`${of(id)}/answer`, { method: 'POST', body: JSON.stringify({ since }) }),
};
