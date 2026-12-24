import { createRequire } from 'node:module';
import bigInt from 'big-integer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeTelegram, ROLES, type FakeTelegram } from './helpers/fake-comments-telegram.js';

/**
 * The rules of the fake Telegram of the comments (#119), so that a later change of the fake can't
 * quietly make it kinder. They are those of "How the fake Telegram answers" in the ticket and of
 * docs/research/telegram-comments.md.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { Api, TelegramClient } = createRequire(import.meta.url)('telegram') as any;

let fake: FakeTelegram;
const uninstall: (() => void)[] = [];
afterEach(() => {
  uninstall.splice(0).forEach((off) => off());
  vi.useRealTimers();
});

function world(size = 250, options: Parameters<FakeTelegram['addThread']>[2] = {}) {
  fake = createFakeTelegram();
  fake.addChannel({ username: 'harbour', tgId: '100', title: 'Harbour' });
  fake.addThread('harbour', 7, { size, ...options });
  uninstall.push(fake.install());
  return fake;
}

async function client() {
  const made = new TelegramClient(new (createRequire(import.meta.url)('telegram/sessions').StringSession)(''), 1, 'x', {});
  made.setLogLevel('none');
  await made.connect();
  return made;
}

async function ask(msgId = 7, over: { offsetId?: number; addOffset?: number; limit?: number } = {}) {
  const c = await client();
  const channel = await c.getEntity('harbour');
  return c.invoke(
    new Api.messages.GetReplies({ peer: channel, msgId, offsetId: 0, offsetDate: 0, addOffset: 0, limit: 100, maxId: 0, minId: 0, hash: bigInt(0), ...over }),
  );
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ids = (answer: any): number[] => answer.messages.map((m: any) => m.id);

describe('the window of the fake', () => {
  it('is newest first and never holds more than 100, whatever is asked for', async () => {
    world();
    const answer = await ask(7, { limit: 200 });
    expect(answer.messages).toHaveLength(100);
    expect(ids(answer)).toEqual([...ids(answer)].sort((a, b) => b - a));
    expect(answer.count).toBe(250);
    expect(answer.offsetIdOffset).toBeNull();
  });

  it('begins at the rank of the offset plus add_offset, and names the rank of the offset alone', async () => {
    world();
    const all = fake.threadIds('harbour', 7).reverse();
    const answer = await ask(7, { offsetId: all[30]!, addOffset: 10, limit: 20 });
    // 31 comments have this id or a higher one.
    expect(ids(answer)).toEqual(all.slice(41, 61));
    expect(answer.offsetIdOffset).toBe(31);
    expect(answer.count).toBe(250);
  });

  it('is cut off at both ends and not moved', async () => {
    world(30);
    const all = fake.threadIds('harbour', 7).reverse();
    const early = await ask(7, { offsetId: all[1]!, addOffset: -5, limit: 20 });
    expect(ids(early)).toEqual(all.slice(0, 17));
    const late = await ask(7, { offsetId: all[20]!, limit: 20 });
    expect(ids(late)).toEqual(all.slice(21));
  });

  it('is empty past the end, with the count', async () => {
    world(5);
    const all = fake.threadIds('harbour', 7);
    const answer = await ask(7, { offsetId: all[0]! });
    expect(answer.messages).toEqual([]);
    expect(answer.count).toBe(5);
  });

  it('gives a jump cut short a window that begins earlier than asked for', async () => {
    world(300, { jumpShortfall: 5 });
    const all = fake.threadIds('harbour', 7).reverse();
    expect(ids(await ask(7, { addOffset: 40, limit: 20 }))).toEqual(all.slice(35, 55));
  });

  it('can give fewer than asked for in the middle of a thread', async () => {
    world(250, { pageSize: () => 37 });
    expect((await ask()).messages).toHaveLength(37);
  });

  it('answers quickly for a thread of 10,000', async () => {
    world(10_000);
    const started = process.cpuUsage().user;
    const answer = await ask();
    expect(answer.count).toBe(10_000);
    expect((process.cpuUsage().user - started) / 1000).toBeLessThan(2000);
  });
});

describe('what the fake puts into an answer', () => {
  it('has ids with gaps of different sizes, later ones much later', async () => {
    world(300);
    const all = fake.threadIds('harbour', 7);
    const gaps = all.slice(1).map((id, i) => id - all[i]!);
    expect(Math.min(...gaps)).toBe(1);
    expect(Math.max(...gaps)).toBeGreaterThan(100);
    const answer = await ask(7, { limit: 100 });
    const dates = answer.messages.map((m: { date: number }) => m.date);
    expect(dates).toEqual([...dates].sort((a: number, b: number) => b - a));
  });

  it('has somebody in every place, among them where the library or a page could overlook them', async () => {
    const comments = Array.from({ length: 300 }, () => ({}));
    world(0, { comments: [{ holds: 'service' }, ...comments], size: 301 });
    fake.failRequest(5, 'MSG_ID_INVALID');
    const all = fake.threadIds('harbour', 7);
    const answers = [await ask(7, { offsetId: all[100]! }), await ask(7, { offsetId: all[200]! })];
    await ask().catch(() => {});
    answers.push(await ask());
    const messages = answers.flatMap((a) => a.messages);
    const has = (what: (m: (typeof messages)[number]) => unknown) => messages.some(what);
    expect(new Set(fake.hidden().flatMap((w) => [...w.roles]))).toEqual(new Set(ROLES));
    expect(has((m) => m.fwdFrom?.fromId && m.fwdFrom.fromName && m.fwdFrom.postAuthor), 'forwarded').toBe(true);
    expect(has((m) => m.viaBotId), 'via a bot').toBe(true);
    expect(has((m) => m.media?.className === 'MessageMediaContact' && m.media.phoneNumber), 'a contact').toBe(true);
    expect(has((m) => m.media?.results?.recentVoters?.length), 'who voted').toBe(true);
    expect(has((m) => m.className === 'MessageService' && m.action.users.length), 'who was added').toBe(true);
    const users = answers.flatMap((a) => a.users);
    expect(users.some((u) => u.username) && users.some((u) => u.usernames?.length) && users.some((u) => u.phone)).toBe(true);
  });

  it('has every kind of sender, names in every place, and no replies or views', async () => {
    world(300);
    const answers = [await ask(), await ask(7, { offsetId: fake.threadIds('harbour', 7)[200]! }), await ask(7, { offsetId: fake.threadIds('harbour', 7)[100]! })];
    const messages = answers.flatMap((a) => a.messages);
    const users = answers.flatMap((a) => a.users);
    const chats = answers.flatMap((a) => a.chats);
    const of = (what: (m: (typeof messages)[number]) => unknown) => messages.filter(what).length;
    expect(of((m) => !m.fromId && m.postAuthor), 'no sender, with a post_author').toBeGreaterThan(0);
    expect(of((m) => m.fromId?.className === 'PeerUser')).toBeGreaterThan(0);
    expect(of((m) => m.fromId?.className === 'PeerChannel' && String(m.fromId.channelId) !== String(m.peerId.channelId)), 'another channel').toBeGreaterThan(0);
    expect(of((m) => m.fromId?.className === 'PeerChannel' && String(m.fromId.channelId) === String(m.peerId.channelId)), "the group's id").toBeGreaterThan(0);
    expect(of((m) => m.fromId?.className === 'PeerChannel' && String(m.fromId.channelId) === '100'), 'the channel itself').toBeGreaterThan(0);
    expect(users.some((u) => u.bot)).toBe(true);
    expect(users.some((u) => u.deleted)).toBe(true);
    expect(chats.length).toBeGreaterThan(1);
    expect(of((m) => m.reactions?.recentReactions?.length)).toBeGreaterThan(0);
    expect(of((m) => m.reactions?.topReactors?.length)).toBeGreaterThan(0);
    expect(of((m) => m.reactions && m.reactions.results.length === 0), 'reactions without a result').toBeGreaterThan(0);
    expect(of((m) => m.replyTo?.quoteText && fake.hidden().some((w) => w.name && m.replyTo.quoteText.includes(w.name)))).toBeGreaterThan(0);
    expect(of((m) => m.replyTo?.replyFrom?.fromName)).toBeGreaterThan(0);
    expect(of((m) => m.entities?.some((e: { className: string }) => e.className === 'MessageEntityMentionName'))).toBeGreaterThan(0);
    expect(of((m) => m.editDate)).toBeGreaterThan(0);
    expect(of((m) => m.media && m.message === '')).toBeGreaterThan(0);
    expect(of((m) => m.replies || m.views)).toBe(0);
    // Four of five answer another comment, some one that is gone; an answer to the post names the copy alone.
    const answering = messages.filter((m) => m.replyTo.replyToTopId);
    expect(answering.length / messages.length).toBeGreaterThan(0.6);
    const real = new Set(fake.threadIds('harbour', 7));
    expect(answering.some((m) => !real.has(m.replyTo.replyToMsgId))).toBe(true);
    expect(messages.filter((m) => !m.replyTo.replyToTopId).every((m) => m.replyTo.replyToMsgId === fake.copyId('harbour', 7))).toBe(true);
    expect(real.has(fake.copyId('harbour', 7))).toBe(false);
  });

  it('never writes a hidden name, username or number into a text', async () => {
    world(300);
    const texts = [(await ask()).messages, (await ask(7, { offsetId: fake.threadIds('harbour', 7)[150]! })).messages].flat().map((m) => m.message ?? '');
    const hidden = fake.hidden();
    expect(hidden.length).toBeGreaterThan(20);
    for (const who of hidden) for (const word of [who.name, who.username, who.id]) if (word) expect(texts.join('\n')).not.toContain(word);
  });

  it('gives every hidden account a name, a username and a number of its own', () => {
    world(300);
    fake.threadIds('harbour', 7);
    const all = fake.everyone();
    for (const key of ['name', 'username', 'id', 'phone'] as const) {
      const values = all.map((w) => w[key]).filter(Boolean);
      expect(new Set(values).size, key).toBe(values.length);
    }
  });

  it('can have two groups under one channel with the same comment id in both', async () => {
    world(3);
    fake.addThread('harbour', 8, { size: 3, group: 'second', sameIdsAs: 7 });
    const [one, two] = [await ask(7), await ask(8)];
    expect(ids(one)).toEqual(ids(two));
    expect(String(one.messages[0].peerId.channelId)).not.toBe(String(two.messages[0].peerId.channelId));
  });

  it('can take comments away and add them between two requests', async () => {
    world(5);
    const all = fake.threadIds('harbour', 7);
    fake.beforeRequest((n) => {
      if (n === 1) {
        fake.remove('harbour', 7, all[4]!);
        fake.arrive('harbour', 7, 2);
      }
    });
    expect((await ask()).count).toBe(5);
    expect((await ask()).count).toBe(6);
  });

  it('leaves a comment as it was when others go', async () => {
    world(60);
    const all = fake.threadIds('harbour', 7);
    const shape = (answer: { messages: { id: number }[] }) => answer.messages.map((m) => JSON.stringify(m));
    const before = shape(await ask());
    fake.remove('harbour', 7, all[10]!);
    expect(shape(await ask())).toEqual(before.filter((_, i) => i !== 49));
    expect(() => fake.remove('harbour', 7, all[10]!)).toThrow('no comment');
  });
});

describe('the errors of the fake', () => {
  it('look like those of the library and carry a name and a number', async () => {
    world(5, { error: 'MSG_ID_INVALID' });
    const err = await ask().catch((e) => e);
    expect(err.errorMessage).toBe('MSG_ID_INVALID');
    const hidden = fake.hidden();
    expect(hidden.some((w) => err.message.includes(w.name) && err.message.includes(w.id))).toBe(true);
  });

  it('can come at a chosen request, a long waiting time and a lost connection among them', async () => {
    world(5);
    // Every request counts, the one that finds the channel too.
    fake.failRequest(4, 'FLOOD_WAIT_900');
    fake.failRequest(6, 'CONNECTION');
    await ask();
    await expect(ask()).rejects.toMatchObject({ seconds: 900 });
    await expect(ask()).rejects.not.toHaveProperty('errorMessage');
    expect((await ask()).count).toBe(5);
  });

  it('leave a short waiting time to the library, which asks again by itself', async () => {
    world(5);
    fake.failRequest(2, 'FLOOD_WAIT_45');
    vi.useFakeTimers();
    let answered = false;
    const asked = ask().then((answer) => ((answered = true), answer));
    await vi.advanceTimersByTimeAsync(44_000);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await asked).count).toBe(5);
    expect(fake.requests().map((r) => r.name)).toEqual(['contacts.ResolveUsername', 'messages.GetReplies', 'messages.GetReplies']);
  });

  it('come for a name that nobody holds in the words of the library alone, without a code', async () => {
    world(5);
    fake.freeName('harbour');
    const err = await ask().catch((e) => e);
    expect(err.message).toContain('No user has');
    expect(err.errorMessage).toBeUndefined();
  });

  it('give a person when a person holds the name now', async () => {
    world(5);
    fake.giveToPerson('harbour');
    const found = await (await client()).getEntity('harbour');
    expect(found.className).toBe('User');
  });

  it('logs every request that reaches the client', async () => {
    world(5);
    await ask();
    expect(fake.requests().map((r) => r.name)).toEqual(['contacts.ResolveUsername', 'messages.GetReplies']);
    await expect((await client()).invoke(new Api.channels.JoinChannel({ channel: 'harbour' }))).rejects.toThrow();
    expect(fake.requests().at(-1)!.name).toBe('channels.JoinChannel');
  });
});
