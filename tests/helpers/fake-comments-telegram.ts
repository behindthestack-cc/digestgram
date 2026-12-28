/**
 * A fake Telegram for comments: it stands where the library's connection stands, so that the code of
 * the app gets the raw answers, with every name in them, after everything the library does to an
 * answer or an error: its caches, its own waiting, its rewording. Its rules are those of the real
 * test (docs/research/telegram-comments.md); tests/fakeTelegram.test.ts checks them.
 *
 * Usable in a test (`install` patches the client's prototype) and in a started server (see
 * preloadFakeComments.ts). An answer is sent as bytes and read by the library, as a real one is.
 */
import { createRequire } from 'node:module';
import bigInt from 'big-integer';

const require = createRequire(import.meta.url);
/* eslint-disable @typescript-eslint/no-explicit-any */
const { Api, TelegramClient } = require('telegram') as any;
const { RPCMessageToError } = require('telegram/errors') as any;
const { BinaryReader } = require('telegram/extensions') as any;

/** Somebody who wrote, reacted, answered, was quoted or mentioned, or a channel that wrote. */
export interface Identity {
  /** '' for a deleted account, which Telegram gives no name. */
  name: string;
  username: string;
  id: string;
  /** '' for whoever has none that Telegram shows. */
  phone: string;
  kind: 'person' | 'deleted' | 'bot' | 'channel' | 'group';
  /** Where the fake showed it. */
  roles: Set<Role>;
}

/** Every place of an answer where somebody can stand. */
export const ROLES = [
  'sender', 'author', 'reactor', 'replier', 'quoted', 'mentioned', 'listed', 'forwarded', 'via', 'contact', 'voter', 'service', 'group', 'error',
] as const;
export type Role = (typeof ROLES)[number];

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

interface Thread extends Omit<ThreadOptions, 'group'> {
  postId: number;
  /** Ascending, so the newest is last. */
  ids: number[];
  /** Every id the thread ever had. What a comment says and who wrote it hangs on its place here, so it stays when others go. */
  born: number[];
  specs: Map<number, CommentSpec>;
  copyId: number;
  group: Identity;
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
  /** A person holds this name from now on. */
  giveToPerson(username: string): void;
  /** Nobody holds this name any more. */
  freeName(username: string): void;
  threadIds(username: string, postId: number): number[];
  copyId(username: string, postId: number): number;
  remove(username: string, postId: number, commentId: number): void;
  arrive(username: string, postId: number, howMany: number): void;
  /** Takes the error of a thread away. */
  heal(username: string, postId: number): void;
  setError(username: string, postId: number, error: string): void;
  /**
   * Request n (from 1, counting every request) fails: an error code, FLOOD_WAIT_n or CONNECTION. The
   * library itself waits out up to 60 seconds and asks again, unless its client says otherwise, as the app's does.
   */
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
  const groupsByName = new Map<string, Identity>();
  const namesOfPersons = new Map<string, Identity>();

  const identity = (kind: Identity['kind'], pool: string, index: number): Identity => {
    const key = `${pool}:${index}`;
    let found = identities.get(key);
    if (found) return found;
    const n = identities.size + 1;
    // Numbers that occur nowhere else: users beyond 32 bits, channels beyond 1.6 thousand million.
    const id = kind === 'channel' || kind === 'group' ? String(1_600_000_000 + n * 7919) : String(6_100_000_000 + n * 104_729);
    const word = syllables(n);
    // Each part of a name is looked for by itself, so it is long enough to be in no random id by chance.
    found = {
      kind,
      id,
      name: kind === 'deleted' ? '' : `${capital(word)}qxwvjk ${capital(syllables(n + 7777))}zhqwx`,
      username: kind === 'deleted' ? '' : `${word}_qx${n}w`,
      phone: kind === 'person' ? String(79_000_000_000 + n * 65_537) : '',
      roles: new Set(),
    };
    identities.set(key, found);
    return found;
  };
  const shown = (who: Identity, role: Role): Identity => {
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
  const forwarded = (i: number) => shown(identity('person', 'forwarded', i % 7), 'forwarded');
  const viaBot = (i: number) => shown(identity('bot', 'via', i % 3), 'via');
  const contact = (i: number) => shown(identity('person', 'contact', i % 7), 'contact');
  const voter = (i: number) => shown(identity('person', 'voter', i % 7), 'voter');
  const inService = (i: number) => shown(identity('person', 'service', i % 7), 'service');

  /** What comment number `index` of a thread (from the oldest) is, when nothing else was said. */
  const madeUp = (thread: Thread, index: number, id: number): Required<Omit<CommentSpec, 'holds'>> & CommentSpec => {
    const kinds: SenderKind[] = ['person', 'person', 'person', 'person', 'person', 'person', 'person', 'person', 'person', 'person', 'person', 'person', 'person', 'deleted', 'deleted', 'bot', 'channel', 'channel', 'nobody', 'group'];
    const sender: SenderKind = index % 41 === 40 ? 'self' : kinds[index % kinds.length]!;
    const older = index % 5 !== 0 && index > 0;
    const answered = index % 17 === 16 ? 1 : (thread.born[Math.max(0, index - 1 - (index % 3))] ?? null);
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
    const index = indexOf(thread.born, id);
    return { ...madeUp(thread, index, id), ...thread.comments?.[index], ...thread.specs.get(id) };
  };
  /** The place in ascending ids of the first that is not below `id`; their number when all are. */
  const indexOf = (ids: number[], id: number): number => {
    let low = 0;
    let high = ids.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (ids[middle]! < id) low = middle + 1;
      else high = middle;
    }
    return low;
  };

