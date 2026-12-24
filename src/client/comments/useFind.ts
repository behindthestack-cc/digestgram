// The filter and sorting of a set's posts, kept in the page's address, so that back, reload and a
// shared link show the same.

import { useCallback, useEffect, useState } from 'react';
import { findFromParams, findToParams, type Find } from '../../shared/commentFind';

const queryOf = (hash: string) => new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '');

export function useFind(): { find: Find; onFind: (find: Find, typing?: boolean) => void } {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const read = () => setHash(window.location.hash);
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  /** `typing` doesn't add a step to the browser's history for every digit. */
  const onFind = useCallback((find: Find, typing = false) => {
    const query = findToParams(find).toString();
    const next = window.location.hash.split('?')[0]! + (query ? `?${query}` : '');
    if (typing) {
      window.history.replaceState(null, '', next);
      window.dispatchEvent(new Event('hashchange'));
    } else window.location.hash = next;
  }, []);
  return { find: findFromParams(queryOf(hash)), onFind };
}
