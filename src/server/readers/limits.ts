// How much one reader's request may hold and answer, whatever the posts are read for.

/** The most posts of one part. */
export const PART_POSTS = 100;

/**
 * The output limit of a reader's request, thinking included. Real thinking about one part took
 * between 1,000 and 18,600 tokens, whatever its size, and room that isn't used costs nothing: every
 * request has all of it. Where it isn't enough, the part is halved (readers/read.ts), and only a
 * single post is asked once more with double.
 */
export const READER_MAX_TOKENS = 16_000;

/**
 * How many readers' requests are on their way at once: twice llm.maxConcurrency, for the reading is
 * what takes the time and the reader's endpoint takes it. 1 stays 1: whoever sets it wants one request
 * at a time.
 */
export const readersAtOnce = (maxConcurrency: number): number => (maxConcurrency > 1 ? 2 * maxConcurrency : 1);

/**
 * The most comments of one entry and of one part that are asked about (#125). A comment can cause
 * findings as a post does, and most are far shorter than a post, so a part would hold thousands by its
 * characters and its answer would never fit. A part holds as many comments as it may hold posts, which
 * is what the output limit was made for; an entry holds less than half of that, so that a post is
 * repeated rarely and a part has room for several posts. Both go into an analysis's snapshot.
 */
export const PART_COMMENTS = 100;
export const ENTRY_COMMENTS = 40;

/** The room for comments beside a post that fills a part by itself, so that it isn't repeated for each. */
export const ENTRY_COMMENT_CHARS = 4000;