  const peerUser = (who: Identity) => new Api.PeerUser({ userId: bigInt(who.id) });
  const peerChannel = (id: string) => new Api.PeerChannel({ channelId: bigInt(id) });
  const channelEntity = (id: string, over: object) =>
    new Api.Channel({ id: bigInt(id), accessHash: bigInt(77), title: 'untitled', photo: new Api.ChatPhotoEmpty(), date: 1, ...over });

  type Listed = (who: Identity) => Identity;
  const photo = (_index: number, _listed: Listed) => new Api.MessageMediaPhoto({});
  const contactMedia = (index: number, listed: Listed) => {
    const who = listed(contact(index));
    const [firstName, lastName] = who.name.split(' ');
    return new Api.MessageMediaContact({ phoneNumber: who.phone, firstName, lastName, vcard: `BEGIN:VCARD\nFN:${who.name}\nEND:VCARD`, userId: bigInt(who.id) });
  };
  const poll = (index: number, listed: Listed) => {
    const words = (text: string) => new Api.TextWithEntities({ text, entities: [] });
    const option = Buffer.from('0');
    return new Api.MessageMediaPoll({
      poll: new Api.Poll({ id: bigInt(index + 1), question: words('Sail or row?'), answers: [new Api.PollAnswer({ text: words('Sail'), option })] }),
      results: new Api.PollResults({ results: [new Api.PollAnswerVoters({ option, voters: 1 })], totalVoters: 1, recentVoters: [peerUser(listed(voter(index)))] }),
    });
  };

  const message = (
    thread: Thread,
    channel: FakeChannel,
    id: number,
    users: Map<string, Identity>,
    chats: Map<string, Identity>,
  ) => {
    const spec = specOf(thread, id);
    const index = indexOf(thread.born, id);
    const peerId = peerChannel(thread.group.id);
    /** Puts somebody into the answer's list of users as well. */
    const listed = (who: Identity) => {
      users.set(who.id, who);
      return who;
    };
    if (spec.holds === 'empty') return new Api.MessageEmpty({ id, peerId });
    if (spec.holds === 'service') {
      const [adding, added] = [listed(inService(index)), listed(inService(index + 1))];
      return new Api.MessageService({ id, peerId, date: spec.date, action: new Api.MessageActionChatAddUser({ users: [bigInt(added.id)] }), fromId: peerUser(adding) });
    }
    let fromId;
    let postAuthor;
    if (spec.sender === 'person' || spec.sender === 'deleted' || spec.sender === 'bot') {
      fromId = peerUser(listed(shown(identity(spec.sender, spec.sender, spec.who), 'sender')));
    } else if (spec.sender === 'channel') {
      const who = shown(identity('channel', 'channel', spec.who), 'sender');
      chats.set(who.id, who);
      fromId = peerChannel(who.id);
    } else if (spec.sender === 'group') fromId = peerChannel(thread.group.id);
    else if (spec.sender === 'self') fromId = peerChannel(channel.tgId);
    else {
      postAuthor = shown(identity('person', 'author', spec.who), 'author').name;
    }

    let replyFrom;
    let quoteText;
    if (spec.replyTo !== null && index % 23 === 5) {
      const who = listed(quoted(index));
      quoteText = `${who.name} is right.`;
      replyFrom = new Api.MessageFwdHeader({ date: spec.date, fromName: who.name });
    }
    const replyTo = new Api.MessageReplyHeader(
      spec.replyTo === null
        ? { replyToMsgId: thread.copyId }
        : { replyToMsgId: spec.replyTo, replyToTopId: thread.copyId, quoteText, replyFrom },
    );

    let entities;
    if (index % 29 === 7) {
      const who = listed(mentioned(index));
      entities = [new Api.MessageEntityMentionName({ offset: 0, length: 3, userId: bigInt(who.id) })];
    }
    let reactions;
    if (spec.reactions.length > 0 || index % 19 === 4) {
      const who = listed(reactor(index));
      const top = index % 12 === 0 ? listed(reactor(index + 3)) : null;
      reactions = new Api.MessageReactions({
        results: spec.reactions.map((count, i) => new Api.ReactionCount({ reaction: new Api.ReactionEmoji({ emoticon: ['👍', '❤', '😁'][i % 3] }), count })),
        recentReactions: spec.reactions.length > 0
          ? [new Api.MessagePeerReaction({ peerId: peerUser(who), date: spec.date, reaction: new Api.ReactionEmoji({ emoticon: '👍' }) })]
          : [],
        topReactors: top ? [new Api.MessageReactor({ peerId: peerUser(top), count: 1 })] : [],
      });
    }
    if (index % 13 === 2) listed(replier(index));
    if (index % 37 === 3) listed(onlyListed(index));
    let fwdFrom;
    if (index % 43 === 12) {
      const who = listed(forwarded(index));
      fwdFrom = new Api.MessageFwdHeader({ date: spec.date, fromId: peerUser(who), fromName: who.name, postAuthor: who.name });
    }
    const viaBotId = index % 47 === 20 ? bigInt(listed(viaBot(index)).id) : undefined;
    // Without a text: a photo, a contact, a poll.
    const media = index % 31 === 9 ? [photo, contactMedia, poll][Math.floor(index / 31) % 3]!(index, listed) : undefined;
    return new Api.Message({
      id,
      peerId,
      fromId,
      postAuthor,
      date: spec.date,
      message: spec.text,
      replyTo,
      fwdFrom,
      viaBotId,
      entities,
      reactions,
      media,
      editDate: index % 11 === 3 ? spec.date + 60 : undefined,
      editHide: index % 11 === 3 ? true : undefined,
    });
  };

