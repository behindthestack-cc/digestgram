/**
 * Loaded into a server process with `--import`: Telegram is the fake of the comments, with one
 * thread of 250 comments under post 1 of the channel `harbour`. The second page of it is never
 * answered: the process prints "STOPPED_THERE" and waits to be killed.
 */
import { createFakeTelegram } from './fake-comments-telegram.js';

const fake = createFakeTelegram();
fake.addChannel({ username: 'harbour', tgId: '100', title: 'Harbour' });
fake.addThread('harbour', 1, { size: 250 });
fake.addThread('harbour', 2, { size: 3 });
fake.beforeRequest(async (n) => {
  if (n !== 1 || process.env.STOP_IN !== 'comments') return;
  console.log('STOPPED_THERE');
  await new Promise(() => {});
});
fake.install();
