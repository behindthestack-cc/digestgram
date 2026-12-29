import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createFakeTelegram, type CommentSpec, type FakeTelegram } from '../helpers/fake-comments-telegram.js';
import { logInToFake } from '../helpers/fakeLogin.js';

/**
 * What the adapter makes of Telegram's raw answer (#119): our own comments, with a hash for who
 * wrote one, and no account number, name or raw object.
 */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-adapter-'));
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  JSON.stringify({
    storage: { dbPath: path.join(tmp, 'db.sqlite'), sessionPath: path.join(tmp, 'telegram.session') },
    telegram: { maxRequestsPerSecond: 100000 },
  }),
);
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
beforeAll(async () => logInToFake());

const off: (() => void)[] = [];
afterEach(() => {
  off.splice(0).forEach((f) => f());
  vi.useRealTimers();
});

const hash = (kind: 'user' | 'channel', id: string) => createHmac('sha256', 'k').update(`${kind}:${id}`).digest();

async function read(comments: CommentSpec[], fake: FakeTelegram = createFakeTelegram()) {
  fake.addChannel({ username: 'harbour', tgId: '100', title: 'Harbour' });
  fake.addThread('harbour', 7, { comments });
  off.push(fake.install());
  const { mtprotoComments } = await import('../../src/server/comments/mtproto.js');
  const port = mtprotoComments(hash);
  const channel = await port.findChannel('harbour');
  return { fake, channel, port, block: await port.readBlock(channel, 7, { offsetId: 0, addOffset: 0, limit: 100 }) };
}

