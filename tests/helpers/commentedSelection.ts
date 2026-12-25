/**
 * A finished selection made straight in the database, with the channels and threads of the fake
 * Telegram of the comments behind its posts. Call after CONFIG_PATH is set.
 */
import type { CommentSpec, FakeTelegram, ThreadOptions } from './fake-comments-telegram.js';

export interface SeedPost {
  msgId: number;
  /** What the walk stored: a number, 'none', or nothing (Telegram gave none). */
  comments?: number | 'none';
  /** Stored as read by 0.5.0 or newer (the default); false for a post of an older collection. */
  reactionsKnown?: boolean;
  /** The thread of the fake. Without one the post has none. */
  thread?: ThreadOptions;
  text?: string;
  /** false: the selection dropped it. */
  kept?: boolean;
  /** The request for it failed, so Jev gave no answer and the selection is incomplete. */
  unanswered?: boolean;
}

export interface SeedChannel {
  username: string | null;
  tgId: string;
  /** Made from the name when nothing is said. */
  title?: string;
  posts: SeedPost[];
  /** The number the fake gives the name today; the stored one when nothing is said. */
  fakeTgId?: string;
}

/**
 * Lets comments of a thread answer others of it. Both are named by their place, oldest = 0; the ids
 * that Telegram's answers carry are only known once the thread is there.
 */
export function answerPlaces(fake: FakeTelegram, channel: string, msgId: number, comments: CommentSpec[], answers: Iterable<[number, number]>): void {
  const ids = fake.threadIds(channel, msgId);
  for (const [place, answered] of answers) comments[place] = { ...comments[place], replyTo: ids[answered]! };
}

export async function seedSelection(fake: FakeTelegram, channels: SeedChannel[], name = 'Harbour notes') {
  const db = await import('../../src/server/db.js');
  const project = db.createProject({
    name,
    brief: { topicStatement: 'Life in the harbour.' },
    seeds: [{ tgId: channels[0]!.tgId, username: channels[0]!.username, title: 'Seed' }],
    settings: { depth: 0, lookbackHours: 24, postsPerChannel: 50, maxChannelsTotal: 5, maxSimilarPerChannel: 5 },
  } as never);
  const runId = db.createRun(project.id, db.emptyStats());
  const collectionId = db.collectionOfRun(runId);
  const selectionId = db.selectionOfRun(runId);
  for (const channel of channels) {
    const title = channel.title ?? `Channel ${channel.username ?? channel.tgId}`;
    db.upsertChannel(collectionId, {
      tgId: channel.tgId, username: channel.username, title, about: null, participants: 100,
      depth: 0, discoveredVia: null, status: 'fetched', score: 1, reason: null, stats: db.emptyChannelStats(),
    });
    fake.addChannel({ username: channel.username, tgId: channel.fakeTgId ?? channel.tgId, title });
    db.insertPosts(
      collectionId,
      channel.posts.map((p) => ({
        channelTgId: channel.tgId,
        msgId: p.msgId,
        date: 1_760_000_000 + p.msgId,
        text: p.text ?? `Post ${p.msgId} of ${channel.username} about the harbour.`,
        views: 10,
        forwards: 0,
        isForward: false,
        hasMedia: false,
        links: [],
        ...(p.comments === undefined ? {} : { comments: p.comments }),
        ...(p.reactionsKnown === false ? {} : { reactions: [] }),
      })),
    );
    for (const p of channel.posts) if (p.thread) fake.addThread(channel.username ?? `#${channel.fakeTgId ?? channel.tgId}`, p.msgId, p.thread);
  }
  const rows = db.getDb().prepare('SELECT id, channel_tg_id, msg_id FROM collection_posts WHERE collection_id = ?').all(collectionId) as Record<string, unknown>[];
  const postIds = new Map<string, number>();
  db.insertSelectionPosts(
    selectionId,
    rows.map((r) => {
      const channel = channels.find((c) => c.tgId === r.channel_tg_id)!;
      const post = channel.posts.find((p) => p.msgId === Number(r.msg_id))!;
      postIds.set(`${channel.username ?? channel.tgId}/${post.msgId}`, Number(r.id));
      const keep = post.kept !== false && !post.unanswered;
      const verdict = post.unanswered
        ? { relevance: 0, signal: 0, kind: null, keep: false, reason: 'jev_error' as const }
        : { relevance: keep ? 1 : 0, signal: 1, kind: null, keep, reason: null };
      return { postId: Number(r.id), channelTgId: channel.tgId, prefilter: 'keep' as const, prefilterReason: null, jev: verdict, verdict };
    }),
  );
  db.finishWalk(runId);
  db.updateRun(runId, { status: 'done', phase: 'done' });
  return { projectId: project.id, collectionId, selectionId, runId, postId: (key: string) => postIds.get(key)! };
}
