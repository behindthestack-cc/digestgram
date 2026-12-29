// The prompts that come with the app (#111). They are code and are never written into the database.
// Each has a wording number: raise it when its wording changes, tests/questions/suppliedPrompts.test.ts notices.
// A supplied question is known by its text (snapshotFor.ts): copies and results keep the text they were made
// with, so a question that is reworded has to stay known there.
// The digest is supplied too but asks no question, so it isn't in this list: shared/digestLength.ts, SUPPLIED_DIGEST.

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
  /** Its question is about comments, so it is meant to be asked with a comment set. */
  needsComments?: true;
}

const lines = (...all: string[]): string => all.join('\n');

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
        description: 'The person, group or organisation whose position it is, not the one who tells of it. The channel, when the post gives its own view.',
        type: 'text',
        values: [],
      },
      {
        name: 'position',
        description:
          'What “who” holds, wants or opposes, in a few words, as far as this post says it. An act alone, such as an attack, gives no finding; if the post says what “who” wants by it, that is the position.',
        type: 'text',
        values: [],
      },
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
          '“says it”: the holder speaks, in a post of their own or in a sentence quoted from them; a headline “Name: sentence” quotes the one it names. “reported by others”: somebody else, such as the channel, tells the position in their own words. “claimed by an opponent”: the post shows that the one who tells it is against the holder, even when they quote the holder.',
        type: 'list',
        values: ['says it', 'reported by others', 'claimed by an opponent'],
      },
    ],
    instructions: {
      reader: lines(
        DEFAULT_INSTRUCTIONS,
        'For every position, look at who tells of it. Where one person passes on what another wants, the position is the other’s, and the one who passes it on is the one who tells of it.',
        'Irony and mockery are not positions as they literally read: note what is plainly meant, or nothing.',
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
      {
        name: 'what happened',
        description:
          'The event in one short sentence, only as far as the post says it happened or will. An opinion, analysis, demand or forecast is no event and gives no finding; an event that is announced or called off does.',
        type: 'text',
        values: [],
      },
      {
        name: 'when',
        description:
          'When the event happened or is to happen, never just the day of the post; empty when the post says no time. Write the day first, as YYYY-MM-DD, then the post’s own words in brackets. Convert days of the Iranian calendar. Count “yesterday” or “on Monday” from the post’s “date” (UTC); a day without a year is the last such day before the post for what has happened, and the next one for what is still to come. For a time without an exact day (“last week”, “at 14:30”) or of another calendar, write it in the answer language, then the post’s own words in brackets, then “(post of YYYY-MM-DD)”.',
        type: 'text',
        values: [],
      },
      {
        name: 'where',
        description: 'The place where the event happened or is to happen, never a source, a page or a newspaper; empty when the post names no place.',
        type: 'text',
        values: [],
      },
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

const reaction: Supplied = {
  id: 'reaction',
  name: 'Reaction in the comments',
  description: 'What the commenters under the posts react to: whom or what each comment is aimed at, with which argument and in what tone.',
  wording: 1,
  needsComments: true,
  values: {
    question: 'How do the commenters under these posts react, to whom or what, and with which arguments?',
    columns: [
      {
        name: 'aimed at',
        description:
          'Whom or what the comment speaks to: the post or what it reports, such as its claim, plan or event; another comment or a commenter, such as a reply that argues with it; or something else, such as somebody a side discussion is about.',
        type: 'list',
        values: ['the post or what it reports', 'another comment or commenter', 'something else'],
      },
      { name: 'target', description: 'Whom or what the comment is about: the channel, a person or group, a plan, an event or another comment.', type: 'text', values: [] },
      { name: 'argument', description: 'The reason it gives, in a few words; empty when it gives none.', type: 'text', values: [] },
      { name: 'tone', description: 'How it is said.', type: 'list', values: ['factual', 'angry', 'mocking', 'warm'] },
    ],
    instructions: {
      reader: lines(
        DEFAULT_INSTRUCTIONS,
        'Note findings from the comments alone, and none from the text of a post: it is there so that its comments are understood.',
        'Read each comment with its post and with the comment it answers: “exactly right” agrees with the comment it answers, not with the post, and is aimed at what that one is aimed at.',
        'Irony and mockery are common, such as praise that is meant as blame: note what is plainly meant, or nothing.',
        'A comment that gives no argument, such as a greeting, an emoji or a bare insult, gives no finding unless the question asks for reactions of that kind.',
      ),
      reconciler: lines(
        RECONCILER_INSTRUCTIONS,
        'Speak of the commenters under these posts and of their comments, never of the public, of people or of readers in general.',
        'Tell apart what they say about the post’s claim from what they say about each other.',
        'Say how many of the comments with findings were aimed at another comment or commenter and how many at something else than the post, each as “commentCounts” counts it under “aimed at”.',
      ),
    },
  },
};

export const SUPPLIED: readonly Supplied[] = [positions, timeline, reaction];
