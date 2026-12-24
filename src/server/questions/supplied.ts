// The prompts that come with the app (#111). They are code and are never written into the database.
// Each has a wording number: raise it when its wording changes, tests/suppliedPrompts.test.ts notices.
// A supplied question is known by its text (snapshotFor.ts): copies and results keep the text they were made
// with, so a question that is reworded has to stay known there.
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

const LIST_VALUES = 'Write a value from a list exactly as it stands in the list, never translated.';

const positions: Supplied = {
  id: 'positions',
  name: 'Who holds which position',
  description: 'Who stands where, on what, how firmly, and whether they say it themselves or others say it about them.',
  wording: 2,
  values: {
    question: 'Who holds which position, and towards what?',
    columns: [
      {
        name: 'who',
        description: 'The person, group or organisation whose position it is, as the post names them, not the one who tells of it. The channel, when the post gives its own view.',
        type: 'text',
        values: [],
      },
      { name: 'position', description:
          'What “who” holds, wants or opposes, in a few words, as far as this post says it. An act, such as an attack, is no position; what its author wants by it is one, if the post says it.', type: 'text', values: [] },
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
          '“says it”: the holder speaks, in a post of their own or in a sentence quoted from them, also as a headline “Name: sentence”. “reported by others”: somebody else tells the position in their own words, as a channel does when it paraphrases. “claimed by an opponent”: the one who tells it is against the holder, also when they quote them.',
        type: 'list',
        values: ['says it', 'reported by others', 'claimed by an opponent'],
      },
    ],
    instructions: {
      reader: lines(
        DEFAULT_INSTRUCTIONS,
        'For every position, look at who tells of it. Where one person passes on what another wants, the position is the other’s, and the one who passes it on is the one who tells of it.',
        'If the post doesn’t show whether the one who tells of it is against the holder, it is “reported by others”.',
        'Irony and mockery are not positions as they literally read: note what is plainly meant, or nothing.',
        LIST_VALUES,
      ),
      reconciler: lines(
        RECONCILER_INSTRUCTIONS,
        'Only what is marked “says it” is the holder’s own statement. Tell every other position as reported or claimed, and by whom where the findings show it. What only an opponent claims stays the opponent’s claim, however many channels repeat it.',
      ),
    },
  },
};

const timeline: Supplied = {
  id: 'timeline',
  name: 'Timeline of events',
  description: 'What happened, when and where, and who says so, in the order of the events.',
  wording: 2,
  values: {
    question: 'What happened, when and where, and who says so?',
    columns: [
      { name: 'what happened', description:
          'The event in one short sentence, only as far as the post says it happened or will. An opinion, analysis, demand or forecast is no event; an announced or called-off event is one.', type: 'text', values: [] },
      {
        name: 'when',
        description:
          'When the event happened or is to happen according to the post, never just the day the post was written; empty when the post says no time. Write the day first, as YYYY-MM-DD, then the post’s words in brackets. Count “today” or “on Monday” from the post’s “date” (UTC). A day without a year is the one nearest to the post’s “date”. Convert days of the Iranian calendar. What gives no exact day (“last week”, “at 14:30”) or is of a third calendar stays in the post’s words, then “(post of YYYY-MM-DD)”.',
        type: 'text',
        values: [],
      },
      { name: 'where', description: 'The place where the event happened or is to happen, as the post names it: never a source, a page or a newspaper. Empty when it names no place.', type: 'text', values: [] },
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
        'Every event is a finding of its own. Say in “what happened” when one is only announced or was called off.',
      ),
      reconciler: lines(
        RECONCILER_INSTRUCTIONS,
        'Tell the events in the order they happened, by their “when”, and name the day of each. The days given with findings and groups are the days of the posts, not of the events.',
        'Findings that tell of the same event at the same time and place say the same, also when they were posted on different days.',
        'Where sources disagree about what happened, when or where, keep them apart and say who says which.',
        'An event that is only announced has not happened: tell it as announced, and say so when a later post has it called off, moved or carried out.',
        'Put events without a time last and say that no time is given.',
      ),
    },
  },
};

export const SUPPLIED: readonly Supplied[] = [positions, timeline];
