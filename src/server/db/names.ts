// The names of collections and selections.
//
// A name is no part of a collection or a selection: nothing was read or judged by it, and no
// snapshot holds it. So a finished one can be renamed (ADR 0003 is about the rest, which nothing
// here touches), and these functions don't ask `mustBeBeingMade`.

import type { Id } from '../../shared/types.js';
import { getDb } from '../sqlite.js';

/** Null gives a collection its made name back, which is its date and window. False when there is none. */
export function renameCollection(id: Id, name: string | null): boolean {
  return getDb().prepare('UPDATE collections SET name = ? WHERE id = ?').run(name, id).changes > 0;
}

/** Null gives a selection the name the app made for it, if it made one. False when there is none. */
export function renameSelection(id: Id, name: string | null): boolean {
  return getDb().prepare('UPDATE selections SET name = COALESCE(?, made_name) WHERE id = ?').run(name, id).changes > 0;
}
