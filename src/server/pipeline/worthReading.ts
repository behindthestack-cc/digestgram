// A post named as worth reading comes with a sentence of its own: the writer's rules ask for it, and
// this holds it (#112). What has none is left out, with no further call: asking for the whole digest
// again costs more than the item is worth. Nothing with a sentence is dropped, and in doubt all stays.

import type { DigestBlock, DigestDoc } from '../../shared/types.js';

/** The section whose quotes are held to it; a quote may stand alone in any other. */
const SECTION = 'notable_posts';

/** A sentence that is nothing but words in quotation marks says nothing of its own. */
const ONLY_QUOTED = /^[*_\s]*(?:"[^"]*"|“[^“”]*”|„[^„“”]*[“”]|«[^«»]*»|‘[^‘’]*’|「[^「」]*」)[*_.\s]*$/;

const saysNothing = (why: string): boolean => why.trim() === '' || ONLY_QUOTED.test(why);

/**
 * The places of the quotes without a block of text of their own. The text follows its quote, or
 * comes before it where the section begins with one. A text that no quote has, though another quote
 * lacks one, means the order is mixed: then none is named.
 */
function quotesAlone(blocks: DigestBlock[]): Set<number> {
  const step = blocks[0]?.type === 'quote' ? 1 : -1;
  const taken = new Set<number>();
  const alone = new Set<number>();
  blocks.forEach((block, i) => {
    if (block.type !== 'quote') return;
    const beside = blocks[i + step];
    if (beside && beside.type !== 'quote') taken.add(i + step);
    else alone.add(i);
  });
  const spare = blocks.some((b, i) => b.type !== 'quote' && !taken.has(i));
  return spare ? new Set() : alone;
}

/** The document without them, and where each one left out stood: a place and a number, never its words. */
export function leaveOutUnexplained(doc: DigestDoc): { doc: DigestDoc; leftOut: string[] } {
  const leftOut: string[] = [];
  const sections = doc.sections.flatMap((section) => {
    if (section.id !== SECTION) return [section];
    const alone = quotesAlone(section.blocks);
    for (const i of alone) leftOut.push(`quote at block ${i + 1} of ${SECTION}`);
    const blocks = section.blocks.filter((_, i) => !alone.has(i));
    return blocks.length ? [{ ...section, blocks }] : [];
  });
  const notable = doc.notable.filter((n, i) => {
    if (!saysNothing(n.why)) return true;
    leftOut.push(`entry ${i + 1} of the posts worth opening`);
    return false;
  });
  return { doc: { ...doc, sections, notable }, leftOut };
}
