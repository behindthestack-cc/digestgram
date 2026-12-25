// The preview of a new selection: what it would keep. It reads and writes nothing.

import * as db from '../db.js';
import { cleaned } from '../../shared/brief.js';
import type { Id } from '../../shared/types.js';
import type { Movable, PreviewPost, RuleEffect, RuleEffects, SelectionPreview } from '../../shared/newSelection.js';
import { differenceOfSettings, type SelectionSettings } from '../../shared/selectionSettings.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { estimateAsk, type Price } from './estimate.js';
import { nameFor, settingsThatCount, survivedBefore, type JudgedPost } from './judge.js';
import { planSelection, type Plan } from './plan.js';
import { appliedRules } from './prefiltering.js';
import { incompletePartsOf, postsOfCollection } from '../db/merged.js';
import type { Source } from './source.js';

/** How many posts are shown on each side of the line. */
const EXAMPLES = 5;
/** How many posts are shown for each rule. */
const RULE_EXAMPLES = 3;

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
  const counts = { total: posts.length, kept: 0, withoutAnswer: 0, droppedByPrefilter: 0 };
  // With other rules the posts still to be asked are named apart: they are neither kept nor without an answer.
  const toAsk = new Set(plan.rules ? plan.toAsk.map((p) => p.postId) : []);
  let before = 0;
  let added = 0;
  let removed = 0;
  for (const [i, post] of posts.entries()) {
    const was = survivedBefore(plan.before[i]!);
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
    if (post.withoutAnswer && !toAsk.has(post.postId)) counts.withoutAnswer++;
    if (post.prefilter === 'drop') counts.droppedByPrefilter++;
  }
  const perChannel = [...channels]
    .map(([tgId, n]) => ({ tgId, title: titles.get(tgId) ?? tgId, ...n }))
    .sort((a, b) => b.kept - a.kept || b.before - a.before || a.tgId.localeCompare(b.tgId));
  // Without the answers of all posts there is no line to stand near.
  const sides = (source.jevOff && !plan.asks) || plan.toAsk.length > 0 ? { above: [], below: [] } : nearTheLine(posts, settings, moved);
  return {
    settings,
    ...(source.fresh ? { template: source.fresh } : {}),
    start: source.start.settings,
    origins: source.start.origins,
    ruleOrigins: source.start.ruleOrigins,
    ruleNotes: appliedRules(source.snapshot, settings.prefilter).notes,
    rules: plan.rules ? ruleEffects(source, plan) : null,
    known: source.start.known,
    jevOff: source.jevOff,
    kindsAsked: valueOf(source.snapshot?.jev.askKind) !== false,
    collectionStatus: db.collectionStatus(source.collectionId) ?? 'incomplete',
    ...(incompletePartsOf(source.collectionId).length ? { incompleteParts: incompletePartsOf(source.collectionId) } : {}),
    walkTopic: walkTopicBeside(source.collectionId, settings),
    posts: counts,
    channels: {
      total: perChannel.length,
      kept: perChannel.filter((c) => c.kept > 0).length,
      perChannel,
    },
    before: { posts: before, channels: perChannel.filter((c) => c.before > 0).length },
    ask: plan.asks ? estimateAsk(source, plan, options.price ?? null) : null,
    differences: differenceOfSettings(source.start.settings, settingsThatCount(source, settings, plan.asks), source.start.known).map((d) => d.words),
    added,
    removed,
    madeName: nameFor(source, settings, plan.asks),
    examples: { above: textsOf(source, sides.above), below: textsOf(source, sides.below) },
  };
}

/** The filter rules are no part of it: a walk topic has none, and they narrow what is kept, not what was walked. */
function walkTopicBeside(collectionId: Id, { criteria }: SelectionSettings): SelectionPreview['walkTopic'] {
  const walked = db.collectionSnapshot(collectionId)?.walkTopic;
  const topicStatement = valueOf(walked?.topicStatement);
  const coverage = valueOf(walked?.coverage);
  if (topicStatement === undefined || coverage === undefined) return null;
  const said = (statement: string, list: string[]) => JSON.stringify([statement.trim(), cleaned(list)]);
  if (said(topicStatement, coverage) === said(criteria.topicStatement, criteria.coverage)) return null;
  const reconstructed = [walked?.topicStatement, walked?.coverage].some((v) => v?.origin === 'reconstructed');
  return { topicStatement, coverage, ...(reconstructed ? { reconstructed } : {}) };
}

