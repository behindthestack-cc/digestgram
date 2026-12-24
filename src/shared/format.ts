// Numbers and amounts as the pages say them, and as an export's method note says them.

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return value.toLocaleString('en-US');
}

/** An amount. The server's log lines have a function of their own, with five decimals under a cent. */
export function formatUsd(value: number | null | undefined): string {
  if (!value) return '$0.00';
  if (value < 0.01) return 'under $0.01';
  return `$${value.toFixed(2)}`;
}

/** From the low to the high end of what something costs; one amount where both read the same, or only one is known. */
export function usdRange(low: number, high: number | null | undefined): string {
  const from = formatUsd(low);
  const to = high == null ? from : formatUsd(high);
  if (from === to) return from;
  // "under $0.01 to $0.01" says nothing that "up to $0.01" doesn't.
  return from === 'under $0.01' && to === '$0.01' ? `up to ${to}` : `${from} to ${to}`;
}
