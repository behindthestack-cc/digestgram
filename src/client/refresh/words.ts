import { formatUsd } from '../ui';

export const money = (usd: number | null): string => (usd === null ? 'unknown' : formatUsd(usd));
