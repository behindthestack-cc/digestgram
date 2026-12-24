/** The settings of the shipped config of release 0.5.0, which shaped what the filter model and the writer got. */
export const OLD_SETTINGS = {
  filterStage: 'auto',
  autoSkipFilterMaxChars: 12000,
  filterBatchPosts: 20,
  maxItemsForWriter: 60,
  writerPostChars: 420,
} as const;
