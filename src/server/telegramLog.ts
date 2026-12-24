// The log of Telegram's library, without what can hold people's names.

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { Logger } = require('telegram/extensions') as any;

/**
 * What the library may write: the state of its connection, with nothing in it but numbers, addresses
 * and the kind of a request. Everything else is left out, because some of it repeats an answer of
 * Telegram as it came: "Received response without parent request: …" does after a lost connection.
 */
const HARMLESS = new RegExp(
  `^(${[
    'Running gramJS version ',
    'Using LAYER ',
    'Connecting to ',
    'Connection to .* complete!$',
    'User is already connected!$',
    'WebSocket connection failed attempt: ',
    'Connection closed while receiving data$',
    'The server closed the connection while sending$',
    'connection closed$',
    'Disconnecting',
    'Not disconnecting ',
    'Started reconnecting$',
    '\\[Reconnect\\] Closing current connection',
    'Handling reconnect!$',
    'Error while trying to reconnect$',
    'Error happened while disconnecting$',
    'Error getting sender to reconnect to$',
    'Unhandled error while receiving data$',
    'Broken authorization key for dc \\d+',
    'Invalid buffer \\d+ for dc \\d+$',
    'System clock is wrong, ',
    'Reconnecting to new data center \\d+$',
    'Phone migrated to \\d+$',
    'Telegram is having internal issues \\w+$',
    'Sleeping for \\d+s on flood wait ',
  ].join('|')})`,
);

export class TelegramLog extends Logger {
  /** The library asks this before it writes a whole error to the console, past its own log. */
  canSend(_level?: string): boolean {
    return false;
  }

  _log(level: string, message: string, color: string): void {
    if (level !== 'debug' && HARMLESS.test(message)) this.log(level, message, color);
  }
}

/** An error of the library, by its code or its kind and never by its words. */
export function kindOfError(err: unknown): string {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  if (typeof code === 'string' && /^[A-Z_]+$/.test(code)) return code;
  return err instanceof Error ? err.constructor.name : typeof err;
}
