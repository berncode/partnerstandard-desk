// Where the focus goes after a refused next step read the person's page again (joint pipeline, decision 12). The fresh
// read replaces the /p lists (each is keyed by its read's clock), so the Change that had the focus is gone and the browser
// would put it on the page's body. Instead the deal's row takes it, whatever the deal now shows ("Won on", "Lost on", an
// empty next step, no Change), or, where the deal is gone from the page, the list's heading. No directive: the lists that
// render the rows and headings run on the server and in the browser; only the browser's line and rows call the functions.

/** The headings the focus falls back to: "Your registrations", and "Deals we work on together" above all shared deals. */
export const MY_REGISTRATIONS_HEADING_ID = 'my-registrations-title';
export const SHARED_DEALS_HEADING_ID = 'shared-deals-title';

interface Waiting { dealId: string; headingId: string; asker: object; taken: boolean }

/**
 * The one hand-over waiting for a fresh read. [builder's call] Module state, one at a time: a later refusal replaces it,
 * and it is settled (taken or not) by the first commit that takes the refused line away. Costs if wrong: the focus stays
 * on the page's body after a refusal.
 */
let waiting: Waiting | null = null;

/** Nothing on the page holds the focus: the body has it, or an element the fresh read took away. */
function focusIsFree(): boolean {
  const held = document.activeElement;
  return !held || held === document.body || !held.isConnected;
}

/** A refusal of `dealId`'s next step is about to read the page again; `asker` is the line that was refused. */
export function focusAfterRead(dealId: string, headingId: string, asker: object): void {
  waiting = { dealId, headingId, asker, taken: false };
}

/** A deal's row, mounted: takes the focus when it is the deal a refusal waits for, and nothing else holds it. */
export function takeFocus(dealId: string, row: HTMLElement | null): void {
  if (!waiting || waiting.taken || waiting.dealId !== dealId) return;
  waiting.taken = true;
  if (row && focusIsFree()) row.focus();
}

/**
 * The refused line is gone: the fresh read has committed, its rows mounted. Run after that commit (the line queues it as
 * a microtask when it unmounts): with no row of the deal there, the list's heading takes the focus (when the page has it,
 * and nothing else holds the focus); either way nothing waits any more, so a later read never moves the focus.
 */
export function settleFocus(asker: object): void {
  if (!waiting || waiting.asker !== asker) return;
  const { taken, headingId } = waiting;
  waiting = null;
  if (!taken && focusIsFree()) document.getElementById(headingId)?.focus();
}
