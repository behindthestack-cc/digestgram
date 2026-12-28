// The three numbers of a project that the user types, with their ranges and what is said about a
// refused one (#260). The server's schema, the project's page and the wizard go by these.

export const NUMBER_SETTINGS = {
  postsPerChannel: { label: 'Posts per channel', min: 10, max: 400 },
  maxChannelsTotal: { label: 'Max channels', min: 1, max: 300 },
  maxSimilarPerChannel: { label: 'Similar per channel', min: 1, max: 50 },
} as const;

export type NumberSetting = keyof typeof NUMBER_SETTINGS;

/** Such as “Max channels: from 1 to 300.”; `whole` where the number has decimals. */
export function rangeSentence(setting: NumberSetting, whole = false): string {
  const { label, min, max } = NUMBER_SETTINGS[setting];
  return `${label}: ${whole ? 'a whole number ' : ''}from ${min} to ${max}.`;
}

/** The setting that such a sentence is about; undefined for any other message. */
export function settingOfSentence(message: string): NumberSetting | undefined {
  return (Object.keys(NUMBER_SETTINGS) as NumberSetting[]).find((s) => message === rangeSentence(s) || message === rangeSentence(s, true));
}
