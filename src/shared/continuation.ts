// What can be done with a digest that wasn't written because its job was stopped (#181).

import type { Id } from './types.js';
import type { CostRange } from './questionForm.js';

/**
 * Empty where nothing is offered. `runId`: the run that continues it is there already.
 * `refreshId`: it is a step of a refresh, which is gone on with there. The costs are those of what is left.
 */
export type Continuation = Partial<CostRange> & { runId?: Id; refreshId?: Id };
