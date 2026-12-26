/**
 * The addresses of the app: which page a hash names, and going to one. Pages and parts import this, so
 * it imports no page. The rule for the client: only `main.tsx` imports `App.tsx`, and nothing outside
 * `pages/` but `App.tsx` imports from `pages/`.
 */
import { COMBINE_OPERATIONS, type CombineOperation } from '../../shared/combine';

export type Route =
  | { name: 'setup' }
  | { name: 'settings' }
  | { name: 'projects' }
  | { name: 'new'; check?: string }
  | { name: 'project'; id: string }
  | { name: 'run'; id: string }
  | { name: 'digest'; id: string }
  | { name: 'collection'; id: string }
  | { name: 'refreshPlan'; id: string }
  | { name: 'refresh'; id: string }
  | { name: 'changes'; a: string; b?: string }
  | { name: 'firstSelection'; id: string }
  | { name: 'merge'; id: string }
  | { name: 'selection'; id: string }
  | { name: 'askQuestion'; id: string; from: string | null; after: string | null; question: string; made: boolean }
  | { name: 'analysis'; id: string; finding?: number }
  | { name: 'scopeCheck'; id: string }
  | { name: 'commentFetch'; id: string }
  | { name: 'comments'; id: string }
  | { name: 'sideBySide'; a: string; b: string }
  | { name: 'newSelection'; id: string; askAgain: boolean; step?: 'looser' | 'stricter'; check?: string }
  | { name: 'compare'; a: string; b: string }
  | { name: 'combine'; a: string; b?: string; group?: CombineOperation }
  | { name: 'library' }
  | { name: 'prompts' }
  | { name: 'prompt'; id: string };

export function parseHash(hash: string): Route {
  // What follows a "?" is the page's own, such as a search.
  const path = hash.replace(/^#\/?/, '').split('?')[0]!.split('/');
  const [head, id, sub, more] = path;
  const query = new URLSearchParams(hash.split('?')[1] ?? '');
  switch (head) {
    case 'setup':
      return { name: 'setup' };
    case 'settings':
      return { name: 'settings' };
    case 'new':
      return { name: 'new', check: query.get('check') ?? undefined };
    case 'project':
      if (id && sub === 'merge') return { name: 'merge', id };
      return id ? { name: 'project', id } : { name: 'projects' };
    case 'run':
      return id ? { name: 'run', id } : { name: 'projects' };
    case 'collection':
      if (id && sub === 'new') return { name: 'firstSelection', id };
      if (id && sub === 'refresh') return { name: 'refreshPlan', id };
      return id ? { name: 'collection', id } : { name: 'projects' };
    case 'changes':
      return id ? { name: 'changes', a: id, b: path[2] } : { name: 'projects' };
    case 'refresh':
      return id ? { name: 'refresh', id } : { name: 'projects' };
    case 'selection':
      if (!id) return { name: 'projects' };
      if (sub === 'comments') return { name: 'commentFetch', id };
      if (sub === 'ask') {
        return { name: 'askQuestion', id, from: query.get('from'), after: query.get('after'), question: query.get('q') ?? '', made: query.has('made') };
      }
      return sub === 'new'
        ? { name: 'newSelection', id, askAgain: more === 'ask-again', step: more === 'looser' || more === 'stricter' ? more : undefined, check: query.get('check') ?? undefined }
        : { name: 'selection', id };
    case 'scope-check':
      return id ? { name: 'scopeCheck', id } : { name: 'projects' };
    case 'analysis':
      return id ? { name: 'analysis', id, finding: sub ? Number(sub) : undefined } : { name: 'projects' };
    case 'comments':
      return id ? { name: 'comments', id } : { name: 'projects' };
    case 'analyses':
      return id && path[2] ? { name: 'sideBySide', a: id, b: path[2] } : { name: 'projects' };
    case 'combine':
      return id ? { name: 'combine', a: id, b: path[2], group: COMBINE_OPERATIONS.find((o) => o === path[3]) } : { name: 'projects' };
    case 'compare':
      return id && path[2] ? { name: 'compare', a: id, b: path[2] } : { name: 'projects' };
    case 'digest':
      return id ? { name: 'digest', id } : { name: 'library' };
    case 'library':
      return { name: 'library' };
    case 'prompts':
      return id ? { name: 'prompt', id } : { name: 'prompts' };
    default:
      return { name: 'projects' };
  }
}

export function navigate(path: string): void {
  window.location.hash = path.startsWith('#') ? path : `#/${path.replace(/^\//, '')}`;
}
