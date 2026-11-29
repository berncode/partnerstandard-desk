'use client';

// The open deals Desk had before the CRM was connected (part 2, the design's one-time step), on the owner's Deals page
// while it is connected: each with what the CRM has at its customer's website, to link to one of those deals (one that
// names no partner, or this one) or to create there; a deal left here stays in Desk only. Looked up 20 at a time when
// the panel opens (`crmEarlierDeals`), and 20 more on request. A row leaves once its deal shows a CRM deal: the page
// takes the file a link or a create answers. Won and lost deals are history and never listed.
import type { CustomerMatches } from '@partner-desk/commands';
import type { Deal, DealBook } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import type { Snapshot } from '@partner-desk/storage';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { RemoteOutcome } from '@/editor/remote';
import { Button } from '@/ui/button';
import type { DealPartner } from './deals-page';
import { CrmMatchLine } from './registration-answer';

type Written = RemoteOutcome<{ snapshot: Snapshot<DealBook> }>;
type Looked = { dealId: string; matches: CustomerMatches };
/** The next 20 open deals that are only here (`after`: a deal's id, for those after it), each with the CRM's matches. */
export type LoadEarlier = (input: { after?: string }) => Promise<RemoteOutcome<{ deals: Looked[]; more: boolean }>>;
export type LinkEarlier = (input: { dealId: string; crmDealId: string }) => Promise<Written>;
export type CreateEarlier = (input: { dealId: string }) => Promise<Written>;

const FAILED: RemoteOutcome<never> = { ok: false, error: 'unavailable', message: COPY.ACTION_FAILED };

/** The deals the panel is for: open, and in no CRM yet. */
const isEarlier = (deal: Deal): boolean => deal.status === 'open' && deal.crmId === null;

/** A CRM deal an earlier deal is linked to: one naming no partner, or this one while it isn't on the list (one CRM deal is never two rows). */
const canLink = (partner: CustomerMatches['deals'][number]['partner']): boolean =>
  partner.kind === 'none' || (partner.kind === 'this' && partner.dealId === null);

