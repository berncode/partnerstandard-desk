'use client';

// The deals a read of the CRM could not place, one row each with what the person can do: pick the partner type of a
// deal whose company is several here, or go to Integrations to match a stage or a partner. Plain words, one line each.
import { dayLabel, type CrmProblem, type Deal, type IsoDate, type Registration } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { RemoteOutcome } from '@/editor/remote';
import { CRM_SETUP_HREF } from '@/integrations-links';
import { PillSelect } from '@/maps/pieces';
import { partnerHref } from '@/partner/partner-model';
import type { DealsCrm } from './crm-info';
import type { DealPartner } from './deals-page';

/** Picks the partner type of a CRM deal (`crmPickType`); the pick is saved before the deal is read again. */
export type PickType = (input: { crmDealId: string; partnerId: string }) => Promise<RemoteOutcome>;

const linkClass = 'font-medium text-ink-2 underline underline-offset-2';

/**
 * The problems that belong to `deals`: a stage, currency or close-date problem by the deal's CRM id, a "same deal" by the
 * Desk deal it may repeat. The others (a partner or partner type not placed, two partners) have no deal here yet.
 */
export function problemsOfDeals(problems: readonly CrmProblem[], deals: ReadonlyArray<Pick<Deal, 'id' | 'crmId'>>): CrmProblem[] {
  return problems.filter((p) => {
    if (p.kind === 'stage' || p.kind === 'currency' || p.kind === 'close_date') return deals.some((d) => d.crmId === p.crmDealId);
    return p.kind === 'same' && deals.some((d) => d.id === p.detail);
  });
}

