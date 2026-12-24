// The filter and sorting of a table of findings, kept in the page's address, so that back, reload and
// a shared link show the same. `prefix` keeps two tables of one address apart.

import { useCallback, useEffect, useState } from 'react';
import { filterToParams, paramsToFilter, type FindingFilter, type FindingSort } from '../../shared/findingFilter';

export interface FindingViewState {
  filter: FindingFilter;
  sort: FindingSort;
  /** `typing` doesn't add a step to the browser's history for every letter or digit. */
  onChange: (filter: FindingFilter, sort: FindingSort, typing?: boolean) => void;
}

const queryOf = (hash: string) => new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '');

/** The address with this table's filter, the parameters of another table left as they are. */
export function addressWith(hash: string, filter: FindingFilter, sort: FindingSort, prefix = ''): string {
  const params = queryOf(hash);
  for (const name of [...params.keys()]) if (name.startsWith(prefix)) params.delete(name);
  for (const [name, value] of filterToParams(filter, sort, prefix)) params.set(name, value);
  const query = params.toString();
  const path = hash.split('?')[0]!;
  return query ? `${path}?${query}` : path;
}

export function useFindingView(prefix = ''): FindingViewState {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const read = () => setHash(window.location.hash);
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const onChange = useCallback(
    (filter: FindingFilter, sort: FindingSort, typing = false) => {
      // A link to one finding is left behind: it would scroll back to it at every change.
      const at = window.location.hash.replace(/^(#\/analysis\/[^/?]+)\/\d+/, '$1');
      const next = addressWith(at, filter, sort, prefix);
      if (typing) {
        window.history.replaceState(null, '', next);
        // The browser tells of a replaced address nobody, and the page still holds the finding it was opened at.
        window.dispatchEvent(new Event('hashchange'));
      } else window.location.hash = next;
    },
    [prefix],
  );
  return { ...paramsToFilter(queryOf(hash), prefix), onChange };
}
