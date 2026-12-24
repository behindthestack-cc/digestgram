import { createRequire } from 'node:module';
import bigInt from 'big-integer';
import { afterEach, describe, expect, it } from 'vitest';
import { telegramClientOptions } from '../src/server/telegram.js';
import { captureOutput } from './helpers/privacyOracle.js';

/** Telegram's library writes to the console by itself. Nothing of what people wrote may be in it (#119). */

const require = createRequire(import.meta.url);
/* eslint-disable @typescript-eslint/no-explicit-any */
const { Api } = require('telegram') as any;
const { MTProtoSender } = require('telegram/network') as any;
const { Logger } = require('telegram/extensions') as any;
const { TypeNotFoundError } = require('telegram/errors') as any;

let output: ReturnType<typeof captureOutput>;
afterEach(() => output.stop());

const body = new Api.contacts.Found({
  myResults: [], results: [], chats: [],
  users: [new Api.User({ id: bigInt(6_100_000_001), firstName: 'Zorvex', lastName: 'Quillan', username: 'zorvex_q' })],
}).getBytes();

/** An answer to a request that was asked again after the connection was lost, and that nobody waits for any more. */
function answerNobodyWaitsFor(logger: unknown): string {
  output = captureOutput({ quiet: true });
  const sender = new MTProtoSender(undefined, { logger, dcId: 2, retries: 1, delay: 1, client: {} });
  sender._handleRPCResult({ obj: { reqMsgId: bigInt(1), body } });
  output.stop();
  return output.text();
}

describe('the log of Telegram’s library', () => {
  const log = () => telegramClientOptions().baseLogger;

  it('would repeat a whole answer, and ours leaves it out', () => {
    expect(answerNobodyWaitsFor(new Logger())).toContain('Zorvex');
    expect(answerNobodyWaitsFor(log())).not.toMatch(/zorvex|quillan/i);
  });

  it('leaves out bytes that could not be read, names of accounts and whole errors', () => {
    output = captureOutput({ quiet: true });
    const ours = log();
    const err = new TypeNotFoundError(7, body);
    ours.info(`Type ${err.invalidConstructorId} not found, remaining data ${err.remaining}`);
    ours.info('Signed in successfully as Zorvex Quillan');
    ours.warn('Security error while unpacking a received message: Error: Zorvex');
    ours.error('Something new about Zorvex');
    // Before it writes a whole error to the console itself, the library asks for this.
    for (const level of ['error', 'warn', 'info', 'debug']) expect(ours.canSend(level)).toBe(false);
    output.stop();
    expect(output.text()).toBe('');
  });

  it('still says how the connection is', () => {
    output = captureOutput({ quiet: true });
    const ours = log();
    ours.info('Connection to 127.0.0.1:80/TCPFull complete!');
    ours.warn('Connection closed while receiving data');
    ours.info('Sleeping for 12s on flood wait (Caused by messages.GetReplies)');
    output.stop();
    for (const words of ['complete!', 'closed while', 'Sleeping for 12s']) expect(output.text()).toContain(words);
  });
});
