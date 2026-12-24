import { describe, expect, it } from 'vitest';
import { PART_POSTS } from '../src/server/readers/limits.js';
import { READER_TEMPERATURE, READER_WORDING } from '../src/server/questions/prompt.js';
import { SUPPLIED } from '../src/server/questions/supplied.js';
import { requestsFor } from '../src/server/questions/task.js';
import { recorded, type QuestionSnapshot } from '../src/server/snapshot.js';
import type { Column } from '../src/shared/questions.js';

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

  it('to write free text values in the answer language', () => {
    expect(system).toContain('Only my own instructions.');
    expect(system).toContain('Write every free text value in the answer language, whatever the language of the post.');
  });

  it('how to write a name from another alphabet', () => {
    expect(system).toContain(
      'Write a name as usual in the answer language. If the post writes it in another alphabet, add the post’s spelling in brackets, such as “Moscow (Москва)” in an English answer.',
    );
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
    expect(columns['who says it']).toContain('quoted from them, also as a headline “Name: sentence”');
    expect(columns['who says it']).toContain('as a channel does when it paraphrases');
    expect(columns['who says it']).toContain('the one who tells it is against the holder, also when they quote them');
  });

  it('that an act is no position', () => {
    expect(columns.position).toContain('An act, such as an attack, is no position; what its author wants by it is one, if the post says it.');
  });
});

describe('“Timeline of events”, also with other instructions, tells the reader', () => {
  const columns = columnsAsked('timeline');

  it('that an opinion, analysis, demand or forecast is no event, an announced event is', () => {
    expect(columns['what happened']).toContain('An opinion, analysis, demand or forecast is no event; an announced or called-off event is one.');
  });

  it('that “where” is the place of the event', () => {
    expect(columns.where).toContain('never a source, a page or a newspaper');
  });

  it('how to write “when”', () => {
    expect(columns.when).toContain('Write the day first, as YYYY-MM-DD, then the post’s words in brackets.');
    expect(columns.when).toContain('Convert days of the Iranian calendar.');
    expect(columns.when).toContain('A day without a year is the one nearest to the post’s “date”');
  });
});
