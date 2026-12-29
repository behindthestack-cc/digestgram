import { formatDateTime, formatDuration, formatUsd } from '../ui';
import { withExpected } from '../../shared/subscription';
import type { Cost, PlanLine, RefreshOf, RefreshPreview, RefreshStepView } from '../../shared/refresh';

const money = (usd: number | null): string => (usd === null ? 'unknown' : formatUsd(usd));

/** What a refresh was made of: its name then, or else when it was read. */
export const originName = ({ name, createdAt }: RefreshOf): string => (name ? `the collection “\u2068${name}\u2069”` : `the collection of ${formatDateTime(createdAt)}`);

/** “at most $0.20, expected $0.05”, and no “at most under $0.01”. */
export function costWords({ most, expected, mostTokens, expectedTokens }: Cost): string {
  const tokens = { tokens: expectedTokens, tokensHigh: mostTokens };
  if (most === null) return withExpected('price unknown', tokens);
  if (most === 0) return withExpected(mostTokens ? null : 'free', tokens);
  const upTo = most < 0.01 ? 'under $0.01' : `at most ${formatUsd(most)}`;
  return withExpected(expected === null || money(expected) === money(most) ? upTo : `${upTo}, expected ${money(expected)}`, tokens);
}

export const lineWords = (line: PlanLine): string =>
  [
    costWords(line.cost),
    ...(line.checkUsd ? [`with up to ${formatUsd(line.checkUsd)} for the scope check beside it`] : []),
    line.seconds === null ? 'time unknown' : `about ${formatDuration(line.seconds * 1000)}`,
    ...(line.telegram ? [`Telegram: ${line.telegram}`] : []),
  ].join(' · ');

export function totalTime({ seconds, untimed }: RefreshPreview['total']): string {
  if (!seconds) return 'How long it takes isn’t known.';
  return `It takes about ${formatDuration(seconds * 1000)}, as last time${untimed ? `; for ${untimed} of the steps the time isn’t known` : ''}.`;
}

/** Why a step waits for an answer. */
export function askWords({ shownUsd, nowHighUsd }: NonNullable<RefreshStepView['price']>): string {
  if (nowHighUsd === null) return 'What it costs isn’t known, because the price of its model isn’t.';
  const [before, now] = prices(shownUsd, nowHighUsd);
  return shownUsd === null
    ? `Its price wasn’t known before the start. Now it is: at most ${now}.`
    : `Before the start the page said at most ${before}. Now it is at most ${now}, because there is more to ask than was reckoned with.`;
}

/** The two prices with as many digits as it takes to tell them apart. */
function prices(shown: number | null, now: number): [string, string] {
  const [a, b] = [money(shown), money(now)];
  return a === b && shown !== null ? [`$${shown.toPrecision(2)}`, `$${now.toPrecision(2)}`] : [a, b];
}

/** The settings that weren't recorded, by where what is used instead comes from. */
export function bySource(assumed: RefreshPreview['assumed']): { from: string; values: { what: string; used: string }[] }[] {
  const sources = new Map<string, { what: string; used: string }[]>();
  for (const { from, ...value } of assumed) sources.set(from, [...(sources.get(from) ?? []), value]);
  return [...sources].map(([from, values]) => ({ from, values }));
}
