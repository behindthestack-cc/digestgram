import { describe, expect, it } from 'vitest';
import { PART_POSTS } from '../../src/server/readers/limits.js';
import { READER_TEMPERATURE, READER_WORDING } from '../../src/server/questions/prompt.js';
import { SUPPLIED } from '../../src/server/questions/supplied.js';
import { requestsFor } from '../../src/server/questions/task.js';
import { recorded, type QuestionSnapshot } from '../../src/server/snapshot.js';
import { MAX_COLUMN_DESCRIPTION, type Column } from '../../src/shared/questions.js';

/**
 * The rules that the first real run of the supplied prompts asked for (#131). They are in what code
 * adds to every request, or in the descriptions of the columns, so that they reach a reader also when
 * the user wrote the instructions.
 */

function asked(columns: Column[]): { system: string; user: string } {
  const snapshot: QuestionSnapshot = {
    version: 3,
    kind: 'question',
    question: recorded('Q'),
    instructions: recorded('Only my own instructions.'),
    columns: recorded(columns),
    language: recorded('English'),
    reasoningEffort: recorded('low'),
    temperature: recorded(READER_TEMPERATURE),
    models: { reader: recorded('m'), reconciler: recorded('r') },
    limits: { partChars: recorded(40_000), partPosts: recorded(PART_POSTS) },
    wording: recorded(READER_WORDING),
    reconciler: {
      instructions: recorded('i'),
      ownModel: recorded(false),
      temperature: recorded(0.2),
      reasoningEffort: recorded('low'),
      inputChars: recorded(60_000),
      maxTokens: recorded(16_000),
      nearDistance: recorded(14),
      wording: recorded(1),
    },
  };
  const post = { postId: 1, channelTgId: '1', msgId: 1, channel: 'C', date: 1_700_000_000, text: 'text' };
  return JSON.parse(JSON.stringify(requestsFor(snapshot, [post])[0])) as { system: string; user: string };
}

describe('every reader, whatever the question and the instructions, is told', () => {
  const { system } = asked([{ name: 'A', description: 'a', type: 'text', values: [] }]);

  it('to write free text values in the answer language, and a name from another alphabet in both spellings', () => {
    expect(system).toContain('Only my own instructions.');
    expect(system).toContain(
      'Write every free text value in the answer language, whatever the language of the post, unless its column asks for the post’s own words. A name that the post writes in another alphabet always gets both spellings: the usual one in the answer language, then the post’s own in brackets, such as “Moscow (Москва)” in an English answer.',
    );
  });

  it('to write a value of a list as it stands in the list', () => {
    expect(system).toContain('use one of them exactly as it stands in the list, never translated');
  });

  it('that the quote alone must show what the row says', () => {
    expect(system).toContain('The quote alone must show what the row says: a line with only a name or a title isn’t enough.');
  });

  it('to keep every negation in the translation', () => {
    expect(system).toContain('Keep every negation, also one at the very end of a long sentence.');
  });
});

/** What a supplied prompt's columns say to a reader, by the column's name. */
function columnsAsked(id: string): Record<string, string> {
  const prompt = SUPPLIED.find((p) => p.id === id)!;
  const { user } = asked(prompt.values.columns);
  const sent = (JSON.parse(user) as { columns: { name: string; description: string }[] }).columns;
  return Object.fromEntries(sent.map((c) => [c.name, c.description]));
}

describe('“Who holds which position”, also with other instructions, tells the reader', () => {
  const columns = columnsAsked('positions');

  it('that “Name: sentence” and a quoted sentence are “says it”, a paraphrase is not', () => {
    expect(columns['who says it']).toContain('quoted from them; a headline “Name: sentence” quotes the one it names');
    expect(columns['who says it']).toContain('somebody else, such as the channel, tells the position in their own words');
  });

  it('that only an opponent the post shows makes a claim, and nothing else against “Name: sentence”', () => {
    expect(columns['who says it']).toContain('the post shows that the one who tells it is against the holder, even when they quote the holder');
    // Most posts don’t show it. A rule that takes those as “reported by others” would take quoted headlines so too.
    expect(SUPPLIED[0]!.values.instructions!.reader).not.toContain('reported by others');
  });

  it('that an act is no position', () => {
    expect(columns.position).toContain('An act alone, such as an attack, gives no finding; if the post says what “who” wants by it, that is the position.');
  });
});

describe('“Timeline of events”, also with other instructions, tells the reader', () => {
  const columns = columnsAsked('timeline');

  it('that an opinion, analysis, demand or forecast is no event, an announced event is', () => {
    expect(columns['what happened']).toContain('An opinion, analysis, demand or forecast is no event and gives no finding; an event that is announced or called off does.');
  });

  it('that “where” is the place of the event', () => {
    expect(columns.where).toContain('never a source, a page or a newspaper');
  });

  it('how to write “when”', () => {
    expect(columns.when).toContain('Write the day first, as YYYY-MM-DD, then the post’s own words in brackets.');
    expect(columns.when).toContain('Convert days of the Iranian calendar.');
    expect(columns.when).toContain('never just the day of the post');
    expect(columns.when).toContain('Count “yesterday” or “on Monday” from the post’s “date” (UTC); a day without a year is the last such day before the post for what has happened, and the next one for what is still to come.');
    expect(columns.when).toContain(
      'For a time without an exact day (“last week”, “at 14:30”) or of another calendar, write it in the answer language, then the post’s own words in brackets, then “(post of YYYY-MM-DD)”.',
    );
  });

  it('with room for a few more words in a copy', () => {
    for (const { values } of SUPPLIED) {
      for (const { description } of values.columns) expect(description.length).toBeLessThanOrEqual(MAX_COLUMN_DESCRIPTION - 30);
    }
  });
});
