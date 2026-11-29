'use client';

// The open deals Desk had before the CRM was connected (part 2, the design's one-time step), on the owner's Deals page
// while it is connected: listed from the book the page holds, each, once looked up, to create in the CRM, or to link to
// one of the CRM's deals at its customer (one that names no partner, or this one); a deal left here stays in Desk only.
// The CRM is asked what it has only when the person presses Look up (`crmEarlierDeals`, 10 deals a call, about 20
// requests), then 10 more on request: a lookup on every visit would spend Twenty's 100 requests a minute, and the
// person's own writes and the 15-minute read would fail (review I1). A row leaves once its deal shows a CRM deal: the page takes the file a link or a
// create answers. Won and lost deals are history and never listed.
import type { CustomerMatches } from '@partner-desk/commands';
import type { Currency, Deal, DealBook } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import type { Snapshot } from '@partner-desk/storage';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import type { RemoteOutcome } from '@/editor/remote';
import { Button } from '@/ui/button';
import { dealValue } from './deal-row';
import type { DealPartner } from './deals-page';
import { CrmMatchLine } from './registration-answer';

type Written = RemoteOutcome<{ snapshot: Snapshot<DealBook> }>;
type Looked = { dealId: string; matches: CustomerMatches };
/** The next 10 open deals that are only here (`after`: a deal's id, for those after it), each with the CRM's matches. */
export type LoadEarlier = (input: { after?: string }) => Promise<RemoteOutcome<{ deals: Looked[]; more: boolean }>>;
export type LinkEarlier = (input: { dealId: string; crmDealId: string }) => Promise<Written>;
export type CreateEarlier = (input: { dealId: string }) => Promise<Written>;

const FAILED: RemoteOutcome<never> = { ok: false, error: 'unavailable', message: COPY.ACTION_FAILED };

/** The deals the panel is for: open, and in no CRM yet. */
const isEarlier = (deal: Deal): boolean => deal.status === 'open' && deal.crmId === null;
/** By customer, as the command looks them up, so the rows a lookup fills come first. */
const byCustomer = (a: Deal, b: Deal): number => a.customer.localeCompare(b.customer) || a.id.localeCompare(b.id);

/** A CRM deal an earlier deal is linked to: one naming no partner, or this one while it isn't on the list (one CRM deal is never two rows). */
const canLink = (partner: CustomerMatches['deals'][number]['partner']): boolean =>
  partner.kind === 'none' || (partner.kind === 'this' && partner.dealId === null);

export function EarlierDeals({ crm, deals, currency, partners, load, link, create, onChanged }: {
  /** The connected CRM's name as a person reads it ("Twenty"). */
  crm: string;
  /** The page's deals: the panel lists those still open and in no CRM. */
  deals: readonly Deal[];
  /** The Company facts currency the values are in; null: a plain number. */
  currency: Currency | null;
  partners: readonly DealPartner[];
  load: LoadEarlier; link: LinkEarlier; create: CreateEarlier;
  /** A link or a create was written: the file as it is now, for the page to show. */
  onChanged: (snapshot: Snapshot<DealBook>) => void;
}) {
  const earlier = deals.filter(isEarlier).sort(byCustomer);
  // What the CRM has at each customer looked up so far, in the order the lookups answered.
  const [looked, setLooked] = useState<Looked[]>([]);
  // The first lookup answered: Look up gives way to Look up more deals while more are left.
  const [asked, setAsked] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [more, setMore] = useState(false);
  const [slow, setSlow] = useState(false);
  const [writing, setWriting] = useState<string | null>(null);
  // One lookup and one write at a time: state changes only after the render, so a second press waits on these.
  const asking = useRef(false);
  const sending = useRef(false);

  if (earlier.length === 0) return null;
  const matchesOf = new Map(looked.map((row) => [row.dealId, row.matches]));
  // The next page starts after the last deal looked up that is still listed; with none left, from the first.
  const after = looked.filter((row) => earlier.some((deal) => deal.id === row.dealId)).at(-1)?.dealId;

  /** One page of lookups, added to those shown. A failure is said, and the button stays for another try. */
  const lookUp = async () => {
    if (asking.current) return;
    asking.current = true;
    setFetching(true);
    const out = await load(after === undefined ? {} : { after }).catch(() => FAILED);
    asking.current = false;
    setFetching(false);
    if (!out.ok) return void toast.error(out.message);
    setAsked(true);
    setLooked((before) => [...before, ...out.deals.filter((row) => !before.some((b) => b.dealId === row.dealId))]);
    setMore(out.more);
    // A page with no deal but more to come: the CRM was too slow for even one lookup. The person asks again.
    setSlow(out.more && out.deals.length === 0);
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
  const lookUpButton = (label: string) => (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button size="sm" disabled={fetching} aria-busy={fetching || undefined} onClick={() => void lookUp()}>{label}</Button>
      {fetching && <p aria-busy="true" className="text-xs text-ink-3">{COPY.CRM_LOADING(crm)}</p>}
    </div>
  );

  return (
    <section aria-label={COPY.EARLIER_TITLE(crm)} className="grid gap-1.5">
      <h2 className="text-sm font-medium">{COPY.EARLIER_TITLE(crm)}</h2>
      <p className="text-xs text-ink-3">{COPY.EARLIER_INTRO(crm)}</p>
      {!asked && lookUpButton(COPY.EARLIER_LOOK_UP(crm))}
      <ul aria-label={COPY.EARLIER_TITLE(crm)} className="divide-y divide-line rounded-lg border border-line bg-surface">
        {earlier.map((deal) => {
          const partner = partners.find((p) => p.id === deal.partnerId);
          const matches = matchesOf.get(deal.id);
          return (
            <li key={deal.id} data-testid="earlier-deal" className="grid gap-1.5 px-3 py-2 text-sm">
              <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="break-words">
                    <span className="font-medium">{deal.customer}</span>
                    {deal.name && <span className="ml-1.5 text-ink-2">{deal.name}</span>}
                    {deal.value !== null && <span className="ml-1.5 tabular-nums text-ink-2">{dealValue(deal.value, currency)}</span>}
                  </p>
                  <p className="text-xs text-ink-3">{partner ? `${partner.company} · ${PARTNER_TYPE_LABELS[partner.partnerType]}` : COPY.DEALS_REMOVED_PARTNER}</p>
                </div>
                {/* Only once the row was looked up (ruling F4): before it, nothing says what Twenty has at the customer, and a
                    deal there already would go into the sellers' pipeline a second time. */}
                {matches && (
                  <Button size="sm" className="h-7" disabled={waiting} aria-busy={writing === deal.id || undefined}
                    onClick={() => void write(deal.id, () => create({ dealId: deal.id }))}>
                    {COPY.EARLIER_CREATE(crm)}
                  </Button>
                )}
              </div>
              {/* Not looked up yet: nothing to say of the CRM. [builder's call] A deal with no website (or a free mail one)
                  was looked up nowhere: no line, only Create. Costs if wrong: one line saying why. */}
              {matches && (matches.deals.length === 0 ? (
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
              ))}
            </li>
          );
        })}
      </ul>
      {slow && <p className="text-xs text-ink-3">{COPY.CRM_TOO_SLOW(crm)}</p>}
      {asked && more && lookUpButton(COPY.EARLIER_MORE)}
    </section>
  );
}