describe('the adapter of the comments', () => {
  it('finds the channel and its number', async () => {
    const { channel } = await read([{}]);
    expect(channel.tgId).toBe('100');
  });

  it('keeps of a comment its id, text, date, reactions and place, and what it answers', async () => {
    const { fake, block } = await read([
      { sender: 'person', text: 'First', date: 1000, reactions: [] },
      { sender: 'person', text: 'Second', date: 2000, reactions: [4, 2], replyTo: null },
    ]);
    const ids = fake.threadIds('harbour', 7);
    expect(block.count).toBe(2);
    expect(block.lastId).toBe(ids[0]);
    expect(block.comments.map(({ sender, ...rest }) => rest)).toEqual([
      { msgId: ids[1], date: 2000, text: 'Second', reactions: 6, replyTo: null, place: 2 },
      { msgId: ids[0], date: 1000, text: 'First', reactions: 0, replyTo: null, place: 1 },
    ]);
    expect(Object.keys(block.comments[0]!).sort()).toEqual(['date', 'msgId', 'place', 'reactions', 'replyTo', 'sender', 'text']);
  });

  it('names the comment that one answers, also one that is gone', async () => {
    const { block } = await read([{}, { replyTo: 5 }]);
    expect(block.comments[0]!.replyTo).toBe(5);
  });

  it('tells apart who wrote: a commenter, the channel itself, an anonymous admin, a bot', async () => {
    const senders: CommentSpec['sender'][] = ['person', 'deleted', 'channel', 'bot', 'nobody', 'group', 'self'];
    const { block } = await read(senders.map((sender) => ({ sender, who: 0 })));
    expect(block.comments.map((c) => c.sender.kind).reverse()).toEqual(['commenter', 'commenter', 'commenter', 'bot', 'admin', 'admin', 'channel']);
  });

  it('gives a commenter as a keyed hash of kind and number', async () => {
    const { fake, block } = await read([{ sender: 'person', who: 1 }, { sender: 'channel', who: 1 }]);
    const person = fake.hidden().find((w) => w.kind === 'person' && w.roles.has('sender'))!;
    const channel = fake.hidden().find((w) => w.kind === 'channel')!;
    const [second, first] = block.comments;
    expect(first!.sender).toEqual({ kind: 'commenter', hash: hash('user', person.id) });
    expect(second!.sender).toEqual({ kind: 'commenter', hash: hash('channel', channel.id) });
  });

  it('gives out no account number, name or username', async () => {
    const { fake, block } = await read(Array.from({ length: 100 }, () => ({})));
    const out = JSON.stringify(block, (_k, v) => (Buffer.isBuffer(v) ? v.toString('hex') : v));
    expect(fake.hidden().length).toBeGreaterThan(10);
    for (const who of fake.hidden()) for (const word of [who.name, who.username, who.id]) if (word) expect(out).not.toContain(word);
  });

  it('leaves out service messages and empty ones, which take a place', async () => {
    const { fake, block } = await read([{ holds: 'service' }, {}, { holds: 'empty' }, {}]);
    expect(block.comments.map((c) => c.place)).toEqual([4, 2]);
    expect(block.lastId).toBe(fake.threadIds('harbour', 7)[0]);
    expect(block.count).toBe(4);
  });

  it.each([1, 2])('waits as long as Telegram says (request %i)', async (request) => {
    const fake = createFakeTelegram();
    fake.failRequest(request, 'FLOOD_WAIT_55');
    // Not the date: the limiter remembers when it last asked, also for the next test.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const asked = read([{}], fake).catch((e) => e);
    await vi.advanceTimersByTimeAsync(70_000);
    expect((await asked).block?.count).toBe(1);
  });

  it('takes of the module that talks to Telegram only what reads', () => {
    const folder = path.join(import.meta.dirname, '../../src/server/comments');
    const taken = fs.readdirSync(folder).flatMap((file) => {
      const imports = fs.readFileSync(path.join(folder, file), 'utf8').matchAll(/import ([^;]*?) from '\.\.\/telegram\.js'/g);
      return [...imports].flatMap(([, names]) => names!.replace(/[{}]/g, '').split(',').map((name) => name.trim()));
    });
    expect(taken.sort()).toEqual(['TelegramError', 'getReplies', 'resolveChannel', 'status', 'type TgChannel']);
  });

  it.each([
    ['MSG_ID_INVALID', 'no_thread'],
    ['CHANNEL_PRIVATE', 'private'],
    ['CHANNEL_INVALID', 'channel_gone'],
    ['PEER_ID_INVALID', 'channel_gone'],
    ['AUTH_KEY_UNREGISTERED', 'login'],
    ['SESSION_REVOKED', 'login'],
    ['AUTH_KEY_DUPLICATED', 'login'],
    ['FLOOD_WAIT_900', 'flood'],
    ['CONNECTION', 'connection'],
    ['SOMETHING_NEW', 'other'],
  ])("says what %s means in the app's own words", async (code, kind) => {
    const fake = createFakeTelegram();
    fake.failRequest(2, code);
    const err = await read([{}], fake).catch((e) => e);
    const { CommentsError } = await import('../../src/server/comments/port.js');
    expect(err).toBeInstanceOf(CommentsError);
    expect(err.kind).toBe(kind);
    for (const who of fake.hidden()) for (const word of [who.name, who.username, who.id]) if (word) expect(`${err.message} ${JSON.stringify(err)} ${err.stack}`).not.toContain(word);
    expect(err.cause).toBeUndefined();
  });

  it('takes words that are no code of Telegram for a lost connection, also when they end like one', async () => {
    const fake = createFakeTelegram();
    fake.failRequest(2, 'no answer from DC 2');
    const err = await read([{}], fake).catch((e) => e);
    expect(err.kind).toBe('connection');
  });

  it('says of an answer it can’t read only that it is another failure', async () => {
    const fake = createFakeTelegram();
    fake.addChannel({ username: 'harbour', tgId: '100', title: 'Harbour' });
    fake.addThread('harbour', 7, { comments: [{ sender: 'person' }] });
    off.push(fake.install());
    const { mtprotoComments } = await import('../../src/server/comments/mtproto.js');
    const port = mtprotoComments(() => {
      throw new Error('Jane Doe');
    });
    const err = await port.readBlock(await port.findChannel('harbour'), 7, { offsetId: 0, addOffset: 0, limit: 100 }).catch((e) => e);
    expect(err).toMatchObject({ kind: 'other', message: 'Telegram: other' });
    expect(err.cause).toBeUndefined();
  });

  it.each([
    ['USERNAME_NOT_OCCUPIED', 'not_found'],
    ['CHANNEL_PRIVATE', 'private'],
    ['CONNECTION', 'connection'],
    ['FLOOD_WAIT_900', 'flood'],
    ['SESSION_EXPIRED', 'login'],
  ])('says the same of %s when it finds the channel', async (code, kind) => {
    const fake = createFakeTelegram();
    fake.failRequest(1, code);
    const err = await read([{}], fake).catch((e) => e);
    expect(err.kind).toBe(kind);
    for (const who of fake.hidden()) for (const word of [who.name, who.username, who.id]) if (word) expect(`${err.message} ${err.stack}`).not.toContain(word);
  });
});