export function EarlierDeals({ crm, deals, partners, load, link, create, onChanged }: {
  /** The connected CRM's name as a person reads it ("Twenty"). */
  crm: string;
  /** The page's deals: the panel lists those still open and in no CRM. */
  deals: readonly Deal[];
  partners: readonly DealPartner[];
  load: LoadEarlier; link: LinkEarlier; create: CreateEarlier;
  /** A link or a create was written: the file as it is now, for the page to show. */
  onChanged: (snapshot: Snapshot<DealBook>) => void;
}) {
  const earlier = deals.filter(isEarlier);
  const anyEarlier = earlier.length > 0;
  const [looked, setLooked] = useState<Looked[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const [first, setFirst] = useState(true);
  const [fetching, setFetching] = useState(true);
  const [more, setMore] = useState(false);
  const [slow, setSlow] = useState(false);
  const [writing, setWriting] = useState<string | null>(null);
  // One write at a time: state changes only after the render, so a second press waits on this.
  const sending = useRef(false);
  const started = useRef(false);

  /** One page of lookups, added to those shown (a deal already shown is not listed twice). */
  const lookUp = async (after: string | undefined) => {
    const out = await load(after === undefined ? {} : { after }).catch(() => FAILED);
    setFetching(false);
    if (!out.ok) {
      // The first page's failure stands in the panel; a later one is said, and the rows shown stay.
      if (first) setFailure(out.message);
      else toast.error(out.message);
      return;
    }
    setFirst(false);
    setFailure(null);
    setLooked((before) => [...before, ...out.deals.filter((row) => !before.some((b) => b.dealId === row.dealId))]);
    setMore(out.more);
    // A page with no deal but more to come: the CRM was too slow for even one lookup. The person asks again.
    setSlow(out.more && out.deals.length === 0);
  };

  // Once, when the panel first has a deal to look up: a page kept alive and shown again keeps its lookups.
  useEffect(() => {
    if (!anyEarlier || started.current) return;
    started.current = true;
    void lookUp(undefined);
    // `lookUp` is this render's; the first page is asked once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anyEarlier]);

  if (!anyEarlier) return null;
  const rows = looked.flatMap((row) => {
    const deal = earlier.find((d) => d.id === row.dealId);
    return deal ? [{ deal, matches: row.matches }] : [];
  });
  // The next page starts after the last deal still listed; with none left, from the first that is still only here.
  const after = rows.at(-1)?.deal.id;
  const lookUpMore = () => {
    setFetching(true);
    void lookUp(after);
  };

  const write = async (dealId: string, work: () => Promise<Written>) => {
    if (sending.current) return;
    sending.current = true;
    setWriting(dealId);
    const out = await work().catch(() => FAILED);
    sending.current = false;
    setWriting(null);
    if (!out.ok) return void toast.error(out.message);
    onChanged(out.snapshot);
  };
  const waiting = writing !== null;

  return (
    <section aria-label={COPY.EARLIER_TITLE(crm)} className="grid gap-1.5">
      <h2 className="text-sm font-medium">{COPY.EARLIER_TITLE(crm)}</h2>
      <p className="text-xs text-ink-3">{COPY.EARLIER_INTRO(crm)}</p>
      {first && fetching && <p aria-busy="true" className="text-sm text-ink-3">{COPY.CRM_LOADING}</p>}
      {failure !== null && <p role="alert" className="text-sm text-danger">{failure}</p>}
      {rows.length > 0 && (
        <ul aria-label={COPY.EARLIER_TITLE(crm)} className="divide-y divide-line rounded-lg border border-line bg-surface">
          {rows.map(({ deal, matches }) => {
            const partner = partners.find((p) => p.id === deal.partnerId);
            return (
              <li key={deal.id} data-testid="earlier-deal" className="grid gap-1.5 px-3 py-2 text-sm">
                <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                  <div className="min-w-0 flex-1 basis-60">
                    <p className="break-words">
                      <span className="font-medium">{deal.customer}</span>
                      {deal.name && <span className="ml-1.5 text-ink-2">{deal.name}</span>}
                    </p>
                    <p className="text-xs text-ink-3">{partner ? `${partner.company} · ${PARTNER_TYPE_LABELS[partner.partnerType]}` : COPY.DEALS_REMOVED_PARTNER}</p>
                  </div>
                  <Button size="sm" className="h-7" disabled={waiting} aria-busy={writing === deal.id || undefined}
                    onClick={() => void write(deal.id, () => create({ dealId: deal.id }))}>
                    {COPY.EARLIER_CREATE(crm)}
                  </Button>
                </div>
                {/* [builder's call] A deal with no website (or a free mail one) was looked up nowhere: no line, only Create.
                    Costs if wrong: one line saying why. */}
                {matches.deals.length === 0 ? (
                  matches.lookedUp && <p className="text-xs text-ink-3">{COPY.EARLIER_NO_MATCH(crm)}</p>
                ) : (
                  <ul className="divide-y divide-line rounded-lg border border-line">
                    {matches.deals.map((match) => (
                      <CrmMatchLine key={match.id} deal={match} action={canLink(match.partner) ? (
                        <Button size="sm" className="h-7" disabled={waiting} onClick={() => void write(deal.id, () => link({ dealId: deal.id, crmDealId: match.id }))}>
                          {COPY.EARLIER_LINK}
                        </Button>
                      ) : undefined} />
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {slow && <p className="text-xs text-ink-3">{COPY.CRM_TOO_SLOW(crm)}</p>}
      {more && (
        <div>
          <Button size="sm" disabled={fetching} aria-busy={fetching || undefined} onClick={lookUpMore}>{COPY.EARLIER_MORE}</Button>
        </div>
      )}
    </section>
  );
}
