// The calls of the pages of combining two selections.

import { request } from '../api';
import type { CombineOperation } from '../../shared/combine';
import type { CombinePreview } from '../../shared/combinePreview';
import type { Id } from '../../shared/types';

const post = <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) });

export const combineApi = {
  preview: (first: Id, second: Id) => post<{ preview: CombinePreview }>('/api/combine/preview', { first, second }),
  start: (body: { first: Id; second: Id; operation: CombineOperation; names: [string, string]; collectionNames?: [string, string] }) =>
    post<{ runId: Id }>('/api/combine', body),
};
