import { useEffect, useRef, useState } from 'react';
import { follow, type Followed, type Following } from './follow';

type Handle<A> = Pick<Following<A>, 'ask' | 'put'>;

/**
 * Follows something for as long as the page shows what `of` names: asks at once, and gives what
 * buttons and events need, as functions that stay the same as long as the page is there.
 *
 * `followed` is called, and its options are taken, **once** for each `of`. Its functions see the page
 * as it was then: a `show` that reads the page's state sees an old one. Read what changes later from a
 * ref or in an updater.
 */
export function useFollow<A>(followed: () => Followed<A>, of: unknown[]): Handle<A> {
  const current = useRef<Following<A> | null>(null);
  useEffect(() => {
    const following = follow(followed());
    current.current = following;
    void following.ask();
    return following.stop;
  }, of);
  const [handle] = useState<Handle<A>>(() => ({
    ask: (fail) => current.current!.ask(fail),
    put: (answer) => current.current!.put(answer),
  }));
  return handle;
}
