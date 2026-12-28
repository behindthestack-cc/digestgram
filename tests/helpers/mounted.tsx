/**
 * A page that stands in a document, for what `renderToStaticMarkup` can't show: effects, clicks, and a
 * page whose address changes. The test file begins with `// @vitest-environment happy-dom`.
 * Bring your own `fetch` and, for a run's events, `EventSource` (`vi.stubGlobal`): there is no server behind it.
 */
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export async function mounted(first: ReactNode) {
  const box = document.body.appendChild(document.createElement('div'));
  const root = createRoot(box);
  const show = (page: ReactNode) => act(async () => root.render(page));
  await show(first);
  return {
    box,
    /** The same page with other props, as when the address changes. */
    show,
    text: () => box.textContent ?? '',
    /** Does something and waits until the page shows what came of it. */
    act: (what: () => unknown = () => {}) => act(async () => void (await what())),
    click: (name: string) => act(async () => [...box.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!.click()),
    /** Types into a field and leaves it. */
    enter: (field: HTMLInputElement, value: string) =>
      act(async () => {
        field.focus();
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.blur();
      }),
    leave: () => act(async () => { root.unmount(); box.remove(); }),
  };
}
