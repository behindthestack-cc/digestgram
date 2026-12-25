// The filter and sorting of a table of findings, kept in the page's address, so that back, reload and
// a shared link show the same. `prefix` keeps two tables of one address apart.

import { useCallback, useEffect, useState } from 'react';
import { NEWS_GROUPS, type NewsGroup } from '../../shared/findingNews';
import { filterToParams, paramsToFilter, type FindingFilter, type FindingSort } from '../../shared/findingFilter';

export interface FindingViewState {
  filter: FindingFilter;
  sort: FindingSort;
  /** `typing` doesn't add a step to the browser's history for every letter or digit. */
  onChange: (filter: FindingFilter, sort: FindingSort, typing?: boolean) => void;
  /** What is asked for of the groups since an earlier analysis (#164): code finds them for the page, so no other filter knows them. */
  news?: NewsGroup | '';
  onNews?: (group: NewsGroup | '') => void;
}

const NEWS = 'news';

const queryOf = (hash: string) => new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '');

/** The address with this table's filter, the parameters of another table left as they are. */
export function addressWith(hash: string, filter: FindingFilter, sort: FindingSort, prefix = ''): string {
  const params = queryOf(hash);
  for (const name of [...params.keys()]) if (name.startsWith(prefix) && name !== prefix + NEWS) params.delete(name);
  for (const [name, value] of filterToParams(filter, sort, prefix)) params.set(name, value);
  const query = params.toString();
  const path = hash.split('?')[0]!;
  return query ? `${path}?${query}` : path;
}

/** The address with this table's group of what is new. */
export function addressWithNews(hash: string, group: NewsGroup | '', prefix = ''): string {
  const params = queryOf(hash);
  if (group) params.set(prefix + NEWS, group);
  else params.delete(prefix + NEWS);
  const query = params.toString();
  const path = hash.split('?')[0]!;
  return query ? `${path}?${query}` : path;
}

/** A link to one finding is left behind: it would scroll back to it at every change. */
const withoutFinding = (hash: string) => hash.replace(/^(#\/analysis\/[^/?]+)\/\d+/, '$1');

export function useFindingView(prefix = ''): FindingViewState {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const read = () => setHash(window.location.hash);
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const onChange = useCallback(
    (filter: FindingFilter, sort: FindingSort, typing = false) => {
      const next = addressWith(withoutFinding(window.location.hash), filter, sort, prefix);
      if (typing) {
        window.history.replaceState(null, '', next);
        // The browser tells of a replaced address nobody, and the page still holds the finding it was opened at.
        window.dispatchEvent(new Event('hashchange'));
      } else window.location.hash = next;
    },
    [prefix],
  );
  const onNews = useCallback(
    (group: NewsGroup | '') => {
      window.location.hash = addressWithNews(withoutFinding(window.location.hash), group, prefix);
    },
    [prefix],
  );
  const params = queryOf(hash);
  const news = NEWS_GROUPS.find((g) => g === params.get(prefix + NEWS)) ?? '';
  return { ...paramsToFilter(params, prefix), onChange, news, onNews };
}
