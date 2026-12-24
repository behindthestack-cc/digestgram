// The prompts that come with the app (#111). They are code and are never written into the database.
// Each has a wording number: raise it when its wording changes, tests/suppliedPrompts.test.ts notices.
// The digest (#112) and the reaction in the comments (step 5) join this list later.

import type { PromptValues } from '../../shared/prompts.js';
import { DEFAULT_INSTRUCTIONS } from './prompt.js';
import { DEFAULT_INSTRUCTIONS as RECONCILER_INSTRUCTIONS } from '../reconciler/prompt.js';

export interface Supplied {
  id: string;
  name: string;
  /** One sentence. */
  description: string;
  wording: number;
  values: PromptValues;
}

const lines = (...all: string[]): string => all.join('\n');

const LIST_VALUES = 'Write a value from a list exactly as it stands in the list, in English, whatever the answer language is.';

const positions: Supplied = {
  id: 'positions',
  name: 'Who holds which position',
  description: 'Who stands where, on what, how firmly, and whether they say it themselves or others say it about them.',
  wording: 1,
  values: {
    question: 'Who holds which position, and towards what?',
    columns: [
      {
        name: 'who',
        description: 'The person, group or organisation whose position it is, as the post names them; not the one who tells of it.',
        type: 'text',
        values: [],
      },
      { name: 'position', description: 'What “who” holds, wants or opposes, in a few words, as far as this post says it.', type: 'text', values: [] },
      { name: 'towards what', description: 'The plan, person, event or question the position is about.', type: 'text', values: [] },
      {
        name: 'how firmly',
        description: '“firmly” when stated without conditions; “with reservations” when hedged, conditional or undecided.',
        type: 'list',
        values: ['firmly', 'with reservations'],
      },
      {
        name: 'who says it',
        description:
          '“says it”: the holder’s own words or own statement. “reported by others”: someone not against the holder tells their position. “claimed by an opponent”: someone against the holder says what they think or want.',
        type: 'list',
        values: ['says it', 'reported by others', 'claimed by an opponent'],
      },
    ],
    instructions: {
      reader: lines(
        DEFAULT_INSTRUCTIONS,
        'Before you note a position, look at whose words the post gives. What an opponent says somebody wants is not that somebody’s position: mark it “claimed by an opponent”. A report of somebody’s position is “reported by others”; only their own words or statement are “says it”.',
        LIST_VALUES,
      ),
      reconciler: lines(
        RECONCILER_INSTRUCTIONS,
        'Say who holds which position and towards what.',
        'Never state a position marked “reported by others” or “claimed by an opponent” as the holder’s own: say who reports or claims it. What only an opponent claims stays the opponent’s claim, however many channels repeat it.',
        'Findings that differ in “who says it” do not say the same: do not put them in one group.',
      ),
    },
  },
};

const timeline: Supplied = {
  id: 'timeline',
  name: 'Timeline of events',
  description: 'What happened, when and where, and who says so, in the order of the events.',
  wording: 1,
  values: {
    question: 'What happened, when and where, and who says so?',
    columns: [
      { name: 'what happened', description: 'The event in one short sentence, only as far as the post says it happened or will.', type: 'text', values: [] },
      {
        name: 'when',
        description: 'When the event happened according to the post, not when the post was written; empty when the post says no time.',
        type: 'text',
        values: [],
      },
      { name: 'where', description: 'The place the post names for the event; empty when it names none.', type: 'text', values: [] },
      {
        name: 'who says so',
        description: 'Whose account it is: a person, authority or witness the post names, or the channel itself when it names none.',
        type: 'text',
        values: [],
      },
    ],
    instructions: {
      reader: lines(
        DEFAULT_INSTRUCTIONS,
        'Every event is a finding of its own.',
        'Each post carries the day it was written in “date” (UTC). For “yesterday”, “on Monday” and the like, work the day out from it and write it in “when” as YYYY-MM-DD, with the post’s own words in brackets. A rough time such as “last week” stays in the post’s words, with “(post of YYYY-MM-DD)” after it.',
        'If the post says no time, leave “when” empty. Never put the date of the post in its place.',
      ),
      reconciler: lines(
        RECONCILER_INSTRUCTIONS,
        'Tell the events in the order they happened, by their “when”. The day given with a finding is the day it was posted, not the day of the event.',
        'Put events without a time last and say that no time is given.',
        'Where sources disagree about what happened, when or where, say so and say who says which.',
      ),
    },
  },
};

export const SUPPLIED: readonly Supplied[] = [positions, timeline];
