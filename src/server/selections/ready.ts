// The closing sentence of a run that ends with a selection made of the posts it read.

import type { RunStatsView } from '../runs.js';

export const selectionReady = ({ funnel }: RunStatsView): string => `Selection ready: ${funnel.postsAfterJev} of ${funnel.postsFetched} posts kept`;
