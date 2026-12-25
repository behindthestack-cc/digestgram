// The adapter of the port over the MTProto client. It turns Telegram's raw answer, names and all,
// into the app's own comments: an account number, a name or a raw object never leaves this file.

import { getReplies, resolveChannel, TelegramError, WITH_ITS_OWN_WAITING_MS, type TgChannel } from '../telegram.js';
import { CommentsError, type ChannelHandle, type CommentBlock, type CommentsFailure, type CommentsPort, type FetchedComment, type Sender } from './port.js';

export type HashOfSender = (kind: 'user' | 'channel', id: string) => Buffer;

/* eslint-disable @typescript-eslint/no-explicit-any */

const LOGIN = ['AUTH_KEY_UNREGISTERED', 'AUTH_KEY_DUPLICATED', 'AUTH_KEY_INVALID', 'SESSION_REVOKED', 'SESSION_EXPIRED', 'USER_DEACTIVATED', 'USER_DEACTIVATED_BAN'];
const CODES: Record<string, CommentsFailure> = {
  MSG_ID_INVALID: 'no_thread',
  CHANNEL_PRIVATE: 'private',
  CHANNEL_INVALID: 'channel_gone',
  PEER_ID_INVALID: 'channel_gone',
  TOPIC_ID_INVALID: 'channel_gone',
  USERNAME_NOT_OCCUPIED: 'not_found',
  USERNAME_INVALID: 'not_found',
  NOT_A_CHANNEL: 'not_found',
  BAD_USERNAME: 'not_found',
};

/** What the library says, without a code: nobody holds this public name, or it takes it for none (four letters). */
const NOBODY_HOLDS_IT = /^No user has /;
const NOT_A_NAME = /^Cannot find any entity /;

/**
 * An error becomes one of our kinds, by the library's code. One without a code is taken as a
 * connection that was lost, and one with a code that has no kind here as 'other'.
 */
function failureOf(err: any): CommentsError {
  const code: unknown = err instanceof TelegramError ? err.code : err?.errorMessage;
  if (typeof err?.seconds === 'number' || code === 'FLOOD_WAIT' || (typeof code === 'string' && code.startsWith('FLOOD_WAIT'))) return new CommentsError('flood');
  if (typeof code !== 'string' || code === 'TIMEOUT' || code === 'NO_CREDENTIALS') return new CommentsError(code === 'NO_CREDENTIALS' ? 'login' : 'connection');
  if (NOBODY_HOLDS_IT.test(code)) return new CommentsError('not_found');
  if (NOT_A_NAME.test(code)) return new CommentsError('other');
  if (LOGIN.includes(code)) return new CommentsError('login');
  if (Object.hasOwn(CODES, code)) return new CommentsError(CODES[code]!);
  // The words of an error that isn't the library's end up as the code of a TelegramError.
  return new CommentsError(/^[A-Z0-9_]+$/.test(code) ? 'other' : 'connection');
}

const channels = new WeakMap<ChannelHandle, TgChannel>();

function senderOf(message: any, users: Map<string, any>, channelId: string, hash: HashOfSender): Sender {
  const from = message.fromId;
  // No sender at all is an anonymous admin of the group, and so is the group itself.
  if (!from) return { kind: 'admin' };
  if (from.className === 'PeerChannel') {
    const id = String(from.channelId);
    if (id === String(message.peerId?.channelId)) return { kind: 'admin' };
    return id === channelId ? { kind: 'channel' } : { kind: 'commenter', hash: hash('channel', id) };
  }
  const id = String(from.userId);
  return users.get(id)?.bot ? { kind: 'bot' } : { kind: 'commenter', hash: hash('user', id) };
}

function blockOf(answer: any, addOffset: number, channelId: string, hash: HashOfSender): CommentBlock {
  const messages: any[] = answer.messages ?? [];
  const users = new Map<string, any>((answer.users ?? []).map((u: any) => [String(u.id), u]));
  const rank = Number(answer.offsetIdOffset ?? 0);
  // Where the answer begins, if Telegram honoured the jump.
  const start = rank + addOffset;
  const count = Number(answer.count ?? start + messages.length);
  const comments = messages.flatMap((message, i): FetchedComment[] => {
    // A service message or an empty one takes a place and is no comment.
    if (message.className !== 'Message') return [];
    const replyTo = message.replyTo;
    return [
      {
        msgId: Number(message.id),
        date: Number(message.date),
        text: String(message.message ?? ''),
        reactions: (message.reactions?.results ?? []).reduce((sum: number, r: any) => sum + Number(r.count), 0),
        // Only an answer to a comment names the post's copy beside it.
        replyTo: replyTo?.replyToTopId ? Number(replyTo.replyToMsgId) : null,
        place: count - start - i,
        sender: senderOf(message, users, channelId, hash),
      },
    ];
  });
  const lastId = messages.length > 0 ? Number(messages.at(-1).id) : null;
  return { count, comments, offsetRank: rank, length: messages.length, lastId, older: lastId !== null && start + messages.length < count };
}

/** The port over the account's own client; `hash` turns an account into what is stored of it. */
export function mtprotoComments(hash: HashOfSender): CommentsPort {
  return {
    async findChannel(username) {
      let channel: TgChannel;
      try {
        channel = await resolveChannel(username, WITH_ITS_OWN_WAITING_MS);
      } catch (err) {
        throw failureOf(err);
      }
      const handle: ChannelHandle = { tgId: channel.tgId };
      channels.set(handle, channel);
      return handle;
    },
    async readBlock(handle, postId, window) {
      const channel = channels.get(handle)!;
      let answer: unknown;
      try {
        answer = await getReplies(channel, postId, window);
      } catch (err) {
        throw failureOf(err);
      }
      try {
        return blockOf(answer, window.addOffset, channel.tgId, hash);
      } catch {
        throw new CommentsError('other');
      }
    },
  };
}
