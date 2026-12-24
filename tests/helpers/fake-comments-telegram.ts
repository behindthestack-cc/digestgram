/**
 * A fake Telegram for comments: it stands where the library's client stands, so that the code of
 * the app gets the raw answers, with every name in them. Its rules are those of the real test
 * (docs/research/telegram-comments.md); tests/fakeTelegram.test.ts checks them.
 *
 * Usable in a test (`install` patches the client's prototype) and in a started server (see
 * preloadFakeComments.ts). The answers are the library's own classes.
 */
import { createRequire } from 'node:module';
import bigInt from 'big-integer';

const require = createRequire(import.meta.url);
/* eslint-disable @typescript-eslint/no-explicit-any */
const { Api, TelegramClient, errors } = require('telegram') as any;

/** Somebody who wrote, reacted, answered, was quoted or mentioned, or a channel that wrote. */
export interface Identity {
  /** '' for a deleted account, which Telegram gives no name. */
  name: string;
  username: string;
  id: string;
  kind: 'person' | 'deleted' | 'bot' | 'channel';
  /** Where the fake showed it: 'sender', 'reactor', 'replier', 'quoted', 'mentioned', 'listed', 'author', 'error'. */
  roles: Set<string>;
}

export type SenderKind = 'person' | 'deleted' | 'bot' | 'channel' | 'nobody' | 'group' | 'self';

/** One comment of a thread, as the fake holds it. */
export interface CommentSpec {
  sender?: SenderKind;
  /** The index in the pool of this sender kind; the same index is the same account. */
  who?: number;
  text?: string;
  date?: number;
  /** The id it answers; null for the post itself. */
  replyTo?: number | null;
  reactions?: number[];
  /** A service message or an empty one: it takes a place and is no comment. */
  holds?: 'service' | 'empty';
}

export interface ThreadOptions {
  size?: number;
  /** The comments of the thread from the oldest; the rest is made up. */
  comments?: CommentSpec[];
  /** The discussion group the comments are in, by a name. */
  group?: string;
  /** Use the ids of this other post's thread. */
  sameIdsAs?: number;
  /** Every request for this thread fails with it. */
  error?: string;
  /** The most messages an answer holds, by the number of the request. */
  pageSize?: (request: number) => number;
  /** A jump (add_offset over 0) begins this much earlier than asked for. */
  jumpShortfall?: number;
  /** The unix time of the post. */
  date?: number;
}

interface Thread extends ThreadOptions {
  postId: number;
  /** Ascending, so the newest is last. */
  ids: number[];
  specs: Map<number, CommentSpec>;
  copyId: number;
  groupId: string;
  date: number;
  nextIndex: number;
}

interface FakeChannel {
  tgId: string;
  username: string | null;
  title: string;
  threads: Map<number, Thread>;
}

export interface Request {
  name: string;
  msgId?: number;
  offsetId?: number;
  addOffset?: number;
  limit?: number;
  username?: string;
}

const SYLLABLES = ['va', 'ko', 'zu', 'me', 'ri', 'to', 'xa', 'ne', 'lu', 'fi', 'qo', 'sha', 'bre', 'dwo', 'ynu', 'gla', 'pru', 'ste', 'ivo', 'kra'];
const syllables = (n: number): string => {
  let out = '';
  let rest = n;
  do {
    out += SYLLABLES[rest % SYLLABLES.length];
    rest = Math.floor(rest / SYLLABLES.length);
  } while (rest > 0);
  return out;
};
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** Comments of many kinds, in the languages of the tests; none names anybody. */
export const SAMPLE_TEXTS = [
  'Exactly right.',
  'I disagree, and here is why: the numbers in the post are from last spring, not from this one.',
  'این کار درستی نیست و باید دوباره بررسی شود.',
  'کاملاً موافقم 👍',
  'هذا القرار جاء متأخراً جداً، لكنه أفضل من لا شيء.',
  'Согласен полностью.',
  'Ерунда какая-то, никто так не делает, и вообще это всё выдумки людей, которые не жили у моря.',
  '🔥🔥🔥',
  '😂',
  'Who reads this? People who write such things should be ashamed of themselves, honestly.',
  'Go back to your own town, nobody wants your opinion here.',
  `${'The harbour was quieter before the new pier was built. '.repeat(14)}That is all I wanted to say.`,
  '?',
  'Thanks for the update.',
];