  const userOf = (who: Identity) => {
    const [firstName, lastName] = who.name ? who.name.split(' ') : [];
    // A username stands in one of two places.
    const inList = BigInt(who.id) % 3n === 0n;
    return new Api.User({
      id: bigInt(who.id),
      deleted: who.kind === 'deleted',
      ...(who.kind === 'bot' ? { bot: true, botInfoVersion: 1 } : {}),
      firstName,
      lastName,
      phone: who.phone || undefined,
      ...(!who.username ? {} : inList ? { usernames: [new Api.Username({ username: who.username, active: true })] } : { username: who.username }),
    });
  };

  /** The error the library would throw, with a name and a number in its words as a real one could have. */
  const errorOf = (code: string, request: unknown): Error => {
    const who = shown(identity('person', 'error', failing.size + log.length), 'error');
    const words = `(account ${who.name} @${who.username}, id ${who.id})`;
    if (code === 'CONNECTION') return new Error(`The connection was closed while reading ${words}`);
    const err = RPCMessageToError({ errorMessage: code, errorCode: 400 }, request);
    err.message = `${err.message} ${words}`;
    return err;
  };

  const channelByName = (username: string): FakeChannel | undefined => channels.get(username.toLowerCase());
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
    const channel = channelById(String(request.peer.channelId));
    const thread = channel?.threads.get(request.msgId);
    if (!channel || !thread) throw errorOf('MSG_ID_INVALID', request);
    if (thread.error) throw errorOf(thread.error, request);

