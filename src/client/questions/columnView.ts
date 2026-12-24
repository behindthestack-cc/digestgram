// Which columns a table shows and in which order: the reader's own view of an analysis, kept in this
// browser. It changes nothing on the server.

export interface ColumnView {
  /** Column numbers in the order shown; empty means the original order. */
  order: number[];
  hidden: number[];
}

export const ORIGINAL: ColumnView = { order: [], hidden: [] };

/** All columns in the view's order, whatever was stored: unknown numbers go, missing ones are added. */
function ordered(count: number, view: ColumnView): number[] {
  const kept = [...new Set(view.order.filter((i) => Number.isInteger(i) && i >= 0 && i < count))];
  return [...kept, ...Array.from({ length: count }, (_, i) => i).filter((i) => !kept.includes(i))];
}

export const columnsShown = (count: number, view: ColumnView): number[] => ordered(count, view).filter((i) => !view.hidden.includes(i));

export const columnOrder = ordered;

export function moveColumn(count: number, view: ColumnView, column: number, by: -1 | 1): ColumnView {
  const order = ordered(count, view);
  const at = order.indexOf(column);
  const to = at + by;
  if (at < 0 || to < 0 || to >= order.length) return view;
  [order[at], order[to]] = [order[to]!, order[at]!];
  return { ...view, order };
}

export const hideColumn = (view: ColumnView, column: number, hidden: boolean): ColumnView => ({
  ...view,
  hidden: hidden ? [...new Set([...view.hidden, column])] : view.hidden.filter((i) => i !== column),
});

const key = (analysisId: string) => `bd.columns.${analysisId}`;

export function readColumnView(analysisId: string): ColumnView {
  try {
    const stored = JSON.parse(window.localStorage.getItem(key(analysisId)) ?? 'null') as Partial<ColumnView> | null;
    if (Array.isArray(stored?.order) && Array.isArray(stored?.hidden)) return { order: stored.order, hidden: stored.hidden };
  } catch {
    // No storage, or something else in it: the original order.
  }
  return ORIGINAL;
}

export function storeColumnView(analysisId: string, view: ColumnView): void {
  try {
    if (view.order.length === 0 && view.hidden.length === 0) window.localStorage.removeItem(key(analysisId));
    else window.localStorage.setItem(key(analysisId), JSON.stringify(view));
  } catch {
    // Without storage the view lasts as long as the page.
  }
}
