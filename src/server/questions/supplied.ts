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
  wording: 1,
  values: {
    question: 'Who holds which position, and towards what?',
    columns: [
      {
        name: 'who',
        description: 'The person, group or organisation whose position it is, as the post names them, not the one who tells of it. The channel, when the post gives its own view.',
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
          '“says it”: the holder speaks, in a post of their own or quoted word for word. “reported by others”: somebody else tells the position in their own words. “claimed by an opponent”: the one who tells it is against the holder, also when they quote them.',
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
        'Findings that differ in “who says it” do not say the same: never put them in one group. The sentence of a group says when its position is reported or claimed.',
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
        description: 'When the event happened or is to happen according to the post, never just the day the post was written; empty when the post says no time.',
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
        'Every event is a finding of its own. One that is only announced, or was called off, is an event too: say so in “what happened”.',
        'Write a day in “when” as YYYY-MM-DD. Each post carries the time it was written in “date” (UTC): work out “today”, “yesterday”, “on Monday” or a day without a year from it, and put the post’s own words in brackets after the day.',
        'What gives no exact day, such as “last week” or “at 14:30”, and a date of another calendar stay in the post’s words, with “(post of YYYY-MM-DD)” after them.',
      ),
      reconciler: lines(
        RECONCILER_INSTRUCTIONS,
        'Tell the events in the order they happened, by their “when”. The days given with findings and groups are the days of the posts, not of the events.',
        'Findings that tell of the same event at the same time and place say the same, also when they were posted on different days. The sentence of a group names the day of the event.',
        'Where sources disagree about what happened, when or where, keep them apart and say who says which.',
        'An event that is only announced has not happened: tell it as announced, and say so when a later post has it called off, moved or carried out.',
        'Put events without a time last and say that no time is given.',
      ),
    },
  },
};

export const SUPPLIED: readonly Supplied[] = [positions, timeline];
