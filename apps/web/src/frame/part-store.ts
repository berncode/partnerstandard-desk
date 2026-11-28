import { partOfPath, type NavPart } from './nav-parts';

// The part the sidebar showed last, for a page in both parts: in memory, this tab only, as the waiting count's answers
// are (proposals/waiting-store.ts). It lasts across the app's own page changes; a fresh load starts as Operations
// `[builder's call]` (costs: a full reload of Settings after Strategy shows Operations).
let last: NavPart | null = null;
const listeners = new Set<() => void>();

/** The part to show on a page: the page's own, else the one shown last, else Operations. */
export function shownPart(pathname: string): NavPart {
  return partOfPath(pathname) ?? last ?? 'operations';
}

/** The part now shown: a page of that part, or a click on the switch. */
export function rememberPart(part: NavPart): void {
  if (part === last) return;
  last = part;
  listeners.forEach((listener) => listener());
}

export function subscribePart(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A fresh load, for tests: the module stays loaded between them. */
export function resetPartForTests(): void {
  last = null;
}
