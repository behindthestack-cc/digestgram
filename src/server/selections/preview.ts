// The preview of a new selection: what it would keep. It reads and writes nothing.

import * as db from '../db.js';
import type { Movable, PreviewPost, SelectionPreview } from '../../shared/newSelection.js';
import { differenceOfSettings, type SelectionSettings } from '../../shared/selectionSettings.js';
import { estimateAsk, type Price } from './estimate.js';
import { survivedBefore, type JudgedPost } from './judge.js';
import { nameFor } from './job.js';
import { planSelection } from './plan.js';
import type { Source } from './source.js';

/** How many posts are shown on each side of the line. */
const EXAMPLES = 5;

export function previewSelection(
  source: Source,
  settings: SelectionSettings,
  moved: Movable,
  options: { askAgain?: boolean; price?: Price | null } = {},
): SelectionPreview {
  const plan = planSelection(source, settings, options.askAgain);
  const { posts } = plan;
  const titles = new Map(db.listChannels(source.collectionId).map((c) => [c.tgId, c.title]));
  const channels = new Map<string, { kept: number; before: number }>();
  const counts = { total: posts.length, kept: 0, withoutAnswer: 0 };
  let before = 0;
  let added = 0;
  let removed = 0;
  for (const post of posts) {
    const was = survivedBefore(post);
    const channel = channels.get(post.channelTgId) ?? { kept: 0, before: 0 };
    channels.set(post.channelTgId, channel);
    if (post.kept) {
      counts.kept++;
      channel.kept++;
      if (!was) added++;
    }
    if (was) {
      before++;
      channel.before++;
      if (!post.kept) removed++;
    }
    if (post.withoutAnswer) counts.withoutAnswer++;
  }
  const perChannel = [...channels]
    .map(([tgId, n]) => ({ tgId, title: titles.get(tgId) ?? tgId, ...n }))
    .sort((a, b) => b.kept - a.kept || b.before - a.before || a.tgId.localeCompare(b.tgId));
  // Without the answers of all posts there is no line to stand near.
  const sides = (source.jevOff && !plan.asks) || plan.toAsk.length > 0 ? { above: [], below: [] } : nearTheLine(posts, settings, moved);
  return {
    settings,
    start: source.start.settings,
    origins: source.start.origins,
    known: source.start.known,
    jevOff: source.jevOff,
    collectionStatus: db.collectionStatus(source.collectionId) ?? 'incomplete',
    posts: counts,
    channels: {
      total: perChannel.length,
      kept: perChannel.filter((c) => c.kept > 0).length,
      perChannel,
    },
    before: { posts: before, channels: perChannel.filter((c) => c.before > 0).length },
    ask: plan.asks ? estimateAsk(source, plan, options.price ?? null) : null,
    differences: differenceOfSettings(source.start.settings, settings, source.start.known).map((d) => d.words),
    added,
    removed,
    madeName: nameFor(source, settings, plan.asks),
    examples: { above: textsOf(source, sides.above), below: textsOf(source, sides.below) },
  };
}

/**
 * The posts whose verdict the moved value decides: those that all the other limits let through.
 * Above are the surviving ones nearest the line, below the dropped ones nearest it. A kind has no
 * line: its posts are above while the kind is kept and below while it is dropped.
 */
function nearTheLine(posts: JudgedPost[], settings: SelectionSettings, moved: Movable): { above: JudgedPost[]; below: JudgedPost[] } {
  const answered = posts.filter((p) => p.prefilter !== 'drop' && p.verdict && !p.withoutAnswer);
  const passes = {
    relevance: (p: JudgedPost) => p.verdict!.relevance >= settings.relevanceThreshold,
    signal: (p: JudgedPost) => p.verdict!.signal >= settings.minSignal,
    kind: (p: JudgedPost) => !(settings.dropKinds as string[]).includes(p.verdict!.kind ?? ''),
  };
  if (moved === 'promotion' || moved === 'off_topic') {
    const decided = answered
      .filter((p) => p.verdict!.kind === moved && passes.relevance(p) && passes.signal(p))
      .sort((a, b) => b.verdict!.relevance - a.verdict!.relevance)
      .slice(0, EXAMPLES);
    return settings.dropKinds.includes(moved) ? { above: [], below: decided } : { above: decided, below: [] };
  }
  const [score, line, others] =
    moved === 'minSignal'
      ? (['signal', settings.minSignal, [passes.relevance, passes.kind]] as const)
      : (['relevance', settings.relevanceThreshold, [passes.signal, passes.kind]] as const);
  const decided = answered.filter((p) => others.every((test) => test(p))).sort((a, b) => a.verdict![score] - b.verdict![score]);
  return {
    above: decided.filter((p) => p.verdict![score] >= line).slice(0, EXAMPLES),
    below: decided.filter((p) => p.verdict![score] < line).slice(-EXAMPLES).reverse(),
  };
}

function textsOf(source: Source, posts: JudgedPost[]): PreviewPost[] {
  if (posts.length === 0) return [];
  const stored = new Map(db.listPosts(source.selectionId, { ids: posts.map((p) => p.postId) }).map((p) => [p.id, p]));
  return posts.map(({ postId, verdict }) => {
    const post = stored.get(postId)!;
    return {
      channel: post.channelTitle ?? post.channelTgId,
      date: post.date,
      url: post.url,
      text: post.text,
      relevance: verdict!.relevance,
      signal: verdict!.signal,
      kind: verdict!.kind,
      keep: verdict!.keep,
      reason: verdict!.reason,
    };
  });
}
