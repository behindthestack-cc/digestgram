import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CountsNote, PostCounts, COUNTS_NOTE, countsMissing } from '../src/client/PostCounts.js';
import type { PostCounts as Counts } from '../src/shared/postCounts.js';

/** The text of the component, without its markup. */
const text = (counts: Counts) =>
  renderToStaticMarkup(<PostCounts {...counts} />)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

describe('the numbers of a post', () => {
  it('shows the comments and each reaction with its count', () => {
    expect(
      text({ comments: 1234, reactions: [{ kind: 'emoji', emoji: '👍', count: 40 }, { kind: 'emoji', emoji: '🔥', count: 1500 }] }),
    ).toBe('1,234 comments 🔥 1,500 👍 40');
    expect(text({ comments: 1, reactions: [] })).toBe('1 comment no reactions');
  });

  it('tells no comments apart from a channel without them', () => {
    expect(text({ comments: 0, reactions: [] })).toContain('0 comments');
    expect(text({ comments: 'none', reactions: [] })).toContain('comments off');
  });

  it('counts custom emoji together and names paid reactions, which have no character of their own', () => {
    expect(
      text({
        comments: 'none',
        reactions: [
          { kind: 'custom', id: '1', count: 3 },
          { kind: 'custom', id: '2', count: 4 },
          { kind: 'paid', count: 9 },
        ],
      }),
    ).toBe('comments off paid ★ 9 custom emoji 7');
  });

  it('shows the eight most given and sums the rest', () => {
    const reactions = Array.from({ length: 11 }, (_, i) => ({ kind: 'emoji' as const, emoji: `e${i}`, count: 100 - i }));
    const shown = text({ comments: 0, reactions });
    expect(shown).toContain('e7 93');
    expect(shown).not.toContain('e8');
    expect(shown).toContain('+3 more 273');
  });

  it('says that the numbers are unknown, never zero', () => {
    expect(text({ comments: 'unknown', reactions: 'unknown' })).toBe('comments and reactions unknown');
    expect(text({ comments: 'unknown', reactions: [] })).toBe('comments unknown no reactions');
  });

  it('are missing from all posts of a collection that was read before they were stored, which is said once', () => {
    const old = { comments: 'unknown', reactions: 'unknown' } as const;
    expect(countsMissing([old, old])).toBe(true);
    expect(countsMissing([old, { comments: 3, reactions: [] }])).toBe(false);
    // Read since, from a channel of which Telegram gave no number of comments.
    expect(countsMissing([{ comments: 'unknown', reactions: [] }])).toBe(false);
    const note = (posts: Counts[]) => renderToStaticMarkup(<CountsNote posts={posts} />);
    expect(note([old])).toContain('read before comments and reactions were stored');
    expect(note([old, { comments: 3, reactions: [] }])).toContain('Comments off');
  });

  it('has a note saying that the numbers are those of the time of reading', () => {
    expect(COUNTS_NOTE).toMatch(/when the post was read/);
  });

  it('has a note saying what "comments off" and "unknown" mean', () => {
    expect(COUNTS_NOTE).toMatch(/Comments off: the channel has no comments/);
    expect(COUNTS_NOTE).toMatch(/Unknown: .*Telegram gave no number/);
  });
});
