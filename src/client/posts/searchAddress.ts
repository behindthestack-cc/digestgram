// The search is part of the page's address (#/selection/…?q=…), so that going back keeps it.

export function searchInAddress(hash: string): string {
  const at = hash.indexOf('?');
  return at < 0 ? '' : (new URLSearchParams(hash.slice(at + 1)).get('q') ?? '');
}

export function addressWithSearch(hash: string, q: string): string {
  const page = hash.split('?')[0]!;
  return q ? `${page}?${new URLSearchParams({ q })}` : page;
}
