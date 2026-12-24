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
