// Samples of a combined selection (#162) come from every origin: a drawn order is mixed so that each
// start of it holds the origins in proportion to their size, as the channels of a merged collection
// are mixed. A larger sample with the same draw still holds the smaller one.

const mixed = new WeakMap<object, unknown[]>();

/**
 * The ordered posts, each at (its place among those of its origins + 0.5) over their number; ties keep
 * the order of the draw. Without different origins, the order stays as it is.
 */
export function mixByOrigin<T>(ordered: T[], originsOf: (post: T) => string | undefined): T[] {
  const has = mixed.get(ordered) as T[] | undefined;
  if (has) return has;
  const sizes = new Map<string, number>();
  for (const post of ordered) sizes.set(originsOf(post) ?? '', (sizes.get(originsOf(post) ?? '') ?? 0) + 1);
  if (sizes.size < 2) return ordered;
  const taken = new Map<string, number>();
  const placed = ordered.map((post, drawn) => {
    const of = originsOf(post) ?? '';
    const place = taken.get(of) ?? 0;
    taken.set(of, place + 1);
    return { post, drawn, at: (place + 0.5) / sizes.get(of)! };
  });
  const result = placed.sort((a, b) => a.at - b.at || a.drawn - b.drawn).map((p) => p.post);
  mixed.set(ordered, result);
  return result;
}
