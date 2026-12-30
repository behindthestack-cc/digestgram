export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** An address a page may link: only http and https, as other schemes can run a script. */
export const isWebUrl = (url: string): boolean => /^https?:\/\//i.test(url);

/**
 * Cut a text to `max` UTF-16 code units, ellipsis included. A cut that would fall inside a
 * surrogate pair (an emoji) drops the whole character: a lone surrogate is invalid Unicode, and
 * OpenRouter refuses the entire request that carries one (#58).
 */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, Math.max(0, max - 1)).replace(/[\uD800-\uDBFF]$/, '');
  return `${head.trimEnd()}…`;
}

/** Run `fn` over items with a bounded number of concurrent workers, preserving order. */
export async function mapPool<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await fn(items[index] as T, index);
    }
  });
  await Promise.all(workers);
  return results;
}

/** An amount in the log, with five decimals under a cent. The pages have their own, in src/client/ui.tsx. */
export function formatUsd(value: number): string {
  if (value === 0) return '$0.00';
  if (value < 0.01) return `$${value.toFixed(5)}`;
  return `$${value.toFixed(2)}`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const s = Math.round(ms / 100) / 10;
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rest = Math.round(s % 60);
  return `${m}m ${rest}s`;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

/** `YYYY-MM-DD HH:MM UTC`, the format of the run's window and generation stamps. */
export function formatUtc(d: Date): string {
  return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

/**
 * How many readers' requests are on their way at once: twice llm.maxConcurrency, for the reading is
 * what takes the time and the reader's endpoint takes it. 1 stays 1: whoever sets it wants one request
 * at a time.
 */
export const readersAtOnce = (maxConcurrency: number): number => (maxConcurrency > 1 ? 2 * maxConcurrency : 1);
