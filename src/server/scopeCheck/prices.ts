// The prices a scope check is worked out with.

import { getConfig } from '../config.js';
import * as db from '../db.js';
import { defaultReader } from '../questions/snapshotFor.js';
import { jevPrice, priceOf, type Price } from '../selections/estimate.js';
import type { Id } from '../../shared/types.js';
import { scopeValues } from './values.js';

/** Jev's price, that of the model that suggests the search words and that of the selection's stronger model. */
export function scopePrices(selectionId: Id): Promise<[Price | null, Price | null, Price | null]> {
  const selection = db.selectionRecord(selectionId);
  const reader = selection && scopeValues(selection.projectId).reader;
  return Promise.all([jevPrice(getConfig().jev.model), priceOf(defaultReader(), 'chat'), reader ? priceOf(reader.model, 'chat') : null]);
}