    const total = thread.ids.length;
    // The number of comments with the offset id or a higher one.
    const rank = request.offsetId ? total - indexOf(thread.ids, request.offsetId) : 0;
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
      users: [...users.values()].map(userOf),
      chats: [
        channelEntity(shown(thread.group, 'group').id, { title: thread.group.name, username: thread.group.username, megagroup: true }),
        channelEntity(channel.tgId, { title: channel.title, username: channel.username ?? undefined, broadcast: true }),
        ...[...chats.values()].map((who) => channelEntity(who.id, { title: who.name, username: who.username, broadcast: true })),
      ],
    });
  }

  /** Who holds a public name: a channel, a person or nobody. */
  function resolveUsername(request: any) {
    const channel = channelByName(request.username);
    const person = namesOfPersons.get(request.username.toLowerCase());
    if (person) return new Api.contacts.ResolvedPeer({ peer: peerUser(person), chats: [], users: [userOf(shown(person, 'listed'))] });
    if (!channel) throw errorOf('USERNAME_NOT_OCCUPIED', request);
    const entity = channelEntity(channel.tgId, { title: channel.title, username: channel.username, broadcast: true, hasLink: true });
    return new Api.contacts.ResolvedPeer({ peer: peerChannel(channel.tgId), chats: [entity], users: [] });
  }

  async function answer(request: any) {
    // The login check is no part of what is asked about comments: not logged, not counted.
    if (request.className === 'updates.GetState') return new Api.updates.State({ pts: 1, qts: 1, date: 1, seq: 1, unreadCount: 0 });
    if (request.className === 'messages.GetReplies') return getReplies(request);
    log.push({ name: request.className, ...(request.username ? { username: request.username } : {}) });
    const code = failing.get(log.length);
    if (code) throw errorOf(code, request);
    if (request.className === 'contacts.ResolveUsername') return resolveUsername(request);
    // The search for channels of the seed picker, which finds nothing here.
    if (request.className === 'contacts.Search') return new Api.contacts.Found({ myResults: [], results: [], chats: [], users: [] });
    throw errorOf('METHOD_NOT_IN_THE_FAKE', request);
  }

  /** The connection: what the library's client hands its requests to. */
  let installed = false;
  const sender = {
    userDisconnected: false,
    // A client that outlives this fake connects anew, to the next one.
    isConnected: () => installed,
    addStateToQueue(state: any) {
      answer(state.request)
        .then((object) => state.request.readResult(new BinaryReader(object.getBytes())))
        .then(state.resolve, state.reject);
    },
  };

  const threadOf = (username: string, postId: number): Thread => channelByName(username)!.threads.get(postId)!;

  /** The next ids of a thread: mostly close together, now and then far apart. */
  const nextIds = (of: Thread, howMany: number) => {
    let id = of.born.at(-1) ?? of.copyId + 1;
    for (let i = 0; i < howMany; i++) {
      const n = of.nextIndex++;
      id += n % 9 === 8 ? 150 + ((n * 31) % 900) : n % 3 === 0 ? 1 : 2 + (n % 4);
      of.ids.push(id);
      of.born.push(id);
    }
  };

  const fake: FakeTelegram = {
    addChannel(channel) {
      channels.set((channel.username ?? `#${channel.tgId}`).toLowerCase(), { ...channel, threads: new Map() });
    },
    addThread(username, postId, options = {}) {
      const channel = channelByName(username)!;
      const groupName = options.group ?? `${username}-talk`;
      if (!groupsByName.has(groupName)) groupsByName.set(groupName, identity('group', 'group', groupsByName.size));
      const copyId = 100 + postId * 20_000;
      const made: Thread = {
        ...options,
        postId,
        ids: [],
        born: [],
        specs: new Map(),
        copyId,
        group: groupsByName.get(groupName)!,
        date: options.date ?? 1_760_000_000,
        nextIndex: 0,
      };
      const size = options.size ?? options.comments?.length ?? 0;
      made.size = size;
      if (options.sameIdsAs === undefined) nextIds(made, size);
      else {
        made.ids = [...threadOf(username, options.sameIdsAs).ids];
        made.born = [...made.ids];
      }
      channel.threads.set(postId, made);
    },
    rename(username, tgId) {
      channelByName(username)!.tgId = tgId;
    },
    giveToPerson(username) {
      namesOfPersons.set(username.toLowerCase(), identity('person', 'renamed', namesOfPersons.size));
    },
    freeName(username) {
      channels.delete(username.toLowerCase());
    },
    threadIds: (username, postId) => [...threadOf(username, postId).ids],
    copyId: (username, postId) => threadOf(username, postId).copyId,
    remove(username, postId, commentId) {
      const { ids } = threadOf(username, postId);
      if (!ids.includes(commentId)) throw new Error(`The thread has no comment ${commentId}.`);
      ids.splice(ids.indexOf(commentId), 1);
    },
    arrive(username, postId, howMany) {
      nextIds(threadOf(username, postId), howMany);
    },
    heal(username, postId) {
      delete threadOf(username, postId).error;
    },
    setError(username, postId, error) {
      threadOf(username, postId).error = error;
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
          this._sender = sender;
          this._connectedDeferred.resolve();
          return true;
        },
        disconnect: async () => {},
        // The login is the user's own and no part of what is asked about comments.
        getMe: async () => ({ id: bigInt(1), username: 'owner_of_the_app', firstName: 'Owner', premium: false }),
      };
      const before = Object.entries(methods).map(([name]) => [name, Object.getOwnPropertyDescriptor(proto, name)] as const);
      for (const [name, method] of Object.entries(methods)) Object.defineProperty(proto, name, { value: method, configurable: true, writable: true });
      installed = true;
      return () => {
        installed = false;
        for (const [name, descriptor] of before) {
          if (descriptor) Object.defineProperty(proto, name, descriptor);
          else delete proto[name];
        }
      };
    },
  };
  return fake;
}