export interface FakeTelegram {
  addChannel(channel: { username: string | null; tgId: string; title: string }): void;
  addThread(username: string, postId: number, options?: ThreadOptions): void;
  /** Another channel holds this name from now on. */
  rename(username: string, tgId: string): void;
  threadIds(username: string, postId: number): number[];
  copyId(username: string, postId: number): number;
  remove(username: string, postId: number, commentId: number): void;
  arrive(username: string, postId: number, howMany: number): void;
  /** Takes the error of a thread away. */
  heal(username: string, postId: number): void;
  setError(username: string, postId: number, error: string): void;
  /** Request n (from 1, counting every request) fails: an error code, FLOOD_WAIT_n or CONNECTION. */
  failRequest(n: number, error: string): void;
  /** Runs before each request of GetReplies is answered, with the number of those answered before. */
  beforeRequest(hook: (n: number, request: Request) => void | Promise<void>): void;
  requests(): Request[];
  /** The accounts the fake has put into an answer or an error so far. */
  hidden(): Identity[];
  /** Every account the fake has made up, shown or not. */
  everyone(): Identity[];
  install(): () => void;
}

export function createFakeTelegram(): FakeTelegram {
  const identities = new Map<string, Identity>();
  const channels = new Map<string, FakeChannel>();
  const failing = new Map<number, string>();
  const log: Request[] = [];
  const hooks: ((n: number, request: Request) => void | Promise<void>)[] = [];
  let replies = 0;
  let groups = 0;
  const groupIds = new Map<string, string>();

  const identity = (kind: Identity['kind'], pool: string, index: number): Identity => {
    const key = `${pool}:${index}`;
    let found = identities.get(key);
    if (found) return found;
    const n = identities.size + 1;
    // Numbers that occur nowhere else: users beyond 32 bits, channels beyond 1.6 thousand million.
    const id = kind === 'channel' ? String(1_600_000_000 + n * 7919) : String(6_100_000_000 + n * 104_729);
    const word = syllables(n);
    found = {
      kind,
      id,
      name: kind === 'deleted' ? '' : `${capital(word)}qx ${capital(syllables(n + 7777))}zh`,
      username: kind === 'deleted' ? '' : `${word}_qx${n}w`,
      roles: new Set(),
    };
    identities.set(key, found);
    return found;
  };
  const shown = (who: Identity, role: string): Identity => {
    who.roles.add(role);
    return who;
  };

  /** How many accounts of each kind write in a thread of this size: some write many comments. */
  const poolSize = (thread: Thread) => Math.max(3, Math.min(40, Math.ceil((thread.size ?? 0) / 6)));
  const reactor = (i: number) => shown(identity('person', 'reactor', i % 25), 'reactor');
  const replier = (i: number) => shown(identity('person', 'replier', i % 9), 'replier');
  const mentioned = (i: number) => shown(identity('person', 'mentioned', i % 7), 'mentioned');
  const quoted = (i: number) => shown(identity('person', 'quoted', i % 7), 'quoted');
  const onlyListed = (i: number) => shown(identity('person', 'listed', i % 11), 'listed');

  /** What comment number `index` of a thread (from the oldest) is, when nothing else was said. */
  const madeUp = (thread: Thread, index: number, id: number): Required<Omit<CommentSpec, 'holds'>> & CommentSpec => {
    const kinds: SenderKind[] = ['person', 'person', 'person', 'person', 'person', 'person', 'person', 'person', 'person', 'person', 'person', 'person', 'person', 'deleted', 'deleted', 'bot', 'channel', 'channel', 'nobody', 'group'];
    const sender: SenderKind = index % 41 === 40 ? 'self' : kinds[index % kinds.length]!;
    const older = index % 5 !== 0 && index > 0;
    const answered = index % 17 === 16 ? 1 : (thread.ids[Math.max(0, index - 1 - (index % 3))] ?? null);
    return {
      sender,
      who: (index * 7) % (sender === 'person' ? poolSize(thread) : 3),
      // Most come soon after the post, the last tenth hours and days later.
      date: thread.date + index * 3 + Math.max(0, index - Math.floor((thread.size ?? 0) * 0.9)) * 3600,
      text: index % 31 === 9 ? '' : SAMPLE_TEXTS[(index * 3 + thread.postId) % SAMPLE_TEXTS.length]!,
      replyTo: older && answered !== null && answered !== id ? answered : null,
      reactions: index % 6 === 0 ? [(index % 7) + 1, 2] : [],
    };
  };

  const specOf = (thread: Thread, id: number): CommentSpec & ReturnType<typeof madeUp> => {
    const index = indexOf(thread, id);
    return { ...madeUp(thread, index, id), ...thread.comments?.[index], ...thread.specs.get(id) };
  };
  /** The place of an id in the thread, from the oldest. */
  const indexOf = (thread: Thread, id: number): number => {
    let low = 0;
    let high = thread.ids.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (thread.ids[middle]! < id) low = middle + 1;
      else high = middle;
    }
    return low;
  };

  const peerUser = (who: Identity) => new Api.PeerUser({ userId: bigInt(who.id) });
  const peerChannel = (id: string) => new Api.PeerChannel({ channelId: bigInt(id) });
  const channelEntity = (id: string, over: object) =>
    new Api.Channel({ id: bigInt(id), accessHash: bigInt(77), title: 'untitled', photo: new Api.ChatPhotoEmpty(), date: 1, ...over });

  const message = (
    thread: Thread,
    channel: FakeChannel,
    id: number,
    users: Map<string, Identity>,
    chats: Map<string, Identity>,
  ) => {
    const spec = specOf(thread, id);
    const index = indexOf(thread, id);
    const peerId = peerChannel(thread.groupId);
    if (spec.holds === 'empty') return new Api.MessageEmpty({ id, peerId });
    if (spec.holds === 'service') {
      return new Api.MessageService({ id, peerId, date: spec.date, action: new Api.MessageActionPinMessage(), fromId: peerChannel(thread.groupId) });
    }
    let fromId;
    let postAuthor;
    if (spec.sender === 'person' || spec.sender === 'deleted' || spec.sender === 'bot') {
      const who = shown(identity(spec.sender, spec.sender, spec.who), 'sender');
      users.set(who.id, who);
      fromId = peerUser(who);
    } else if (spec.sender === 'channel') {
      const who = shown(identity('channel', 'channel', spec.who), 'sender');
      chats.set(who.id, who);
      fromId = peerChannel(who.id);
    } else if (spec.sender === 'group') fromId = peerChannel(thread.groupId);
    else if (spec.sender === 'self') fromId = peerChannel(channel.tgId);
    else {
      postAuthor = shown(identity('person', 'author', spec.who), 'author').name;
    }

    let replyFrom;
    let quoteText;
    if (spec.replyTo !== null && index % 23 === 5) {
      const who = quoted(index);
      users.set(who.id, who);
      quoteText = 'Exactly right.';
      replyFrom = new Api.MessageFwdHeader({ date: spec.date, fromName: who.name });
    }
    const replyTo = new Api.MessageReplyHeader(
      spec.replyTo === null
        ? { replyToMsgId: thread.copyId }
        : { replyToMsgId: spec.replyTo, replyToTopId: thread.copyId, quoteText, replyFrom },
    );

    let entities;
    if (index % 29 === 7) {
      const who = mentioned(index);
      users.set(who.id, who);
      entities = [new Api.MessageEntityMentionName({ offset: 0, length: 3, userId: bigInt(who.id) })];
    }
    let reactions;
    if (spec.reactions.length > 0 || index % 19 === 4) {
      const who = reactor(index);
      users.set(who.id, who);
      const top = index % 12 === 0 ? reactor(index + 3) : null;
      if (top) users.set(top.id, top);
      reactions = new Api.MessageReactions({
        results: spec.reactions.map((count, i) => new Api.ReactionCount({ reaction: new Api.ReactionEmoji({ emoticon: ['👍', '❤', '😁'][i % 3] }), count })),
        recentReactions: spec.reactions.length > 0
          ? [new Api.MessagePeerReaction({ peerId: peerUser(who), date: spec.date, reaction: new Api.ReactionEmoji({ emoticon: '👍' }) })]
          : [],
        topReactors: top ? [new Api.MessageReactor({ peerId: peerUser(top), count: 1 })] : [],
      });
    }
    if (index % 13 === 2) {
      const who = replier(index);
      users.set(who.id, who);
    }
    if (index % 37 === 3) {
      const who = onlyListed(index);
      users.set(who.id, who);
    }
    const media = index % 31 === 9 ? new Api.MessageMediaPhoto({}) : undefined;
    return new Api.Message({
      id,
      peerId,
      fromId,
      postAuthor,
      date: spec.date,
      message: spec.text,
      replyTo,
      entities,
      reactions,
      media,
      editDate: index % 11 === 3 ? spec.date + 60 : undefined,
      editHide: index % 11 === 3 ? true : undefined,
    });
  };

  const nameOf = (who: Identity) => {
    const [firstName, lastName] = who.name ? who.name.split(' ') : [undefined, undefined];
    return { firstName, lastName, username: who.username || undefined };
  };

  /** The error the library would throw, with a name and a number in its words as a real one could have. */
  const errorOf = (code: string, request: unknown): Error => {
    const who = shown(identity('person', 'error', failing.size + log.length), 'error');
    const words = `(account ${who.name} @${who.username}, id ${who.id})`;
    const flood = /^FLOOD_WAIT_(\d+)$/.exec(code);
    if (flood) {
      const err = new errors.FloodWaitError({ request, capture: flood[1] });
      err.message = `${err.message} ${words}`;
      return err;
    }
    if (code === 'CONNECTION') return new Error(`The connection was closed while reading ${words}`);
    const err = new errors.RPCError(code, request, 400);
    err.message = `${err.message} ${words}`;
    return err;
  };

  const channelByName = (username: string): FakeChannel | undefined => channels.get(username);
  const channelById = (tgId: string): FakeChannel | undefined => [...channels.values()].find((c) => c.tgId === tgId);

  async function getReplies(request: any) {
    const info: Request = {
      name: 'messages.GetReplies',
      msgId: request.msgId,
      offsetId: request.offsetId,
      addOffset: request.addOffset,
      limit: request.limit,
    };
    log.push(info);
    const number = replies++;
    for (const hook of hooks) await hook(number, info);
    const code = failing.get(log.length);
    if (code) throw errorOf(code, request);
    const channel = channelById(String(request.peer.id ?? request.peer.channelId));
    const thread = channel?.threads.get(request.msgId);
    if (!channel || !thread) throw errorOf('MSG_ID_INVALID', request);
    if (thread.error) throw errorOf(thread.error, request);

    const total = thread.ids.length;
    // The number of comments with the offset id or a higher one.
    const rank = request.offsetId ? total - indexOf(thread, request.offsetId) - (thread.ids[indexOf(thread, request.offsetId)]! < request.offsetId ? 1 : 0) : 0;
    const addOffset = request.addOffset > 0 ? Math.max(0, request.addOffset - (thread.jumpShortfall ?? 0)) : request.addOffset;
    const start = rank + addOffset;
    let end = start + Math.min(request.limit, 100);
    if (thread.pageSize) end = Math.min(end, Math.max(0, start) + thread.pageSize(number));
    const window: number[] = [];
    for (let at = Math.max(0, start); at < Math.min(end, total); at++) window.push(thread.ids[total - 1 - at]!);

    const users = new Map<string, Identity>();
    const chats = new Map<string, Identity>();
    const messages = window.map((id) => message(thread, channel, id, users, chats));
    return new Api.messages.ChannelMessages({
      pts: 1,
      count: total,
      offsetIdOffset: rank || undefined,
      messages,
      topics: [],
      users: [...users.values()].map(
        (who) => new Api.User({ id: bigInt(who.id), bot: who.kind === 'bot', deleted: who.kind === 'deleted', ...nameOf(who) }),
      ),
      chats: [
        channelEntity(thread.groupId, { title: 'Talk', megagroup: true }),
        ...[...chats.values()].map((who) => channelEntity(who.id, { title: who.name, username: who.username, broadcast: true })),
      ],
    });
  }

  const thread = (username: string, postId: number): Thread => channelByName(username)!.threads.get(postId)!;

  /** The next ids of a thread: mostly close together, now and then far apart. */
  const nextIds = (of: Thread, howMany: number) => {
    let id = of.ids.at(-1) ?? of.copyId + 1;
    for (let i = 0; i < howMany; i++) {
      const n = of.nextIndex++;
      id += n % 9 === 8 ? 150 + ((n * 31) % 900) : n % 3 === 0 ? 1 : 2 + (n % 4);
      of.ids.push(id);
    }
  };

  const fake: FakeTelegram = {
    addChannel(channel) {
      channels.set(channel.username ?? `#${channel.tgId}`, { ...channel, threads: new Map() });
    },
    addThread(username, postId, options = {}) {
      const channel = channelByName(username)!;
      const groupName = options.group ?? `${username}-talk`;
      if (!groupIds.has(groupName)) groupIds.set(groupName, String(1_900_000_000 + ++groups * 17));
      const copyId = 100 + postId * 20_000;
      const made: Thread = {
        ...options,
        postId,
        ids: [],
        specs: new Map(),
        copyId,
        groupId: groupIds.get(groupName)!,
        date: options.date ?? 1_760_000_000,
        nextIndex: 0,
      };
      const size = options.size ?? options.comments?.length ?? 0;
      made.size = size;
      if (options.sameIdsAs !== undefined) made.ids = [...thread(username, options.sameIdsAs).ids];
      else nextIds(made, size);
      channel.threads.set(postId, made);
    },
    rename(username, tgId) {
      channelByName(username)!.tgId = tgId;
    },
    threadIds: (username, postId) => [...thread(username, postId).ids],
    copyId: (username, postId) => thread(username, postId).copyId,
    remove(username, postId, commentId) {
      const of = thread(username, postId);
      of.ids.splice(of.ids.indexOf(commentId), 1);
    },
    arrive(username, postId, howMany) {
      nextIds(thread(username, postId), howMany);
    },
    heal(username, postId) {
      delete thread(username, postId).error;
    },
    setError(username, postId, error) {
      thread(username, postId).error = error;
    },
    failRequest(n, error) {
      failing.set(n, error);
    },
    beforeRequest(hook) {
      hooks.push(hook);
    },
    requests: () => [...log],
    hidden: () => [...identities.values()].filter((who) => who.roles.size > 0),
    everyone: () => [...identities.values()],

    install() {
      const proto = TelegramClient.prototype;
      const methods: Record<string, (...args: any[]) => unknown> = {
        // The library loads the session when it connects; without that, what it saves afterwards is empty.
        async connect(this: any) {
          await this.session.load();
          return true;
        },
        disconnect: async () => {},
        checkAuthorization: async () => true,
        getMe: async () => ({ id: bigInt(1), username: 'owner_of_the_app', firstName: 'Owner', premium: false }),
        async getEntity(handle: string) {
          log.push({ name: 'contacts.ResolveUsername', username: handle });
          const code = failing.get(log.length);
          if (code) throw errorOf(code, { className: 'contacts.ResolveUsername' });
          const channel = channelByName(handle);
          if (!channel) throw errorOf('USERNAME_NOT_OCCUPIED', { className: 'contacts.ResolveUsername' });
          return channelEntity(channel.tgId, { title: channel.title, username: channel.username, broadcast: true, hasLink: true });
        },
        async invoke(request: any) {
          if (request.className === 'messages.GetReplies') return getReplies(request);
          log.push({ name: request.className });
          // The search for channels of the seed picker, which finds nothing here.
          if (request.className === 'contacts.Search') return { chats: [] };
          throw errorOf('METHOD_NOT_IN_THE_FAKE', request);
        },
      };
      const before = Object.entries(methods).map(([name]) => [name, Object.getOwnPropertyDescriptor(proto, name)] as const);
      for (const [name, method] of Object.entries(methods)) Object.defineProperty(proto, name, { value: method, configurable: true, writable: true });
      return () => {
        for (const [name, descriptor] of before) {
          if (descriptor) Object.defineProperty(proto, name, descriptor);
          else delete proto[name];
        }
      };
    },
  };
  return fake;
}
