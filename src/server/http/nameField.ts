// The name that a request gives to something: a collection, a selection or what is made from them.

import { z } from 'zod';
import { MAX_NAME_LENGTH } from '../../shared/names.js';

const SOMETHING_TO_SEE = /[^\p{C}\p{Z}]/u;

/** A name as it is stored; empty for none, also when it holds only characters that can't be seen, such as joiners. */
export const nameField = z
  .string({ error: 'Send a name; an empty one brings the made name back.' })
  .trim()
  .max(MAX_NAME_LENGTH, `A name has at most ${MAX_NAME_LENGTH} characters.`)
  .transform((name) => (SOMETHING_TO_SEE.test(name) ? name : ''));