export function CrmProblems({ crm, deals, partners, registrations, today, canPick, pick, onPicked }: {
  crm: Pick<DealsCrm, 'kind' | 'name' | 'problems' | 'stageLabels'>;
  /** The Desk deals: a `same` problem names the one it may repeat. */
  deals: ReadonlyArray<Pick<Deal, 'id' | 'customer' | 'name' | 'broughtBy' | 'partnerId'>>;
  partners: readonly DealPartner[];
  /** The registrations as the page holds them: a `protected` problem names its registration's partner and last day. */
  registrations: ReadonlyArray<Pick<Registration, 'id' | 'partnerId' | 'protectedUntil'>>;
  /** The owner's today (Settings time zone): a protection that ended shows no problem. */
  today: IsoDate;
  /** False for a viewer: the question shows, with no pick. */
  canPick: boolean;
  pick: PickType;
  /** A pick was sent: the page reads again, to show what the CRM tab holds now. */
  onPicked: () => void | Promise<void>;
}) {
  // What was picked for each deal, kept on screen: a read that couldn't place the deal yet leaves the question open.
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const choose = async (crmDealId: string, partnerId: string) => {
    if (partnerId === '' || busy !== null) return;
    setPicked((before) => ({ ...before, [crmDealId]: partnerId }));
    setBusy(crmDealId);
    try {
      const out = await pick({ crmDealId, partnerId });
      // The pick may be saved although the deal could not be read again: the message says so, and the pick stays.
      if (!out.ok) toast.error(out.message);
    } catch {
      toast.error(COPY.ACTION_FAILED);
    } finally {
      setBusy(null);
    }
    await onPicked();
  };

  const row = (p: CrmProblem): { text: string; action?: ReactNode } | null => {
    switch (p.kind) {
      case 'stage': {
        // The stage by its name on the CRM tab. Without one, Twenty's value reads as a name; HubSpot's is its own id for
        // the stage (a pipeline not ticked, or a stage added since): never shown.
        const label = crm.stageLabels[p.detail];
        return {
          text: label === undefined && crm.kind === 'hubspot' ? COPY.HUBSPOT_PROBLEM_STAGE(p.dealName) : COPY.CRM_PROBLEM_STAGE(p.dealName, label ?? p.detail),
          action: <Link href={CRM_SETUP_HREF} className={linkClass}>{COPY.CRM_MATCH_STAGES}</Link>,
        };
      }
      case 'currency':
        return { text: COPY.CRM_PROBLEM_CURRENCY(crm.name, p.dealName, p.detail) };
      case 'close_date':
        return { text: COPY.CRM_PROBLEM_CLOSE_DATE(crm.name, p.dealName) };
      case 'partner':
        return { text: COPY.CRM_PROBLEM_PARTNER(crm.name, p.dealName), action: <Link href={CRM_SETUP_HREF} className={linkClass}>{COPY.CRM_MATCH_PARTNERS}</Link> };
      case 'type': {
        // That account's partner types, those still running first.
        const types = partners.filter((x) => x.accountId === p.detail);
        const ordered = [...types.filter((x) => x.active !== false), ...types.filter((x) => x.active === false)];
        return {
          text: COPY.CRM_PROBLEM_TYPE(p.dealName, types[0]?.company ?? ''),
          action: canPick && ordered.length > 0 ? (
            <PillSelect label={p.dealName} value={picked[p.crmDealId] ?? ''} className="h-7" disabled={busy === p.crmDealId}
              options={[['', COPY.CRM_PICK_ONE], ...ordered.map((x) => [x.id, PARTNER_TYPE_LABELS[x.partnerType]] as const)]}
              onChange={(partnerId) => void choose(p.crmDealId, partnerId)} />
          ) : undefined,
        };
      }
      case 'two_partners':
        return { text: COPY.CRM_PROBLEM_TWO(crm.name, p.dealName) };
      case 'same': {
        const other = deals.find((d) => d.id === p.detail);
        // A deal that is gone from the list leaves nothing to compare with: the problem has no one to name.
        return other ? { text: COPY.CRM_PROBLEM_SAME(p.dealName, other.name || other.customer) } : null;
      }
      case 'protected': {
        // The problem holds its registration's id. A registration that is gone, or whose protection ended before the
        // owner's today (the read drops the row later), leaves nothing to say. [builder's call] So does one whose
        // partner type this page doesn't know: the line can't name it. Costs if wrong: a line with no partner's name.
        const registration = registrations.find((r) => r.id === p.detail);
        const partner = registration && partners.find((x) => x.id === registration.partnerId);
        const until = registration?.protectedUntil ?? null;
        if (!partner || until === null || until < today) return null;
        return { text: COPY.CRM_PROBLEM_PROTECTED(crm.name, partner.company, p.dealName, dayLabel(until)) };
      }
    }
  };

  const rows = [
    ...crm.problems.flatMap((p) => {
      const shown = row(p);
      return shown ? [{ key: `${p.crmDealId}|${p.kind}|${p.detail}`, ...shown }] : [];
    }),
    // A deal nobody has said who brought is a problem until someone picks it in Desk; it needs no row of the CRM tab.
    ...deals.filter((d) => d.broughtBy === 'unset').map((d) => {
      const partner = partners.find((x) => x.id === d.partnerId);
      return {
        key: `unset|${d.id}`, text: COPY.CRM_PROBLEM_BROUGHT_BY(d.name || d.customer),
        action: partner ? <Link href={partnerHref(partner.accountId, partner.partnerType, 'deals')} className={linkClass}>{partner.company}</Link> : undefined,
      };
    }),
  ];
  if (rows.length === 0) return null;
  return (
    <section aria-label={COPY.CRM_PROBLEMS_TITLE(crm.name)} className="grid gap-1.5">
      <h2 className="text-sm font-medium">{COPY.CRM_PROBLEMS_TITLE(crm.name)}</h2>
      <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
        {rows.map(({ key, text, action }) => (
          <li key={key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
            <p className="min-w-0 flex-1 basis-72 break-words">{text}</p>
            {action}
          </li>
        ))}
      </ul>
    </section>
  );
}