/** The texts of posts, as the examples show them. */
const shownPosts = (source: Source, ids: number[]) =>
  source.fresh ? postsOfCollection(source.collectionId, ids) : db.listPosts(source.selectionId, { ids });

/** What the rules let in and what they drop, each by the rule that decides, with the longest posts as examples. */
function ruleEffects(source: Source, plan: Plan): RuleEffects {
  const letIn = new Map<string, JudgedPost[]>();
  const dropped = new Map<string, JudgedPost[]>();
  const into = (map: Map<string, JudgedPost[]>, reason: string, post: JudgedPost) => {
    const list = map.get(reason);
    if (list) list.push(post);
    else map.set(reason, [post]);
  };
  for (const [i, post] of plan.posts.entries()) {
    const before = plan.before[i]!;
    const passed = before.prefilter === 'keep';
    const passes = post.prefilter === 'keep';
    if (passed === passes) continue;
    if (passes) into(letIn, before.prefilterReason ?? 'not_judged', post);
    else into(dropped, post.prefilterReason ?? 'not_judged', post);
  }
  const effects = (map: Map<string, JudgedPost[]>): RuleEffect[] => {
    const byCount = [...map].sort(([a, x], [b, y]) => y.length - x.length || a.localeCompare(b));
    const shown = byCount.flatMap(([, list]) => list.slice(0, RULE_EXAMPLES));
    const stored = new Map(
      shownPosts(source, shown.map((p) => p.postId)).map((p) => [p.id, p]),
    );
    return byCount.map(([reason, list]) => ({
      reason,
      count: list.length,
      examples: list.slice(0, RULE_EXAMPLES).map(({ postId }) => {
        const post = stored.get(postId)!;
        return { channel: post.channelTitle ?? post.channelTgId, date: post.date, url: post.url, text: post.text };
      }),
    }));
  };
  return { letIn: effects(letIn), dropped: effects(dropped), wouldAsk: plan.toAsk.length };
}

/**
 * The posts whose verdict the moved value decides: those that all the other limits let through.
 * Above are the surviving ones nearest the line, below the dropped ones nearest it. A kind has no
 * line: its posts are above while the kind is kept and below while it is dropped.
 *
 * The verdict says on which side a post is, not the settings: while nothing is changed, the stored
 * verdicts stand, and those of an old selection may come from thresholds that nobody knows.
 */
function nearTheLine(posts: JudgedPost[], settings: SelectionSettings, moved: Movable): { above: JudgedPost[]; below: JudgedPost[] } {
  const answered = posts.filter((p) => p.prefilter !== 'drop' && p.verdict && !p.withoutAnswer);
  const passesRelevance = (p: JudgedPost) => p.verdict!.relevance >= settings.relevanceThreshold;
  const passesSignal = (p: JudgedPost) => p.verdict!.signal >= settings.minSignal;
  const passesKind = (p: JudgedPost) => !(settings.dropKinds as string[]).includes(p.verdict!.kind ?? '');
  if (moved === 'promotion' || moved === 'off_topic') {
    const decided = answered
      .filter((p) => p.verdict!.kind === moved && passesRelevance(p) && passesSignal(p))
      .sort((a, b) => b.verdict!.relevance - a.verdict!.relevance);
    return { above: decided.filter((p) => p.kept).slice(0, EXAMPLES), below: decided.filter((p) => !p.kept).slice(0, EXAMPLES) };
  }
  const [score, reason, passesOthers] =
    moved === 'minSignal'
      ? (['signal', 'jev_low_signal', passesKind] as const)
      : (['relevance', 'jev_off_topic', (p: JudgedPost) => passesSignal(p) && passesKind(p)] as const);
  const sorted = answered.sort((a, b) => a.verdict![score] - b.verdict![score]);
  return {
    above: sorted.filter((p) => p.kept).slice(0, EXAMPLES),
    below: sorted.filter((p) => p.verdict!.reason === reason && passesOthers(p)).slice(-EXAMPLES).reverse(),
  };
}

function textsOf(source: Source, posts: JudgedPost[]): PreviewPost[] {
  if (posts.length === 0) return [];
  const stored = new Map(shownPosts(source, posts.map((p) => p.postId)).map((p) => [p.id, p]));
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
