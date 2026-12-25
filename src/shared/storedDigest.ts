// The stored page of a digest as it is shown and exported (#162). It is never written again, and one
// from before its texts had directions of their own stands wholly in the page's.

import { directionOf, type Direction } from './textDirection.js';

/** The elements that the renderer puts the writer's own words in, where they have no direction yet; a post in a list has a `meta` line. */
const WRITTEN = /<(h1|h2|p|li|span)((?: class="(?:subtitle|callout-title|why)")?)>(?!(?:Worth opening|Sources)<)((?:(?!<\/\1>|class="meta")[^])*)<\/\1>/g;
const TRANSLATED = /(<p class="quote-label">Translation<\/p><blockquote) dir="auto">([^]*?)<\/blockquote>/g;

/** What stands there without markup. */
const wordsOf = (html: string): string => html.replace(/<[^>]*>|&#?\w+;/g, ' ');

/** The page with a direction at each text of the writer's that runs the other way than the page. */
export function withDirections(html: string): string {
  const page: Direction = /<html[^>]* dir="rtl"/.test(html) ? 'rtl' : 'ltr';
  // One from before pages ran from the right may be Persian all the same.
  const whole = directionOf([...html.matchAll(WRITTEN)].map((m) => wordsOf(m[3]!)).join(' '), null);
  return html
    .replace(WRITTEN, (all, tag: string, attributes: string, inner: string) => {
      const direction = directionOf(wordsOf(inner), whole);
      return direction === page ? all : `<${tag}${attributes} dir="${direction}">${inner}</${tag}>`;
    })
    .replace(TRANSLATED, (_, before: string, inner: string) => `${before} dir="${directionOf(wordsOf(inner), whole)}">${inner}</blockquote>`);
}
