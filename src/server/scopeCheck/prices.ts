// The prices a scope check is worked out with.

import { getConfig } from '../config.js';
import { defaultReader } from '../questions/snapshotFor.js';
import { jevPrice, priceOf, type Price } from '../selections/estimate.js';

/** Jev's price, and that of the model that suggests the search words. */
export const scopePrices = (): Promise<[Price | null, Price | null]> => Promise.all([jevPrice(getConfig().jev.model), priceOf(defaultReader(), 'chat')]);
