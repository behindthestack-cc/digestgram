/** The key of a post across collections: its channel and message number. */
export const keyOf = (channelTgId: string, msgId: number): string => `${channelTgId}:${msgId}`;
