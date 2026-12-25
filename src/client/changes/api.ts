import { request } from '../api';
import type { Changes, SelectionChanges, SelectionChoices } from '../../shared/changes';
import type { PostFilter, PostPage } from '../../shared/postPages';

export interface LineCollection {
  id: string;
  name: string;
  readAt: string;
}

export interface GroupPage {
  page: PostPage;
  collectionId: string;
  /** The earlier text of each edited post, by channel and message number. */
  before?: Record<string, string>;
}

const base = (a: string, b: string) => `/api/changes/${a}/${b}`;
const query = (values: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(values).flatMap(([k, v]) => (v === undefined || v === '' ? [] : [[k, String(v)]]))).toString();

export const changesApi = {
  line: (id: string) => request<{ projectId: string; self: LineCollection; collections: LineCollection[] }>(`/api/collections/${id}/changes`),
  view: (a: string, b: string) => request<{ changes: Changes; selections: SelectionChoices }>(base(a, b)),
  posts: (a: string, b: string, group: string, pair: [string, string] | null, filter: PostFilter, after?: string) =>
    request<GroupPage>(`${base(a, b)}/posts?${query({ ...filter, after, group, first: pair?.[0], second: pair?.[1] })}`),
  selections: (a: string, b: string, first: string, second: string) =>
    request<{ selections: SelectionChanges }>(`${base(a, b)}/selections?${query({ first, second })}`),
  choose: (a: string, b: string, group: string, pair: [string, string] | null) =>
    request<{ selectionId: string }>(`${base(a, b)}/selections`, { method: 'POST', body: JSON.stringify({ group, ...(pair ? { first: pair[0], second: pair[1] } : {}) }) }),
};
