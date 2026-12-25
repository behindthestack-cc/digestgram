// The search and the chosen origin are part of the page's address (#/selection/…?q=…), so that going back keeps them.

const inAddress = (hash: string, name: string): string => {
  const at = hash.indexOf('?');
  return at < 0 ? '' : (new URLSearchParams(hash.slice(at + 1)).get(name) ?? '');
};

export const searchInAddress = (hash: string): string => inAddress(hash, 'q');
export const originInAddress = (hash: string): string => inAddress(hash, 'origin');

export function addressWithSearch(hash: string, q: string, origin = ''): string {
  const page = hash.split('?')[0]!;
  const query = String(new URLSearchParams([...(q ? [['q', q]] : []), ...(origin ? [['origin', origin]] : [])]));
  return query ? `${page}?${query}` : page;
}
