'use client';

// Every deal of every partner, one row each (the deals list's spec). The page only reads: a row links to its partner.
// The one exception is a deal whose partner type no longer exists (a removal that failed halfway can leave one behind,
// and no other screen reaches it): it says so, has no link, and offers Remove to a person who may remove deals, but
// only while the Partners file had no row it couldn't read: that row may be the deal's partner.
import { sortDeals, type Currency, type Deal, type DealBook, type DealStatus } from '@partner-desk/core';
import { COPY, DEAL_STATUS_LABELS } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS, type PartnerType } from '@partner-desk/method';
import type { RowIssue, Snapshot } from '@partner-desk/storage';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { dealValue } from '@/deals/deal-row';
import { SheetIssues } from '@/deals/sheet-issues';
import type { RemoteOutcome } from '@/editor/remote';
import { partnerHref } from '@/partner/partner-model';
import { useViewer } from '@/storage-context';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { ConfirmDialog } from '@/ui/confirm-dialog';

/** One partner type of a company: what a deal row needs to name it and link to it. */
export interface DealPartner { id: string; accountId: string; company: string; partnerType: PartnerType }
export type RemoveDeal = (input: { id: string }) => Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>>;

const FILTERS = ['all', 'open', 'won', 'lost'] as const;
type Filter = (typeof FILTERS)[number];
const filterLabel = (f: Filter): string => (f === 'all' ? COPY.ALL : DEAL_STATUS_LABELS[f]);

/** The filter named in the address (`?status=won`); anything else is All. */
const filterOf = (value: string | null): Filter => FILTERS.find((f) => f !== 'all' && f === value) ?? 'all';

const STATUS_TONE: Record<DealStatus, string> = { open: 'bg-surface-2 text-ink-2', won: 'bg-brand-soft text-brand-strong', lost: 'bg-surface-2 text-ink-3' };

export function DealsPage({ deals: initial, currency, partners, remove, dealIssues, partnerIssues }: {
  deals: Deal[]; currency: Currency | null; partners: readonly DealPartner[]; remove: RemoveDeal;
  /** Rows of the Deals file and of the Partners file the store couldn't read. */
  dealIssues: readonly RowIssue[]; partnerIssues: readonly RowIssue[];
}) {
  const viewer = useViewer();
  const [deals, setDeals] = useState(initial);
  // The filter lives in the address (as Partners' does) and works on the list already loaded.
  // [builder's call] It is local state, written to the address with replaceState, so Back doesn't step through filters.
  // Costs if wrong: Back leaves the page instead of the last filter.
  const given = useSearchParams().get('status');
  const [filter, setFilter] = useState<Filter>(() => filterOf(given));
  const [removing, setRemoving] = useState<Deal | null>(null);
  const [busy, setBusy] = useState(false);

  const choose = (next: Filter) => {
    setFilter(next);
    window.history.replaceState(null, '', next === 'all' ? window.location.pathname : `?status=${next}`);
  };
  const confirmRemove = async () => {
    if (!removing || busy) return;
    setBusy(true);
    const answer = await remove({ id: removing.id }).catch((): RemoteOutcome<never> => ({ ok: false, error: 'unavailable', message: COPY.ACTION_FAILED }));
    setBusy(false);
    const gone = removing;
    setRemoving(null);
    if (answer.ok) setDeals((before) => before.filter((d) => d.id !== gone.id));
    else toast.error(answer.message);
  };

  const partnerOf = (deal: Deal) => partners.find((p) => p.id === deal.partnerId);
  // A deal without a partner may belong to a Partners row that couldn't be read: then it is not offered for removal.
  const partnersComplete = partnerIssues.length === 0;
  // [builder's call] The Partners file's note shows only when a deal here has no partner it can name: only then does
  // that file's problem change what this page shows. Costs if wrong: one condition, to show it whenever it has issues.
  const partnersNote = !partnersComplete && deals.some((deal) => !partnerOf(deal));
  const notes = (
    <>
      <SheetIssues title={COPY.DEALS_SHEET_ISSUES} issues={dealIssues} />
      {partnersNote && <SheetIssues title={COPY.PARTNERS_SHEET_ISSUES} issues={partnerIssues} />}
    </>
  );

  if (deals.length === 0) {
    // [builder's call] The empty state still shows the CRM note, and no filter. Costs if wrong: one line removed.
    return (
      <div className="grid gap-3">
        {notes}
        <p className="text-xs text-ink-3">{COPY.DEALS_CRM_NOTE}</p>
        <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-ink-2">{COPY.DEALS_EMPTY}</p>
      </div>
    );
  }
  const shown = sortDeals(deals).filter((d) => filter === 'all' || d.status === filter);
  return (
    <div className="grid gap-3">
      {notes}
      <p className="text-xs text-ink-3">{COPY.DEALS_CRM_NOTE}</p>
      <div role="radiogroup" aria-label={COPY.DEALS_FILTER} className="inline-flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-lg bg-surface-2 p-0.5">
        {FILTERS.map((f) => (
          <button key={f} type="button" role="radio" aria-checked={filter === f} onClick={() => choose(f)}
            className={cn(
              'shrink-0 rounded-md px-3 py-1 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-brand',
              filter === f ? 'bg-surface text-ink shadow-sm' : 'text-ink-3 hover:text-ink',
            )}>
            {filterLabel(f)}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-ink-3">{COPY.DEALS_FILTER_EMPTY(filterLabel(filter))}</p>
      ) : (
        <ul aria-label={COPY.DEALS_LIST} className="divide-y divide-line rounded-xl border border-line bg-surface">
          {shown.map((deal) => {
            const partner = partnerOf(deal);
            // [builder's call] The row is this page's own compact layout, not DealRow read-only (a tall multi-field card).
            // Costs if wrong: a row changes look, and the two layouts must be kept in step.
            return (
              <li key={deal.id} className="grid items-start gap-x-4 gap-y-1 px-3 py-2 text-sm sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_auto_minmax(0,1.4fr)]">
                <div className="min-w-0">
                  {partner ? (
                    <Link href={partnerHref(partner.accountId, partner.partnerType)} className="font-medium break-words hover:underline">{partner.company}</Link>
                  ) : (
                    <span className="font-medium text-ink-3">{COPY.DEALS_REMOVED_PARTNER}</span>
                  )}
                  {partner && <p className="text-xs text-ink-3">{PARTNER_TYPE_LABELS[partner.partnerType]}</p>}
                </div>
                <div className="min-w-0">
                  <p className="break-words">{deal.customer}</p>
                  {deal.name && <p className="text-xs text-ink-3 break-words">{deal.name}</p>}
                </div>
                <div className="flex items-center gap-2 sm:justify-end">
                  {deal.value !== null && <span className="tabular-nums">{dealValue(deal.value, currency)}</span>}
                  <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_TONE[deal.status])}>{DEAL_STATUS_LABELS[deal.status]}</span>
                </div>
                <div className="flex min-w-0 items-start gap-2">
                  <p className="min-w-0 flex-1 text-ink-2 break-words">{deal.nextStep}</p>
                  {!partner && partnersComplete && !viewer && <Button variant="ghost" size="sm" className="h-7 text-ink-3" onClick={() => setRemoving(deal)}>{COPY.REMOVE}</Button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null); }} busy={busy}
        title={COPY.DEAL_REMOVE_TITLE} text={COPY.DEAL_REMOVE_TEXT} action={COPY.REMOVE} onConfirm={() => void confirmRemove()} />
    </div>
  );
}
