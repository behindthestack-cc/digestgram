import { MessageCircle } from 'lucide-react';
import type { CommentCount, Reaction, Reactions } from '../shared/postCounts';
import { formatNumber } from './ui';

/** Said once where posts are listed, next to their numbers. */
export const COUNTS_NOTE =
  "Comments and reactions are the numbers when the post was read, not today's. Unknown: read before they were stored, or Telegram didn't say.";

/** How many different reactions are written out before the rest are summed. */
const MOST_REACTIONS = 8;

/** A post's comments and reactions, inside the line of facts about it. */
export function PostCounts({ comments, reactions }: { comments: CommentCount; reactions: Reactions }) {
  if (comments === 'unknown' && reactions === 'unknown') return <span>comments and reactions unknown</span>;
  return (
    <>
      <span className="inline-flex items-center gap-1" title={comments === 'none' ? 'The channel has no comments.' : undefined}>
        <MessageCircle className="h-3 w-3" aria-hidden />
        {commentsText(comments)}
      </span>
      <ReactionList reactions={reactions} />
    </>
  );
}

function commentsText(comments: CommentCount): string {
  if (comments === 'none') return 'comments off';
  if (comments === 'unknown') return 'comments unknown';
  return `${formatNumber(comments)} ${comments === 1 ? 'comment' : 'comments'}`;
}

function ReactionList({ reactions }: { reactions: Reactions }) {
  if (reactions === 'unknown') return <span>reactions unknown</span>;
  if (reactions.length === 0) return <span>no reactions</span>;
  const all = chips(reactions);
  const rest = all.slice(MOST_REACTIONS);
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1" aria-label="reactions">
      {all.slice(0, MOST_REACTIONS).map(({ label, count }) => (
        <span key={label} className="whitespace-nowrap">
          {label} {formatNumber(count)}
        </span>
      ))}
      {rest.length > 0 ? (
        <span className="whitespace-nowrap">
          +{rest.length} more {formatNumber(sum(rest.map((c) => c.count)))}
        </span>
      ) : null}
    </span>
  );
}

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);

/** One chip for each emoji; the custom ones have only an id and are counted together. Most given first. */
function chips(reactions: Reaction[]): { label: string; count: number }[] {
  const count = new Map<string, number>();
  for (const r of reactions) {
    const label = r.kind === 'emoji' ? r.emoji : r.kind === 'custom' ? 'custom emoji' : 'paid ★';
    count.set(label, (count.get(label) ?? 0) + r.count);
  }
  return [...count].map(([label, n]) => ({ label, count: n })).sort((a, b) => b.count - a.count);
}
